import type { ApprovalPolicy } from "eve/tools/approval";
import type { CallerContext, ChannelScope, ExpenseRecord, MemberId, NidoDatabase } from "../domain/types.js";
import { evaluateExpenseMandate, normalizeAddress, toUsdDeterministic } from "../domain/mandate.js";
import {
  checkAccountAccess,
  filterBalancesForChannel,
  filterTransactionsForChannel,
  filterVaultsForChannel,
} from "../domain/privacy.js";
import { auditPreviewDebits } from "../domain/shadow.js";
import { appendAudit, mutateDb, readDb, withHousehold } from "./store.js";
import { transitionExpense } from "../domain/state-machine.js";
import { hasRemoteStore, kvGet, kvSet, normalizeHouseholdId } from "./kv.js";
import { observeBeloStatus, registerPreview } from "./household.js";

/**
 * Lecturas de la cuenta personal. En el chat grupal se DENIEGAN antes de llamar a belo:
 * `toModelOutput` solo filtra lo que ve el modelo, pero el canal (el navegador) recibe la salida
 * completa, así que filtrar después de la llamada no alcanza para la privacidad.
 */
const PERSONAL_READ_TOOLS = new Set([
  "belo_get_balances",
  "belo_list_transactions",
  "belo_list_vaults",
  "belo_get_vault",
  "belo_list_contacts",
  "belo_get_contact",
  "belo_get_deposit_addresses",
]);

/**
 * Contexto de cada llamada a belo: la policy corre antes de la llamada y `toModelOutput` después.
 * En local alcanza con memoria; en la demo publicada se guarda también en Postgres, porque las dos
 * partes pueden correr en instancias distintas.
 */
export interface CallContext {
  caller: CallerContext;
  householdId?: string;
  expenseId?: string;
}
const callMap = new Map<string, CallContext>();
const LOCAL_DEV: CallerContext = { memberId: "local-dev", channel: "group" };

export function getCallerForCallId(callId: string): CallerContext {
  return callMap.get(callId)?.caller ?? LOCAL_DEV;
}

export async function recallCall(callId: string): Promise<CallContext> {
  const local = callMap.get(callId);
  if (local) return local;
  const stored = hasRemoteStore ? await kvGet<CallContext>(`call:${callId}`) : null;
  return stored ?? { caller: LOCAL_DEV };
}

/** Hogar del visitante (demo publicada): viene del canal autenticado, nunca del texto del chat. */
export function householdFromSession(session: unknown): string | undefined {
  const s = session as { auth?: { current?: { attributes?: Record<string, unknown> } | null } } | undefined;
  return normalizeHouseholdId(s?.auth?.current?.attributes?.household);
}

export function resolveCallerFromSession(session: {
  auth?: { current?: { principalId?: string; attributes?: Record<string, unknown> } | null };
}): CallerContext {
  const current = session?.auth?.current;
  // En la demo publicada el principal es "<integrante>@<hogar>": el integrante va en `member`.
  const pid = String(current?.attributes?.member ?? current?.principalId ?? "").toLowerCase();
  const rawChannel = String(current?.attributes?.channel ?? "group").toLowerCase();
  const channel: ChannelScope = rawChannel === "private" ? "private" : "group";

  if (pid === "deyvi" || pid === "daniela") {
    return { memberId: pid, channel };
  }
  return { memberId: "local-dev", channel: "group" };
}

export function bareToolName(qualified: string): string {
  const idx = qualified.indexOf("__");
  return idx >= 0 ? qualified.slice(idx + 2) : qualified;
}

const isPreviewTool = (bare: string) => bare.startsWith("belo_preview_");
const isConfirmTool = (bare: string) => bare.startsWith("belo_confirm_");

function sameAmount(a: string, b: string): boolean {
  const x = Number.parseFloat(a);
  const y = Number.parseFloat(b);
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) < 0.005;
}

/**
 * Busca el gasto del hogar que corresponde a esta cotización: ya pasó por el Juez (COTIZADO),
 * lo paga ESTA cuenta (la que eligió el enrutador) y coincide en destino, monto y moneda.
 */
export function findQuotableExpense(
  db: NidoDatabase,
  accountId: MemberId,
  destination: string,
  amount: string,
  currency: string,
): ExpenseRecord | undefined {
  return db.expenses.find(
    (e) =>
      e.state === "COTIZADO" &&
      e.payer === accountId &&
      normalizeAddress(e.destination) === normalizeAddress(destination) &&
      sameAmount(e.amount, amount) &&
      e.currency.toUpperCase() === currency.toUpperCase(),
  );
}

function deny(
  caller: CallerContext,
  actor: "JUEZ" | "SHADOW",
  action: string,
  reason: string,
): { type: "denied"; reason: string } {
  appendAudit({ actor, severity: "block", channel: caller.channel, caller: caller.memberId, action, detail: reason });
  return { type: "denied", reason };
}

function invalidateUnsentExpense(expense: ExpenseRecord, reason: string): void {
  mutateDb(db => {
    const index = db.expenses.findIndex(e => e.id === expense.id && e.state === "COTIZADO");
    if (index >= 0) db.expenses[index] = transitionExpense(db.expenses[index], "BLOQUEADO", reason);
  });
}

/**
 * Política de aprobación determinística (JUEZ + SHADOW) aplicada a cada conexión belo MCP.
 */
export function createBeloApprovalPolicy(accountId: MemberId): ApprovalPolicy {
  return ({ callId, session, toolName, toolInput }) => {
    const call: CallContext = { caller: resolveCallerFromSession(session), householdId: householdFromSession(session) };
    callMap.set(callId, call);
    const run = () => evaluateBeloCall(accountId, call, toolName, toolInput);
    if (!hasRemoteStore) return run();
    return (async () => {
      const result = await withHousehold(call.householdId, run);
      await kvSet(`call:${callId}`, call);
      return result;
    })();
  };
}

export function evaluateBeloCall(
  accountId: MemberId,
  call: CallContext,
  toolName: string,
  toolInput: unknown,
): ReturnType<typeof deny> | "not-applicable" {
  {
    const caller = call.caller;
    const bare = bareToolName(toolName);
    const db = readDb();

    // 1. Identidad + barrera entre chats privados (fail-closed sin identidad)
    const access = checkAccountAccess(caller, accountId);
    if (!access.allowed) return deny(caller, "SHADOW", `BLOCKED_${bare.toUpperCase()}`, access.reason!);

    const input = (toolInput ?? {}) as Record<string, unknown>;

    // 2. Privacidad del chat grupal: las lecturas personales no se ejecutan
    if (caller.channel === "group" && PERSONAL_READ_TOOLS.has(bare)) {
      return deny(
        caller,
        "SHADOW",
        "GROUP_PERSONAL_READ_BLOCKED",
        `En el chat grupal no se consultan datos personales de la cuenta de ${db.mandate.members[accountId].displayName}. Para el estado del hogar usá nido_get_household_status; cada uno ve su saldo en su chat privado.`,
      );
    }
    if (caller.channel === "group" && bare === "belo_get_transaction") {
      const txId = String(input.transactionId ?? "");
      if (!db.previews[txId]) {
        return deny(
          caller,
          "SHADOW",
          "GROUP_PERSONAL_READ_BLOCKED",
          "En el chat grupal solo se consultan transacciones originadas por la caja del hogar.",
        );
      }
    }

    // 3. Cotización: tiene que existir el gasto del hogar ya evaluado y asignado a ESTA cuenta
    if (isPreviewTool(bare)) {
      const amount = String(input.quoteAmount ?? input.amount ?? "");
      const currency = String(input.quoteCurrency ?? input.currency ?? "");
      const destination = String(input.address ?? input.pixKey ?? input.destination ?? "");
      if (!amount || !currency || !destination) {
        return deny(
          caller,
          "JUEZ",
          "NOT_A_HOUSEHOLD_EXPENSE",
          "Nido solo cotiza pagos del hogar con destino, monto y moneda explícitos (los cambios de moneda o movimientos de alcancías no son parte del acuerdo).",
        );
      }

      const expense = findQuotableExpense(db, accountId, destination, amount, currency);
      if (!expense) {
        return deny(
          caller,
          "JUEZ",
          "EXPENSE_NOT_ROUTED",
          `No hay un gasto del hogar aprobado para pagar ${amount} ${currency} a ${destination} desde la cuenta de ${db.mandate.members[accountId].displayName}. Primero pasalo por nido_route_expense y usá la cuenta que eligió (y, si hace falta, el OK de la pareja).`,
        );
      }

      const decision = evaluateExpenseMandate({
        mandate: db.mandate,
        // El propio gasto no cuenta dos veces contra el cupo
        expenses: db.expenses.filter((e) => e.id !== expense.id),
        payer: accountId,
        amount,
        currency,
        destination,
        partnerAlreadyApproved: Boolean(expense.partnerApprovedBy),
      });
      if (decision.verdict === "BLOQUEADO") {
        invalidateUnsentExpense(expense, decision.reason);
        return deny(caller, "JUEZ", decision.code, decision.reason);
      }
      if (decision.verdict === "ESPERANDO_PAREJA") {
        invalidateUnsentExpense(expense, decision.reason);
        appendAudit({
          actor: "JUEZ",
          severity: "warn",
          channel: caller.channel,
          caller: caller.memberId,
          action: "PARTNER_APPROVAL_REQUIRED",
          detail: decision.reason,
        });
        return { type: "denied", reason: `${decision.reason} Esperá su OK antes de cotizar.` };
      }

      call.expenseId = expense.id;
      return "not-applicable";
    }

    // 4. Confirmación: Shadow exige una cotización registrada, vigente y atada a un gasto aprobado
    if (isConfirmTool(bare)) {
      if (db.mandate.status !== "active") {
        return deny(caller, "JUEZ", "MANDATE_NOT_ACTIVE", "La caja del hogar no está activa: ninguna confirmación en belo puede ejecutarse.");
      }
      const txId = String(input.transactionId ?? "");
      const preview = db.previews[txId];
      if (!preview || preview.accountId !== accountId || !preview.expenseId) {
        return deny(
          caller,
          "SHADOW",
          "UNREGISTERED_PREVIEW_CONFIRM",
          `Shadow frenó la confirmación: la cotización "${txId}" no fue validada por Nido para la cuenta de ${db.mandate.members[accountId].displayName}.`,
        );
      }
      const expense = db.expenses.find((e) => e.id === preview.expenseId);
      if (!expense || expense.state !== "COTIZADO" || expense.beloTransactionId !== txId) {
        return deny(
          caller,
          "SHADOW",
          "EXPENSE_NOT_CONFIRMABLE",
          `Shadow frenó la confirmación: el gasto asociado está en estado ${expense?.state ?? "inexistente"}.`,
        );
      }
      if (preview.expiresAt && Date.parse(preview.expiresAt) < Date.now()) {
        return deny(caller, "SHADOW", "PREVIEW_EXPIRED", "La cotización venció. Pedí una nueva antes de confirmar.");
      }
      const current = evaluateExpenseMandate({
        mandate: db.mandate,
        expenses: db.expenses.filter(e => e.id !== expense.id),
        payer: accountId,
        amount: expense.amount,
        currency: expense.currency,
        destination: expense.destination,
        partnerAlreadyApproved: Boolean(expense.partnerApprovedBy),
      });
      if (current.verdict !== "PERMITIDO") {
        invalidateUnsentExpense(expense, current.reason);
        return deny(caller, "JUEZ", "AGREEMENT_CHANGED", current.reason);
      }
      const debitAudit = auditPreviewDebits(db.mandate, preview);
      if (!debitAudit.ok) return deny(caller, "SHADOW", debitAudit.code ?? "SHADOW_BLOCK", debitAudit.reason!);
      return "not-applicable";
    }

    return "not-applicable";
  };
}

function asObject(output: unknown): Record<string, unknown> | null {
  if (output && typeof output === "object" && !Array.isArray(output)) return output as Record<string, unknown>;
  if (typeof output === "string") {
    try {
      const parsed = JSON.parse(output);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** Algunas respuestas envuelven la transacción en `data` o `transaction`. */
function unwrapTx(o: Record<string, unknown>): Record<string, unknown> {
  for (const key of ["transaction", "data"]) {
    const inner = o[key];
    if (inner && typeof inner === "object" && !Array.isArray(inner) && typeof (inner as Record<string, unknown>).id === "string") {
      return inner as Record<string, unknown>;
    }
  }
  return o;
}

/**
 * Post-proceso de cada respuesta de belo:
 * - Filtra lo que ve el modelo (defensa en profundidad; la privacidad real la da la policy).
 * - Registra cotizaciones (atadas a su gasto) y observa estados de transacción para el ledger.
 */
export function filterBeloToolOutput(params: {
  accountId: MemberId;
  toolName: string;
  output: unknown;
  caller: CallerContext;
  callId?: string;
  expenseId?: string;
}): unknown {
  const { accountId, toolName, output, caller, callId } = params;
  const bare = bareToolName(toolName);
  const db = readDb();

  if (bare === "belo_get_balances") {
    return filterBalancesForChannel({ rawOutput: output, caller, targetAccount: accountId, mandate: db.mandate, expenses: db.expenses });
  }
  if (bare === "belo_list_transactions") {
    return filterTransactionsForChannel({ rawOutput: output, caller, targetAccount: accountId, expenses: db.expenses });
  }
  if (bare === "belo_list_vaults") {
    return filterVaultsForChannel({ rawOutput: output, caller, targetAccount: accountId });
  }

  const obj = asObject(output);

  if (isPreviewTool(bare)) {
    const expenseId = params.expenseId ?? (callId ? callMap.get(callId)?.expenseId : undefined);
    const o = obj ? unwrapTx(obj) : null;
    const txId = o && typeof o.id === "string" ? o.id : undefined;
    if (!o || !txId) {
      appendAudit({
        actor: "SHADOW",
        severity: "warn",
        channel: caller.channel,
        caller: caller.memberId,
        action: "PREVIEW_NOT_REGISTERED",
        detail: `No se pudo leer el id de la cotización de belo (${bare}); su confirmación va a quedar bloqueada.`,
      });
      return output;
    }
    const currency = String(o.currency ?? o.quoteCurrency ?? "USDC");
    const amount = String(o.amount ?? o.quoteAmount ?? o.brlAmount ?? "0");
    registerPreview({
      transactionId: txId,
      accountId,
      expenseId,
      kind: bare === "belo_preview_transfer" ? "transfer" : bare === "belo_preview_pix_payout" ? "pix_payout" : bare === "belo_preview_swap" ? "swap" : "other",
      amount,
      currency,
      usdEquivalent: toUsdDeterministic(amount, currency),
      destination: typeof o.address === "string" ? o.address : undefined,
      addressType: typeof o.addressType === "string" ? o.addressType : undefined,
      debits: Array.isArray(o.debits) ? (o.debits as Array<{ currency: string; amount: string }>) : [],
      expiresAt: typeof o.expiresAt === "string" ? o.expiresAt : null,
      createdAt: new Date().toISOString(),
    });
    return output;
  }

  if ((isConfirmTool(bare) || bare === "belo_get_transaction") && obj) {
    const o = unwrapTx(obj);
    if (typeof o.id === "string" && o.status !== undefined) {
      observeBeloStatus({ transactionId: o.id, rawStatus: o.status, source: bare, channel: caller.channel });
    }
  }

  return output;
}

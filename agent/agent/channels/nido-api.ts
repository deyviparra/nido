import fs from "node:fs";
import path from "node:path";
import { defineChannel, GET, POST } from "eve/channels";
import { readDb, resetDb, withHousehold } from "../adapters/store.js";
import {
  discardDraft,
  observeBeloStatus,
  proposeMandateChanges,
  recordPartnerDecision,
  setMandatePaused,
  signDraft,
} from "../adapters/household.js";
import { beloModeFor, isRealBelo } from "../adapters/belo-mode.js";
import { resetMockState, withMockState } from "../adapters/mock-belo.js";
import { hasRemoteStore, normalizeHouseholdId } from "../adapters/kv.js";
import { runDemoPayment, type DemoPaymentAction } from "../adapters/demo-payment.js";
import { describeDraft } from "../domain/mandate-draft.js";
import { computeSplitSnapshot } from "../domain/router.js";
import type { MandateChanges, MemberId } from "../domain/types.js";

function readBeloOAuthStatus() {
  const tokenFile = path.resolve(process.cwd(), ".eve", "belo-oauth.json");
  const base = { realMode: isRealBelo(), connected: false, scopesCount: 0, expiresInMinutes: null as number | null, hasRefreshToken: false };
  try {
    if (!fs.existsSync(tokenFile)) return base;
    const raw = JSON.parse(fs.readFileSync(tokenFile, "utf8")) as {
      access_token?: string;
      refresh_token?: string;
      scope?: string;
      expires_at?: number;
    };
    const scopes = (raw.scope ?? "").split(/\s+/).filter(Boolean);
    return {
      ...base,
      connected: Boolean(raw.access_token),
      scopesCount: scopes.length,
      expiresInMinutes: typeof raw.expires_at === "number" ? Math.round((raw.expires_at - Date.now()) / 60_000) : null,
      hasRefreshToken: Boolean(raw.refresh_token),
    };
  } catch {
    return base;
  }
}

function buildDashboardPayload() {
  const db = readDb();
  const m = db.mandate;
  const split = computeSplitSnapshot(m, db.expenses);
  const budget = (id: MemberId, spent: number) => ({
    monthlyBudgetUsd: m.members[id].monthlyBudgetUsd,
    spentUsd: spent,
    remainingUsd: Math.max(0, Math.round((m.members[id].monthlyBudgetUsd - spent) * 100) / 100),
  });
  return {
    oauthStatus: readBeloOAuthStatus(),
    beloMode: { deyvi: beloModeFor("deyvi"), daniela: beloModeFor("daniela") },
    demoMode: isDemoMode(),
    mandate: m,
    draft: db.draft
      ? {
          id: db.draft.id,
          proposedBy: db.draft.proposedBy,
          createdAt: db.draft.createdAt,
          signatures: db.draft.signatures,
          changes: db.draft.changes,
          summary: describeDraft(m, db.draft),
        }
      : null,
    split,
    budgets: { deyvi: budget("deyvi", split.deyviSpentUsd), daniela: budget("daniela", split.danielaSpentUsd) },
    pendingApprovals: db.expenses.filter(
      (e) => e.state === "ESPERANDO_PAREJA" || e.state === "ESPERANDO_BELO" || e.state === "PENDIENTE" || e.state === "DESCONOCIDO",
    ),
    expenses: db.expenses.slice(0, 30),
    auditLog: db.auditLog.filter(entry => entry.channel === "group").slice(0, 20),
  };
}

function isDemoMode(): boolean {
  return process.env.NIDO_DEMO_MODE !== "false" && !isRealBelo();
}

/** Identidad del "teléfono" que hace el pedido (misma convención que el canal de chat). */
function memberFromRequest(request: Request): MemberId | null {
  const user = request.headers.get("x-nido-user")?.trim().toLowerCase();
  return user === "deyvi" || user === "daniela" ? user : null;
}

function unauthorized() {
  return Response.json({ ok: false, error: "Falta la identidad del integrante (X-Nido-User)." }, { status: 401 });
}

async function readJson<T>(request: Request): Promise<Partial<T>> {
  try {
    return ((await request.json()) ?? {}) as Partial<T>;
  } catch {
    return {};
  }
}

function withState(extra: Record<string, unknown> = {}, status = 200) {
  return Response.json({ ...extra, state: buildDashboardPayload() }, { status });
}

/** Cada petición trabaja sobre el hogar del visitante (header X-Nido-Household). */
async function runInHousehold(request: Request, handler: () => Promise<Response>) {
  const household = normalizeHouseholdId(request.headers.get("x-nido-household"));
  if (hasRemoteStore && !household) return Response.json({ ok: false, reason: "Falta el identificador del hogar." }, { status: 400 });
  return withHousehold(household, handler, request.method === "GET");
}

function scoped(handler: (request: Request) => Promise<Response>) {
  return (request: Request) => runInHousehold(request, () => handler(request));
}

function fromMember(handler: (request: Request, member: MemberId) => Promise<Response>) {
  return async (request: Request) => {
    const member = memberFromRequest(request);
    return member ? runInHousehold(request, () => handler(request, member)) : unauthorized();
  };
}

export default defineChannel({
  routes: [
    GET("/eve/v1/nido/state", scoped(async () => Response.json(buildDashboardPayload()))),

    POST("/eve/v1/nido/demo/payment", fromMember(async (request, member) => {
      if (!isDemoMode()) {
        return withState({ ok: false, reason: "El pago guiado requiere dos cuentas de demostración." }, 403);
      }
      const body = await readJson<{ action: string; scenario: string; expenseId: string }>(request);
      let action: DemoPaymentAction;
      if (body.action === "start" && (body.scenario === "groceries" || body.scenario === "furniture")) {
        action = { action: "start", scenario: body.scenario };
      } else if ((body.action === "quote" || body.action === "confirm") && typeof body.expenseId === "string") {
        action = { action: body.action, expenseId: body.expenseId };
      } else {
        return withState({ ok: false, reason: "Elegí un pago o una cotización del recorrido." }, 400);
      }
      const result = await runDemoPayment(member, request.headers.get("x-nido-household"), action);
      return withState(result, result.ok ? 200 : 409);
    })),

    POST("/eve/v1/nido/mandate/toggle", fromMember(async (request, member) => {
      const body = await readJson<{ paused: boolean }>(request);
      const paused = typeof body.paused === "boolean" ? body.paused : readDb().mandate.status !== "paused";
      const result = setMandatePaused({ by: member, paused, channel: "group" });
      return withState(result, result.ok ? 200 : 409);
    })),

    POST("/eve/v1/nido/mandate/propose", fromMember(async (request, member) => {
      const body = await readJson<{ changes: MandateChanges; merge: boolean }>(request);
      const result = proposeMandateChanges({
        proposer: member,
        channel: "group",
        changes: body.changes ?? {},
        merge: Boolean(body.merge),
      });
      return withState(result, result.ok ? 200 : 422);
    })),

    POST("/eve/v1/nido/mandate/sign", fromMember(async (request, member) => {
      const body = await readJson<{ draftId: string }>(request);
      const result = signDraft({ signer: member, draftId: body.draftId });
      return withState(result, result.ok ? 200 : 409);
    })),

    POST("/eve/v1/nido/mandate/discard", fromMember(async (request, member) => {
      const body = await readJson<{ draftId: string }>(request);
      if (body.draftId && body.draftId !== readDb().draft?.id) {
        return withState({ ok: false, reason: "La propuesta cambió. Revisala antes de descartarla." }, 409);
      }
      return withState({ ok: discardDraft(member) });
    })),

    POST("/eve/v1/nido/expenses/decision", fromMember(async (request, member) => {
      const body = await readJson<{ expenseId: string; decision: "approve" | "reject" }>(request);
      if (!body.expenseId || (body.decision !== "approve" && body.decision !== "reject")) {
        return withState({ ok: false, reason: "Faltan expenseId o decision." }, 400);
      }
      const result = recordPartnerDecision({
        expenseId: body.expenseId,
        approver: member,
        decision: body.decision,
        channel: "group",
      });
      return withState(result, result.ok ? 200 : 403);
    })),

    /**
     * Sincroniza el estado de una transacción SIMULADA consultándolo al simulador desde el servidor.
     * El navegador solo avisa "algo cambió"; el estado lo lee Nido, nunca lo declara el cliente.
     * Las transacciones de la cuenta real se asientan cuando el agente consulta belo_get_transaction.
     */
    POST("/eve/v1/nido/belo/sync", scoped(async (request) => {
      const body = await readJson<{ transactionId: string }>(request);
      const txId = String(body.transactionId ?? "");
      const preview = readDb().previews[txId];
      if (!preview) return withState({ ok: false, reason: "Transacción desconocida para Nido." }, 404);
      if (beloModeFor(preview.accountId) === "real") {
        return withState({ ok: false, reason: "Las transacciones reales se verifican con belo_get_transaction." }, 409);
      }
      try {
        const tx = await withMockState(request.headers.get("x-nido-household"), (state) => state.txs[txId]);
        if (!tx) return withState({ ok: false, reason: "El simulador no conoce esa transacción." }, 404);
        if (tx.id !== txId || tx.accountId !== preview.accountId) {
          return withState({ ok: false, reason: "La transacción no coincide con la cotización registrada." }, 409);
        }
        const observed = observeBeloStatus({ transactionId: txId, rawStatus: tx.status, source: "app belo (simulada)" });
        return withState({ ok: true, ...observed });
      } catch (err) {
        return withState({ ok: false, reason: `No se pudo consultar el simulador: ${(err as Error).message}` }, 502);
      }
    })),

    POST("/eve/v1/nido/reset", scoped(async (request) => {
      if (!isDemoMode()) return Response.json({ ok: false, reason: "El reinicio requiere dos cuentas de demostración." }, { status: 403 });
      const body = await readJson<{ phase: string; full: boolean }>(request);
      const phase = body.phase === "start" || body.phase === "mid" || body.phase === "end" ? body.phase : "end";
      resetDb(phase, { full: Boolean(body.full) });
      await withMockState(request.headers.get("x-nido-household"), resetMockState);
      return Response.json(buildDashboardPayload());
    })),
  ],
});

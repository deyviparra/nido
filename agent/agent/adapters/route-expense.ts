import crypto from "node:crypto";
import { appendAudit, mutateDb, readDb } from "./store.js";
import { evaluateExpenseMandate, memberAtBelotag, toUsdDeterministic } from "../domain/mandate.js";
import { chooseNextPayer } from "../domain/router.js";
import { auditDuplicateExpense } from "../domain/shadow.js";
import { buildIdempotencyKey, transitionExpense } from "../domain/state-machine.js";
import type { ChannelScope, DemoScenario, ExpenseRecord, MemberId } from "../domain/types.js";

interface ExpenseRequest {
  concept: string;
  category: string;
  destination: string;
  addressType: string;
  amount: string;
  currency: string;
  explicitPayer?: MemberId;
}

/** Registra un gasto a partir de las mismas reglas en el chat y en los ejemplos guiados. */
export function routeExpense(
  input: ExpenseRequest,
  caller: { memberId: MemberId; channel: ChannelScope },
  demoScenario?: DemoScenario,
) {
  const db = readDb();

  // 1. Shadow: detección de duplicados por idempotencia
  const dup = auditDuplicateExpense(db.expenses, input);
  if (!dup.ok) {
    appendAudit({
      actor: "SHADOW",
      severity: "block",
      channel: caller.channel,
      caller: caller.memberId,
      action: dup.code ?? "DUPLICATE_EXPENSE",
      detail: dup.reason!,
    });
    return { ok: false, verdict: "BLOQUEADO", code: dup.code, existingExpenseId: dup.existingExpenseId, reason: dup.reason };
  }

  // 2. Router: elegir quién paga para acercar el reparto acordado
  const usdRaw = toUsdDeterministic(input.amount, input.currency);
  const usdEquivalent = Number.isFinite(usdRaw) ? usdRaw : 0;
  const settlementTo = input.addressType.toUpperCase() === "BELOTAG" ? memberAtBelotag(db.mandate, input.destination) : undefined;
  const route = chooseNextPayer(db.mandate, db.expenses, usdEquivalent, input.explicitPayer, settlementTo);
  const payer: MemberId = route.recommendedPayer;

  // 3. Juez: evaluar reglas del mandato
  const judge = evaluateExpenseMandate({
    mandate: db.mandate,
    expenses: db.expenses,
    payer,
    amount: input.amount,
    currency: input.currency,
    destination: input.destination,
  });

  const recipient = db.mandate.whitelist.find(
    (w) => w.address.toLowerCase() === input.destination.trim().toLowerCase(),
  );
  const now = new Date().toISOString();
  const requestedBy: MemberId = caller.memberId;

  let expense: ExpenseRecord = {
    id: "exp_" + crypto.randomBytes(4).toString("hex"),
    idempotencyKey: buildIdempotencyKey(input),
    createdAt: now,
    updatedAt: now,
    concept: input.concept,
    category: input.category,
    recipientLabel: recipient?.label ?? input.destination,
    destination: input.destination,
    addressType: input.addressType,
    amount: input.amount,
    currency: input.currency,
    usdEquivalent,
    payer,
    requestedBy,
    settlementTo: settlementTo ?? null,
    routingExplanation: route.explanation,
    ...(demoScenario ? { demoScenario } : {}),
    state: "PROPUESTO",
    reason: judge.reason,
  };

  if (judge.verdict === "BLOQUEADO") {
    expense = transitionExpense(expense, "BLOQUEADO", judge.reason);
    mutateDb((d) => {
      d.expenses.unshift(structuredClone(expense));
    });
    appendAudit({
      actor: "JUEZ",
      severity: "block",
      channel: caller.channel,
      caller: caller.memberId,
      action: judge.code,
      detail: judge.reason,
    });
    return { ok: false, verdict: "BLOQUEADO", expense, route, reason: judge.reason };
  }

  if (judge.verdict === "ESPERANDO_PAREJA") {
    expense = transitionExpense(expense, "ESPERANDO_PAREJA", judge.reason);
    mutateDb((d) => {
      d.expenses.unshift(structuredClone(expense));
    });
    appendAudit({
      actor: "JUEZ",
      severity: "warn",
      channel: caller.channel,
      caller: caller.memberId,
      action: "ESPERANDO_PAREJA",
      detail: judge.reason,
    });
    return {
      ok: true,
      verdict: "ESPERANDO_PAREJA",
      requiredApprover: judge.requiredApprover,
      expense,
      route,
      nextStep: `Avisá que ${db.mandate.members[judge.requiredApprover].displayName} tiene que dar su OK (le llega a su teléfono en Nido). Hasta entonces belo no deja cotizar. Cuando apruebe, cotizá en "${payer === "deyvi" ? "belo-real" : "belo-partner"}".`,
    };
  }

  expense = transitionExpense(expense, "COTIZADO", judge.reason);
  mutateDb((d) => {
    d.expenses.unshift(structuredClone(expense));
  });
  appendAudit({
    actor: "JUEZ",
    severity: "info",
    channel: caller.channel,
    caller: caller.memberId,
    action: "EXPENSE_ROUTED",
    detail: `${expense.id}: ${expense.amount} ${expense.currency} a ${expense.destination} vía cuenta de ${payer}.`,
  });

  return {
    ok: true,
    verdict: "PERMITIDO",
    expense,
    route,
    beloConnection: payer === "deyvi" ? "belo-real" : "belo-partner",
    nextStep: `Cotizá con belo_preview_transfer en la conexión "${payer === "deyvi" ? "belo-real" : "belo-partner"}" con exactamente address=${input.destination}, quoteAmount=${input.amount}, currency=${input.currency}, y mostrá el resumen antes de confirmar.`,
  };
}

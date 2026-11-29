import type { ExpenseRecord, Mandate, PreviewRecord } from "./types.js";
import { buildIdempotencyKey } from "./state-machine.js";

export interface ShadowFinding {
  ok: boolean;
  code?: string;
  reason?: string;
}

/**
 * SHADOW (Auditor silencioso):
 * Verifica contradicciones operativas que el LLM podría pasar por alto:
 * 1) Pagos duplicados (misma llave de idempotencia o transacción en curso)
 * 2) Débitos multi-moneda de Belo (`preview.debits`) tocando ahorros personales no autorizados
 */
export function auditDuplicateExpense(
  expenses: ExpenseRecord[],
  candidate: { destination: string; amount: string; currency: string; concept?: string },
): ShadowFinding & { existingExpenseId?: string } {
  const key = buildIdempotencyKey(candidate);
  const existing = expenses.find(
    (e) =>
      e.idempotencyKey === key &&
      (e.state === "CONFIRMADO" ||
        e.state === "COTIZADO" ||
        e.state === "ESPERANDO_BELO" ||
        e.state === "PENDIENTE" ||
        e.state === "DESCONOCIDO" ||
        e.state === "ESPERANDO_PAREJA"),
  );

  if (existing) {
    const inFlight = existing.state !== "CONFIRMADO";
    return {
      ok: false,
      code: "DUPLICATE_EXPENSE",
      existingExpenseId: existing.id,
      reason: inFlight
        ? `Ya hay un pago igual en curso hoy: ${existing.id} (${existing.concept}, ${existing.amount} ${existing.currency}, estado ${existing.state}). Seguí con ese en vez de crear otro.`
        : `Shadow frenó un posible pago duplicado: hoy ya se pagó ${existing.amount} ${existing.currency} a ${existing.destination} (${existing.id}).`,
    };
  }
  return { ok: true };
}

export function auditPreviewDebits(mandate: Mandate, preview: PreviewRecord): ShadowFinding {
  const memberCfg = mandate.members[preview.accountId];
  const allowed = new Set(memberCfg.allowedDebitCurrencies.map((c) => c.toUpperCase()));

  if (!preview.debits || preview.debits.length === 0) {
    // Si Belo no devolvió debits explícitos, validamos al menos la moneda de la operación
    if (!allowed.has(preview.currency.toUpperCase())) {
      return {
        ok: false,
        code: "UNAUTHORIZED_DEBIT_CURRENCY",
        reason: `Shadow bloqueó la confirmación: la moneda ${preview.currency} no está autorizada para débitos del hogar en la cuenta de ${memberCfg.displayName} (autorizadas: ${memberCfg.allowedDebitCurrencies.join(", ")}).`,
      };
    }
    return { ok: true };
  }

  const unauthorized = preview.debits.filter((d) => !allowed.has(d.currency.toUpperCase()));
  if (unauthorized.length > 0) {
    const list = unauthorized.map((d) => `${d.amount} ${d.currency}`).join(", ");
    return {
      ok: false,
      code: "UNAUTHORIZED_SPLIT_DEBIT",
      reason: `Shadow bloqueó la confirmación: Belo intentaría debitar monedas personales no autorizadas (${list}) de la cuenta de ${memberCfg.displayName}.`,
    };
  }

  return { ok: true };
}

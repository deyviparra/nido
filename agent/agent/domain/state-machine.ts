import crypto from "node:crypto";
import type { ExpenseRecord, ExpenseState } from "./types.js";

const ALLOWED_TRANSITIONS: Record<ExpenseState, ExpenseState[]> = {
  PROPUESTO: ["ESPERANDO_PAREJA", "COTIZADO", "BLOQUEADO", "RECHAZADO"],
  ESPERANDO_PAREJA: ["COTIZADO", "RECHAZADO", "BLOQUEADO"],
  // Desde COTIZADO belo puede responder cualquier estado al confirmar (link de aprobación, en curso,
  // ejecutado directo, rechazado o sin respuesta clara).
  COTIZADO: ["ESPERANDO_BELO", "PENDIENTE", "CONFIRMADO", "RECHAZADO", "DESCONOCIDO", "BLOQUEADO"],
  ESPERANDO_BELO: ["PENDIENTE", "CONFIRMADO", "RECHAZADO", "DESCONOCIDO"],
  PENDIENTE: ["CONFIRMADO", "RECHAZADO", "DESCONOCIDO"],
  DESCONOCIDO: ["PENDIENTE", "CONFIRMADO", "RECHAZADO"],
  CONFIRMADO: [],
  RECHAZADO: [],
  BLOQUEADO: [],
};

export function canTransition(from: ExpenseState, to: ExpenseState): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function transitionExpense(
  expense: ExpenseRecord,
  next: ExpenseState,
  reason?: string,
): ExpenseRecord {
  if (!canTransition(expense.state, next)) {
    throw new Error(
      `Transición de estado inválida para gasto ${expense.id}: ${expense.state} → ${next}.`,
    );
  }
  return {
    ...expense,
    state: next,
    reason: reason ?? expense.reason,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Llave determinística de idempotencia por destino + monto + moneda + día (UTC).
 * El concepto NO entra en la llave: reescribir la descripción no debe esquivar el control de duplicados.
 */
export function buildIdempotencyKey(params: {
  destination: string;
  amount: string;
  currency: string;
  concept?: string;
  dayIso?: string;
}): string {
  const day = (params.dayIso ?? new Date().toISOString()).slice(0, 10);
  const raw = [
    params.destination.trim().replace(/^[$@]/, "").toLowerCase(),
    Number.parseFloat(params.amount).toFixed(2),
    params.currency.trim().toUpperCase(),
    day,
  ].join("|");
  return "idem_" + crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16);
}

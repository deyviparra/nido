/**
 * Operaciones del hogar con efectos (acuerdo, firmas, aprobaciones, asentamiento).
 * Las usan tanto las tools del agente como los endpoints HTTP, así la regla vive en un solo lugar.
 */
import { applyDraft, createDraft, describeDraft, mergeChanges, validateChanges } from "../domain/mandate-draft.js";
import { regenerateSeedExpenses } from "../domain/seed.js";
import { evaluateExpenseMandate, otherMember } from "../domain/mandate.js";
import { canTransition, transitionExpense } from "../domain/state-machine.js";
import type { ChannelScope, ExpenseState, MandateChanges, MemberId, PreviewRecord } from "../domain/types.js";
import { appendAudit, mutateDb, readDb } from "./store.js";

// ───────────────────────── Acuerdo: borrador + firma doble ─────────────────────────

export function proposeMandateChanges(params: {
  proposer: MemberId;
  changes: MandateChanges;
  channel: ChannelScope;
  merge?: boolean;
}): { ok: true; draftId: string; summary: string[] } | { ok: false; errors: string[] } {
  const db = readDb();
  // Los campos no mencionados no deben pisar lo que ya tenía la propuesta pendiente
  const incoming = Object.fromEntries(
    Object.entries(params.changes).filter(([, v]) => v !== undefined),
  ) as MandateChanges;
  const merged = params.merge && db.draft ? mergeChanges(db.draft.changes, incoming) : incoming;
  const validation = validateChanges(db.mandate, merged);
  if (!validation.ok) return validation;

  const draft = createDraft(params.proposer, validation.changes);
  mutateDb((d) => {
    d.draft = draft;
  });
  const summary = describeDraft(db.mandate, draft);
  appendAudit({
    actor: "HUMANO",
    severity: "info",
    channel: params.channel,
    caller: params.proposer,
    action: "MANDATE_DRAFT_PROPOSED",
    detail: `Propuesta de acuerdo (falta la firma de los dos): ${summary.join(" · ")}.`,
  });
  return { ok: true, draftId: draft.id, summary };
}

export function signDraft(params: {
  signer: MemberId;
  draftId?: string;
}): { ok: true; applied: boolean; missing: MemberId[] } | { ok: false; reason: string } {
  const db = readDb();
  const draft = db.draft;
  if (!draft) return { ok: false, reason: "No hay ninguna propuesta de acuerdo para firmar." };
  if (params.draftId && params.draftId !== draft.id) {
    return { ok: false, reason: "La propuesta cambió mientras firmabas. Revisala de nuevo antes de firmar." };
  }
  if (draft.signatures[params.signer]) {
    return { ok: true, applied: false, missing: (["deyvi", "daniela"] as MemberId[]).filter((m) => !draft.signatures[m]) };
  }

  const now = new Date().toISOString();
  let applied = false;
  const missing = mutateDb((d) => {
    const current = { ...d.draft!, signatures: { ...d.draft!.signatures, [params.signer]: now } };
    d.draft = current;
    const pending = (["deyvi", "daniela"] as MemberId[]).filter((m) => !current.signatures[m]);
    if (pending.length === 0) {
      const prevShare = d.mandate.members.deyvi.sharePercent;
      d.mandate = applyDraft(d.mandate, current);
      d.draft = null;
      applied = true;
      // Demo: si cambió el reparto, los gastos de ejemplo se rehacen para reflejarlo
      if (process.env.NIDO_DEMO_MODE !== "false" && d.mandate.members.deyvi.sharePercent !== prevShare) {
        regenerateSeedExpenses(d);
      }
      for (const [index, expense] of d.expenses.entries()) {
        if (expense.state !== "COTIZADO" && expense.state !== "ESPERANDO_PAREJA") continue;
        const decision = evaluateExpenseMandate({
          mandate: d.mandate, expenses: d.expenses, payer: expense.payer, amount: expense.amount,
          currency: expense.currency, destination: expense.destination, partnerAlreadyApproved: Boolean(expense.partnerApprovedBy),
        });
        if (decision.verdict === "BLOQUEADO" || (decision.verdict === "ESPERANDO_PAREJA" && expense.state === "COTIZADO")) {
          d.expenses[index] = transitionExpense(expense, "BLOQUEADO", `El acuerdo v${d.mandate.version} cambió las condiciones del pago. ${decision.reason}`);
        }
      }
    }
    return pending;
  });

  appendAudit({
    actor: "HUMANO",
    severity: "info",
    channel: "group",
    caller: params.signer,
    action: applied ? "MANDATE_SIGNED_BY_BOTH" : "MANDATE_SIGNED_BY_ONE",
    detail: applied
      ? `Acuerdo v${readDb().mandate.version} vigente: firmado por $${readDb().mandate.members.deyvi.belotag} y $${readDb().mandate.members.daniela.belotag}.`
      : `${readDb().mandate.members[params.signer].displayName} firmó la propuesta. Falta la firma de ${missing.map((m) => readDb().mandate.members[m].displayName).join(", ")}.`,
  });
  return { ok: true, applied, missing };
}

export function discardDraft(by: MemberId): boolean {
  const had = Boolean(readDb().draft);
  if (!had) return false;
  mutateDb((d) => {
    d.draft = null;
  });
  appendAudit({
    actor: "HUMANO",
    severity: "info",
    channel: "group",
    caller: by,
    action: "MANDATE_DRAFT_DISCARDED",
    detail: `${readDb().mandate.members[by].displayName} descartó la propuesta de acuerdo.`,
  });
  return true;
}

/** Pausa (unilateral e inmediata) o reactivación de la caja del hogar. */
export function setMandatePaused(params: { by: MemberId; paused: boolean; channel: ChannelScope }):
  | { ok: true; status: string }
  | { ok: false; reason: string } {
  const db = readDb();
  if (db.mandate.status === "draft") {
    return { ok: false, reason: "El acuerdo todavía no está firmado, no hay nada que pausar." };
  }
  if (params.paused === (db.mandate.status === "paused")) return { ok: true, status: db.mandate.status };
  const now = new Date().toISOString();
  mutateDb((d) => {
    d.mandate = { ...d.mandate, status: params.paused ? "paused" : "active", updatedAt: now };
    if (params.paused) {
      // La pausa invalida todo lo que todavía no salió hacia belo (aprobaciones y cotizaciones).
      for (let i = 0; i < d.expenses.length; i++) {
        const e = d.expenses[i];
        if ((e.state === "ESPERANDO_PAREJA" || e.state === "COTIZADO") && canTransition(e.state, "BLOQUEADO")) {
          d.expenses[i] = transitionExpense(e, "BLOQUEADO", "Invalidado por pausa de emergencia.");
        }
      }
    }
  });
  appendAudit({
    actor: "HUMANO",
    severity: params.paused ? "warn" : "info",
    channel: params.channel,
    caller: params.by,
    action: params.paused ? "MANDATE_PAUSED" : "MANDATE_RESUMED",
    detail: `Caja del hogar ${params.paused ? "pausada" : "reactivada"} por ${db.mandate.members[params.by].displayName}.`,
  });
  return { ok: true, status: params.paused ? "paused" : "active" };
}

// ───────────────────────── Aprobación de la pareja ─────────────────────────

export function recordPartnerDecision(params: {
  expenseId: string;
  approver: MemberId;
  decision: "approve" | "reject";
  channel: ChannelScope;
}): { ok: true; state: ExpenseState; payer: MemberId } | { ok: false; reason: string } {
  const db = readDb();
  const idx = db.expenses.findIndex((e) => e.id === params.expenseId);
  if (idx < 0) return { ok: false, reason: `Gasto "${params.expenseId}" no encontrado.` };
  const expense = db.expenses[idx];
  if (expense.state !== "ESPERANDO_PAREJA") {
    return { ok: false, reason: `El gasto ${expense.id} está en estado ${expense.state}, no esperando aprobación.` };
  }
  const expected = otherMember(expense.payer);
  if (params.approver !== expected) {
    const reason = `Solo ${db.mandate.members[expected].displayName} puede aprobar este gasto.`;
    appendAudit({
      actor: "JUEZ",
      severity: "block",
      channel: params.channel,
      caller: params.approver,
      action: "UNAUTHORIZED_PARTNER_APPROVAL",
      detail: reason,
    });
    return { ok: false, reason };
  }

  const updated = mutateDb((d) => {
    const current = d.expenses[idx];
    if (params.decision === "reject") {
      d.expenses[idx] = transitionExpense(current, "RECHAZADO", `Rechazado por ${d.mandate.members[expected].displayName}.`);
    } else {
      const next = transitionExpense(current, "COTIZADO", `Aprobado por ${d.mandate.members[expected].displayName}.`);
      next.partnerApprovedBy = expected;
      next.partnerApprovedAt = new Date().toISOString();
      d.expenses[idx] = next;
    }
    return d.expenses[idx];
  });

  appendAudit({
    actor: "HUMANO",
    severity: "info",
    channel: params.channel,
    caller: expected,
    action: params.decision === "approve" ? "PARTNER_APPROVED" : "PARTNER_REJECTED",
    detail: `${db.mandate.members[expected].displayName} ${params.decision === "approve" ? "aprobó" : "rechazó"} ${updated.concept} (${updated.amount} ${updated.currency}).`,
  });
  return { ok: true, state: updated.state, payer: updated.payer };
}

// ───────────────────────── Observación de belo (fuente de verdad del ledger) ─────────────────────────

/** Traduce el estado que devuelve belo al estado de Nido. undefined = desconocido para Nido (no se toca). */
export function mapBeloStatus(raw: unknown): ExpenseState | undefined {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return undefined;
  if (["success", "succeeded", "completed", "complete", "approved", "done", "settled"].includes(s)) return "CONFIRMADO";
  if (["failed", "rejected", "expired", "cancelled", "canceled", "declined", "error"].includes(s)) return "RECHAZADO";
  if (["awaiting_approval", "awaiting", "pending_approval", "requires_approval"].includes(s)) return "ESPERANDO_BELO";
  if (["pending", "processing", "in_progress", "queued"].includes(s)) return "PENDIENTE";
  return undefined;
}

export function registerPreview(record: PreviewRecord): void {
  // Reemplazos inmutables: Eve congela objetos que salen en respuestas de tools, así que
  // nunca mutamos en el lugar algo que pudo haberse devuelto antes.
  mutateDb((d) => {
    d.previews[record.transactionId] = { ...record };
    if (record.expenseId) {
      const idx = d.expenses.findIndex((x) => x.id === record.expenseId);
      if (idx >= 0) d.expenses[idx] = { ...d.expenses[idx], beloTransactionId: record.transactionId };
    }
  });
}

/**
 * Aplica al ledger un estado de transacción OBSERVADO por el servidor en una respuesta de belo
 * (confirm, get_transaction o el simulador). El modelo nunca decide si un pago se ejecutó.
 */
export function observeBeloStatus(params: {
  transactionId: string;
  rawStatus: unknown;
  source: string;
  channel?: ChannelScope;
}): { applied: boolean; expenseId?: string; state?: ExpenseState } {
  const db = readDb();
  const preview = db.previews[params.transactionId];
  const target = mapBeloStatus(params.rawStatus);
  if (!preview) return { applied: false };

  mutateDb((d) => {
    d.previews[params.transactionId] = {
      ...d.previews[params.transactionId],
      observedStatus: String(params.rawStatus ?? ""),
      observedAt: new Date().toISOString(),
    };
  });
  if (!target || !preview.expenseId) return { applied: false, expenseId: preview.expenseId };

  const idx = db.expenses.findIndex((e) => e.id === preview.expenseId);
  if (idx < 0) return { applied: false };
  const current = db.expenses[idx];
  if (current.beloTransactionId !== params.transactionId) {
    return { applied: false, expenseId: current.id, state: current.state };
  }
  if (current.state === target) return { applied: false, expenseId: current.id, state: target };
  if (!canTransition(current.state, target)) return { applied: false, expenseId: current.id, state: current.state };

  const next = mutateDb((d) => {
    const updated = transitionExpense(d.expenses[idx], target, `belo informó "${params.rawStatus}" (${params.source}).`);
    updated.beloTransactionId = params.transactionId;
    d.expenses[idx] = updated;
    return updated;
  });
  appendAudit({
    actor: "EXPLORER",
    severity: target === "RECHAZADO" ? "warn" : "info",
    channel: params.channel ?? "group",
    caller: "belo",
    action: `EXPENSE_${target}`,
    detail: `${next.concept} (${next.amount} ${next.currency}) → ${target} según belo (${params.source}).`,
  });
  return { applied: true, expenseId: next.id, state: target };
}

/** Marca un gasto como DESCONOCIDO cuando belo no respondió con claridad (timeout / error ambiguo). */
export function markExpenseUnknown(expenseId: string, detail: string, channel: ChannelScope): { ok: boolean; reason?: string } {
  const db = readDb();
  const idx = db.expenses.findIndex((e) => e.id === expenseId);
  if (idx < 0) return { ok: false, reason: `Gasto "${expenseId}" no encontrado.` };
  const current = db.expenses[idx];
  if (current.state === "DESCONOCIDO") return { ok: true };
  if (!canTransition(current.state, "DESCONOCIDO")) {
    return { ok: false, reason: `El gasto está en ${current.state}; no se puede marcar como desconocido.` };
  }
  mutateDb((d) => {
    d.expenses[idx] = transitionExpense(d.expenses[idx], "DESCONOCIDO", detail);
  });
  appendAudit({
    actor: "JUEZ",
    severity: "warn",
    channel,
    caller: "nido",
    action: "EXPENSE_DESCONOCIDO",
    detail: `${current.concept}: estado incierto en belo (${detail}). No se reintenta a ciegas.`,
  });
  return { ok: true };
}

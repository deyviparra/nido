import crypto from "node:crypto";
import { memberBudgetUsd, normalizeAddress } from "./mandate.js";
import type { Mandate, MandateChanges, MandateDraft, MemberId, RecipientInput, WhitelistRecipient } from "./types.js";

export const SHARE_MIN = 10;
export const SHARE_MAX = 90;

export type DraftValidation = { ok: true; changes: MandateChanges } | { ok: false; errors: string[] };

function cleanRecipient(r: RecipientInput): WhitelistRecipient | null {
  const address = r.address.trim().replace(/^[$@]/, "");
  if (address.length < 2) return null;
  const max = typeof r.maxPerOpUsd === "number" && r.maxPerOpUsd > 0 ? Math.round(r.maxPerOpUsd) : undefined;
  return {
    id: "wl_" + address.toLowerCase().replace(/[^a-z0-9]/g, "_"),
    label: r.label.trim() || address,
    category: (r.category ?? "hogar").trim() || "hogar",
    addressType: (r.addressType ?? "BELOTAG").trim().toUpperCase() || "BELOTAG",
    address,
    ...(max ? { maxPerOpUsd: max } : {}),
  };
}

/** Valida y normaliza los cambios propuestos (sin tocar el acuerdo vigente). */
export function validateChanges(mandate: Mandate, changes: MandateChanges): DraftValidation {
  const errors: string[] = [];
  const out: MandateChanges = {};

  if (changes.deyviSharePercent !== undefined) {
    const s = Math.round(changes.deyviSharePercent);
    if (!Number.isFinite(s) || s < SHARE_MIN || s > SHARE_MAX) {
      errors.push(`El reparto tiene que estar entre ${SHARE_MIN}% y ${SHARE_MAX}% para cada integrante.`);
    } else out.deyviSharePercent = s;
  }
  if (changes.householdBudgetUsd !== undefined) {
    const b = Math.round(changes.householdBudgetUsd);
    if (!Number.isFinite(b) || b <= 0) errors.push("El presupuesto mensual del hogar tiene que ser mayor a 0.");
    else out.householdBudgetUsd = b;
  }
  if (changes.partnerApprovalThresholdUsd !== undefined) {
    const t = Math.round(changes.partnerApprovalThresholdUsd);
    if (!Number.isFinite(t) || t <= 0) errors.push("El monto para pedir OK de la pareja tiene que ser mayor a 0.");
    else out.partnerApprovalThresholdUsd = t;
  }
  if (changes.hardMaxPerOpUsd !== undefined) {
    const h = Math.round(changes.hardMaxPerOpUsd);
    if (!Number.isFinite(h) || h <= 0) errors.push("El límite por pago tiene que ser mayor a 0.");
    else out.hardMaxPerOpUsd = h;
  }
  const threshold = out.partnerApprovalThresholdUsd ?? mandate.partnerApprovalThresholdUsd;
  const hardMax = out.hardMaxPerOpUsd ?? mandate.hardMaxPerOpUsd;
  if (threshold > hardMax) {
    errors.push("El monto para pedir OK de la pareja no puede ser mayor que el límite por pago.");
  }
  if (changes.deyviBelotag !== undefined) {
    const tag = changes.deyviBelotag.trim().replace(/^[$@]/, "");
    if (!/^[a-z0-9._-]{3,30}$/i.test(tag)) errors.push("El $belotag no es válido.");
    else if (tag.toLowerCase() !== mandate.members.deyvi.belotag.toLowerCase()) out.deyviBelotag = tag;
  }

  if (changes.addRecipients?.length) {
    const existing = new Set(mandate.whitelist.map((w) => normalizeAddress(w.address)));
    const seen = new Set<string>();
    const add: RecipientInput[] = [];
    for (const r of changes.addRecipients) {
      const clean = cleanRecipient(r);
      if (!clean) {
        errors.push(`Destino inválido: "${r.address}".`);
        continue;
      }
      const key = normalizeAddress(clean.address);
      if (existing.has(key) || seen.has(key)) continue; // ya autorizado o repetido: se ignora
      seen.add(key);
      add.push(clean);
    }
    if (add.length) out.addRecipients = add;
  }
  if (changes.removeRecipientIds?.length) {
    const ids = new Set(mandate.whitelist.map((w) => w.id));
    const remove = changes.removeRecipientIds.filter((id) => ids.has(id));
    if (remove.length) out.removeRecipientIds = remove;
  }

  return errors.length ? { ok: false, errors } : { ok: true, changes: out };
}

export function hasChanges(changes: MandateChanges): boolean {
  return Object.keys(changes).length > 0;
}

/** Fusiona cambios nuevos sobre un borrador existente (las firmas se reinician). */
export function mergeChanges(base: MandateChanges | undefined, next: MandateChanges): MandateChanges {
  if (!base) return next;
  const merged: MandateChanges = { ...base, ...next };
  if (base.addRecipients || next.addRecipients) {
    const byAddr = new Map<string, RecipientInput>();
    for (const r of [...(base.addRecipients ?? []), ...(next.addRecipients ?? [])]) {
      byAddr.set(normalizeAddress(r.address), r);
    }
    merged.addRecipients = [...byAddr.values()];
  }
  if (base.removeRecipientIds || next.removeRecipientIds) {
    merged.removeRecipientIds = [...new Set([...(base.removeRecipientIds ?? []), ...(next.removeRecipientIds ?? [])])];
  }
  return merged;
}

export function createDraft(proposedBy: MemberId, changes: MandateChanges): MandateDraft {
  return {
    id: "draft_" + crypto.randomBytes(4).toString("hex"),
    proposedBy,
    createdAt: new Date().toISOString(),
    changes,
    signatures: {},
  };
}

/** Aplica un borrador firmado por ambos y devuelve el nuevo acuerdo vigente. */
export function applyDraft(mandate: Mandate, draft: MandateDraft): Mandate {
  const c = draft.changes;
  const next: Mandate = structuredClone(mandate);
  if (c.deyviSharePercent !== undefined) {
    next.members.deyvi.sharePercent = c.deyviSharePercent;
    next.members.daniela.sharePercent = 100 - c.deyviSharePercent;
  }
  if (c.householdBudgetUsd !== undefined) next.householdBudgetUsd = c.householdBudgetUsd;
  if (c.partnerApprovalThresholdUsd !== undefined) next.partnerApprovalThresholdUsd = c.partnerApprovalThresholdUsd;
  if (c.hardMaxPerOpUsd !== undefined) next.hardMaxPerOpUsd = c.hardMaxPerOpUsd;
  if (c.deyviBelotag !== undefined) next.members.deyvi.belotag = c.deyviBelotag;
  if (c.removeRecipientIds?.length) {
    const remove = new Set(c.removeRecipientIds);
    next.whitelist = next.whitelist.filter((w) => !remove.has(w.id));
  }
  for (const r of c.addRecipients ?? []) {
    const clean = cleanRecipient(r);
    if (clean && !next.whitelist.some((w) => normalizeAddress(w.address) === normalizeAddress(clean.address))) {
      next.whitelist.push(clean);
    }
  }
  next.members.deyvi.monthlyBudgetUsd = memberBudgetUsd(next.householdBudgetUsd, next.members.deyvi.sharePercent);
  next.members.daniela.monthlyBudgetUsd = memberBudgetUsd(next.householdBudgetUsd, next.members.daniela.sharePercent);
  next.signatures = { ...draft.signatures };
  next.version = mandate.version + 1;
  if (next.status === "draft") next.status = "active";
  next.name = `Caja del hogar · ${next.members.deyvi.displayName} & ${next.members.daniela.displayName}`;
  next.updatedAt = new Date().toISOString();
  return next;
}

/** Diff legible (para la tarjeta del acuerdo y para el agente). */
export function describeDraft(mandate: Mandate, draft: MandateDraft): string[] {
  const c = draft.changes;
  const lines: string[] = [];
  if (c.deyviSharePercent !== undefined) {
    lines.push(
      `Reparto: ${mandate.members.deyvi.sharePercent}/${mandate.members.daniela.sharePercent} → ${c.deyviSharePercent}/${100 - c.deyviSharePercent}`,
    );
  }
  if (c.householdBudgetUsd !== undefined) {
    lines.push(`Presupuesto mensual del hogar: ${mandate.householdBudgetUsd} → ${c.householdBudgetUsd} USD`);
  }
  if (c.partnerApprovalThresholdUsd !== undefined) {
    lines.push(`OK de la pareja para pagos de más de: ${mandate.partnerApprovalThresholdUsd} → ${c.partnerApprovalThresholdUsd} USD`);
  }
  if (c.hardMaxPerOpUsd !== undefined) {
    lines.push(`Límite por pago: ${mandate.hardMaxPerOpUsd} → ${c.hardMaxPerOpUsd} USD`);
  }
  if (c.deyviBelotag !== undefined) {
    lines.push(`$belotag de ${mandate.members.deyvi.displayName}: $${mandate.members.deyvi.belotag} → $${c.deyviBelotag}`);
  }
  for (const r of c.addRecipients ?? []) {
    lines.push(`Nuevo destino: ${r.label} ($${r.address.replace(/^[$@]/, "")})${r.maxPerOpUsd ? ` · límite ${r.maxPerOpUsd} USD` : ""}`);
  }
  for (const id of c.removeRecipientIds ?? []) {
    const w = mandate.whitelist.find((x) => x.id === id);
    lines.push(`Quitar destino: ${w ? `${w.label} ($${w.address})` : id}`);
  }
  if (!lines.length) lines.push("Confirmar el acuerdo tal como está");
  return lines;
}

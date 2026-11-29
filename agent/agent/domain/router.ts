import type { ExpenseRecord, Mandate, MemberId } from "./types.js";
import { getMemberCycleSpentUsd, otherMember } from "./mandate.js";

export interface SplitSnapshot {
  totalSpentUsd: number;
  deyviSpentUsd: number;
  danielaSpentUsd: number;
  deyviActualPercent: number;
  danielaActualPercent: number;
  deyviTargetPercent: number;
  danielaTargetPercent: number;
  /** Residuo que el enrutador no pudo compensar en el ciclo: quién le transfiere a quién para quedar exactos. */
  settlement: {
    from: MemberId;
    to: MemberId;
    amountUsd: number;
  } | null;
}

export function computeSplitSnapshot(mandate: Mandate, expenses: ExpenseRecord[]): SplitSnapshot {
  const deyviSpentUsd = getMemberCycleSpentUsd(mandate, expenses, "deyvi");
  const danielaSpentUsd = getMemberCycleSpentUsd(mandate, expenses, "daniela");
  const totalSpentUsd = Math.round((deyviSpentUsd + danielaSpentUsd) * 100) / 100;

  const deyviTargetPercent = mandate.members.deyvi.sharePercent;
  const danielaTargetPercent = mandate.members.daniela.sharePercent;

  const deyviActualPercent =
    totalSpentUsd > 0 ? Math.round((deyviSpentUsd / totalSpentUsd) * 1000) / 10 : deyviTargetPercent;
  const danielaActualPercent =
    totalSpentUsd > 0 ? Math.round((danielaSpentUsd / totalSpentUsd) * 1000) / 10 : danielaTargetPercent;

  const deyviIdealUsd = (totalSpentUsd * deyviTargetPercent) / 100;
  const diffUsd = Math.round((deyviSpentUsd - deyviIdealUsd) * 100) / 100;

  let settlement: SplitSnapshot["settlement"] = null;
  if (Math.abs(diffUsd) >= 0.5) {
    settlement =
      diffUsd > 0
        ? { from: "daniela", to: "deyvi", amountUsd: Math.abs(diffUsd) }
        : { from: "deyvi", to: "daniela", amountUsd: Math.abs(diffUsd) };
  }

  return {
    totalSpentUsd,
    deyviSpentUsd,
    danielaSpentUsd,
    deyviActualPercent,
    danielaActualPercent,
    deyviTargetPercent,
    danielaTargetPercent,
    settlement,
  };
}

export interface RouteDecision {
  recommendedPayer: MemberId;
  projectedDeyviPercent: number;
  projectedDanielaPercent: number;
  explanation: string;
}

/**
 * Elige qué cuenta debe pagar el próximo gasto para acercar el acumulado mensual
 * lo máximo posible al reparto acordado (ej. 60/40).
 */
export function chooseNextPayer(
  mandate: Mandate,
  expenses: ExpenseRecord[],
  newExpenseUsd: number,
  explicitPayer?: MemberId,
  settlementTo?: MemberId,
): RouteDecision {
  const current = computeSplitSnapshot(mandate, expenses);
  if (settlementTo) {
    const payer = explicitPayer ?? otherMember(settlementTo);
    const change = payer === settlementTo ? 0 : (payer === "deyvi" ? newExpenseUsd : -newExpenseUsd);
    const deyviPercent = current.totalSpentUsd > 0
      ? Math.round((current.deyviSpentUsd + change) / current.totalSpentUsd * 1000) / 10
      : current.deyviTargetPercent;
    return {
      recommendedPayer: payer,
      projectedDeyviPercent: deyviPercent,
      projectedDanielaPercent: Math.round((100 - deyviPercent) * 10) / 10,
      explanation: `El ajuste se transfiere desde la cuenta de ${mandate.members[payer].displayName}. Redistribuye los aportes y conserva el gasto total del hogar.`,
    };
  }
  const newTotal = current.totalSpentUsd + newExpenseUsd;
  const targetDeyvi = mandate.members.deyvi.sharePercent;

  const deyviIfDeyviPays = newTotal > 0 ? ((current.deyviSpentUsd + newExpenseUsd) / newTotal) * 100 : targetDeyvi;
  const deyviIfDanielaPays = newTotal > 0 ? (current.deyviSpentUsd / newTotal) * 100 : targetDeyvi;

  const errDeyvi = Math.abs(deyviIfDeyviPays - targetDeyvi);
  const errDaniela = Math.abs(deyviIfDanielaPays - targetDeyvi);

  const recommendedPayer: MemberId = explicitPayer ?? (errDeyvi <= errDaniela ? "deyvi" : "daniela");
  const projectedDeyviPercent =
    Math.round((recommendedPayer === "deyvi" ? deyviIfDeyviPays : deyviIfDanielaPays) * 10) / 10;
  const projectedDanielaPercent = Math.round((100 - projectedDeyviPercent) * 10) / 10;

  const payerName = mandate.members[recommendedPayer].displayName;
  const explanation = explicitPayer
    ? `Paga ${payerName} por solicitud explícita. El reparto del mes pasaría de ${current.deyviActualPercent}/${current.danielaActualPercent} a ${projectedDeyviPercent}/${projectedDanielaPercent}.`
    : `Conviene que pague ${payerName} porque hoy el mes va ${current.deyviActualPercent}/${current.danielaActualPercent} (meta ${targetDeyvi}/${100 - targetDeyvi}); con este gasto queda en ${projectedDeyviPercent}/${projectedDanielaPercent}.`;

  return {
    recommendedPayer,
    projectedDeyviPercent,
    projectedDanielaPercent,
    explanation,
  };
}

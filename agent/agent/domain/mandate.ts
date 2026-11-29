import type { ExpenseRecord, Mandate, MemberId, WhitelistRecipient } from "./types.js";

// Tasas de referencia conservadoras para evaluar límites en USD de forma determinística.
// Una moneda que no está en esta tabla NO se puede evaluar → se bloquea (fail-closed).
const REF_FX_PER_USD: Record<string, number> = {
  USD: 1,
  USDC: 1,
  USDT: 1,
  ARGT: 1450,
  ARS: 1450,
  BRAT: 5.7,
  BRL: 5.7,
};

export function isSupportedCurrency(currency: string): boolean {
  return Object.hasOwn(REF_FX_PER_USD, currency.trim().toUpperCase());
}

/** Devuelve NaN si la moneda no es soportada o el monto no es válido. */
export function toUsdDeterministic(amountStr: string | number, currency: string): number {
  const num = typeof amountStr === "number" ? amountStr : Number.parseFloat(String(amountStr));
  if (!Number.isFinite(num) || num < 0) return Number.NaN;
  const rate = REF_FX_PER_USD[currency.trim().toUpperCase()];
  if (rate === undefined) return Number.NaN;
  return Math.round((num / rate) * 100) / 100;
}

export type JudgeDecision =
  | { verdict: "PERMITIDO"; usdEquivalent: number; reason: string }
  | { verdict: "ESPERANDO_PAREJA"; usdEquivalent: number; requiredApprover: MemberId; reason: string }
  | { verdict: "BLOQUEADO"; usdEquivalent: number; code: string; reason: string };

export function otherMember(member: MemberId): MemberId {
  return member === "deyvi" ? "daniela" : "deyvi";
}

export function normalizeAddress(address: string): string {
  return address.trim().replace(/^[$@]/, "").toLowerCase();
}

export function findWhitelistedRecipient(mandate: Mandate, destination: string): WhitelistRecipient | undefined {
  const norm = normalizeAddress(destination);
  return mandate.whitelist.find((w) => normalizeAddress(w.address) === norm);
}

export function memberAtBelotag(mandate: Mandate, destination: string): MemberId | undefined {
  const norm = normalizeAddress(destination);
  return (["deyvi", "daniela"] as const).find(id => normalizeAddress(mandate.members[id].belotag) === norm);
}

export function isMemberDestination(mandate: Mandate, destination: string): boolean {
  return memberAtBelotag(mandate, destination) !== undefined;
}

export function isWhitelistedDestination(mandate: Mandate, destination: string): boolean {
  // Transferencia entre integrantes (ajuste de cierre por $belotag) siempre está permitida
  return isMemberDestination(mandate, destination) || Boolean(findWhitelistedRecipient(mandate, destination));
}

/** Cupo mensual de cada integrante derivado del presupuesto del hogar y el reparto. */
export function memberBudgetUsd(householdBudgetUsd: number, sharePercent: number): number {
  return Math.round((householdBudgetUsd * sharePercent) / 100);
}

/** Gasto confirmado del integrante dentro del ciclo mensual vigente del hogar. */
export function getMemberCycleSpentUsd(mandate: Mandate, expenses: ExpenseRecord[], member: MemberId): number {
  const since = Date.parse(mandate.cycleStartedAt);
  let sum = 0;
  for (const e of expenses) {
    if (e.state !== "CONFIRMADO" || Date.parse(e.createdAt) < since) continue;
    // Los registros antiguos guardaban solo el belotag. Los nuevos conservan al beneficiario
    // original aunque cambie su identificador en un acuerdo posterior.
    const to = e.settlementTo === undefined && e.addressType === "BELOTAG"
      ? memberAtBelotag(mandate, e.destination)
      : e.settlementTo;
    if (e.payer === member) sum += e.usdEquivalent;
    if (to === member) sum -= e.usdEquivalent;
  }
  return Math.round(sum * 100) / 100;
}

/**
 * JUEZ DETERMINÍSTICO:
 * Evalúa si un gasto cumple el Acuerdo del hogar antes de cotizar o confirmar en belo.
 */
export function evaluateExpenseMandate(params: {
  mandate: Mandate;
  expenses: ExpenseRecord[];
  payer: MemberId;
  amount: string;
  currency: string;
  destination: string;
  partnerAlreadyApproved?: boolean;
}): JudgeDecision {
  const { mandate, expenses, payer, amount, currency, destination, partnerAlreadyApproved } = params;

  if (mandate.status === "draft") {
    return {
      verdict: "BLOQUEADO",
      usdEquivalent: 0,
      code: "MANDATE_NOT_SIGNED",
      reason: "El acuerdo del hogar todavía no lo firmaron los dos. Ningún pago se ejecuta hasta que esté firmado.",
    };
  }

  if (mandate.status === "paused") {
    return {
      verdict: "BLOQUEADO",
      usdEquivalent: 0,
      code: "MANDATE_PAUSED",
      reason: "La caja del hogar está en pausa. Ninguna cuenta puede pagar gastos del hogar hasta reactivarla.",
    };
  }

  if (!isSupportedCurrency(currency)) {
    return {
      verdict: "BLOQUEADO",
      usdEquivalent: 0,
      code: "UNSUPPORTED_CURRENCY",
      reason: `La moneda "${currency}" no está habilitada para pagos del hogar, así que Nido no puede evaluar el límite.`,
    };
  }

  const usdEquivalent = toUsdDeterministic(amount, currency);
  if (!Number.isFinite(usdEquivalent) || usdEquivalent <= 0) {
    return {
      verdict: "BLOQUEADO",
      usdEquivalent: 0,
      code: "INVALID_AMOUNT",
      reason: `Monto inválido: "${amount}" ${currency}.`,
    };
  }

  const recipient = findWhitelistedRecipient(mandate, destination);
  if (!recipient && !isMemberDestination(mandate, destination)) {
    return {
      verdict: "BLOQUEADO",
      usdEquivalent,
      code: "RECIPIENT_NOT_WHITELISTED",
      reason: `"${destination}" no está en la lista de destinos del hogar. Para pagarle, primero hay que proponerlo y que lo firmen los dos.`,
    };
  }

  const effectiveMax = recipient?.maxPerOpUsd ?? mandate.hardMaxPerOpUsd;
  if (usdEquivalent > effectiveMax) {
    return {
      verdict: "BLOQUEADO",
      usdEquivalent,
      code: "HARD_LIMIT_EXCEEDED",
      reason: `${amount} ${currency} (~${usdEquivalent} USD) supera el límite por pago${recipient?.maxPerOpUsd ? ` de ${recipient.label}` : ""} (${effectiveMax} USD).`,
    };
  }

  const memberCfg = mandate.members[payer];
  const spent = getMemberCycleSpentUsd(mandate, expenses, payer);
  const exceedsBudget = spent + usdEquivalent > memberCfg.monthlyBudgetUsd;
  const exceedsPartnerThreshold = usdEquivalent > mandate.partnerApprovalThresholdUsd;

  if ((exceedsPartnerThreshold || exceedsBudget) && !partnerAlreadyApproved) {
    const partner = otherMember(payer);
    const motivo = exceedsBudget
      ? `supera el cupo mensual de ${memberCfg.displayName} (${spent} + ${usdEquivalent} > ${memberCfg.monthlyBudgetUsd} USD)`
      : `es de más de ${mandate.partnerApprovalThresholdUsd} USD`;
    return {
      verdict: "ESPERANDO_PAREJA",
      usdEquivalent,
      requiredApprover: partner,
      reason: `Necesita el OK de ${mandate.members[partner].displayName} porque ${motivo}.`,
    };
  }

  return {
    verdict: "PERMITIDO",
    usdEquivalent,
    reason: `Dentro del acuerdo (destino autorizado, ~${usdEquivalent} USD). Listo para cotizar en belo desde la cuenta de ${memberCfg.displayName}.`,
  };
}

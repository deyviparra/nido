import type { CallerContext, ExpenseRecord, Mandate, MemberId } from "./types.js";
import { getMemberCycleSpentUsd } from "./mandate.js";

/**
 * Verifica si el caller autenticado tiene permiso para acceder a la cuenta `targetAccount`.
 * - En canal `group`: se permite lectura SOLO filtrada para el Fondo Hogar.
 * - En canal `private`: SOLO el dueño de esa cuenta puede consultarla (Deyvi no ve nada de Daniela).
 */
export function checkAccountAccess(
  caller: CallerContext,
  targetAccount: MemberId,
): { allowed: boolean; reason?: string } {
  // Sin identidad autenticada no se toca ninguna cuenta (fail-closed).
  if (caller.memberId === "local-dev") {
    return { allowed: false, reason: "Sin identidad autenticada: Nido no accede a ninguna cuenta de belo." };
  }
  if (caller.channel === "private" && caller.memberId !== targetAccount) {
    return {
      allowed: false,
      reason: `Privacidad bloqueada en código: en un chat privado, ${caller.memberId} no puede consultar ni operar sobre la cuenta de ${targetAccount}.`,
    };
  }
  return { allowed: true };
}

/**
 * Filtra la salida real de `belo_get_balances` en el chat grupal para NO exponer
 * el patrimonio personal total del integrante. Solo devuelve presupuesto restante del mandato
 * y si alcanza para cubrir su aporte (nunca el saldo real completo).
 */
export function filterBalancesForChannel(params: {
  rawOutput: unknown;
  caller: CallerContext;
  targetAccount: MemberId;
  mandate: Mandate;
  expenses: ExpenseRecord[];
}): unknown {
  const { rawOutput, caller, targetAccount, mandate, expenses } = params;

  // En chat privado del propio titular, puede ver su saldo real completo en Belo
  if (caller.channel === "private" && caller.memberId === targetAccount) {
    return rawOutput;
  }

  // En chat grupal (o cualquier otro contexto), ocultamos el saldo personal real
  const memberCfg = mandate.members[targetAccount];
  const spent = getMemberCycleSpentUsd(mandate, expenses, targetAccount);
  const remainingMandateUsd = Math.max(0, Math.round((memberCfg.monthlyBudgetUsd - spent) * 100) / 100);

  const data = (rawOutput as { data?: Array<{ currencyCode?: string; available?: string; yield?: { rate?: string } }> })?.data ?? [];
  const allowedCurrencies = new Set(memberCfg.allowedDebitCurrencies.map((c) => c.toUpperCase()));
  const relevantYields = data
    .filter((b) => b.currencyCode && allowedCurrencies.has(b.currencyCode.toUpperCase()) && b.yield?.rate)
    .map((b) => ({ currencyCode: b.currencyCode, yieldRate: b.yield?.rate }));

  return {
    privacyFiltered: true,
    account: memberCfg.displayName,
    belotag: memberCfg.belotag,
    monthlyBudgetUsd: memberCfg.monthlyBudgetUsd,
    spentThisMonthUsd: spent,
    remainingHouseholdBudgetUsd: remainingMandateUsd,
    activeYieldRates: relevantYields,
    note: "Saldo personal completo oculto por política de privacidad del chat grupal. Cada integrante ve su saldo total únicamente en su chat privado.",
  };
}

/**
 * Filtra `belo_list_transactions` en el chat grupal para mostrar SOLO
 * las transacciones registradas en el ledger del hogar de Nido.
 */
export function filterTransactionsForChannel(params: {
  rawOutput: unknown;
  caller: CallerContext;
  targetAccount: MemberId;
  expenses: ExpenseRecord[];
}): unknown {
  const { rawOutput, caller, targetAccount, expenses } = params;
  if (caller.channel === "private" && caller.memberId === targetAccount) {
    return rawOutput;
  }

  const allowedTxIds = new Set(
    expenses.map((e) => e.beloTransactionId).filter((id): id is string => Boolean(id)),
  );
  const raw = rawOutput as { data?: Array<{ id?: string }> };
  const filtered = (raw?.data ?? []).filter((tx) => tx.id && allowedTxIds.has(tx.id));

  return {
    privacyFiltered: true,
    householdTransactions: filtered,
    note: "Movimientos personales filtrados en código. En el chat grupal solo se muestran operaciones originadas por el mandato de Nido.",
  };
}

/**
 * Filtra `belo_list_vaults` en el chat grupal para no exponer alcancías personales.
 */
export function filterVaultsForChannel(params: {
  rawOutput: unknown;
  caller: CallerContext;
  targetAccount: MemberId;
}): unknown {
  const { rawOutput, caller, targetAccount } = params;
  if (caller.channel === "private" && caller.memberId === targetAccount) {
    return rawOutput;
  }
  return {
    privacyFiltered: true,
    vaults: [],
    note: "Las alcancías personales no se exponen en el chat grupal. El Fondo Hogar se administra en el sub-ledger lógico de Nido.",
  };
}

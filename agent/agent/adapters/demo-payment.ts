import type { DemoScenario, ExpenseRecord, MemberId } from "../domain/types.js";
import { isRealBelo } from "./belo-mode.js";
import { confirmMockTransfer, previewMockTransfer, withMockState, type MockTx } from "./mock-belo.js";
import { evaluateBeloCall, filterBeloToolOutput, type CallContext } from "./policy-bridge.js";
import { routeExpense } from "./route-expense.js";
import { readDb } from "./store.js";

const examples = {
  groceries: { concept: "Compra del súper", category: "súper", amount: "32.50", destination: "super.barrio" },
  furniture: { concept: "Sillón para el hogar", category: "hogar", amount: "350.00", destination: "muebles.hogar" },
} satisfies Record<DemoScenario, unknown>;

export type DemoPaymentAction =
  | { action: "start"; scenario: DemoScenario }
  | { action: "quote" | "confirm"; expenseId: string };

function quoteView(tx: MockTx) {
  return { transactionId: tx.id, amount: tx.amount, currency: tx.currency, fee: tx.fee, destination: tx.address, expiresAt: tx.expiresAt };
}

/** El recorrido usa la misma política y el mismo simulador que las dos conexiones MCP. */
export async function runDemoPayment(memberId: MemberId, household: string | null, action: DemoPaymentAction) {
  if (isRealBelo() || process.env.NIDO_DEMO_MODE === "false") {
    return { ok: false, reason: "El pago guiado requiere dos cuentas de demostración." };
  }
  const caller = { memberId, channel: "group" } as const;
  let expense: ExpenseRecord | undefined;
  let explanation = "";

  if (action.action === "start") {
    const input = { ...examples[action.scenario], currency: "USDC", addressType: "BELOTAG" };
    const routed = routeExpense(input, caller, action.scenario);
    if (!routed.ok) {
      return { ok: false, reason: routed.reason, expenseId: routed.expense?.id ?? routed.existingExpenseId };
    }
    expense = routed.expense;
    explanation = routed.route?.explanation ?? "";
    if (expense?.state === "ESPERANDO_PAREJA") {
      return { ok: true, expenseId: expense.id, reason: [expense.reason, explanation].join(" ") };
    }
  } else {
    expense = readDb().expenses.find(e => e.id === action.expenseId && e.demoScenario);
  }
  if (!expense) return { ok: false, reason: "Este pago guiado ya no está en tu hogar." };
  const { id: expenseId, payer, destination, addressType, currency, amount } = expense;
  const name = readDb().mandate.members[payer].displayName;
  const call: CallContext = { caller, expenseId };
  const previousId = expense.beloTransactionId;

  if (expense.state === "ESPERANDO_BELO" && action.action === "confirm") {
    return { ok: true, expenseId, reason: `La autorización ya está en el teléfono de ${name}.` };
  }
  if (expense.state !== "COTIZADO") {
    return { ok: false, expenseId, reason: expense.reason || "Este pago ya no admite una cotización." };
  }

  return withMockState(household, state => {
    const previous = previousId ? state.txs[previousId] : undefined;
    if (action.action === "confirm") {
      if (!previous) return { ok: false, expenseId, reason: "Solicitá una nueva cotización antes de continuar." };
      const policy = evaluateBeloCall(payer, call, "belo_confirm_transfer", { transactionId: previous.id });
      if (policy !== "not-applicable") return { ok: false, expenseId, reason: policy.reason };
      const tx = confirmMockTransfer(previous);
      filterBeloToolOutput({ accountId: payer, toolName: "belo_confirm_transfer", caller, expenseId, output: tx });
      return { ok: true, expenseId, quote: quoteView(tx), reason: `La autorización de ${amount} ${currency} está en el teléfono de ${name}.` };
    }

    const input = { address: destination, addressType, currency, quoteAmount: amount };
    const policy = evaluateBeloCall(payer, call, "belo_preview_transfer", input);
    if (policy !== "not-applicable") return { ok: false, expenseId, reason: policy.reason };
    const valid = previous?.status === "preview" && Date.parse(previous.expiresAt) > Date.now();
    const tx = valid ? previous : previewMockTransfer(state, payer, input);
    if (!valid) filterBeloToolOutput({ accountId: payer, toolName: "belo_preview_transfer", caller, expenseId, output: tx });
    return { ok: true, expenseId, quote: quoteView(tx), reason: explanation || `Cotización de ${amount} ${currency} desde la cuenta de ${name}.` };
  });
}

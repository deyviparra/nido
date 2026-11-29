import { withHousehold } from "../adapters/store.js";
import { householdFromSession } from "../adapters/policy-bridge.js";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { readDb } from "../adapters/store.js";
import { resolveCallerFromSession } from "../adapters/policy-bridge.js";
import { markExpenseUnknown } from "../adapters/household.js";
import { computeSplitSnapshot } from "../domain/router.js";

/**
 * El ledger NO se actualiza con lo que dice el modelo: Nido asienta automáticamente cada estado
 * que observa en las respuestas de belo (belo_confirm_* y belo_get_transaction).
 * Esta tool solo consulta cómo quedó un gasto, o lo marca DESCONOCIDO si belo no respondió con claridad.
 */
export default defineTool({
  description:
    "Consulta el estado asentado de un gasto del hogar después de hablar con belo (Nido lo asienta solo cuando ve la respuesta de belo_confirm_* o belo_get_transaction; vos no podés marcarlo como pagado). Si belo dio timeout o un error ambiguo, pasá markUnknown=true para dejarlo DESCONOCIDO y no reintentar a ciegas.",
  inputSchema: z.object({
    expenseId: z.string().min(4),
    markUnknown: z.boolean().optional(),
    detail: z.string().optional(),
  }),
  async execute({ expenseId, markUnknown, detail }, ctx) {
    return withHousehold(householdFromSession(ctx.session), async () => {
    const caller = resolveCallerFromSession(ctx.session);
    if (markUnknown) {
      const r = markExpenseUnknown(expenseId, detail ?? "belo no respondió con claridad", caller.channel);
      if (!r.ok) return r;
    }
    const db = readDb();
    const expense = db.expenses.find((e) => e.id === expenseId);
    if (!expense) return { ok: false, reason: `Gasto "${expenseId}" no encontrado.` };
    const preview = expense.beloTransactionId ? db.previews[expense.beloTransactionId] : undefined;
    return {
      ok: true,
      expense: structuredClone(expense),
      lastBeloStatusSeen: preview?.observedStatus ?? null,
      countsInSplit: expense.state === "CONFIRMADO",
      hint:
        expense.state === "CONFIRMADO"
          ? "Pago confirmado por belo: ya cuenta en el reparto. Publicá el recibo explicado."
          : expense.state === "ESPERANDO_BELO" || expense.state === "PENDIENTE" || expense.state === "DESCONOCIDO"
            ? "Todavía no está confirmado en belo. Consultá belo_get_transaction en la cuenta que paga para actualizarlo."
            : `Estado actual: ${expense.state}.`,
      updatedSplit: computeSplitSnapshot(db.mandate, db.expenses),
    };
    });
  },
});

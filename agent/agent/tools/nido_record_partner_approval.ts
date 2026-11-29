import { withHousehold } from "../adapters/store.js";
import { householdFromSession } from "../adapters/policy-bridge.js";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { readDb } from "../adapters/store.js";
import { resolveCallerFromSession } from "../adapters/policy-bridge.js";
import { recordPartnerDecision } from "../adapters/household.js";

export default defineTool({
  description:
    "Registra el OK (o el rechazo) de la pareja para un gasto en estado ESPERANDO_PAREJA. Quién aprueba sale de la identidad autenticada de la sesión: tiene que ser el otro integrante, nunca quien paga. El camino principal es el botón en el teléfono de la pareja; usala solo si la pareja lo dice explícitamente en el chat.",
  inputSchema: z.object({
    expenseId: z.string().min(4).describe("ID del gasto (ej. exp_1a2b3c4d)."),
    decision: z.enum(["approve", "reject"]).describe("approve para aprobar, reject para rechazar."),
  }),
  async execute({ expenseId, decision }, ctx) {
    return withHousehold(householdFromSession(ctx.session), async () => {
    const caller = resolveCallerFromSession(ctx.session);
    if (caller.memberId === "local-dev") {
      return { ok: false, reason: "Sin identidad autenticada no se pueden registrar aprobaciones." };
    }
    const result = recordPartnerDecision({ expenseId, approver: caller.memberId, decision, channel: caller.channel });
    if (!result.ok) return result;
    const connection = result.payer === "deyvi" ? "belo-real" : "belo-partner";
    const expense = readDb().expenses.find((e) => e.id === expenseId);
    return {
      ok: true,
      expense: structuredClone(expense),
      beloConnection: connection,
      nextStep:
        decision === "approve"
          ? `OK registrado. Cotizá con belo_preview_transfer en "${connection}" con el mismo destino, monto y moneda del gasto, y después confirmá.`
          : "Gasto cancelado. No se generó ninguna cotización ni movimiento en belo.",
    };
    });
  },
});

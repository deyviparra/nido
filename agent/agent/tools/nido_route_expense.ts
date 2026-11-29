import { defineTool } from "eve/tools";
import { z } from "zod";
import { withHousehold } from "../adapters/store.js";
import { householdFromSession, resolveCallerFromSession } from "../adapters/policy-bridge.js";
import { routeExpense } from "../adapters/route-expense.js";

export default defineTool({
  description:
    "Evalúa y registra un gasto compartido del hogar: Shadow verifica duplicados, el enrutador elige qué cuenta paga para acercar el reparto acordado y el Juez evalúa el acuerdo (PERMITIDO, ESPERANDO_PAREJA o BLOQUEADO). Llamala SIEMPRE antes de cotizar en belo: sin este registro belo no deja cotizar.",
  inputSchema: z.object({
    concept: z.string().min(2).describe("Descripción breve del gasto del hogar."),
    category: z.string().default("hogar").describe("Categoría (vivienda, servicios, súper, salud, hogar)."),
    destination: z.string().min(2).describe("Destino (belotag, CVU, PIX o wallet)."),
    addressType: z.string().default("BELOTAG").describe("Tipo de riel en Belo (ej. BELOTAG, CVU, POLYGON)."),
    amount: z.string().regex(/^\d+(\.\d+)?$/).describe("Monto como string decimal, ej. \"45.00\"."),
    currency: z.string().default("USDC").describe("Moneda (ej. USDC, USDT, ARGt, BRL)."),
    explicitPayer: z
      .enum(["deyvi", "daniela"])
      .optional()
      .describe("Solo si el usuario pidió explícitamente pagar con una cuenta, o para el ajuste de cierre (paga quien transfiere)."),
  }),
  async execute(input, ctx) {
    return withHousehold(householdFromSession(ctx.session), () => {
      const { memberId, channel } = resolveCallerFromSession(ctx.session);
      if (memberId === "local-dev") {
        return { ok: false, verdict: "BLOQUEADO", reason: "Sin identidad autenticada no se registran gastos." };
      }
      return routeExpense(input, { memberId, channel });
    });
  },
});

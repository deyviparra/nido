import { withHousehold } from "../adapters/store.js";
import { householdFromSession } from "../adapters/policy-bridge.js";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { resolveCallerFromSession } from "../adapters/policy-bridge.js";
import { setMandatePaused } from "../adapters/household.js";

export default defineTool({
  description:
    "Pausa de emergencia (o reactivación) de la caja del hogar. Cualquiera de los dos puede pausar al instante; la pausa invalida aprobaciones y cotizaciones en curso. Para cambiar reglas o destinos NO uses esta tool: usá nido_propose_mandate (requiere la firma de los dos).",
  inputSchema: z.object({
    action: z.enum(["pause", "resume"]),
  }),
  async execute({ action }, ctx) {
    return withHousehold(householdFromSession(ctx.session), async () => {
    const caller = resolveCallerFromSession(ctx.session);
    if (caller.memberId === "local-dev") {
      return { ok: false, reason: "Sin identidad autenticada no se puede pausar ni reactivar." };
    }
    return setMandatePaused({ by: caller.memberId, paused: action === "pause", channel: caller.channel });
    });
  },
});

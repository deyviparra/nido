import { withHousehold } from "../adapters/store.js";
import { householdFromSession } from "../adapters/policy-bridge.js";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { readDb } from "../adapters/store.js";
import { resolveCallerFromSession } from "../adapters/policy-bridge.js";
import { proposeMandateChanges } from "../adapters/household.js";

export default defineTool({
  description:
    "Convierte reglas del hogar dichas en lenguaje natural en una PROPUESTA de acuerdo (borrador). No cambia nada vigente: la propuesta se aplica recién cuando la firman los dos en la tarjeta del acuerdo. Usala para el onboarding y para cualquier cambio de reparto, presupuesto, montos o destinos (agregar/quitar). Mandá solo los campos que la persona mencionó.",
  inputSchema: z.object({
    deyviSharePercent: z
      .number()
      .optional()
      .describe("Porcentaje que aporta Deyvi (Daniela aporta el resto). Ej. 60 para un 60/40."),
    householdBudgetUsd: z
      .number()
      .optional()
      .describe("Presupuesto mensual TOTAL del hogar en USD. Los cupos de cada uno se calculan con el reparto."),
    partnerApprovalThresholdUsd: z.number().optional().describe("Pagos de MÁS de este monto (USD) necesitan el OK de la pareja."),
    hardMaxPerOpUsd: z.number().optional().describe("Límite general por pago (USD). Más que esto se bloquea."),
    addRecipients: z
      .array(
        z.object({
          label: z.string().min(2).describe("Nombre del destino, ej. 'Alquiler del depto'."),
          address: z.string().min(2).describe("$belotag, alias o CVU del destino."),
          addressType: z.enum(["BELOTAG", "EMAIL", "ALIAS", "CVU", "CBU"]).default("BELOTAG"),
          category: z.string().default("hogar"),
          maxPerOpUsd: z.number().optional().describe("Límite propio de este destino si es distinto del general (ej. alquiler)."),
        }),
      )
      .optional(),
    removeRecipientAddresses: z.array(z.string()).optional().describe("Direcciones de destinos a quitar."),
    replaceCurrentProposal: z
      .boolean()
      .default(false)
      .describe("true para descartar la propuesta pendiente y empezar de cero; por defecto se suma a la propuesta pendiente."),
  }),
  async execute(input, ctx) {
    return withHousehold(householdFromSession(ctx.session), async () => {
    const caller = resolveCallerFromSession(ctx.session);
    if (caller.memberId === "local-dev") {
      return { ok: false, reason: "Sin identidad autenticada no se pueden proponer cambios." };
    }
    const db = readDb();
    const removeIds = (input.removeRecipientAddresses ?? [])
      .map((addr) => addr.trim().replace(/^[$@]/, "").toLowerCase())
      .map((addr) => db.mandate.whitelist.find((w) => w.address.toLowerCase() === addr)?.id)
      .filter((id): id is string => Boolean(id));

    const result = proposeMandateChanges({
      proposer: caller.memberId,
      channel: caller.channel,
      merge: !input.replaceCurrentProposal,
      changes: {
        deyviSharePercent: input.deyviSharePercent,
        householdBudgetUsd: input.householdBudgetUsd,
        partnerApprovalThresholdUsd: input.partnerApprovalThresholdUsd,
        hardMaxPerOpUsd: input.hardMaxPerOpUsd,
        addRecipients: input.addRecipients,
        removeRecipientIds: removeIds.length ? removeIds : undefined,
      },
    });
    if (!result.ok) return { ok: false, errors: result.errors };
    return {
      ok: true,
      widget: "mandate_draft",
      draftId: result.draftId,
      summary: result.summary,
      nextStep:
        "Mostrá el resumen en 1-3 líneas y decí que la propuesta queda pendiente hasta que firmen los dos en la tarjeta del acuerdo. NO digas que ya está guardado o vigente.",
    };
    });
  },
});

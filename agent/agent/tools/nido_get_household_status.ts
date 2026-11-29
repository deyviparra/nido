import { withHousehold } from "../adapters/store.js";
import { householdFromSession } from "../adapters/policy-bridge.js";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { readDb } from "../adapters/store.js";
import { resolveCallerFromSession } from "../adapters/policy-bridge.js";
import { beloModeFor } from "../adapters/belo-mode.js";
import { describeDraft } from "../domain/mandate-draft.js";
import { computeSplitSnapshot } from "../domain/router.js";

export default defineTool({
  description:
    "Estado de la caja del hogar: integrantes y sus $belotag (y si su cuenta es real o demo), acuerdo vigente (reparto, presupuesto, cupos, montos, destinos), propuesta pendiente de firma, reparto del ciclo, cupos restantes, gastos recientes, ajuste de cierre y últimas alertas. Nunca expone saldos personales.",
  inputSchema: z.object({
    recentLimit: z.number().int().min(1).max(30).optional().describe("Cantidad de gastos recientes a incluir (default 8)."),
  }),
  async execute({ recentLimit }, ctx) {
    return withHousehold(householdFromSession(ctx.session), async () => {
    const caller = resolveCallerFromSession(ctx.session);
    const db = readDb();
    const split = computeSplitSnapshot(db.mandate, db.expenses);
    const limit = recentLimit ?? 8;
    const m = db.mandate;

    // Copia: Eve congela la salida de las tools y no debe congelar objetos vivos de la DB.
    return structuredClone({
      caller,
      members: (["deyvi", "daniela"] as const).map((id) => ({
        id,
        name: m.members[id].displayName,
        belotag: `$${m.members[id].belotag}`,
        sharePercent: m.members[id].sharePercent,
        monthlyBudgetUsd: m.members[id].monthlyBudgetUsd,
        beloAccount: beloModeFor(id),
        beloConnection: id === "deyvi" ? "belo-real" : "belo-partner",
      })),
      agreement: {
        status: m.status,
        version: m.version,
        signedBy: m.signatures,
        householdBudgetUsd: m.householdBudgetUsd,
        partnerApprovalThresholdUsd: m.partnerApprovalThresholdUsd,
        hardMaxPerOpUsd: m.hardMaxPerOpUsd,
        cycleStartedAt: m.cycleStartedAt,
        destinations: m.whitelist,
      },
      pendingProposal: db.draft
        ? { id: db.draft.id, summary: describeDraft(m, db.draft), signedBy: db.draft.signatures }
        : null,
      split,
      budgets: Object.fromEntries(
        (["deyvi", "daniela"] as const).map((id) => {
          const spent = id === "deyvi" ? split.deyviSpentUsd : split.danielaSpentUsd;
          return [
            id,
            {
              monthlyBudgetUsd: m.members[id].monthlyBudgetUsd,
              spentUsd: spent,
              remainingUsd: Math.max(0, Math.round((m.members[id].monthlyBudgetUsd - spent) * 100) / 100),
            },
          ];
        }),
      ),
      pendingApprovals: db.expenses.filter(
        (e) =>
          e.state === "ESPERANDO_PAREJA" || e.state === "ESPERANDO_BELO" || e.state === "PENDIENTE" || e.state === "DESCONOCIDO",
      ),
      recentExpenses: db.expenses.slice(0, limit),
      recentAudit: db.auditLog.slice(0, 8),
    });
    });
  },
});

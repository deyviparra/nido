import { withHousehold } from "../adapters/store.js";
import { householdFromSession } from "../adapters/policy-bridge.js";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { readDb } from "../adapters/store.js";
import { computeSplitSnapshot } from "../domain/router.js";

/**
 * Tool de Generative UI (patrón json-render):
 * Genera una especificación estructurada de gráfico para que el chat renderice
 * visualizaciones interactivas con Recharts en el estilo nativo de Belo.
 */
export default defineTool({
  description:
    "Genera un gráfico visual interactivo dentro del chat (barras o donut) con datos reales del Fondo Hogar: gastos por categoría, comparativa Deyvi vs Daniela o datos personalizados.",
  inputSchema: z.object({
    preset: z
      .enum(["by_category", "member_comparison", "custom"])
      .default("by_category")
      .describe("Preset automático sobre el ledger real del hogar, o 'custom' con series propias."),
    chartType: z.enum(["bar", "donut"]).default("bar").describe("Tipo de gráfico a renderizar."),
    title: z.string().min(2).describe("Título corto del gráfico."),
    subtitle: z.string().optional().describe("Subtítulo explicativo breve."),
    unit: z.string().default("USDC").describe("Unidad de los valores (ej. USDC, %)."),
    customData: z
      .array(
        z.object({
          label: z.string(),
          value: z.number(),
        }),
      )
      .optional()
      .describe("Datos manuales solo cuando preset='custom'."),
  }),
  async execute({ preset, chartType, title, subtitle, unit, customData }, ctx) {
    return withHousehold(householdFromSession(ctx.session), async () => {
    const db = readDb();
    const since = Date.parse(db.mandate.cycleStartedAt);
    const confirmed = db.expenses.filter(
      (e) => e.state === "CONFIRMADO" && (!Number.isFinite(since) || Date.parse(e.createdAt) >= since),
    );

    let data: Array<{ label: string; value: number }> = [];

    if (preset === "by_category") {
      const totals = new Map<string, number>();
      for (const e of confirmed) {
        const cat = e.category.charAt(0).toUpperCase() + e.category.slice(1);
        totals.set(cat, Math.round(((totals.get(cat) ?? 0) + e.usdEquivalent) * 100) / 100);
      }
      data = Array.from(totals.entries())
        .map(([label, value]) => ({ label, value }))
        .sort((a, b) => b.value - a.value);
    } else if (preset === "member_comparison") {
      const split = computeSplitSnapshot(db.mandate, db.expenses);
      data = [
        { label: `$${db.mandate.members.deyvi.belotag} (meta ${split.deyviTargetPercent}%)`, value: split.deyviSpentUsd },
        { label: `$${db.mandate.members.daniela.belotag} (meta ${split.danielaTargetPercent}%)`, value: split.danielaSpentUsd },
      ];
    } else {
      data = customData ?? [];
    }

    const total = Math.round(data.reduce((s, d) => s + d.value, 0) * 100) / 100;

    return {
      widget: "chart",
      chartType,
      title,
      subtitle: subtitle ?? `Total acumulado: ${total.toFixed(2)} ${unit}`,
      unit,
      total,
      data,
    };
    });
  },
});

import type { ExpenseRecord, Mandate, MemberId, NidoDatabase, WhitelistRecipient } from "./types.js";
import { buildIdempotencyKey } from "./state-machine.js";
import { memberBudgetUsd } from "./mandate.js";

export type MonthPhase = "start" | "mid" | "end";

/** Día del ciclo mensual que representa cada escenario de demo. */
export const PHASE_DAY: Record<MonthPhase, number> = { start: 3, mid: 15, end: 28 };

const DAY_MS = 86_400_000;

/**
 * Destino real opcional para probar una transferencia de punta a punta contra belo
 * (ej. el $belotag de un compañero). Se configura con NIDO_DEMO_REAL_DESTINATION.
 */
export function demoRealRecipient(): WhitelistRecipient | null {
  const address = process.env.NIDO_DEMO_REAL_DESTINATION?.trim().replace(/^[$@]/, "");
  if (!address) return null;
  return {
    id: "wl_demo_real",
    label: process.env.NIDO_DEMO_REAL_DESTINATION_LABEL?.trim() || "Destino real de prueba",
    category: "prueba",
    addressType: (process.env.NIDO_DEMO_REAL_DESTINATION_TYPE ?? "BELOTAG").trim().toUpperCase(),
    address,
    maxPerOpUsd: 5,
  };
}

export function createInitialMandate(phase: MonthPhase = "end"): Mandate {
  const householdBudgetUsd = 2000;
  const now = Date.now();
  const whitelist: WhitelistRecipient[] = [
    { id: "wl_alquiler", label: "Alquiler del depto", category: "vivienda", addressType: "BELOTAG", address: "alquiler.depto", maxPerOpUsd: 800 },
    { id: "wl_luz", label: "Luz", category: "servicios", addressType: "BELOTAG", address: "luz.hogar" },
    { id: "wl_internet", label: "Internet fibra", category: "servicios", addressType: "BELOTAG", address: "fibra.hogar" },
    { id: "wl_gas", label: "Gas y agua", category: "servicios", addressType: "BELOTAG", address: "gas.agua" },
    { id: "wl_super", label: "Súper del barrio", category: "súper", addressType: "BELOTAG", address: "super.barrio" },
    { id: "wl_farmacia", label: "Farmacia", category: "salud", addressType: "BELOTAG", address: "farmacia.24h" },
    { id: "wl_limpieza", label: "Limpieza y bazar", category: "hogar", addressType: "BELOTAG", address: "hogar.limpio" },
    { id: "wl_muebles", label: "Muebles y deco", category: "hogar", addressType: "BELOTAG", address: "muebles.hogar" },
  ];
  const real = demoRealRecipient();
  if (real) whitelist.unshift(real);

  return {
    id: "mandate_nido_hogar_v1",
    name: "Caja del hogar · Deyvi & Daniela",
    // Arranca sin firmar: el onboarding termina cuando los dos firman.
    status: "draft",
    baseCurrency: "USDC",
    householdBudgetUsd,
    partnerApprovalThresholdUsd: 300,
    hardMaxPerOpUsd: 500,
    members: {
      deyvi: {
        id: "deyvi",
        displayName: "Deyvi",
        belotag: (process.env.NIDO_BELOTAG ?? process.env.NIDO_DEYVI_BELOTAG)?.trim().replace(/^[$@]/, "") || "deyvipr",
        sharePercent: 60,
        monthlyBudgetUsd: memberBudgetUsd(householdBudgetUsd, 60),
        allowedDebitCurrencies: ["USDC", "USDT", "ARGt"],
      },
      daniela: {
        id: "daniela",
        displayName: "Daniela",
        belotag: "danielavs",
        sharePercent: 40,
        monthlyBudgetUsd: memberBudgetUsd(householdBudgetUsd, 40),
        allowedDebitCurrencies: ["USDC", "USDT", "ARGt"],
      },
    },
    whitelist,
    cycleStartedAt: cycleStartFor(phase, now),
    signatures: {},
    version: 1,
    updatedAt: new Date(now).toISOString(),
  };
}

export function cycleStartFor(phase: MonthPhase, now = Date.now()): string {
  // El ciclo empezó (día del escenario − 1) días atrás, al inicio de ese día.
  const start = new Date(now - (PHASE_DAY[phase] - 1) * DAY_MS);
  start.setUTCHours(0, 0, 0, 0);
  return start.toISOString();
}

interface SeedRow {
  day: number;
  concept: string;
  category: string;
  recipientLabel: string;
  destination: string;
  amount: string;
}

/** Cuántos puntos por debajo de su parte queda Deyvi en los datos de demo (nunca más de 5). */
export const DEMO_DEYVI_GAP_POINTS = 3;
const RENT_USD = 700;

/**
 * Gastos sintéticos del ciclo (sin el alquiler, que se reparte aparte). Cada fila tiene
 * el día del ciclo en que ocurrió; el escenario incluye las filas hasta su día.
 */
const ROWS: SeedRow[] = [
  { day: 2, concept: "Súper grande del mes", category: "súper", recipientLabel: "Súper del barrio", destination: "super.barrio", amount: "96.50" },
  { day: 3, concept: "Internet fibra 500 Mb", category: "servicios", recipientLabel: "Internet fibra", destination: "fibra.hogar", amount: "32.00" },
  { day: 5, concept: "Verdulería y almacén", category: "súper", recipientLabel: "Súper del barrio", destination: "super.barrio", amount: "41.20" },
  { day: 6, concept: "Factura de luz", category: "servicios", recipientLabel: "Luz", destination: "luz.hogar", amount: "48.00" },
  { day: 7, concept: "Limpieza y lavandería", category: "hogar", recipientLabel: "Limpieza y bazar", destination: "hogar.limpio", amount: "29.80" },
  { day: 8, concept: "Botiquín y remedios", category: "salud", recipientLabel: "Farmacia", destination: "farmacia.24h", amount: "22.50" },
  { day: 10, concept: "Súper semanal", category: "súper", recipientLabel: "Súper del barrio", destination: "super.barrio", amount: "78.40" },
  { day: 11, concept: "Gas y agua", category: "servicios", recipientLabel: "Gas y agua", destination: "gas.agua", amount: "35.60" },
  { day: 12, concept: "Panadería y lácteos", category: "súper", recipientLabel: "Súper del barrio", destination: "super.barrio", amount: "24.90" },
  { day: 13, concept: "Lamparitas LED y filtro de agua", category: "hogar", recipientLabel: "Limpieza y bazar", destination: "hogar.limpio", amount: "38.00" },
  { day: 15, concept: "Súper semanal", category: "súper", recipientLabel: "Súper del barrio", destination: "super.barrio", amount: "86.00" },
  { day: 16, concept: "Vitaminas y cuidado personal", category: "salud", recipientLabel: "Farmacia", destination: "farmacia.24h", amount: "19.40" },
  { day: 17, concept: "Limpieza de cocina", category: "hogar", recipientLabel: "Limpieza y bazar", destination: "hogar.limpio", amount: "18.50" },
  { day: 18, concept: "Reposición de despensa", category: "súper", recipientLabel: "Súper del barrio", destination: "super.barrio", amount: "44.00" },
  { day: 20, concept: "Ingredientes cena del finde", category: "súper", recipientLabel: "Súper del barrio", destination: "super.barrio", amount: "36.80" },
  { day: 21, concept: "Service del calefón", category: "servicios", recipientLabel: "Gas y agua", destination: "gas.agua", amount: "27.00" },
  { day: 22, concept: "Súper semanal", category: "súper", recipientLabel: "Súper del barrio", destination: "super.barrio", amount: "82.30" },
  { day: 24, concept: "Farmacia antigripales", category: "salud", recipientLabel: "Farmacia", destination: "farmacia.24h", amount: "16.00" },
  { day: 25, concept: "Organizadores y bazar", category: "hogar", recipientLabel: "Limpieza y bazar", destination: "hogar.limpio", amount: "45.00" },
  { day: 26, concept: "Verdulería express", category: "súper", recipientLabel: "Súper del barrio", destination: "super.barrio", amount: "31.50" },
  { day: 27, concept: "Detergente y papel", category: "hogar", recipientLabel: "Limpieza y bazar", destination: "hogar.limpio", amount: "26.40" },
  { day: 28, concept: "Ajuste factura de luz", category: "servicios", recipientLabel: "Luz", destination: "luz.hogar", amount: "14.20" },
];

/**
 * Arma los gastos del escenario según el reparto del acuerdo: los dos van pagando cosas
 * (siguiendo el reparto) y cada uno pone su parte del alquiler, ajustada para que Deyvi
 * quede DEMO_DEYVI_GAP_POINTS por debajo de lo que se comprometió. Así el próximo pago
 * chico le toca a él (la cuenta conectada a belo real) y se ve cómo Nido rebalancea.
 */
export function createRealisticSeedExpenses(phase: MonthPhase = "end", now = Date.now(), deyviSharePercent = 60): ExpenseRecord[] {
  const today = PHASE_DAY[phase];
  const cycleStart = Date.parse(cycleStartFor(phase, now));
  const aim = Math.max(1, deyviSharePercent - DEMO_DEYVI_GAP_POINTS) / 100;

  // 1) Gastos del día a día: se reparten siguiendo el objetivo, como lo haría una pareja real.
  const rows = ROWS.filter((r) => r.day <= today);
  let deyviOther = 0;
  let totalOther = 0;
  const assigned = rows.map((r) => {
    const usd = Number.parseFloat(r.amount);
    const ifDeyvi = Math.abs((deyviOther + usd) / (totalOther + usd) - aim);
    const ifDaniela = Math.abs(deyviOther / (totalOther + usd) - aim);
    const payer: MemberId = ifDeyvi < ifDaniela ? "deyvi" : "daniela";
    if (payer === "deyvi") deyviOther += usd;
    totalOther += usd;
    return { ...r, payer };
  });

  // 2) El alquiler cierra la diferencia: cada uno paga su parte el día 1.
  const total = totalOther + RENT_USD;
  const deyviRent = Math.min(RENT_USD, Math.max(0, Math.round((aim * total - deyviOther) * 100) / 100));
  const daniRent = Math.round((RENT_USD - deyviRent) * 100) / 100;
  const rent: Array<SeedRow & { payer: MemberId }> = [];
  if (deyviRent >= 1) rent.push({ day: 1, concept: "Alquiler del mes (parte de Deyvi)", category: "vivienda", recipientLabel: "Alquiler del depto", destination: "alquiler.depto", amount: deyviRent.toFixed(2), payer: "deyvi" });
  if (daniRent >= 1) rent.push({ day: 1, concept: "Alquiler del mes (parte de Daniela)", category: "vivienda", recipientLabel: "Alquiler del depto", destination: "alquiler.depto", amount: daniRent.toFixed(2), payer: "daniela" });

  return [...rent, ...assigned]
    .map((r, idx) => {
      // Mediodía UTC del día del ciclo (nunca en el futuro)
      const ts = new Date(Math.min(now - 60_000, cycleStart + (r.day - 1) * DAY_MS + 12 * 3_600_000 + idx * 60_000)).toISOString();
      const usd = Number.parseFloat(r.amount);
      return {
        id: `exp_seed_${String(idx + 1).padStart(2, "0")}`,
        idempotencyKey: buildIdempotencyKey({ destination: r.destination, amount: r.amount, currency: "USDC", dayIso: ts }),
        createdAt: ts,
        updatedAt: ts,
        concept: r.concept,
        category: r.category,
        recipientLabel: r.recipientLabel,
        destination: r.destination,
        addressType: "BELOTAG",
        amount: r.amount,
        currency: "USDC",
        usdEquivalent: usd,
        payer: r.payer,
        requestedBy: r.payer,
        state: "CONFIRMADO" as const,
        beloTransactionId: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
        reason: "Gasto del hogar confirmado (dato de demo)",
      };
    })
    .reverse(); // más recientes primero
}

/** Escenario (día 3/15/28) más cercano al inicio de ciclo guardado. */
export function phaseFromCycleStart(cycleStartedAt: string, now = Date.now()): MonthPhase {
  const day = Math.floor((now - Date.parse(cycleStartedAt)) / DAY_MS) + 1;
  return (Object.entries(PHASE_DAY) as Array<[MonthPhase, number]>).reduce((best, cur) =>
    Math.abs(cur[1] - day) < Math.abs(best[1] - day) ? cur : best,
  )[0];
}

/**
 * Demo: cuando cambia el reparto firmado, rehace los gastos de ejemplo (solo los de demo)
 * para que sigan reflejando el acuerdo. Los gastos reales del hogar no se tocan.
 */
export function regenerateSeedExpenses(db: NidoDatabase, now = Date.now()): void {
  const phase = phaseFromCycleStart(db.mandate.cycleStartedAt, now);
  const real = db.expenses.filter((e) => !e.id.startsWith("exp_seed_"));
  const seed = createRealisticSeedExpenses(phase, now, db.mandate.members.deyvi.sharePercent);
  db.expenses = [...real, ...seed].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function createInitialDatabase(phase: MonthPhase = "end"): NidoDatabase {
  const now = Date.now();
  return {
    mandate: createInitialMandate(phase),
    draft: null,
    expenses: createRealisticSeedExpenses(phase, now),
    previews: {},
    auditLog: [
      {
        id: "aud_init_1",
        timestamp: new Date(now).toISOString(),
        actor: "JUEZ",
        severity: "info",
        channel: "group",
        caller: "sistema",
        action: "DEMO_LOADED",
        detail: `Datos de demo cargados (día ${PHASE_DAY[phase]} del ciclo). El acuerdo espera la firma de los dos.`,
      },
    ],
  };
}

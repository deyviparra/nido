import { householdHeader } from "./household";
import type { DashboardState, MandateChanges, MemberId, MonthPhase } from "./types";

export interface ActionResult {
  ok?: boolean;
  reason?: string;
  errors?: string[];
  state?: DashboardState;
  expenseId?: string;
  quote?: {
    transactionId: string;
    amount: string;
    currency: string;
    fee: string;
    destination: string;
    expiresAt: string;
  };
  [key: string]: unknown;
}

/** POST a un endpoint de Nido "desde el teléfono de" un integrante (X-Nido-User). */
async function post(path: string, body: unknown, as?: MemberId): Promise<ActionResult> {
  try {
    const res = await fetch(`/eve/v1/nido${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...householdHeader(), ...(as ? { "X-Nido-User": as } : {}) },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(25000),
    });
    const result = (await res.json()) as ActionResult;
    if (!res.ok || result.ok === false) {
      return { ...result, ok: false, reason: result.reason ?? result.errors?.join(" ") ??
        (typeof result.error === "string" ? result.error : "Nido no pudo completar el pedido. Revisá el estado e intentá otra vez.") };
    }
    return result;
  } catch {
    return { ok: false, reason: "Se perdió la conexión con Nido. Revisá el estado antes de volver a intentar." };
  }
}

export type DemoPaymentAction =
  | { action: "start"; scenario: "groceries" | "furniture" }
  | { action: "quote" | "confirm"; expenseId: string };

export const nidoApi = {
  state: async (): Promise<DashboardState | null> => {
    const res = await fetch("/eve/v1/nido/state", { headers: householdHeader(), cache: "no-store", signal: AbortSignal.timeout(10000) });
    return res.ok ? ((await res.json()) as DashboardState) : null;
  },
  propose: (as: MemberId, changes: MandateChanges, merge = false) => post("/mandate/propose", { changes, merge }, as),
  sign: (as: MemberId, draftId: string) => post("/mandate/sign", { draftId }, as),
  discard: (as: MemberId, draftId: string) => post("/mandate/discard", { draftId }, as),
  setPaused: (as: MemberId, paused: boolean) => post("/mandate/toggle", { paused }, as),
  decideExpense: (as: MemberId, expenseId: string, decision: "approve" | "reject") =>
    post("/expenses/decision", { expenseId, decision }, as),
  syncBelo: (transactionId: string) => post("/belo/sync", { transactionId }),
  demoPayment: (as: MemberId, action: DemoPaymentAction) => post("/demo/payment", action, as),
  reset: async (phase: MonthPhase, full = false): Promise<DashboardState | null> => {
    const res = await fetch("/eve/v1/nido/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...householdHeader() },
      body: JSON.stringify({ phase, full }),
      signal: AbortSignal.timeout(25000),
    });
    return res.ok ? ((await res.json()) as DashboardState) : null;
  },
};

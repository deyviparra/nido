import { householdHeader } from "./household";
import type { DashboardState, MandateChanges, MemberId, MonthPhase } from "./types";

export interface ActionResult {
  ok?: boolean;
  reason?: string;
  errors?: string[];
  state?: DashboardState;
  [key: string]: unknown;
}

/** POST a un endpoint de Nido "desde el teléfono de" un integrante (X-Nido-User). */
async function post(path: string, body: unknown, as?: MemberId): Promise<ActionResult> {
  const res = await fetch(`/eve/v1/nido${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...householdHeader(), ...(as ? { "X-Nido-User": as } : {}) },
    body: JSON.stringify(body ?? {}),
  });
  let json: ActionResult = {};
  try {
    json = (await res.json()) as ActionResult;
  } catch {
    // respuesta vacía
  }
  if (!res.ok && json.ok === undefined) json.ok = false;
  return json;
}

export const nidoApi = {
  state: async (): Promise<DashboardState | null> => {
    const res = await fetch("/eve/v1/nido/state", { headers: householdHeader() });
    return res.ok ? ((await res.json()) as DashboardState) : null;
  },
  propose: (as: MemberId, changes: MandateChanges, merge = false) => post("/mandate/propose", { changes, merge }, as),
  sign: (as: MemberId, draftId: string) => post("/mandate/sign", { draftId }, as),
  discard: (as: MemberId) => post("/mandate/discard", {}, as),
  togglePause: (as: MemberId) => post("/mandate/toggle", {}, as),
  decideExpense: (as: MemberId, expenseId: string, decision: "approve" | "reject") =>
    post("/expenses/decision", { expenseId, decision }, as),
  syncBelo: (transactionId: string) => post("/belo/sync", { transactionId }),
  reset: async (phase: MonthPhase, full = false): Promise<DashboardState | null> => {
    const res = await fetch("/eve/v1/nido/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...householdHeader() },
      body: JSON.stringify({ phase, full }),
    });
    return res.ok ? ((await res.json()) as DashboardState) : null;
  },
};

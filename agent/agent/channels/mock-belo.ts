import { defineChannel, GET, POST } from "eve/channels";
import { decideTransaction, handleMockMcp, pendingApprovals, withMockState } from "../adapters/mock-belo.js";
import { observeBeloStatus } from "../adapters/household.js";
import { hasRemoteStore, normalizeHouseholdId } from "../adapters/kv.js";
import { withHousehold, readDb } from "../adapters/store.js";

/**
 * Simulador de belo expuesto por el agente:
 * - POST /eve/v1/mock-belo/mcp: el MCP que usan las conexiones `belo-real` (en modo demo) y `belo-partner`.
 * - /eve/v1/mock-belo/api/*: la "app de belo" simulada (el teléfono de cada integrante en la interfaz).
 * El hogar viene del header X-Nido-Household (un hogar por visitante en la demo publicada).
 */
const household = (request: Request) => request.headers.get("x-nido-household");

function scoped(handler: (request: Request) => Promise<Response>) {
  return (request: Request) => hasRemoteStore && !normalizeHouseholdId(household(request))
    ? Promise.resolve(Response.json({ ok: false, error: "Falta el identificador del hogar." }, { status: 400 }))
    : handler(request);
}

export default defineChannel({
  routes: [
    POST("/eve/v1/mock-belo/mcp", scoped(handleMockMcp)),

    GET("/eve/v1/mock-belo/api/pending", scoped(request =>
      withMockState(household(request), (state) => Response.json({ pending: pendingApprovals(state) }), true))),

    POST("/eve/v1/mock-belo/api/decide/:id", scoped(async (request) => {
      const id = decodeURIComponent(new URL(request.url).pathname.split("/").pop() ?? "");
      const body = (await request.json().catch(() => ({}))) as { decision?: string };
      const decision = body?.decision;
      if (decision !== "approve" && decision !== "reject") {
        return Response.json({ ok: false, error: "Elegí aprobar o rechazar." }, { status: 400 });
      }
      const member = request.headers.get("x-nido-user");
      if (member !== "deyvi" && member !== "daniela") {
        return Response.json({ ok: false, error: "Seleccioná el teléfono del titular." }, { status: 401 });
      }
      const householdId = normalizeHouseholdId(household(request));
      return withHousehold(householdId, () => withMockState(householdId, (state) => {
        const current = state.txs[id];
        if (!current) return Response.json({ ok: false, error: "La operación ya no está disponible." }, { status: 404 });
        if (current.accountId !== member) return Response.json({ ok: false, error: "Esta autorización corresponde al otro titular." }, { status: 403 });
        const tx = decideTransaction(state, id, decision);
        if (!tx) return Response.json({ ok: false, error: "Esta cotización aún no espera autorización." }, { status: 409 });
        if (readDb().previews[id]?.accountId === member) {
          observeBeloStatus({ transactionId: id, rawStatus: tx.status, source: "app belo (simulada)" });
        }
        return Response.json({ ok: true, tx });
      }));
    })),
  ],
});

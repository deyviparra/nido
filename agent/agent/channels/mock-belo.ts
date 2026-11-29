import { defineChannel, GET, POST } from "eve/channels";
import { decideTransaction, handleMockMcp, pendingApprovals, withMockState } from "../adapters/mock-belo.js";

/**
 * Simulador de belo expuesto por el agente:
 * - POST /eve/v1/mock-belo/mcp: el MCP que usan las conexiones `belo-real` (en modo demo) y `belo-partner`.
 * - /eve/v1/mock-belo/api/*: la "app de belo" simulada (el teléfono de cada integrante en la interfaz).
 * El hogar viene del header X-Nido-Household (un hogar por visitante en la demo publicada).
 */
const household = (request: Request) => request.headers.get("x-nido-household");

export default defineChannel({
  routes: [
    POST("/eve/v1/mock-belo/mcp", (request) => handleMockMcp(request)),

    GET("/eve/v1/mock-belo/api/pending", (request) =>
      withMockState(household(request), (state) => Response.json({ pending: pendingApprovals(state) })),
    ),

    POST("/eve/v1/mock-belo/api/decide/:id", async (request) => {
      const id = decodeURIComponent(new URL(request.url).pathname.split("/").pop() ?? "");
      const body = (await request.json().catch(() => ({}))) as { decision?: string };
      const decision = body.decision === "reject" ? "reject" : "approve";
      return withMockState(household(request), (state) => {
        const tx = decideTransaction(state, id, decision);
        return tx
          ? Response.json({ ok: true, tx })
          : Response.json({ ok: false, error: "Transaction not found" }, { status: 404 });
      });
    }),
  ],
});

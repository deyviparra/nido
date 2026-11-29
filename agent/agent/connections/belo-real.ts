import { defineMcpClientConnection } from "eve/connections";
import { toolOutput } from "eve/tools";
import { getBeloAccessToken } from "../adapters/belo-oauth.js";
import { isRealBelo, mockBeloMcpUrl } from "../adapters/belo-mode.js";
import {
  createBeloApprovalPolicy,
  filterBeloToolOutput,
  householdFromSession,
  recallCall,
} from "../adapters/policy-bridge.js";
import { withHousehold } from "../adapters/store.js";

const USE_REAL_BELO = isRealBelo();

/**
 * Conexión MCP de Deyvi (integrante 1 del hogar).
 * - Por defecto en pruebas locales apunta al simulador alineado 1:1 al contrato real (canal `mock-belo` del agente)
 *   para poder probar transferencias sin mover fondos reales ni requerir belotags de producción.
 * - Con `BELO_USE_REAL_MCP=true` conecta directo en vivo a https://b2b.belo.app/mcp con OAuth real.
 */
export default defineMcpClientConnection({
  url: USE_REAL_BELO ? "https://b2b.belo.app/mcp" : (mockBeloMcpUrl()),
  description:
    "Cuenta de belo de Deyvi (integrante 1 del hogar): saldos (solo en su chat privado), cotizaciones y confirmaciones de pagos del hogar.",
  protocolVersionDiscovery: false,
  ...(USE_REAL_BELO
    ? {
        auth: {
          principalType: "app" as const,
          getToken: getBeloAccessToken,
        },
      }
    : {
        headers: ({ session }: { session: unknown }) => ({
          "X-Belo-Account": "deyvi",
          "X-Nido-Household": householdFromSession(session) ?? "local",
        }),
      }),
  tools: {
    block: [
      "belo_list_contacts",
      "belo_get_contact",
      "belo_get_deposit_addresses",
      "belo_get_vault",
    ],
  },
  approval: createBeloApprovalPolicy("deyvi"),
  toolCall: {
    toModelOutput: async (output, { callId, toolName }) => {
      const call = await recallCall(callId);
      const filtered = await withHousehold(call.householdId, () =>
        filterBeloToolOutput({
          accountId: "deyvi",
          toolName,
          output,
          caller: call.caller,
          callId,
          expenseId: call.expenseId,
        }),
      );
      return toolOutput.json(filtered);
    },
  },
});

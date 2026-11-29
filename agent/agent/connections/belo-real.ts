import { defineMcpClientConnection } from "eve/connections";
import { toolOutput } from "eve/tools";
import { getBeloAccessToken } from "../adapters/belo-oauth.js";
import { isRealBelo } from "../adapters/belo-mode.js";
import {
  createBeloApprovalPolicy,
  filterBeloToolOutput,
  getCallerForCallId,
} from "../adapters/policy-bridge.js";

const USE_REAL_BELO = isRealBelo();

/**
 * Conexión MCP de Deyvi (integrante 1 del hogar).
 * - Por defecto en pruebas locales apunta al simulador alineado 1:1 al contrato real (http://localhost:3101/mcp)
 *   para poder probar transferencias sin mover fondos reales ni requerir belotags de producción.
 * - Con `BELO_USE_REAL_MCP=true` conecta directo en vivo a https://b2b.belo.app/mcp con OAuth real.
 */
export default defineMcpClientConnection({
  url: USE_REAL_BELO ? "https://b2b.belo.app/mcp" : (process.env.BELO_PARTNER_MCP_URL ?? "http://localhost:3101/mcp"),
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
        headers: {
          "X-Belo-Account": "deyvi",
        },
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
    toModelOutput: (output, { callId, toolName }) => {
      const caller = getCallerForCallId(callId);
      const filtered = filterBeloToolOutput({
        accountId: "deyvi",
        toolName,
        output,
        caller,
        callId,
      });
      return toolOutput.json(filtered);
    },
  },
});

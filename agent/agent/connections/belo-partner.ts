import { defineMcpClientConnection } from "eve/connections";
import { toolOutput } from "eve/tools";
import {
  createBeloApprovalPolicy,
  filterBeloToolOutput,
  getCallerForCallId,
} from "../adapters/policy-bridge.js";

/**
 * Conexión MCP de la pareja (Daniela, integrante 2 del hogar).
 * En la demo con 1 belotag real apunta al simulador alineado 1:1 al contrato real de Belo
 * (BELO_PARTNER_MCP_URL, por defecto http://localhost:3101/mcp).
 * En producción se reemplaza por el OAuth real del segundo integrante.
 */
export default defineMcpClientConnection({
  url: process.env.BELO_PARTNER_MCP_URL ?? "http://localhost:3101/mcp",
  description:
    "Cuenta de belo de Daniela (integrante 2 del hogar, simulada en esta demo): saldos (solo en su chat privado), cotizaciones y confirmaciones de pagos del hogar.",
  protocolVersionDiscovery: false,
  headers: {
    "X-Belo-Account": "daniela",
  },
  tools: {
    block: [
      "belo_list_contacts",
      "belo_get_contact",
      "belo_get_deposit_addresses",
      "belo_get_vault",
    ],
  },
  approval: createBeloApprovalPolicy("daniela"),
  toolCall: {
    toModelOutput: (output, { callId, toolName }) => {
      const caller = getCallerForCallId(callId);
      const filtered = filterBeloToolOutput({
        accountId: "daniela",
        toolName,
        output,
        caller,
        callId,
      });
      return toolOutput.json(filtered);
    },
  },
});

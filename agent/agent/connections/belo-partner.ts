import { mockBeloMcpUrl } from "../adapters/belo-mode.js";
import { defineMcpClientConnection } from "eve/connections";
import { toolOutput } from "eve/tools";
import {
  createBeloApprovalPolicy,
  filterBeloToolOutput,
  householdFromSession,
  recallCall,
} from "../adapters/policy-bridge.js";
import { withHousehold } from "../adapters/store.js";

/**
 * Conexión MCP de la pareja (Daniela, integrante 2 del hogar).
 * En la demo con 1 belotag real apunta al simulador alineado 1:1 al contrato real de Belo
 * (canal `mock-belo` del propio agente; ver mockBeloMcpUrl).
 * En producción se reemplaza por el OAuth real del segundo integrante.
 */
export default defineMcpClientConnection({
  url: mockBeloMcpUrl(),
  description:
    "Cuenta de belo de Daniela (integrante 2 del hogar, simulada en esta demo): saldos (solo en su chat privado), cotizaciones y confirmaciones de pagos del hogar.",
  protocolVersionDiscovery: false,
  // El simulador separa los saldos y cotizaciones por hogar (un hogar por visitante en la demo publicada).
  headers: ({ session }) => ({
    "X-Belo-Account": "daniela",
    "X-Nido-Household": householdFromSession(session) ?? "local",
  }),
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
    toModelOutput: async (output, { callId, toolName }) => {
      const call = await recallCall(callId);
      const filtered = await withHousehold(call.householdId, () =>
        filterBeloToolOutput({
          accountId: "daniela",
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

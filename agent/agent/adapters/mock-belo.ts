import crypto from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { hasRemoteStore, kvGet, kvSet, normalizeHouseholdId, withHouseholdTransaction } from "./kv.js";

/**
 * Simulador de belo: replica nombres y contratos de las tools del MCP real (b2b.belo.app/mcp).
 * Corre dentro del agente (canal `mock-belo`) para que la demo publicada sea un solo servicio.
 * Cada hogar tiene sus propios saldos y transacciones: en la demo publicada se guardan en Postgres.
 */
export type MockAccountId = "deyvi" | "daniela";

export interface MockTx {
  id: string;
  accountId: MockAccountId;
  type: "transfer" | "swap";
  status: "preview" | "awaiting_approval" | "success" | "failed";
  amount: string;
  currency: string;
  address?: string;
  addressType?: string;
  fee: string;
  debits: Array<{ currency: string; amount: string }>;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  approval: { status: string; expiresAt: string | null } | null;
}

export interface MockState {
  balances: Record<MockAccountId, Record<string, number>>;
  txs: Record<string, MockTx>;
}

function initialState(): MockState {
  return {
    balances: {
      // BTC: moneda personal NO autorizada en el acuerdo (Shadow la protege)
      deyvi: { USDC: 1450.0, USDT: 320.0, ARGt: 1250000.0, BTC: 0.042 },
      daniela: { USDC: 640.0, USDT: 180.0, ARGt: 450000.0, BTC: 0.015 },
    },
    txs: {},
  };
}

const localStates = new Map<string, MockState>();

/** Carga el estado del simulador para un hogar, corre `fn` y guarda los cambios. */
export async function withMockState<T>(rawHousehold: unknown, fn: (state: MockState) => T | Promise<T>, readOnly = false): Promise<T> {
  const household = normalizeHouseholdId(rawHousehold) ?? "local";
  if (!hasRemoteStore) {
    let state = localStates.get(household);
    if (!state) localStates.set(household, (state = initialState()));
    return await fn(state);
  }
  const key = `mock:${household}`;
  if (readOnly) return fn((await kvGet<MockState>(key)) ?? initialState());
  return withHouseholdTransaction(household, async () => {
    const state = (await kvGet<MockState>(key)) ?? initialState();
    const before = JSON.stringify(state);
    const result = await fn(state);
    if (JSON.stringify(state) !== before) await kvSet(key, state);
    return result;
  });
}

export function pendingApprovals(state: MockState): MockTx[] {
  return Object.values(state.txs).filter((t) => t.status === "awaiting_approval");
}

/** Restablece las dos cuentas de prueba cuando se reinicia el escenario completo del hogar. */
export function resetMockState(state: MockState): void {
  Object.assign(state, initialState());
}

export function previewMockTransfer(
  state: MockState,
  accountId: MockAccountId,
  { address, addressType, quoteAmount, currency }: { address: string; addressType: string; quoteAmount: string; currency: string },
): MockTx {
  const id = crypto.randomUUID();
  const now = Date.now();
  const amt = Number.parseFloat(quoteAmount);
  const fee = addressType === "BELOTAG" || addressType === "EMAIL" ? "0.00" : (amt * 0.005).toFixed(2);
  const debits = [{ currency, amount: (amt + Number.parseFloat(fee)).toFixed(2) }];
  const tx: MockTx = {
    id,
    accountId,
    type: "transfer",
    status: "preview",
    amount: amt.toFixed(2),
    currency,
    address,
    addressType,
    fee,
    debits,
    expiresAt: new Date(now + 15 * 60_000).toISOString(),
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
    approval: null,
  };
  state.txs[id] = tx;
  return tx;
}

export function confirmMockTransfer(tx: MockTx): MockTx {
  if (tx.status !== "preview") return tx;
  if (Date.parse(tx.expiresAt) <= Date.now()) {
    tx.status = "failed";
    tx.approval = { status: "expired", expiresAt: tx.expiresAt };
  } else {
    tx.status = "awaiting_approval";
    tx.approval = { status: "awaiting", expiresAt: tx.expiresAt };
  }
  tx.updatedAt = new Date().toISOString();
  return tx;
}

/** Solo un pedido confirmado y vigente admite una decisión. Las repeticiones no vuelven a debitar. */
export function decideTransaction(state: MockState, id: string, decision: "approve" | "reject"): MockTx | null {
  const tx = state.txs[id];
  if (!tx || tx.status === "preview") return null;
  if (tx.status !== "awaiting_approval") return tx;

  const balances = state.balances[tx.accountId];
  const expired = Date.parse(tx.expiresAt) <= Date.now();
  const enough = tx.debits.every(d => Number(d.amount) > 0 && (balances[d.currency] ?? 0) >= Number(d.amount));
  if (decision === "approve" && !expired && enough) {
    for (const debit of tx.debits) {
      balances[debit.currency] = Number((balances[debit.currency] - Number(debit.amount)).toFixed(8));
    }
    tx.status = "success";
    tx.approval = { status: "approved", expiresAt: tx.expiresAt };
  } else {
    tx.status = "failed";
    const status = expired ? "expired" : decision === "reject" ? "rejected" : "insufficient_funds";
    tx.approval = { status, expiresAt: tx.expiresAt };
  }
  tx.updatedAt = new Date().toISOString();
  return tx;
}

/** Atiende una petición MCP (Streamable HTTP, sin sesión) para una cuenta del hogar. */
export async function handleMockMcp(request: Request): Promise<Response> {
  const raw = (request.headers.get("x-belo-account") ?? "daniela").toLowerCase();
  const accountId: MockAccountId = raw === "deyvi" ? "deyvi" : "daniela";
  return withMockState(request.headers.get("x-nido-household"), async (state) => {
    const server = createAccountMcpServer(accountId, state);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    try {
      return await transport.handleRequest(request);
    } finally {
      await transport.close().catch(() => {});
      await server.close().catch(() => {});
    }
  });
}

function createAccountMcpServer(accountId: MockAccountId, state: MockState): McpServer {
  const server = new McpServer({ name: `belo-mock-${accountId}`, version: "0.1.0" });
  const balances = state.balances[accountId];
  const txs = state.txs;

  server.tool("belo_get_balances", "Available balance per currency (local mock).", {}, async () => {
    const rows =
      accountId === "deyvi"
        ? [
            { currencyCode: "USDC", name: "USD Coin", type: "crypto", decimals: 6, available: balances.USDC.toFixed(2), earned: { total: "28.40", today: "0.21", month: "6.12" }, yield: { rate: "5.20%" } },
            { currencyCode: "ARGt", name: "Peso Argentino", type: "fiat", decimals: 2, available: balances.ARGt.toFixed(2), earned: { total: "38200.00", today: "1150.00", month: "26400.00" }, yield: { rate: "34.00%" } },
            { currencyCode: "USDT", name: "Tether", type: "crypto", decimals: 6, available: balances.USDT.toFixed(2), earned: { total: "7.20", today: "0.05", month: "1.35" }, yield: { rate: "5.20%" } },
            { currencyCode: "BTC", name: "Bitcoin", type: "crypto", decimals: 8, available: balances.BTC.toFixed(8), earned: { total: "0.00", today: "0.00", month: "0.00" } },
          ]
        : [
            { currencyCode: "USDC", name: "USD Coin", type: "crypto", decimals: 6, available: balances.USDC.toFixed(2), earned: { total: "14.20", today: "0.09", month: "2.75" }, yield: { rate: "5.20%" } },
            { currencyCode: "USDT", name: "Tether", type: "crypto", decimals: 6, available: balances.USDT.toFixed(2), earned: { total: "4.10", today: "0.02", month: "0.78" }, yield: { rate: "5.20%" } },
            { currencyCode: "ARGt", name: "Peso Argentino", type: "fiat", decimals: 2, available: balances.ARGt.toFixed(2), earned: { total: "12000.00", today: "420.00", month: "9500.00" }, yield: { rate: "34.00%" } },
            { currencyCode: "BTC", name: "Bitcoin", type: "crypto", decimals: 8, available: balances.BTC.toFixed(8), earned: { total: "0.00", today: "0.00", month: "0.00" } },
          ];
    return { content: [{ type: "text" as const, text: JSON.stringify({ data: rows }) }] };
  });

  server.tool("belo_list_vaults", "Savings vaults (read-only).", {}, async () => ({
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          data: [
            {
              id: accountId === "deyvi" ? "8001" : "9001",
              currencyCode: "USDC",
              details: {
                name: accountId === "deyvi" ? "Ahorro personal Deyvi" : "Viaje personal Daniela",
                icon: null,
                cover: null,
                description: "Ahorro privado",
                goalAmount: "1500.00",
              },
              balance: accountId === "deyvi" ? "820.00" : "420.00",
              isYieldActive: true,
              rate: "5.20%",
            },
          ],
        }),
      },
    ],
  }));

  server.tool("belo_list_transactions", "Account transactions.", {}, async () => {
    const ownTxs = Object.values(txs).filter((t) => t.accountId === accountId);
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({
            data: [
              {
                id: accountId === "deyvi" ? "22222222-2222-4222-8222-222222222222" : "11111111-1111-4111-8111-111111111111",
                type: "transfer",
                status: "success",
                amount: "45.00",
                currency: "USDC",
                metadata: { address: "compra.privada", addressType: "BELOTAG" },
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              ...ownTxs,
            ],
            pagination: { total: ownTxs.length + 1, limit: 20, currentPage: 1, nextPage: null, prevPage: null },
          }),
        },
      ],
    };
  });

  server.tool(
    "belo_get_transaction",
    "One transaction by UUID.",
    { transactionId: z.string().uuid() },
    async ({ transactionId }) => {
      const tx = txs[transactionId];
      if (!tx || tx.accountId !== accountId) {
        return { isError: true, content: [{ type: "text" as const, text: `Transaction ${transactionId} not_found` }] };
      }
      return { content: [{ type: "text" as const, text: JSON.stringify(tx) }] };
    },
  );

  server.tool(
    "belo_preview_transfer",
    "Preview a transfer (step 1 of 2).",
    {
      address: z.string().min(1),
      addressType: z.string().min(1),
      quoteAmount: z.string().regex(/^\d+(\.\d+)?$/),
      currency: z.string().min(1),
      quoteCurrency: z.string().optional(),
    },
    async ({ address, addressType, quoteAmount, currency }) => {
      const tx = previewMockTransfer(state, accountId, { address, addressType, quoteAmount, currency });
      return { content: [{ type: "text" as const, text: JSON.stringify(tx) }] };
    },
  );

  server.tool(
    "belo_confirm_transfer",
    "Confirm a transfer (step 2 of 2).",
    { transactionId: z.string().uuid(), waitForApproval: z.boolean().optional() },
    async ({ transactionId }) => {
      const tx = txs[transactionId];
      if (!tx || tx.accountId !== accountId) {
        return { isError: true, content: [{ type: "text" as const, text: `Transaction ${transactionId} not_found` }] };
      }
      confirmMockTransfer(tx);
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              id: tx.id,
              status: tx.status,
              approvalExpiresAt: tx.expiresAt,
            }),
          },
        ],
      };
    },
  );

  return server;
}


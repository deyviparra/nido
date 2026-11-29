import http from "node:http";
import crypto from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const PORT = Number(process.env.PORT ?? 3101);
const BASE_URL = process.env.BASE_URL ?? `http://localhost:${PORT}`;

type MockAccountId = "deyvi" | "daniela";

interface MockTx {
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

const accountBalances: Record<MockAccountId, Record<string, number>> = {
  deyvi: {
    USDC: 1450.0,
    USDT: 320.0,
    ARGt: 1250000.0,
    BTC: 0.042, // Moneda personal NO autorizada en el acuerdo (Shadow la protege)
  },
  daniela: {
    USDC: 640.0,
    USDT: 180.0,
    ARGt: 450000.0,
    BTC: 0.015,
  },
};

const txs: Record<string, MockTx> = {};

function createAccountMcpServer(accountId: MockAccountId): McpServer {
  const server = new McpServer({ name: `belo-mock-${accountId}`, version: "0.1.0" });
  const balances = accountBalances[accountId];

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
      txs[id] = tx;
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
      tx.status = "awaiting_approval";
      tx.approval = { status: "awaiting", expiresAt: tx.expiresAt };
      tx.updatedAt = new Date().toISOString();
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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", BASE_URL);
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept, Mcp-Session-Id, X-Belo-Account");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "belo-local-mock", accounts: ["deyvi", "daniela"] }));
    return;
  }

  if (url.pathname === "/api/pending" && req.method === "GET") {
    const pending = Object.values(txs).filter((t) => t.status === "awaiting_approval");
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ pending }));
    return;
  }

  if (url.pathname.startsWith("/api/tx/") && req.method === "GET") {
    const id = decodeURIComponent(url.pathname.replace("/api/tx/", "").trim());
    const tx = txs[id];
    res.writeHead(tx ? 200 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify(tx ?? { ok: false, error: "Transaction not found" }));
    return;
  }

  if (url.pathname.startsWith("/api/decide/") && req.method === "POST") {
    const id = url.pathname.replace("/api/decide/", "").trim();
    const tx = txs[id];
    if (!tx) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "Transaction not found" }));
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = chunks.length ? (JSON.parse(Buffer.concat(chunks).toString("utf8")) as { decision?: string }) : {};
    const decision = body.decision === "reject" ? "reject" : "approve";
    if (decision === "approve") {
      const bal = accountBalances[tx.accountId];
      bal[tx.currency] = Math.max(0, (bal[tx.currency] ?? 0) - Number.parseFloat(tx.amount));
      tx.status = "success";
      tx.approval = { status: "approved", expiresAt: tx.expiresAt };
    } else {
      tx.status = "failed";
      tx.approval = { status: "rejected", expiresAt: tx.expiresAt };
    }
    tx.updatedAt = new Date().toISOString();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, tx }));
    return;
  }

  if (url.pathname === "/mcp" && req.method === "POST") {
    const rawAccount = String(req.headers["x-belo-account"] ?? "daniela").toLowerCase();
    const accountId: MockAccountId = rawAccount === "deyvi" ? "deyvi" : "daniela";
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
    const mcp = createAccountMcpServer(accountId);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      transport.close().catch(() => {});
      mcp.close().catch(() => {});
    });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
    return;
  }

  res.writeHead(404);
  res.end("Not found");
});

server.listen(PORT, () => {
  console.log(`[belo-local-mock] escuchando en ${BASE_URL}/mcp (cuentas: deyvi, daniela)`);
});

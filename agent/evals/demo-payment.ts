import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import channel from "../agent/channels/nido-api.js";
import simulator from "../agent/channels/mock-belo.js";
import { appendAudit, readDb } from "../agent/adapters/store.js";
import { withMockState } from "../agent/adapters/mock-belo.js";
import type { MemberId } from "../agent/domain/types.js";

function demo() {
  const household = randomUUID();
  const request = async (path: string, body?: unknown, member: MemberId = "deyvi") => {
    const route = [...channel.routes!, ...simulator.routes!].find(r =>
      r.transport === "http" && (r.path === path || (r.path.endsWith("/decide/:id") && path.startsWith(r.path.slice(0, -3)))),
    );
    if (!route || route.transport !== "http") throw new Error(`No hay handler para ${path}`);
    const req = new Request(`http://localhost${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "x-nido-household": household, "x-nido-user": member, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const res = await (route.handler as (r: Request) => Promise<Response>)(req);
    return { status: res.status, data: await res.json() };
  };
  const nido = (path: string, body?: unknown, member?: MemberId) => request(`/eve/v1/nido/${path}`, body, member);
  const payment = (body: unknown) => nido("demo/payment", body);
  const sign = async () => {
    const proposal = await nido("mandate/propose", { changes: {} });
    const draftId = proposal.data.state.draft.id;
    assert.equal((await nido("mandate/discard", { draftId: "propuesta-anterior" })).status, 409);
    assert.equal((await nido("mandate/sign", { draftId })).data.state.mandate.status, "draft");
    assert.equal((await nido("mandate/sign", { draftId }, "daniela")).data.state.mandate.status, "active");
    for (const paused of [true, true, false]) {
      assert.equal((await nido("mandate/toggle", { paused })).data.state.mandate.status, paused ? "paused" : "active");
    }
  };
  const decide = (id: string, body: unknown, member: MemberId) => request(`/eve/v1/mock-belo/api/decide/${id}`, body, member);
  return { household, nido, payment, sign, decide };
}

export const demoPaymentCases = [
  {
    name: "Recorrido sin modelo: dos firmas, cotización, aprobación del titular y un solo débito ante reintentos",
    run: async () => {
      const { household, nido, payment, sign, decide } = demo();
      await nido("reset", { full: true });
      assert.equal((await payment({ action: "start", scenario: "groceries" })).status, 409);
      await sign();
      const before = (await nido("state")).data.split.totalSpentUsd;
      const { data, status } = await payment({ action: "start", scenario: "groceries" });
      assert.equal(status, 200);
      const { expenseId, quote } = data;
      const expense = readDb().expenses.find(e => e.id === expenseId)!;
      const payer = expense.payer;
      const partner = payer === "deyvi" ? "daniela" : "deyvi";
      assert.equal(expense.demoScenario, "groceries");
      assert.equal(quote.amount, "32.50");
      assert.equal(quote.destination, "super.barrio");
      assert.equal((await payment({ action: "quote", expenseId })).data.quote.transactionId, quote.transactionId);
      assert.equal((await decide(quote.transactionId, { decision: "approve" }, payer)).status, 409);
      assert.equal((await payment({ action: "confirm", expenseId })).data.state.split.totalSpentUsd, before);
      assert.equal((await decide(quote.transactionId, {}, payer)).status, 400);
      assert.equal((await decide(quote.transactionId, { decision: "approve" }, partner)).status, 403);
      const balance = () => withMockState(household, s => s.balances[payer].USDC);
      const initial = await balance();
      await Promise.all([decide(quote.transactionId, { decision: "approve" }, payer), decide(quote.transactionId, { decision: "approve" }, payer)]);
      assert.equal(await balance(), initial - 32.5);
      const synced = await nido("belo/sync", { transactionId: quote.transactionId });
      assert.equal(synced.data.state.expenses[0].state, "CONFIRMADO");
      assert.equal(synced.data.state.split.totalSpentUsd, Number((before + 32.5).toFixed(2)));
      assert.equal((await payment({ action: "start", scenario: "groceries" })).status, 409);
      assert.equal(await balance(), initial - 32.5);
    },
  },
  {
    name: "Pago grande: aprobación de la pareja, renovación del precio vencido y rechazo en el teléfono",
    run: async () => {
      const { household, nido, payment, sign, decide } = demo();
      await nido("reset", { full: true });
      await sign();
      const start = await payment({ action: "start", scenario: "furniture" });
      const expenseId = start.data.expenseId;
      const expense = readDb().expenses.find(e => e.id === expenseId)!;
      assert.equal(expense.state, "ESPERANDO_PAREJA");
      assert.equal(start.data.quote, undefined);
      assert.equal((await payment({ action: "quote", expenseId })).status, 409);
      const partner = expense.payer === "deyvi" ? "daniela" : "deyvi";
      const decision = { expenseId, decision: "approve" };
      assert.equal((await nido("expenses/decision", decision, expense.payer)).status, 403);
      assert.equal((await nido("expenses/decision", decision, partner)).status, 200);
      const first = (await payment({ action: "quote", expenseId })).data.quote.transactionId;
      const expired = new Date(Date.now() - 1).toISOString();
      await withMockState(household, s => { s.txs[first].expiresAt = expired; });
      readDb().previews[first].expiresAt = expired;
      assert.equal((await payment({ action: "confirm", expenseId })).status, 409);
      const second = (await payment({ action: "quote", expenseId })).data.quote.transactionId;
      assert.notEqual(first, second);
      await withMockState(household, s => { s.txs[first].status = "failed"; });
      assert.equal((await nido("belo/sync", { transactionId: first })).data.state.expenses[0].state, "COTIZADO");
      const pending = await payment({ action: "confirm", expenseId });
      assert.equal(pending.data.state.expenses[0].state, "ESPERANDO_BELO");
      await decide(second, { decision: "reject" }, expense.payer);
      assert.equal(readDb().expenses.find(e => e.id === expenseId)?.state, "RECHAZADO");
      assert.equal((await nido("state")).data.split.totalSpentUsd, pending.data.state.split.totalSpentUsd);
    },
  },
  {
    name: "Reanudar después de pausa, destino retirado y rechazo sin reusar la cotización anterior",
    run: async () => {
      const { household, nido, payment, sign, decide } = demo();
      await nido("reset", { full: true });
      await sign();
      const start = () => payment({ action: "start", scenario: "groceries" });
      const signChanges = async (changes: unknown) => {
        const proposal = await nido("mandate/propose", { changes });
        const draftId = proposal.data.state.draft.id;
        await nido("mandate/sign", { draftId });
        await nido("mandate/sign", { draftId }, "daniela");
      };
      const first = (await start()).data;
      await nido("mandate/toggle", {});
      assert.equal(readDb().expenses[0].state, "BLOQUEADO");
      await nido("mandate/toggle", {});
      assert.equal((await payment({ action: "confirm", expenseId: first.expenseId })).status, 409);
      const second = (await start()).data;
      assert.notEqual(second.quote.transactionId, first.quote.transactionId);
      await signChanges({ removeRecipientIds: ["wl_super"] });
      assert.equal(readDb().expenses[0].state, "BLOQUEADO");
      assert.match(readDb().expenses[0].reason!, /destinos del hogar/);
      assert.equal((await payment({ action: "confirm", expenseId: second.expenseId })).status, 409);
      assert.equal((await start()).status, 409);
      await signChanges({ addRecipients: [{ label: "Súper", address: "super.barrio" }] });
      const third = (await start()).data;
      await payment({ action: "confirm", expenseId: third.expenseId });
      await decide(third.quote.transactionId, { decision: "reject" }, readDb().expenses[0].payer);
      assert.equal(readDb().expenses[0].state, "RECHAZADO");
      const fourth = await start();
      assert.equal(fourth.status, 200);
      assert.notEqual(fourth.data.quote.transactionId, third.quote.transactionId);
      assert.equal((await withMockState(household, s => Object.values(s.txs).filter(tx => tx.status === "success").length)), 0);
    },
  },
  {
    name: "Demo aislada: protege el historial real, limpia autorizaciones al reiniciar y filtra la bitácora privada",
    run: async () => {
      const { household, nido, payment, sign } = demo();
      await nido("reset", { full: true });
      await sign();
      const start = await payment({ action: "start", scenario: "groceries" });
      await payment({ action: "confirm", expenseId: start.data.expenseId });
      process.env.BELO_USE_REAL_MCP = "true";
      try {
        assert.equal((await payment({ action: "start", scenario: "furniture" })).status, 403);
        assert.equal((await nido("reset", { full: true })).status, 403);
        assert.equal(readDb().expenses[0].state, "ESPERANDO_BELO");
      } finally { delete process.env.BELO_USE_REAL_MCP; }
      appendAudit({ channel: "private", caller: "deyvi", action: "PRIVATE_MARKER", actor: "JUEZ", severity: "info", detail: "Privado" });
      assert.ok(!(await nido("state")).data.auditLog.some((a: { action: string }) => a.action === "PRIVATE_MARKER"));
      process.env.NIDO_DEMO_REAL_DESTINATION = "posterior.a.la.firma";
      try {
        await nido("reset", { phase: "mid" });
        assert.equal(readDb().mandate.status, "active");
        assert.ok(!readDb().mandate.whitelist.some(w => w.address === "posterior.a.la.firma"));
        assert.equal(await withMockState(household, s => Object.keys(s.txs).length), 0);
      } finally { delete process.env.NIDO_DEMO_REAL_DESTINATION; }
    },
  },
];

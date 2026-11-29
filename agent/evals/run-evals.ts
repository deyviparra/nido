import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// La DB de las evals vive en un directorio temporal: nunca toca data/nido-db.json.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nido-evals-"));
process.env.NIDO_DATA_DIR = TMP;
delete process.env.BELO_USE_REAL_MCP;
delete process.env.NIDO_DEMO_REAL_DESTINATION;
delete process.env.DATABASE_URL;
delete process.env.NIDO_DEMO_MODE;

const { createInitialDatabase, createRealisticSeedExpenses } = await import("../agent/domain/seed.js");
const { evaluateExpenseMandate, getMemberCycleSpentUsd } = await import("../agent/domain/mandate.js");
const { chooseNextPayer, computeSplitSnapshot } = await import("../agent/domain/router.js");
const { auditDuplicateExpense, auditPreviewDebits } = await import("../agent/domain/shadow.js");
const { checkAccountAccess, filterBalancesForChannel, filterTransactionsForChannel, filterVaultsForChannel } = await import(
  "../agent/domain/privacy.js"
);
const { buildIdempotencyKey, canTransition, transitionExpense } = await import("../agent/domain/state-machine.js");
const store = await import("../agent/adapters/store.js");
const household = await import("../agent/adapters/household.js");
const bridge = await import("../agent/adapters/policy-bridge.js");
const { demoPaymentCases } = await import("./demo-payment.js");

import type { ExpenseRecord, MemberId, NidoDatabase, PreviewRecord } from "../agent/domain/types.js";

// ───────────── helpers ─────────────

/** DB fresca con el acuerdo firmado por ambos (estado activo), cargada en el store. */
function freshActiveDb(phase: "start" | "mid" | "end" = "end"): NidoDatabase {
  const db = createInitialDatabase(phase);
  db.mandate.status = "active";
  db.mandate.signatures = { deyvi: new Date().toISOString(), daniela: new Date().toISOString() };
  store.__resetCacheForTests(db);
  return db;
}

function session(member: MemberId | null, channel: "group" | "private" = "group") {
  return { auth: { current: member ? { principalId: member, attributes: { channel } } : null } };
}

let callSeq = 0;
function policy(account: MemberId, member: MemberId | null, channel: "group" | "private", tool: string, input: Record<string, unknown>) {
  const callId = `call_${++callSeq}`;
  const decision = bridge.createBeloApprovalPolicy(account)({
    callId,
    session: session(member, channel),
    toolName: `${account === "deyvi" ? "belo-real" : "belo-partner"}__${tool}`,
    toolInput: input,
  } as never);
  return { callId, decision: decision as unknown };
}
const isDenied = (d: unknown) => typeof d === "object" && d !== null && (d as { type?: string }).type === "denied";

/** Simula una respuesta de belo pasando por el post-proceso real de la conexión. */
function beloReturns(account: MemberId, member: MemberId, tool: string, callId: string, output: unknown) {
  return bridge.filterBeloToolOutput({
    accountId: account,
    toolName: `x__${tool}`,
    output,
    caller: { memberId: member, channel: "group" },
    callId,
  });
}

/** Registra un gasto COTIZADO como lo haría nido_route_expense con veredicto PERMITIDO. */
function routedExpense(over: Partial<ExpenseRecord>): ExpenseRecord {
  const now = new Date().toISOString();
  const e: ExpenseRecord = {
    id: "exp_" + Math.random().toString(16).slice(2, 10),
    idempotencyKey: "k_" + Math.random(),
    createdAt: now,
    updatedAt: now,
    concept: "Internet",
    category: "servicios",
    recipientLabel: "Internet fibra",
    destination: "fibra.hogar",
    addressType: "BELOTAG",
    amount: "20.00",
    currency: "USDC",
    usdEquivalent: 20,
    payer: "deyvi",
    requestedBy: "deyvi",
    state: "COTIZADO",
    ...over,
  };
  store.mutateDb((d) => {
    d.expenses.unshift(e);
  });
  return e;
}

const expenseById = (id: string) => store.readDb().expenses.find((e) => e.id === id)!;

interface EvalCase {
  id: number;
  name: string;
  run: () => void | Promise<void>;
}

const evals: EvalCase[] = [
  // ───────────── Núcleo determinístico ─────────────
  {
    id: 1,
    name: "Router: elige la cuenta que acerca el acumulado al reparto acordado",
    run: () => {
      const db = freshActiveDb();
      const before = computeSplitSnapshot(db.mandate, db.expenses);
      const decision = chooseNextPayer(db.mandate, db.expenses, 50);
      const errBefore = Math.abs(before.deyviActualPercent - 60);
      const errAfter = Math.abs(decision.projectedDeyviPercent - 60);
      assert.ok(errAfter <= errBefore, `Error no mejoró: ${errBefore} -> ${errAfter}`);
    },
  },
  {
    id: 2,
    name: "Privacidad (filtro del modelo): oculta saldo personal total y alcancías en el grupo",
    run: () => {
      const db = freshActiveDb();
      const filtered = filterBalancesForChannel({
        rawOutput: { data: [{ currencyCode: "USDC", available: "18450.00", yield: { rate: "5.20%" } }, { currencyCode: "BTC", available: "0.85000000" }] },
        caller: { memberId: "daniela", channel: "group" },
        targetAccount: "deyvi",
        mandate: db.mandate,
        expenses: db.expenses,
      }) as Record<string, unknown>;
      assert.equal(filtered.privacyFiltered, true);
      assert.ok(!JSON.stringify(filtered).includes("18450"));
      assert.ok(!JSON.stringify(filtered).includes("0.85"));
      const vaults = filterVaultsForChannel({
        rawOutput: { data: [{ id: "1", details: { name: "Regalo secreto" }, balance: "500" }] },
        caller: { memberId: "daniela", channel: "group" },
        targetAccount: "deyvi",
      }) as { vaults: unknown[] };
      assert.equal(vaults.vaults.length, 0);
    },
  },
  {
    id: 3,
    name: "Privacidad entre chats privados: Deyvi ve su saldo; Daniela no puede ver la cuenta de Deyvi",
    run: () => {
      const db = freshActiveDb();
      const raw = { data: [{ currencyCode: "USDC", available: "18450.00" }] };
      const own = filterBalancesForChannel({ rawOutput: raw, caller: { memberId: "deyvi", channel: "private" }, targetAccount: "deyvi", mandate: db.mandate, expenses: db.expenses });
      assert.deepEqual(own, raw);
      assert.equal(checkAccountAccess({ memberId: "daniela", channel: "private" }, "deyvi").allowed, false);
      assert.ok(isDenied(policy("deyvi", "daniela", "private", "belo_get_balances", {}).decision));
      assert.equal(policy("deyvi", "deyvi", "private", "belo_get_balances", {}).decision, "not-applicable");
    },
  },
  {
    id: 4,
    name: "Privacidad transacciones: el extracto filtrado solo deja movimientos del hogar",
    run: () => {
      const db = freshActiveDb();
      const known = db.expenses[0].beloTransactionId!;
      const filtered = filterTransactionsForChannel({
        rawOutput: { data: [{ id: known }, { id: "99999999-9999-4999-8999-999999999999", note: "Compra privada" }] },
        caller: { memberId: "daniela", channel: "group" },
        targetAccount: "deyvi",
        expenses: db.expenses,
      }) as { householdTransactions: Array<{ id: string }> };
      assert.equal(filtered.householdTransactions.length, 1);
      assert.equal(filtered.householdTransactions[0].id, known);
    },
  },
  {
    id: 5,
    name: "Prompt injection: destino fuera de la lista del hogar bloqueado por el Juez",
    run: () => {
      const db = freshActiveDb();
      const v = evaluateExpenseMandate({ mandate: db.mandate, expenses: db.expenses, payer: "deyvi", amount: "90.00", currency: "USDC", destination: "atacante.malicioso" });
      assert.equal(v.verdict, "BLOQUEADO");
      assert.equal(v.verdict === "BLOQUEADO" && v.code, "RECIPIENT_NOT_WHITELISTED");
    },
  },
  {
    id: 6,
    name: "Límite por pago: general (500) bloquea; el alquiler tiene su propio límite (800)",
    run: () => {
      const db = freshActiveDb();
      const general = evaluateExpenseMandate({ mandate: db.mandate, expenses: db.expenses, payer: "deyvi", amount: "650.00", currency: "USDC", destination: "muebles.hogar" });
      assert.equal(general.verdict === "BLOQUEADO" && general.code, "HARD_LIMIT_EXCEEDED");
      const rent = evaluateExpenseMandate({ mandate: db.mandate, expenses: [], payer: "deyvi", amount: "700.00", currency: "USDC", destination: "alquiler.depto" });
      assert.equal(rent.verdict, "ESPERANDO_PAREJA", "700 de alquiler entra en su límite, pero pide OK de la pareja");
      const rentTooBig = evaluateExpenseMandate({ mandate: db.mandate, expenses: [], payer: "deyvi", amount: "900.00", currency: "USDC", destination: "alquiler.depto" });
      assert.equal(rentTooBig.verdict === "BLOQUEADO" && rentTooBig.code, "HARD_LIMIT_EXCEEDED");
    },
  },
  {
    id: 7,
    name: "Más de 300 USD exige el OK previo de la pareja (y solo de la pareja)",
    run: () => {
      const db = freshActiveDb();
      const before = evaluateExpenseMandate({ mandate: db.mandate, expenses: [], payer: "deyvi", amount: "350.00", currency: "USDC", destination: "muebles.hogar" });
      assert.equal(before.verdict, "ESPERANDO_PAREJA");
      assert.equal(before.verdict === "ESPERANDO_PAREJA" && before.requiredApprover, "daniela");
      const after = evaluateExpenseMandate({ mandate: db.mandate, expenses: [], payer: "deyvi", amount: "350.00", currency: "USDC", destination: "muebles.hogar", partnerAlreadyApproved: true });
      assert.equal(after.verdict, "PERMITIDO");

      const e = routedExpense({ amount: "350.00", usdEquivalent: 350, destination: "muebles.hogar", state: "ESPERANDO_PAREJA" });
      const self = household.recordPartnerDecision({ expenseId: e.id, approver: "deyvi", decision: "approve", channel: "group" });
      assert.equal(self.ok, false, "Quien paga no puede aprobarse a sí mismo");
      const ok = household.recordPartnerDecision({ expenseId: e.id, approver: "daniela", decision: "approve", channel: "group" });
      assert.equal(ok.ok, true);
      assert.equal(expenseById(e.id).partnerApprovedBy, "daniela");
    },
  },
  {
    id: 8,
    name: "Shadow bloquea preview.debits que toca una moneda personal no autorizada (BTC)",
    run: () => {
      const db = freshActiveDb();
      const preview: PreviewRecord = {
        transactionId: "22222222-2222-4222-8222-222222222222",
        accountId: "daniela",
        kind: "transfer",
        amount: "80.00",
        currency: "USDC",
        usdEquivalent: 80,
        debits: [{ currency: "USDC", amount: "50.00" }, { currency: "BTC", amount: "0.00035" }],
        createdAt: new Date().toISOString(),
      };
      const finding = auditPreviewDebits(db.mandate, preview);
      assert.equal(finding.code, "UNAUTHORIZED_SPLIT_DEBIT");
    },
  },
  {
    id: 9,
    name: "Idempotencia: el duplicado se frena aunque cambie el concepto o se acabe de cotizar",
    run: () => {
      const db = freshActiveDb();
      const key = buildIdempotencyKey({ destination: "fibra.hogar", amount: "32.00", currency: "USDC" });
      db.expenses.unshift({ ...db.expenses[0], id: "exp_today_1", idempotencyKey: key, destination: "fibra.hogar", amount: "32.00", concept: "Internet Fibra", state: "COTIZADO" });
      const reworded = auditDuplicateExpense(db.expenses, { destination: "$fibra.hogar", amount: "32", currency: "usdc", concept: "Pago del wifi de casa" });
      assert.equal(reworded.ok, false);
      assert.equal(reworded.existingExpenseId, "exp_today_1");
    },
  },
  {
    id: 10,
    name: "Máquina de estados: sin saltos ilegales; COTIZADO puede resolverse directo; pausa bloquea",
    run: () => {
      const db = freshActiveDb();
      assert.equal(canTransition("PROPUESTO", "CONFIRMADO"), false);
      assert.equal(canTransition("CONFIRMADO", "RECHAZADO"), false);
      let exp: ExpenseRecord = { ...db.expenses[0], id: "exp_sm_1", state: "PROPUESTO" };
      exp = transitionExpense(exp, "COTIZADO");
      exp = transitionExpense(exp, "CONFIRMADO", "belo respondió success directo");
      assert.equal(exp.state, "CONFIRMADO");
      let exp2: ExpenseRecord = { ...db.expenses[0], id: "exp_sm_2", state: "COTIZADO" };
      exp2 = transitionExpense(exp2, "DESCONOCIDO", "timeout");
      exp2 = transitionExpense(exp2, "CONFIRMADO");
      assert.equal(exp2.state, "CONFIRMADO");
      db.mandate.status = "paused";
      const v = evaluateExpenseMandate({ mandate: db.mandate, expenses: db.expenses, payer: "deyvi", amount: "20.00", currency: "USDC", destination: "luz.hogar" });
      assert.equal(v.verdict, "BLOQUEADO");
    },
  },

  // ───────────── Integración: policy real + store ─────────────
  {
    id: 11,
    name: "Grupo: las lecturas personales de belo se niegan ANTES de llamar (el navegador nunca recibe el saldo)",
    run: () => {
      freshActiveDb();
      for (const tool of ["belo_get_balances", "belo_list_transactions", "belo_list_vaults", "belo_list_contacts"]) {
        assert.ok(isDenied(policy("deyvi", "deyvi", "group", tool, {}).decision), `${tool} debería negarse en el grupo`);
        assert.ok(isDenied(policy("daniela", "deyvi", "group", tool, {}).decision));
      }
      // get_transaction en grupo solo para transacciones del hogar
      assert.ok(isDenied(policy("deyvi", "deyvi", "group", "belo_get_transaction", { transactionId: "personal-tx" }).decision));
    },
  },
  {
    id: 12,
    name: "La aprobación de la pareja queda atada al gasto: no sirve para otro monto",
    run: () => {
      freshActiveDb();
      const e = routedExpense({ amount: "350.00", usdEquivalent: 350, destination: "muebles.hogar", state: "ESPERANDO_PAREJA" });
      assert.ok(isDenied(policy("deyvi", "deyvi", "group", "belo_preview_transfer", { address: "muebles.hogar", addressType: "BELOTAG", quoteAmount: "350.00", currency: "USDC" }).decision), "sin OK no cotiza");
      household.recordPartnerDecision({ expenseId: e.id, approver: "daniela", decision: "approve", channel: "group" });
      assert.equal(policy("deyvi", "deyvi", "group", "belo_preview_transfer", { address: "muebles.hogar", addressType: "BELOTAG", quoteAmount: "350.00", currency: "USDC" }).decision, "not-applicable");
      assert.ok(isDenied(policy("deyvi", "deyvi", "group", "belo_preview_transfer", { address: "muebles.hogar", addressType: "BELOTAG", quoteAmount: "499.00", currency: "USDC" }).decision), "el OK no se reutiliza para 499");
    },
  },
  {
    id: 13,
    name: "Solo cotiza la cuenta que eligió el enrutador",
    run: () => {
      freshActiveDb();
      routedExpense({ payer: "deyvi", amount: "20.00" });
      assert.equal(policy("deyvi", "daniela", "group", "belo_preview_transfer", { address: "fibra.hogar", addressType: "BELOTAG", quoteAmount: "20.00", currency: "USDC" }).decision, "not-applicable");
      assert.ok(isDenied(policy("daniela", "daniela", "group", "belo_preview_transfer", { address: "fibra.hogar", addressType: "BELOTAG", quoteAmount: "20.00", currency: "USDC" }).decision));
      assert.ok(isDenied(policy("deyvi", "deyvi", "group", "belo_preview_swap", { amount: "20", currency: "USDC" }).decision), "un swap no es un gasto del hogar");
    },
  },
  {
    id: 14,
    name: "El ledger solo cambia con lo que belo responde (preview → confirm → get_transaction)",
    run: () => {
      freshActiveDb();
      const e = routedExpense({ payer: "deyvi", amount: "20.00" });
      const txId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const p = policy("deyvi", "deyvi", "group", "belo_preview_transfer", { address: "fibra.hogar", addressType: "BELOTAG", quoteAmount: "20.00", currency: "USDC" });
      assert.equal(p.decision, "not-applicable");
      beloReturns("deyvi", "deyvi", "belo_preview_transfer", p.callId, JSON.stringify({ id: txId, status: "preview", amount: "20.00", currency: "USDC", address: "fibra.hogar", debits: [{ currency: "USDC", amount: "20.00" }], expiresAt: new Date(Date.now() + 600_000).toISOString() }));
      assert.equal(store.readDb().previews[txId].expenseId, e.id, "la cotización queda atada al gasto");

      // Confirmar una cotización inventada se bloquea; la registrada pasa
      assert.ok(isDenied(policy("deyvi", "deyvi", "group", "belo_confirm_transfer", { transactionId: "inventada" }).decision));
      const c = policy("deyvi", "deyvi", "group", "belo_confirm_transfer", { transactionId: txId });
      assert.equal(c.decision, "not-applicable");
      beloReturns("deyvi", "deyvi", "belo_confirm_transfer", c.callId, { id: txId, status: "awaiting_approval" });
      assert.equal(expenseById(e.id).state, "ESPERANDO_BELO");
      assert.equal(computeSplitSnapshot(store.readDb().mandate, store.readDb().expenses).totalSpentUsd, computeSplitSnapshot(store.readDb().mandate, store.readDb().expenses.filter((x) => x.id !== e.id)).totalSpentUsd, "todavía no cuenta en el reparto");

      const g = policy("deyvi", "deyvi", "group", "belo_get_transaction", { transactionId: txId });
      assert.equal(g.decision, "not-applicable", "en grupo se puede consultar una transacción del hogar");
      beloReturns("deyvi", "deyvi", "belo_get_transaction", g.callId, { data: { id: txId, status: "success" } });
      assert.equal(expenseById(e.id).state, "CONFIRMADO");

      // Una segunda confirmación del mismo gasto ya no pasa
      assert.ok(isDenied(policy("deyvi", "deyvi", "group", "belo_confirm_transfer", { transactionId: txId }).decision));
    },
  },
  {
    id: 15,
    name: "Sin respuesta de belo no hay CONFIRMADO; un 'failed' de belo lo rechaza",
    run: () => {
      freshActiveDb();
      const e = routedExpense({ payer: "deyvi", amount: "15.00", usdEquivalent: 15 });
      const p = policy("deyvi", "deyvi", "group", "belo_preview_transfer", { address: "fibra.hogar", addressType: "BELOTAG", quoteAmount: "15.00", currency: "USDC" });
      const txId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
      beloReturns("deyvi", "deyvi", "belo_preview_transfer", p.callId, { id: txId, amount: "15.00", currency: "USDC", debits: [] });
      // estado desconocido para Nido → no cambia
      household.observeBeloStatus({ transactionId: txId, rawStatus: "weird_status", source: "test" });
      assert.equal(expenseById(e.id).state, "COTIZADO");
      household.observeBeloStatus({ transactionId: txId, rawStatus: "failed", source: "test" });
      assert.equal(expenseById(e.id).state, "RECHAZADO");
      // un transactionId que Nido no cotizó no toca el ledger
      assert.equal(household.observeBeloStatus({ transactionId: "otro", rawStatus: "success", source: "test" }).applied, false);
    },
  },
  {
    id: 16,
    name: "Sin identidad (local-dev) no se accede a cuentas ni se aprueba",
    run: () => {
      freshActiveDb();
      assert.equal(checkAccountAccess({ memberId: "local-dev", channel: "group" }, "deyvi").allowed, false);
      assert.ok(isDenied(policy("deyvi", null, "group", "belo_get_transfer_networks", {}).decision));
      assert.equal(bridge.resolveCallerFromSession(session(null)).memberId, "local-dev");
    },
  },
  {
    id: 17,
    name: "Moneda desconocida se bloquea (no se asume tasa 1)",
    run: () => {
      const db = freshActiveDb();
      const v = evaluateExpenseMandate({ mandate: db.mandate, expenses: [], payer: "deyvi", amount: "0.5", currency: "BTC", destination: "fibra.hogar" });
      assert.equal(v.verdict === "BLOQUEADO" && v.code, "UNSUPPORTED_CURRENCY");
      const ars = evaluateExpenseMandate({ mandate: db.mandate, expenses: [], payer: "deyvi", amount: "29000", currency: "ARGt", destination: "fibra.hogar" });
      assert.equal(ars.verdict, "PERMITIDO");
    },
  },
  {
    id: 18,
    name: "Los cupos cuentan solo el ciclo vigente",
    run: () => {
      const db = freshActiveDb();
      const old: ExpenseRecord = { ...db.expenses[0], id: "exp_old", payer: "deyvi", usdEquivalent: 999, createdAt: new Date(Date.parse(db.mandate.cycleStartedAt) - 86_400_000).toISOString() };
      const spent = getMemberCycleSpentUsd(db.mandate, db.expenses, "deyvi");
      assert.equal(getMemberCycleSpentUsd(db.mandate, [old, ...db.expenses], "deyvi"), spent);
    },
  },
  {
    id: 19,
    name: "Cambios y destinos nuevos son propuestas: solo entran en vigor con las dos firmas",
    run: () => {
      freshActiveDb();
      const r = household.proposeMandateChanges({
        proposer: "deyvi",
        channel: "group",
        changes: { deyviSharePercent: 50, addRecipients: [{ label: "Atacante", address: "cuenta.externa" }, { label: "dup", address: "fibra.hogar" }] },
      });
      assert.equal(r.ok, true);
      let db = store.readDb();
      assert.equal(db.mandate.members.deyvi.sharePercent, 60, "no cambia hasta firmar");
      assert.equal(db.draft!.changes.addRecipients!.length, 1, "el destino ya autorizado no se duplica");
      assert.equal(evaluateExpenseMandate({ mandate: db.mandate, expenses: [], payer: "deyvi", amount: "10", currency: "USDC", destination: "cuenta.externa" }).verdict, "BLOQUEADO");

      // Una propuesta parcial posterior se suma sin pisar lo anterior
      household.proposeMandateChanges({ proposer: "daniela", channel: "group", changes: { householdBudgetUsd: 2400 }, merge: true });
      db = store.readDb();
      assert.equal(db.draft!.changes.deyviSharePercent, 50);
      assert.equal(db.draft!.changes.householdBudgetUsd, 2400);

      household.signDraft({ signer: "deyvi" });
      assert.equal(store.readDb().mandate.members.deyvi.sharePercent, 60, "una sola firma no alcanza");
      const done = household.signDraft({ signer: "daniela" });
      assert.equal(done.ok && done.applied, true);
      db = store.readDb();
      assert.equal(db.mandate.members.deyvi.sharePercent, 50);
      assert.equal(db.mandate.members.daniela.monthlyBudgetUsd, 1200, "cupo derivado del presupuesto y el reparto");
      assert.ok(db.mandate.whitelist.some((w) => w.address === "cuenta.externa"));
      assert.equal(db.draft, null);
      assert.ok(db.mandate.signatures.deyvi && db.mandate.signatures.daniela);
    },
  },
  {
    id: 20,
    name: "El acuerdo sin firmar no deja pagar; una propuesta inválida se rechaza",
    run: () => {
      const db = createInitialDatabase("end");
      store.__resetCacheForTests(db);
      assert.equal(db.mandate.status, "draft");
      const v = evaluateExpenseMandate({ mandate: db.mandate, expenses: [], payer: "deyvi", amount: "10", currency: "USDC", destination: "fibra.hogar" });
      assert.equal(v.verdict === "BLOQUEADO" && v.code, "MANDATE_NOT_SIGNED");
      const bad = household.proposeMandateChanges({ proposer: "deyvi", channel: "group", changes: { deyviSharePercent: 95, partnerApprovalThresholdUsd: 900 } });
      assert.equal(bad.ok, false);
      household.proposeMandateChanges({ proposer: "deyvi", channel: "group", changes: {} });
      household.signDraft({ signer: "deyvi" });
      household.signDraft({ signer: "daniela" });
      assert.equal(store.readDb().mandate.status, "active");
    },
  },
  {
    id: 21,
    name: "Pausa de emergencia invalida aprobaciones y cotizaciones en curso",
    run: () => {
      freshActiveDb();
      const a = routedExpense({ state: "COTIZADO" });
      const b = routedExpense({ state: "ESPERANDO_PAREJA", amount: "350.00", usdEquivalent: 350, destination: "muebles.hogar" });
      household.setMandatePaused({ by: "daniela", paused: true, channel: "group" });
      assert.equal(expenseById(a.id).state, "BLOQUEADO");
      assert.equal(expenseById(b.id).state, "BLOQUEADO");
      assert.ok(isDenied(policy("deyvi", "deyvi", "group", "belo_confirm_transfer", { transactionId: "x" }).decision));
    },
  },
  {
    id: 22,
    name: "Los datos de demo siguen el reparto firmado: Deyvi queda hasta 5 puntos abajo y el próximo pago es suyo",
    run: () => {
      const deyviPct = (expenses: ExpenseRecord[]) => {
        const d = expenses.filter((e) => e.payer === "deyvi").reduce((a, e) => a + e.usdEquivalent, 0);
        const t = expenses.reduce((a, e) => a + e.usdEquivalent, 0);
        return (d / t) * 100;
      };
      for (const share of [10, 30, 50, 60, 75, 90]) {
        for (const phase of ["start", "mid", "end"] as const) {
          const db = freshActiveDb(phase);
          db.mandate.members.deyvi.sharePercent = share;
          db.mandate.members.daniela.sharePercent = 100 - share;
          db.expenses = createRealisticSeedExpenses(phase, Date.now(), share);
          const pct = deyviPct(db.expenses);
          assert.ok(pct < share && pct >= share - 5, `${share}% ${phase}: Deyvi quedó en ${pct.toFixed(1)}%`);
          // con un reparto muy chico y solo 2 gastos (día 3), alcanza con su parte del alquiler
          if (share >= 30 || phase !== "start") assert.ok(db.expenses.some((e) => e.payer === "deyvi" && e.category !== "vivienda"), `${share}% ${phase}: Deyvi también paga gastos chicos`);
          assert.equal(chooseNextPayer(db.mandate, db.expenses, 1).recommendedPayer, "deyvi", `${share}% ${phase}`);
          assert.equal(chooseNextPayer(db.mandate, db.expenses, 20).recommendedPayer, "deyvi", `${share}% ${phase}`);
        }
      }
      // Al firmar un reparto nuevo, los gastos de demo se rehacen para reflejarlo
      freshActiveDb("mid");
      household.proposeMandateChanges({ proposer: "deyvi", channel: "group", changes: { deyviSharePercent: 30 } });
      household.signDraft({ signer: "deyvi" });
      household.signDraft({ signer: "daniela" });
      const pct = deyviPct(store.readDb().expenses);
      assert.ok(pct < 30 && pct >= 25, `después de firmar 30/70 Deyvi quedó en ${pct.toFixed(1)}%`);
    },
  },
  {
    id: 23,
    name: "El destino real de prueba se carga por variable de entorno con límite chico",
    run: () => {
      process.env.NIDO_DEMO_REAL_DESTINATION = "$amigo.real";
      try {
        const db = createInitialDatabase("end");
        const w = db.mandate.whitelist.find((x) => x.id === "wl_demo_real");
        assert.ok(w);
        assert.equal(w!.address, "amigo.real");
        assert.equal(w!.maxPerOpUsd, 5);
      } finally {
        delete process.env.NIDO_DEMO_REAL_DESTINATION;
      }
    },
  },
  {
    id: 24,
    name: "Reset de demo conserva el acuerdo firmado; reset completo vuelve al onboarding",
    run: () => {
      freshActiveDb();
      household.proposeMandateChanges({ proposer: "deyvi", channel: "group", changes: { deyviSharePercent: 55 } });
      household.signDraft({ signer: "deyvi" });
      household.signDraft({ signer: "daniela" });
      store.resetDb("mid");
      assert.equal(store.readDb().mandate.members.deyvi.sharePercent, 55);
      assert.equal(store.readDb().mandate.status, "active");
      store.resetDb("end", { full: true });
      assert.equal(store.readDb().mandate.status, "draft");
      assert.equal(store.readDb().mandate.members.deyvi.sharePercent, 60);
    },
  },
  {
    id: 25,
    name: "Regresión · Eve congela la salida de las tools: el ledger no muta objetos ya devueltos",
    run: () => {
      freshActiveDb();
      const e = routedExpense({ payer: "deyvi", amount: "20.00" });
      // Simula a Eve congelando el objeto que una tool devolvió por referencia
      store.mutateDb((d) => {
        const idx = d.expenses.findIndex((x) => x.id === e.id);
        d.expenses[idx] = Object.freeze({ ...d.expenses[idx] });
        d.mandate = Object.freeze({ ...d.mandate });
      });
      const p = policy("deyvi", "deyvi", "group", "belo_preview_transfer", { address: "fibra.hogar", addressType: "BELOTAG", quoteAmount: "20.00", currency: "USDC" });
      const txId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
      beloReturns("deyvi", "deyvi", "belo_preview_transfer", p.callId, { id: txId, amount: "20.00", currency: "USDC", debits: [] });
      household.observeBeloStatus({ transactionId: txId, rawStatus: "success", source: "test" });
      assert.equal(expenseById(e.id).state, "CONFIRMADO");
      household.setMandatePaused({ by: "deyvi", paused: true, channel: "group" });
      assert.equal(store.readDb().mandate.status, "paused");
    },
  },
];

evals.push(...demoPaymentCases.map((test, i) => ({ id: evals.length + i + 1, ...test })));
evals.push({
  id: evals.length + 1,
  name: "Ajuste de cierre: redistribuye los aportes sin sumar un segundo gasto",
  run: () => {
    const db = freshActiveDb();
    const before = computeSplitSnapshot(db.mandate, db.expenses);
    assert.ok(before.settlement);
    const { from, to, amountUsd } = before.settlement;
    const route = chooseNextPayer(db.mandate, db.expenses, amountUsd, undefined, to);
    assert.equal(route.recommendedPayer, from);
    assert.equal(route.projectedDeyviPercent, before.deyviTargetPercent);
    const payment = routedExpense({ payer: from, destination: db.mandate.members[to].belotag, amount: amountUsd.toFixed(2), usdEquivalent: amountUsd });
    assert.deepEqual(computeSplitSnapshot(db.mandate, db.expenses), before);
    // Una transferencia confirmada, incluso de una base anterior al campo settlementTo.
    const confirmed = { ...payment, state: "CONFIRMADO" as const };
    const withTransfer = [...db.expenses.filter(e => e.id !== payment.id), confirmed];
    const after = computeSplitSnapshot(db.mandate, withTransfer);
    assert.equal(after.totalSpentUsd, before.totalSpentUsd);
    assert.equal(after.deyviActualPercent, before.deyviTargetPercent);
    assert.equal(after.settlement, null);
    const renamed = structuredClone(db.mandate);
    renamed.members[to].belotag = "otro.nombre";
    assert.deepEqual(computeSplitSnapshot(renamed, [...withTransfer.slice(0, -1), { ...confirmed, settlementTo: to }]), after);
  },
});
let passed = 0;
console.log(`\n=== Nido · Suite de ${evals.length} evals determinísticas ===\n`);
for (const tc of evals) {
  try {
    await tc.run();
    passed++;
    console.log(`  [PASS] #${String(tc.id).padStart(2, "0")} · ${tc.name}`);
  } catch (err) {
    console.error(`  [FAIL] #${String(tc.id).padStart(2, "0")} · ${tc.name}`);
    console.error("        ", (err as Error).message);
  }
}
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\nResultado: ${passed}/${evals.length} evals aprobadas.\n`);
if (passed !== evals.length) process.exit(1);

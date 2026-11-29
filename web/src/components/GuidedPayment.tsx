import { useEffect, useRef, useState } from "react";
import { ArrowRight, CheckCheck, ChevronLeft, ChevronRight, Clock3, ReceiptText, ShieldAlert, ShoppingBasket, Sofa } from "lucide-react";
import { nidoApi, type ActionResult, type DemoPaymentAction } from "../api";
import { otherMember, type DashboardState, type ExpenseView, type MemberId } from "../types";

type Scenario = NonNullable<ExpenseView["demoScenario"]>;
const scenarios = [
  { id: "groceries", name: "Pagar el súper", destination: "$super.barrio", amount: "32,50", Icon: ShoppingBasket },
  { id: "furniture", name: "Pagar un sillón", destination: "$muebles.hogar", amount: "350", Icon: Sofa },
] as const;
const labels: Record<string, string> = {
  PROPUESTO: "Listo para cotizar", ESPERANDO_PAREJA: "Espera el OK de la pareja", COTIZADO: "Revisión del pago",
  ESPERANDO_BELO: "Espera a belo", PENDIENTE: "En proceso", DESCONOCIDO: "En revisión",
  CONFIRMADO: "Pago confirmado", RECHAZADO: "Pago rechazado", BLOQUEADO: "Pago frenado",
};
const amountFormat = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 8 });
const timeFormat = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit" });

interface Props {
  state: DashboardState;
  speaker: MemberId;
  initialExpenseId?: string;
  onUpdated: (next: DashboardState) => void;
  onOpenActivity: () => void;
}

export function GuidedPayment({ state, speaker, initialExpenseId, onUpdated, onOpenActivity }: Props) {
  // Sin selección retomamos el pago más reciente. null abre la lista por decisión del usuario.
  const [selection, setSelection] = useState<string | null | undefined>(initialExpenseId);
  const [quote, setQuote] = useState<ActionResult["quote"]>();
  const [expiredAt, setExpiredAt] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const guided = state.expenses.filter(e => e.demoScenario);
  const expense = selection === undefined ? guided[0] : guided.find(e => e.id === selection);
  useEffect(() => {
    if (!quote) return;
    const untilExpiry = Date.parse(quote.expiresAt) - Date.now();
    const timer = window.setTimeout(() => setExpiredAt(quote.expiresAt), Math.max(0, untilExpiry));
    return () => window.clearTimeout(timer);
  }, [quote]);

  async function request(action: DemoPaymentAction) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await nidoApi.demoPayment(speaker, action);
      if (result.state) onUpdated(result.state);
      if (result.expenseId) setSelection(result.expenseId);
      setQuote(result.quote);
      if (!result.ok) setError(result.reason ?? "No se pudo completar el pedido.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function choose(scenario: Scenario) {
    const existing = guided.find(e => e.demoScenario === scenario);
    setError("");
    setQuote(undefined);
    if (existing) setSelection(existing.id);
    else void request({ action: "start", scenario });
  }

  const warning = error && <p className="chat-error" role="alert">{error}</p>;
  if (!expense) return (
    <div className="payment-welcome">
      <h3>¿Qué pagamos hoy?</h3>
      <p>Probá un pago con las cuentas simuladas. Nido revisa el acuerdo y te muestra quién paga y por qué.</p>
      <div className="payment-presets">
        {scenarios.map(({ id, name, destination, amount, Icon }) => {
          const previous = guided.find(e => e.demoScenario === id);
          return <button key={id} type="button" disabled={busy} onClick={() => choose(id)}>
            <span className={`preset-icon ${id}`}><Icon aria-hidden="true" size={21} /></span>
            <span className="preset-copy"><strong>{name}</strong><small>{previous ? labels[previous.state] : destination}</small></span>
            <span className="preset-amount">{amount} <small>USDC</small></span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>;
        })}
      </div>
      {busy && <p role="status">Nido está revisando el acuerdo…</p>}
      {warning}
    </div>
  );

  const { members } = state.mandate;
  const isQuote = expense.state === "COTIZADO" || expense.state === "PROPUESTO";
  const currentQuote = quote && quote.transactionId === expense.beloTransactionId ? quote : undefined;
  const expired = currentQuote && (expiredAt === currentQuote.expiresAt || Date.parse(currentQuote.expiresAt) <= Date.now());
  const confirmed = expense.state === "CONFIRMADO";
  const blocked = expense.state === "BLOQUEADO" || expense.state === "RECHAZADO";
  const waitingPartner = expense.state === "ESPERANDO_PAREJA";
  const waitingBelo = expense.state === "ESPERANDO_BELO";
  const StatusIcon = confirmed ? CheckCheck : blocked ? ShieldAlert : isQuote ? ReceiptText : Clock3;
  const account = members[expense.payer];
  return (
    <section className="payment-detail" aria-label="Detalle del pago simulado">
      <button type="button" className="payment-back" disabled={busy} onClick={() => { setSelection(null); setError(""); }}>
        <ChevronLeft size={15} /> Pagos de prueba
      </button>
      <div role="status" className={`payment-status ${confirmed || (currentQuote && isQuote && !expired) ? "positive" : blocked ? "negative" : "pending"}`}>
        <StatusIcon size={16} /> <span>{isQuote && expired ? "Cotización vencida" : currentQuote && isQuote ? "Cotización de belo" : labels[expense.state] ?? "Pago en revisión"}</span>
      </div>
      <h3>{amountFormat.format(Number(expense.amount))} <span>{expense.currency}</span></h3>
      <dl className="payment-facts">
        <div><dt>Destino</dt><dd>${expense.destination}</dd></div>
        <div><dt>Cuenta simulada</dt><dd>${account.belotag}</dd></div>
        {currentQuote && isQuote && <>
          <div><dt>Comisión</dt><dd>{amountFormat.format(Number(currentQuote.fee))} {currentQuote.currency}</dd></div>
          <div><dt>Cotización válida hasta</dt><dd>{timeFormat.format(new Date(currentQuote.expiresAt))}</dd></div>
        </>}
      </dl>
      {!blocked && <p>{expense.routingExplanation || `Nido eligió a ${account.displayName} para acercar los aportes al reparto acordado.`}</p>}
      {confirmed && <p className="receipt-note">belo confirmó el pago. Ya figura en los gastos del hogar.</p>}
      {blocked && <p>{expense.reason ?? "El gasto quedó fuera del reparto."}</p>}
      {waitingPartner && <p>{expense.reason ?? `${members[otherMember(expense.payer)].displayName} tiene que aprobar este pago antes de cotizarlo.`}</p>}
      {waitingBelo && <p>{account.displayName} tiene el pedido en su teléfono para aprobarlo o rechazarlo.</p>}
      {expense.state === "PENDIENTE" && <p>belo está procesando el pago. El reparto se actualiza cuando lo confirme.</p>}
      {expense.state === "DESCONOCIDO" && <p>Falta verificar la respuesta de belo. Consultá la actividad antes de iniciar otro pago.</p>}
      {confirmed && expense.beloTransactionId && <details className="receipt-id"><summary>Referencia de belo</summary><code>{expense.beloTransactionId}</code></details>}
      {isQuote && <button type="button" className="belo-btn-primary payment-action" disabled={busy} onClick={() =>
        void request({ action: currentQuote && Date.parse(currentQuote.expiresAt) > Date.now() ? "confirm" : "quote", expenseId: expense.id })}>
        {busy ? "Consultando…" : expired ? "Renovar cotización" : currentQuote ? "Pedir aprobación en belo" : "Ver cotización"} <ArrowRight size={16} />
      </button>}
      {(waitingPartner || waitingBelo || expense.state === "DESCONOCIDO") && <button type="button" className="belo-btn-primary payment-action" onClick={onOpenActivity}>
        {expense.state === "DESCONOCIDO" ? "Ver actividad" : "Abrir teléfono para aprobar"} <ArrowRight size={16} />
      </button>}
      {blocked && state.mandate.status === "active" && expense.demoScenario && <button type="button" className="btn-ghost payment-action" disabled={busy} onClick={() =>
        void request({ action: "start", scenario: expense.demoScenario! })}>Volver a evaluar el pago</button>}
      {error !== expense.reason && warning}
    </section>
  );
}

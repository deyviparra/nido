import { useRef, useState } from "react";
import { Activity, Check, ChevronDown, Clock3, ShieldAlert, ShieldCheck, Smartphone } from "lucide-react";
import { householdHeader } from "../household";
import { nidoApi } from "../api";
import { otherMember, type DashboardState, type ExpenseView } from "../types";

interface Props {
  state: DashboardState;
  onUpdated: (next: DashboardState) => void;
  onAskNido: (text: string) => void;
  onOpenChat: (expenseId: string) => void;
}

const hour = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit" });
const amount = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 8 });
const paymentAmount = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 8 });
const actors = { ORQUESTADOR: "Nido", EXPLORER: "Consulta", SHADOW: "Control de seguridad", JUEZ: "Revisión del acuerdo", HUMANO: "Integrante" };

export function AuditPanel({ state, onUpdated, onAskNido, onOpenChat }: Props) {
  const [busyId, setBusyId] = useState("");
  const locked = useRef(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ text: string; id: string } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const { mandate } = state;
  const requests = state.pendingApprovals.filter(e =>
    e.state === "ESPERANDO_PAREJA" ||
    (e.state === "ESPERANDO_BELO" && e.beloTransactionId && state.beloMode[e.payer] === "demo"));
  const tracking = state.pendingApprovals.filter(e => !requests.some(r => r.id === e.id));
  const log = state.auditLog.filter(e => e.channel === "group");
  const lastDecision = state.expenses.find(e => e.id === notice?.id);

  async function decide(expense: ExpenseView, decision: "approve" | "reject") {
    if (locked.current) return;
    locked.current = true;
    setBusyId(expense.id);
    setError("");
    setNotice(null);
    const isPartner = expense.state === "ESPERANDO_PAREJA";
    try {
      let result;
      if (isPartner) {
        result = await nidoApi.decideExpense(otherMember(expense.payer), expense.id, decision);
      } else {
        const tx = expense.beloTransactionId;
        if (!tx) return;
        const response = await fetch(`/eve/v1/mock-belo/api/decide/${encodeURIComponent(tx)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...householdHeader(), "X-Nido-User": expense.payer },
          body: JSON.stringify({ decision }),
        });
        if (!response.ok) {
          const data = await response.json().catch(() => null);
          throw new Error(data?.reason ?? data?.error ?? "belo no pudo registrar la decisión. Revisá el pedido.");
        }
        result = await nidoApi.syncBelo(tx);
      }
      if (result.state) onUpdated(result.state);
      if (!result.ok) throw new Error(result.reason ?? "Todavía no pudimos verificar la respuesta. Revisá la actividad.");
      const observed = result.state?.expenses.find(e => e.id === expense.id);
      if (expense.demoScenario) {
        const text = observed?.state === "CONFIRMADO" ? "Pago confirmado por belo."
          : observed?.state === "RECHAZADO" ? "Pago rechazado. El reparto se mantiene."
          : isPartner ? "Aprobación registrada. Ya podés revisar la cotización." : "Respuesta registrada en la actividad.";
        setNotice({ text, id: expense.id });
      } else {
        onAskNido(`${isPartner ? "La pareja" : "belo"} respondió al pedido «${expense.concept}». Revisá el estado registrado y explicá al hogar cómo sigue el pago.`);
      }
    } catch (err) {
      setError(err instanceof TypeError ? "Se perdió la conexión. Revisá la actividad antes de intentar otra vez." :
        err instanceof Error ? err.message : "No se pudo registrar la respuesta. Volvé a revisar el pedido.");
    } finally {
      locked.current = false;
      setBusyId("");
    }
  }

  return <aside className="col-scroll audit-col nido-activity" id="nido-activity" aria-label="Actividad del hogar">
    <section className="approval-list">
      <h2><Smartphone size={19} /> Aprobaciones</h2>
      {state.pendingApprovals.length === 0 && <p className="approval-empty"><Check size={16} /> Sin pedidos pendientes</p>}
      {requests.map(expense => {
        const isPartner = expense.state === "ESPERANDO_PAREJA";
        const member = mandate.members[isPartner ? otherMember(expense.payer) : expense.payer];
        return <article className="phone-request" key={expense.id}>
          <div className="phone-account"><Smartphone size={15} /> Teléfono de {member.displayName}</div>
          <h3>{isPartner ? "Tu pareja necesita tu aprobación" : "Autorizar en belo simulado"}</h3>
          <strong className="request-amount">{paymentAmount.format(Number(expense.amount))} <small>{expense.currency}</small></strong>
          <dl className="payment-facts">
            <div><dt>Destino</dt><dd>{expense.addressType === "BELOTAG" ? "$" : ""}{expense.destination}</dd></div>
            <div><dt>Paga</dt><dd>{mandate.members[expense.payer].displayName}</dd></div>
          </dl>
          {isPartner && expense.reason && <p>{expense.reason}</p>}
          <div className="phone-actions">
            <button type="button" className="belo-btn-primary" disabled={!!busyId} onClick={() => void decide(expense, "approve")}>
              {busyId === expense.id ? "Guardando…" : isPartner ? "Dar el OK" : "Aprobar en belo"}
            </button>
            <button type="button" className="btn-ghost" disabled={!!busyId} onClick={() => void decide(expense, "reject")}>Rechazar</button>
          </div>
        </article>;
      })}
      {tracking.map(expense => <article className="phone-request" key={expense.id}>
        <div className="phone-account"><Clock3 size={15} /> {mandate.members[expense.payer].displayName} · {expense.concept}</div>
        <h3>{expense.state === "ESPERANDO_BELO" ? "Aprobación pendiente en belo" : expense.state === "PENDIENTE" ? "Pago en proceso" : "Respuesta por verificar"}</h3>
        <p>{expense.state === "ESPERANDO_BELO" ? "Abrí la solicitud desde tu cuenta de belo." : "El reparto se actualiza cuando belo confirma el resultado."}</p>
        <div className="phone-actions"><button className="btn-ghost" type="button" disabled={!!busyId} onClick={async () => {
          if (state.beloMode[expense.payer] === "real" || !expense.beloTransactionId) {
            onAskNido(`Consultá el estado de «${expense.concept}» en belo y explicame qué falta.`);
            return;
          }
          setBusyId(expense.id);
          setError("");
          try {
            const result = await nidoApi.syncBelo(expense.beloTransactionId);
            if (result.state) onUpdated(result.state);
            if (!result.ok) setError(result.reason || "Todavía no se pudo verificar el pago.");
          } finally {
            setBusyId("");
          }
        }}>{busyId === expense.id ? "Consultando…" : "Consultar estado"}</button></div>
      </article>)}
      {error && <p className="chat-error" role="alert">{error}</p>}
      {notice && lastDecision && <div className="decision-result" role="status"><p>{notice.text}</p>
        <button type="button" onClick={() => onOpenChat(lastDecision.id)}>{lastDecision.state === "CONFIRMADO" ? "Ver recibo en el chat" : "Volver al pago"}</button>
      </div>}
    </section>
    <details className="audit-rules">
      <summary><ShieldCheck size={18} /> Reglas vigentes <ChevronDown size={15} /></summary>
      <dl>
        <div><dt>OK de la pareja</dt><dd>Al superar {amount.format(mandate.partnerApprovalThresholdUsd)} USD o el cupo personal.</dd></div>
        <div><dt>Límite general por pago</dt><dd>{amount.format(mandate.hardMaxPerOpUsd)} USD</dd></div>
        {mandate.whitelist.filter(w => w.maxPerOpUsd != null).map(w =>
          <div key={w.id}><dt>Límite de {w.label}</dt><dd>{amount.format(w.maxPerOpUsd!)} USD</dd></div>)}
        <div><dt>Destinos autorizados</dt><dd>{mandate.whitelist.length}. Para cambiarlos firman los dos.</dd></div>
      </dl>
    </details>
    <section className="audit-feed">
      <h2><Activity size={19} /> Actividad del hogar</h2>
      {log.length === 0 && <p>Acá aparecen las decisiones y los pagos del hogar.</p>}
      <ol>{(showAll ? log : log.slice(0, 5)).map(event => {
        const Icon = event.severity === "block" ? ShieldAlert : event.severity === "warn" ? Clock3 : ShieldCheck;
        return <li key={event.id}>
          <span className={`event-icon ${event.severity}`}><Icon size={15} /></span>
          <div className="event-body"><div className="event-meta"><strong>{actors[event.actor]}</strong>
            <time dateTime={event.timestamp} title={new Date(event.timestamp).toLocaleString("es-AR")}>{hour.format(new Date(event.timestamp))}</time>
          </div><p>{event.detail}</p></div>
        </li>;
      })}</ol>
      {log.length > 5 && <button type="button" className="audit-show" aria-expanded={showAll} onClick={() => setShowAll(v => !v)}>
        {showAll ? "Ver menos" : `Ver ${log.length - 5} eventos más`}
      </button>}
    </section>
  </aside>;
}

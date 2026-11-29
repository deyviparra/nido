import { useState } from "react";
import { ArrowRight, ArrowRightLeft, ChevronDown, Eye, EyeOff, House, ReceiptText, ShoppingBasket, Sofa, Wallet, Zap } from "lucide-react";
import { DraftCard } from "./DraftCard";
import { MEMBERS, type DashboardState, type MemberId } from "../types";

interface Props {
  state: DashboardState;
  onUpdated: (next: DashboardState) => void;
  onSettleNow: (from: MemberId, to: MemberId, amountUsd: number) => void;
}

const STATE_LABEL: Record<string, string> = {
  CONFIRMADO: "Pagado", ESPERANDO_PAREJA: "Espera a la pareja", COTIZADO: "Cotizado",
  ESPERANDO_BELO: "Espera a belo", PENDIENTE: "En proceso", DESCONOCIDO: "Por verificar",
  RECHAZADO: "Rechazado", BLOQUEADO: "Bloqueado", PROPUESTO: "Propuesto",
};
const money = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short" });
const categories = { súper: ShoppingBasket, vivienda: House, servicios: Zap, hogar: Sofa };

export function HouseholdPanel({ state, onUpdated, onSettleNow }: Props) {
  const [hidden, setHidden] = useState(false);
  const [more, setMore] = useState(false);
  const { mandate, split, budgets, expenses, beloMode } = state;
  const fmt = (n: number) => hidden ? "••••" : money.format(n);
  const used = Math.round(split.totalSpentUsd / mandate.householdBudgetUsd * 100);
  const settlement = split.settlement;
  return (
    <aside className="household-panel" aria-label="Resumen del hogar">
      {state.draft && <DraftCard state={state} onUpdated={onUpdated} />}
      <section className="spending-card" aria-labelledby="spending-title">
        <div className="spending-title"><h2 id="spending-title"><Wallet size={17} /> Gastado este ciclo</h2>
          <button className="eye-button" type="button" aria-pressed={hidden} aria-label={hidden ? "Mostrar montos del resumen" : "Ocultar montos del resumen"} onClick={() => setHidden(!hidden)}>{hidden ? <EyeOff size={17}/> : <Eye size={17}/>}</button>
        </div>
        <p className="spending-total">{fmt(split.totalSpentUsd)} <span>USD</span></p>
        <div className="budget-track" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, used))}%` }} /></div>
        <div className="spending-caption"><span>de {fmt(mandate.householdBudgetUsd)} USD</span><strong>{used}% usado</strong></div>
      </section>

      <section className="allocation-section">
        <div className="section-title"><h2>Aportes del hogar</h2><span>Meta {split.deyviTargetPercent}/{split.danielaTargetPercent}</span></div>
        <div className="allocation-track" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, split.deyviActualPercent))}%` }} /></div>
        {MEMBERS.map(member => {
          const person = mandate.members[member];
          const share = member === "deyvi" ? split.deyviActualPercent : split.danielaActualPercent;
          return <details className={`member-line member-${member}`} key={member}><summary>
            <span className="member-avatar" aria-hidden="true">{person.displayName.slice(0, 1)}</span>
            <span className="member-text"><strong>{person.displayName}</strong><small>${person.belotag}</small></span>
            <span className="member-numbers"><strong>{fmt(budgets[member].spentUsd)} USD</strong><small>{share}% del gasto</small></span>
            <ChevronDown size={14} className="reveal-icon"/>
          </summary><div className="member-detail"><span>{beloMode[member] === "real" ? "Cuenta de belo" : "Cuenta simulada"}</span><span>Cupo mensual <strong>{fmt(budgets[member].monthlyBudgetUsd)} USD</strong></span><span>Cupo disponible <strong>{fmt(budgets[member].remainingUsd)} USD</strong></span></div></details>;
        })}
      </section>

      {settlement && <details className="settlement-detail"><summary><ArrowRightLeft size={17} /><strong>Ajuste de cierre</strong><span>{fmt(settlement.amountUsd)} USD</span><ChevronDown className="reveal-icon" size={14}/></summary>
        <div><p>{mandate.members[settlement.from].displayName} le transfiere {fmt(settlement.amountUsd)} USD a {mandate.members[settlement.to].displayName} para llegar al reparto acordado.</p>
          {mandate.status === "active" && <button type="button" className="inline-action" onClick={() => onSettleNow(settlement.from, settlement.to, settlement.amountUsd)}>Pedir el ajuste a Nido <ArrowRight size={14}/></button>}</div>
      </details>}
      <section className="movements-section">
        <div className="section-title"><h2>Movimientos</h2></div>
        {expenses.length === 0 && <p className="empty-movements">Los pagos de este hogar aparecerán acá.</p>}
        {expenses.slice(0, more ? expenses.length : 4).map(e => {
          const Icon = categories[e.category as keyof typeof categories] ?? ReceiptText;
          return <details key={e.id} className="expense-detail"><summary>
            <span className="activity-icon"><Icon size={16}/></span>
            <span className="member-text"><strong>{e.concept}</strong><small>{date.format(new Date(e.createdAt))} · {mandate.members[e.payer].displayName}</small></span>
            <span className="member-numbers"><strong>{fmt(Number(e.amount))} {e.currency}</strong><small data-state={e.state}>{STATE_LABEL[e.state] ?? e.state}</small></span>
          </summary><div className="expense-body"><strong>{e.recipientLabel}</strong><span>{e.addressType === "BELOTAG" ? "$" : ""}{e.destination}</span>{e.reason && <p>{hidden ? "Mostrá los montos para leer el detalle del movimiento." : e.reason}</p>}</div></details>;
        })}
        {expenses.length > 4 && <button type="button" className="inline-action more-movements" onClick={() => setMore(!more)} aria-expanded={more}>{more ? "Ver menos" : "Ver más movimientos"}<ChevronDown size={14}/></button>}
      </section>
    </aside>
  );
}

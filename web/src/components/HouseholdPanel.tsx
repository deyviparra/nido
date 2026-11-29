import { Eye, EyeOff, ArrowUpRight, ShieldAlert, Clock } from "lucide-react";
import { useState } from "react";
import { DraftCard } from "./DraftCard";
import { MEMBERS, type DashboardState, type MemberId } from "../types";

interface Props {
  state: DashboardState;
  onUpdated: (next: DashboardState) => void;
  onSettleNow?: (from: MemberId, to: MemberId, amountUsd: number) => void;
}

const STATE_LABEL: Record<string, string> = {
  CONFIRMADO: "pagado",
  ESPERANDO_PAREJA: "espera OK de la pareja",
  COTIZADO: "listo para confirmar",
  ESPERANDO_BELO: "espera aprobación en belo",
  PENDIENTE: "en proceso en belo",
  DESCONOCIDO: "estado incierto",
  RECHAZADO: "rechazado",
  BLOQUEADO: "frenado por el acuerdo",
  PROPUESTO: "propuesto",
};

function cycleDay(cycleStartedAt: string): number {
  return Math.max(1, Math.floor((Date.now() - Date.parse(cycleStartedAt)) / 86_400_000) + 1);
}

export function HouseholdPanel({ state, onUpdated, onSettleNow }: Props) {
  const [hideAmounts, setHideAmounts] = useState(false);
  const { mandate, split, budgets, expenses, beloMode } = state;
  const fmt = (n: number) => (hideAmounts ? "••••" : `$${n.toFixed(2)}`);
  const color: Record<MemberId, string> = { deyvi: "var(--belo-mint)", daniela: "#b6a6ff" };

  return (
    <aside className="col-scroll">
      {state.draft && <DraftCard state={state} onUpdated={onUpdated} />}

      <section className="belo-hero-card card-pad">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span className="belo-overline" style={{ color: "#c6f6e2" }}>
            CAJA DEL HOGAR · {mandate.status === "active" ? "ACTIVA" : "EN PAUSA"}
          </span>
          <button
            className="btn-ghost"
            style={{ padding: "5px 8px" }}
            onClick={() => setHideAmounts((v) => !v)}
            title="Ocultar / mostrar montos"
            aria-label="Ocultar o mostrar montos"
          >
            {hideAmounts ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>

        <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 13, color: "#c6f6e2" }}>Gastado en el ciclo (día {cycleDay(mandate.cycleStartedAt)})</div>
          <div className="belo-num" style={{ fontSize: 34, fontWeight: 800, letterSpacing: "-0.03em", marginTop: 2 }}>
            {fmt(split.totalSpentUsd)} <span style={{ fontSize: 15, fontWeight: 600, opacity: 0.85 }}>{mandate.baseCurrency}</span>
          </div>
          <div style={{ fontSize: 12, color: "#c6f6e2", marginTop: 2 }}>
            de {hideAmounts ? "••••" : `${mandate.householdBudgetUsd} USD`} de presupuesto mensual
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          <span className="belo-pill-yield" style={{ background: "rgba(198, 246, 226, 0.92)", color: "#0b1410" }}>
            Reparto acordado {split.deyviTargetPercent}/{split.danielaTargetPercent}
          </span>
        </div>

        <div className="split-bar" role="img" aria-label={`Reparto real ${split.deyviActualPercent}/${split.danielaActualPercent}`}>
          <div className="split-deyvi" style={{ width: `${split.deyviActualPercent}%` }} />
          <div className="split-daniela" style={{ width: `${split.danielaActualPercent}%` }} />
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
          {MEMBERS.map((m) => (
            <span key={m}>
              <span style={{ color: color[m], fontWeight: 600 }}>${mandate.members[m].belotag}</span>{" "}
              <strong className="belo-num">{m === "deyvi" ? split.deyviActualPercent : split.danielaActualPercent}%</strong> (
              {fmt(m === "deyvi" ? split.deyviSpentUsd : split.danielaSpentUsd)})
            </span>
          ))}
        </div>
      </section>

      <div>
        <div className="belo-overline" style={{ margin: "2px 4px 8px" }}>
          CUPOS DEL CICLO
        </div>
        <div className="list-group">
          {MEMBERS.map((m) => (
            <div className="list-row" key={m}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>
                  {mandate.members[m].displayName} · <span style={{ color: color[m] }}>${mandate.members[m].belotag}</span>
                </div>
                <div style={{ fontSize: 12, color: "var(--belo-text-secondary)" }}>
                  Cupo {fmt(budgets[m].monthlyBudgetUsd)} ·{" "}
                  <span className={`badge ${beloMode[m] === "real" ? "badge-ok" : "badge-warn"}`} style={{ padding: "1px 6px" }}>
                    {beloMode[m] === "real" ? "belo real" : "cuenta demo"}
                  </span>
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="belo-num" style={{ fontWeight: 700, color: color[m] }}>
                  {fmt(budgets[m].remainingUsd)}
                </div>
                <div style={{ fontSize: 11, color: "var(--belo-text-muted)" }}>le queda</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {split.settlement && (
        <div className="belo-card card-pad">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <div>
              <div className="belo-overline">AJUSTE DE CIERRE</div>
              <div style={{ fontSize: 13, marginTop: 4 }}>
                <strong>${mandate.members[split.settlement.from].belotag}</strong> →{" "}
                <strong>${mandate.members[split.settlement.to].belotag}</strong>
              </div>
              <div style={{ fontSize: 12, color: "var(--belo-text-secondary)", lineHeight: 1.4 }}>
                Lo que el enrutador no llegó a compensar en el ciclo. Por $belotag, sin comisión.
              </div>
            </div>
            <div className="belo-num" style={{ fontWeight: 700, color: "var(--belo-mint)", fontSize: 15 }}>
              {fmt(split.settlement.amountUsd)}
            </div>
          </div>
          {onSettleNow && mandate.status === "active" && (
            <button
              type="button"
              className="belo-btn-primary"
              style={{ width: "100%", height: 36, fontSize: 13, marginTop: 10 }}
              onClick={() => onSettleNow(split.settlement!.from, split.settlement!.to, split.settlement!.amountUsd)}
            >
              Hacer el ajuste ahora
            </button>
          )}
        </div>
      )}

      <div>
        <div className="belo-overline" style={{ margin: "2px 4px 8px" }}>
          MOVIMIENTOS DEL HOGAR
        </div>
        <div className="list-group">
          {expenses.slice(0, 10).map((e) => (
            <div className="list-row" key={e.id}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                <div className="icon-circle">
                  {e.state === "BLOQUEADO" || e.state === "RECHAZADO" ? (
                    <ShieldAlert size={16} color="var(--belo-danger)" />
                  ) : e.state === "CONFIRMADO" ? (
                    <ArrowUpRight size={16} />
                  ) : (
                    <Clock size={16} color="var(--belo-warning)" />
                  )}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {e.concept}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--belo-text-secondary)" }}>
                    ${mandate.members[e.payer].belotag} · {STATE_LABEL[e.state] ?? e.state}
                  </div>
                </div>
              </div>
              <div className="belo-num" style={{ fontSize: 13, fontWeight: 700, flexShrink: 0 }}>
                {hideAmounts ? "••" : `${e.amount} ${e.currency}`}
              </div>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}

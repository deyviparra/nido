import { useState } from "react";
import { CheckCircle2, PenTool, Smartphone, X } from "lucide-react";
import { nidoApi } from "../api";
import { MEMBERS, type DashboardState, type MemberId } from "../types";

interface Props {
  state: DashboardState;
  onUpdated: (next: DashboardState) => void;
  /** En el onboarding mostramos un título más explicativo. */
  variant?: "onboarding" | "dashboard";
}

/**
 * Tarjeta del acuerdo: muestra la propuesta pendiente y junta la firma de los dos.
 * Cada botón firma "desde el teléfono" de ese integrante (en la demo, los dos teléfonos están en pantalla).
 */
export function DraftCard({ state, onUpdated, variant = "dashboard" }: Props) {
  const [busy, setBusy] = useState<MemberId | "discard" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const draft = state.draft;
  if (!draft) return null;
  const { mandate } = state;

  const sign = async (member: MemberId) => {
    setBusy(member);
    setError(null);
    try {
      const r = await nidoApi.sign(member, draft.id);
      if (r.state) onUpdated(r.state);
      if (r.ok === false) setError(r.reason ?? "No se pudo firmar.");
    } finally {
      setBusy(null);
    }
  };

  const discard = async () => {
    setBusy("discard");
    try {
      const r = await nidoApi.discard(draft.proposedBy);
      if (r.state) onUpdated(r.state);
    } finally {
      setBusy(null);
    }
  };

  const signedCount = MEMBERS.filter((m) => draft.signatures[m]).length;

  return (
    <div className="belo-card card-pad" style={{ borderColor: "rgba(51,240,168,0.4)", width: "100%" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
        <div>
          <div className="belo-overline" style={{ color: "var(--belo-mint)" }}>
            {variant === "onboarding" ? "TU ACUERDO DEL HOGAR" : "PROPUESTA DE CAMBIO AL ACUERDO"}
          </div>
          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>
            {mandate.status === "draft" ? "Firmen los dos para activar la caja del hogar" : "Rige cuando firmen los dos"}
          </div>
        </div>
        <span className={`badge ${signedCount === 2 ? "badge-ok" : "badge-warn"}`} style={{ whiteSpace: "nowrap", flexShrink: 0 }}>
          <PenTool size={12} /> {signedCount}/2 firmas
        </span>
      </div>

      <ul style={{ margin: "12px 0", paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
        {draft.summary.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      {mandate.status === "draft" && (
        <div style={{ fontSize: 12, color: "var(--belo-text-secondary)", marginBottom: 12, lineHeight: 1.5 }}>
          Quedaría así: reparto{" "}
          <strong>
            {draft.changes.deyviSharePercent ?? mandate.members.deyvi.sharePercent}/
            {100 - (draft.changes.deyviSharePercent ?? mandate.members.deyvi.sharePercent)}
          </strong>
          , presupuesto del hogar <strong>{draft.changes.householdBudgetUsd ?? mandate.householdBudgetUsd} USD/mes</strong>, OK de la
          pareja para pagos de más de <strong>{draft.changes.partnerApprovalThresholdUsd ?? mandate.partnerApprovalThresholdUsd} USD</strong>{" "}
          y límite por pago de <strong>{draft.changes.hardMaxPerOpUsd ?? mandate.hardMaxPerOpUsd} USD</strong> (el alquiler tiene su propio
          límite).
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {MEMBERS.map((m) => {
          const signed = Boolean(draft.signatures[m]);
          const member = mandate.members[m];
          return (
            <button
              key={m}
              type="button"
              className={signed ? "belo-btn-primary" : "btn-ghost"}
              style={{ height: 44, justifyContent: "center", display: "inline-flex", alignItems: "center", gap: 6 }}
              disabled={signed || busy !== null}
              onClick={() => void sign(m)}
              title={`Firma desde el teléfono de ${member.displayName}`}
            >
              {signed ? <CheckCircle2 size={15} /> : <Smartphone size={15} />}
              {signed ? `Firmó $${member.belotag}` : `Firmar como $${member.belotag}`}
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 10, gap: 8 }}>
        <span style={{ fontSize: 11, color: "var(--belo-text-muted)" }}>
          Demo: los dos teléfonos están en esta pantalla. Cada firma queda registrada con su hora.
        </span>
        <button type="button" className="btn-ghost" style={{ padding: "4px 10px", fontSize: 12 }} disabled={busy !== null} onClick={() => void discard()}>
          <X size={12} /> Descartar
        </button>
      </div>
      {error && <div className="badge badge-block" style={{ marginTop: 8 }}>{error}</div>}
    </div>
  );
}

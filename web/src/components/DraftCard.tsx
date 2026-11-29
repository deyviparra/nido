import { useRef, useState } from "react";
import { Check, ChevronDown, FilePenLine, Loader2, LockKeyhole, PenLine, UsersRound, Wallet } from "lucide-react";
import { nidoApi } from "../api";
import { MEMBERS, type DashboardState, type MemberId } from "../types";

interface Props {
  state: DashboardState;
  onUpdated: (next: DashboardState) => void;
  variant?: "onboarding" | "dashboard";
}

const number = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
const usd = (value: number) => `${number.format(value)} USD`;

export function AgreementTerms({ state }: { state: DashboardState }) {
  const { mandate, draft } = state;
  const changes = draft?.changes ?? {};
  const share = changes.deyviSharePercent ?? mandate.members.deyvi.sharePercent;
  const cap = changes.hardMaxPerOpUsd ?? mandate.hardMaxPerOpUsd;
  const recipients = [
    ...mandate.whitelist.filter((r) => !changes.removeRecipientIds?.includes(r.id)),
    ...(changes.addRecipients ?? []),
  ];
  return (
    <div className="agree-terms">
      <div className="agree-split">
        {MEMBERS.map((id) => (
          <div key={id} className="agree-member">
            <span>{mandate.members[id].displayName}</span>
            <strong>{id === "deyvi" ? share : 100 - share}<small>%</small></strong>
          </div>
        ))}
      </div>
      <div className="agree-meter" aria-hidden="true">
        <span style={{ width: `${share}%` }} />
      </div>
      <dl className="agree-rules">
        <div><dt><Wallet /> Presupuesto mensual</dt><dd>{usd(changes.householdBudgetUsd ?? mandate.householdBudgetUsd)}</dd></div>
        <div><dt><UsersRound /> Aprobación de ambos</dt><dd>Más de {usd(changes.partnerApprovalThresholdUsd ?? mandate.partnerApprovalThresholdUsd)}</dd></div>
        <div><dt><LockKeyhole /> Límite general por pago</dt><dd>{usd(cap)}</dd></div>
      </dl>
      <details className="agree-destinations">
        <summary><span>Destinos autorizados ({recipients.length})</span><ChevronDown size={15} /></summary>
        <ul>
          {recipients.map((r) => (
            <li key={r.address}>
              <div><strong>{r.label}</strong><small>{r.addressType === "BELOTAG" || !r.addressType ? "$" : ""}{r.address.replace(/^[$@]/, "")}</small></div>
              <span>Hasta {usd(r.maxPerOpUsd ?? cap)}</span>
            </li>
          ))}
          {!recipients.length && <li>Agreguen un destino para habilitar pagos del hogar.</li>}
        </ul>
      </details>
    </div>
  );
}

/** Ambas firmas corresponden a la misma versión de la propuesta. */
export function DraftCard({ state, onUpdated, variant = "dashboard" }: Props) {
  const [busy, setBusy] = useState<MemberId | "discard" | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const { draft, mandate } = state;
  if (!draft) return null;
  const signedCount = MEMBERS.filter((id) => draft.signatures[id]).length;
  const first = variant === "onboarding";

  async function act(action: MemberId | "discard") {
    if (!draft || inFlight.current) return;
    inFlight.current = true;
    setBusy(action);
    setError("");
    try {
      const r = action === "discard" ? await nidoApi.discard(draft.proposedBy, draft.id) : await nidoApi.sign(action, draft.id);
      if (r.state) onUpdated(r.state);
      if (!r.ok || !r.state) setError(r.reason ?? "No pudimos guardar el cambio. Volvé a intentarlo.");
    } catch {
      setError("Se interrumpió la conexión. Revisá el estado de las firmas y volvé a intentarlo.");
    } finally {
      inFlight.current = false;
      setBusy(null);
      setConfirmDiscard(false);
    }
  }

  return (
    <section className={first ? "ob-paper agree-draft" : "belo-card agree-draft agree-draft-dark"} aria-label="Propuesta de acuerdo">
      <div className="agree-draft-header">
        <FilePenLine aria-hidden="true" size={25} />
        <span className="agree-count" role="status">{signedCount} de 2 firmas</span>
      </div>
      <h2>{first ? "Firmen el acuerdo" : "Cambio de acuerdo"}</h2>
      {first ? (
        <>
          <p className="ob-note">La segunda firma activa la caja del hogar.</p>
          <AgreementTerms state={state} />
          {draft.changes.deyviBelotag && <p className="ob-note">Cuenta de {mandate.members.deyvi.displayName}: <strong>${draft.changes.deyviBelotag}</strong></p>}
        </>
      ) : (
        <>
          <p className="ob-note">Las nuevas reglas entran en vigor con las dos firmas.</p>
          <ul className="agree-changes">{draft.summary.map((line) => <li key={line}>{line}</li>)}</ul>
        </>
      )}
      <div className="agree-signatures" aria-label="Firmas del acuerdo">
        {MEMBERS.map((id) => {
          const signed = Boolean(draft.signatures[id]);
          const name = mandate.members[id].displayName;
          const Icon = signed ? Check : busy === id ? Loader2 : PenLine;
          return (
            <button key={id} type="button" className="agree-sign" disabled={signed || busy !== null} data-signed={signed}
              onClick={() => void act(id)}>
              <Icon aria-hidden="true" size={16} className={busy === id ? "spin" : undefined} />
              {signed ? `Firmó ${name}` : busy === id ? "Guardando…" : `Firmar como ${name}`}
            </button>
          );
        })}
      </div>
      {state.demoMode && <p className="agree-demo-note">En la demo podés firmar desde los dos teléfonos.</p>}
      {error && <p className="ob-error" role="alert">{error}</p>}
      {confirmDiscard ? (
        <div className="agree-discard-confirm">
          <p>¿Descartar la propuesta{signedCount ? " y la firma registrada" : ""}?</p>
          <div>
            <button type="button" className="ob-text-btn" disabled={busy !== null} onClick={() => setConfirmDiscard(false)}>Conservar</button>
            <button type="button" className="ob-text-btn" disabled={busy !== null} onClick={() => void act("discard")}>Sí, descartar</button>
          </div>
        </div>
      ) : (
        <button type="button" className="ob-text-btn agree-discard" disabled={busy !== null} onClick={() => setConfirmDiscard(true)}>Descartar propuesta</button>
      )}
    </section>
  );
}

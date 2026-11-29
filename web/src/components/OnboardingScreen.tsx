import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, FileText, Loader2, LockKeyhole, MessageSquareText, SlidersHorizontal } from "lucide-react";
import { AgreementTerms, DraftCard } from "./DraftCard";
import { AgreementEditor } from "./AgreementEditor";
import type { OnboardingChat } from "./OnboardingChat";
import { nidoApi } from "../api";
import { MEMBERS, type DashboardState } from "../types";
import keysImage from "../assets/llaves-del-hogar.webp";
import "../styles/onboarding.css";

interface Props {
  state: DashboardState;
  onUpdated: (next: DashboardState) => void;
  onRefresh: () => void;
}

export function OnboardingScreen({ state, onUpdated, onRefresh }: Props) {
  const [custom, setCustom] = useState(false);
  const [Chat, setChat] = useState<typeof OnboardingChat | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const step = state.draft ? "sign" : custom ? "custom" : "suggested";
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current !== step) {
      panelRef.current?.focus();
      lastStep.current = step;
    }
  }, [step]);

  const useSuggested = async () => {
    if (busy || state.draft) return;
    setBusy(true);
    setError("");
    try {
      const r = await nidoApi.propose("deyvi", {}, false);
      if (r.state) onUpdated(r.state);
      if (!r.ok || !r.state?.draft) setError(r.errors?.join(" ") || r.reason || "No pudimos preparar el acuerdo. Volvé a intentarlo.");
    } catch {
      setError("Se interrumpió la conexión. Volvé a intentarlo para preparar el acuerdo.");
    } finally {
      setBusy(false);
    }
  };

  const openCustom = async () => {
    setCustom(true);
    setLoadFailed(false);
    setError("");
    if (Chat) return;
    try {
      const module = await import("./OnboardingChat");
      setChat(() => module.OnboardingChat);
    } catch {
      setLoadFailed(true);
    }
  };

  const demoAccounts = MEMBERS.every((id) => state.beloMode[id] === "demo");
  return (
    <main className="ob-page">
      <header className="ob-mast">
        <div className="ob-brand" aria-label="Nido con belo">
          <img src="/nido-mark.svg" width="34" height="34" alt="" />
          <span>Nido</span><span className="ob-brand-partner">× belo</span>
        </div>
        <ol className="ob-progress" aria-label="Preparación de la caja">
          <li aria-current={step !== "sign" ? "step" : undefined}><span>{step === "sign" ? <Check size={11} /> : "1"}</span> Acuerdo</li>
          <li aria-current={step === "sign" ? "step" : undefined}><span>2</span> Firmas</li>
        </ol>
      </header>
      <div className="ob-layout">
        <div className="ob-intro">
          <h1>La caja común <em>del hogar.</em></h1>
          <p>Compartan los gastos desde sus propias cuentas de belo. Nido paga según las reglas que firman los dos.</p>
          <div className="ob-photo" aria-hidden="true"><img src={keysImage} alt="" width="960" height="640" fetchPriority="high" /></div>
        </div>
        <div className="ob-work" tabIndex={-1} ref={panelRef} aria-label={step === "sign" ? "Firma del acuerdo" : "Crear el acuerdo"}>
          {state.draft ? (
            <DraftCard key={state.draft.id} state={state} onUpdated={onUpdated} variant="onboarding" />
          ) : custom && Chat ? (
            <Chat onRefresh={onRefresh} onBack={() => setCustom(false)} onEdit={() => setEditing(true)} />
          ) : custom ? (
            <section className="ob-paper">
              <button type="button" className="ob-text-btn ob-back" onClick={() => setCustom(false)}><ArrowLeft size={15} /> Volver al acuerdo sugerido</button>
              {loadFailed ? <>
                <p className="ob-error" role="alert">No pudimos cargar el chat. Revisá la conexión y recargá la página, o editá las reglas a mano.</p>
                <button className="ob-primary" type="button" onClick={() => window.location.reload()}>Recargar página</button>
                <button className="ob-text-btn ob-manual" type="button" onClick={() => setEditing(true)}><SlidersHorizontal size={15} /> Editar a mano</button>
              </> : <div className="ob-loading" role="status"><Loader2 className="spin" size={18} /> Abriendo el chat de Nido…</div>}
            </section>
          ) : (
            <section className="ob-paper ob-suggested" aria-labelledby="ob-suggested-title">
              <div className="ob-sheet-title"><FileText size={27} aria-hidden="true" /><h2 id="ob-suggested-title">Acuerdo sugerido</h2></div>
              <p className="ob-note">Así se repartirían los gastos del hogar.</p>
              <AgreementTerms state={state} />
              {error && <p className="ob-error" role="alert">{error}</p>}
              <button type="button" className="ob-primary" disabled={busy} onClick={() => void useSuggested()}>
                {busy ? <>Preparando acuerdo <Loader2 className="spin" size={17} /></> : <>Usar el acuerdo sugerido <ArrowRight size={17} /></>}
              </button>
              <div className="ob-alternatives">
                <button type="button" className="ob-text-btn" disabled={busy} onClick={() => void openCustom()}><MessageSquareText size={16} /> Escribir mis reglas</button>
                <button type="button" className="ob-text-btn" disabled={busy} onClick={() => setEditing(true)}><SlidersHorizontal size={15} /> Editar a mano</button>
              </div>
            </section>
          )}
        </div>
      </div>
      <footer className="ob-foot">
        <div className="ob-accounts">
          <span className="ob-avatars" aria-hidden="true">{MEMBERS.map((id) => <i key={id}>{state.mandate.members[id].displayName.charAt(0)}</i>)}</span>
          <div><strong>{demoAccounts ? "Dos cuentas de prueba" : "Cuentas del hogar"}</strong>
            <p>{MEMBERS.map((id) => (
              <span key={id}>${state.mandate.members[id].belotag}{!demoAccounts && ` · ${state.beloMode[id] === "demo" ? "demo" : state.oauthStatus?.connected ? "real conectada" : "real sin conectar"}`}</span>
            ))}</p>
          </div>
        </div>
        <div className="ob-privacy"><LockKeyhole size={15} /> Cada saldo personal es privado.</div>
      </footer>
      {editing && <AgreementEditor state={state} proposer="deyvi" onClose={() => setEditing(false)} onUpdated={onUpdated} />}
    </main>
  );
}

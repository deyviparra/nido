import { useEffect, useRef, useState } from "react";
import { useEveAgent } from "eve/react";
import { householdHeader } from "../household";
import ReactMarkdown from "react-markdown";
import { CheckCircle2, Loader2, Send, Sliders, Sparkles, Wand2 } from "lucide-react";
import { DraftCard } from "./DraftCard";
import { AgreementEditor } from "./AgreementEditor";
import { nidoApi } from "../api";
import type { DashboardState } from "../types";

interface Props {
  state: DashboardState | null;
  onUpdated: (next: DashboardState) => void;
  onRefresh: () => void;
}

const EXAMPLE =
  "Repartimos los gastos de la casa 60/40, con un presupuesto de 2000 USD por mes. Si un pago es de más de 300 USD lo aprobamos los dos y nada de más de 500 por pago, salvo el alquiler que llega a 800.";

function AccountStatus({ state }: { state: DashboardState }) {
  const { mandate, beloMode, oauthStatus } = state;
  const deyviReal = beloMode.deyvi === "real";
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
      <span className={`badge ${deyviReal && oauthStatus?.connected ? "badge-ok" : "badge-warn"}`}>
        <CheckCircle2 size={12} /> ${mandate.members.deyvi.belotag} ·{" "}
        {deyviReal ? (oauthStatus?.connected ? "cuenta belo real conectada" : "cuenta real sin conectar") : "cuenta demo"}
      </span>
      <span className="badge badge-warn">${mandate.members.daniela.belotag} · cuenta demo (simulada)</span>
    </div>
  );
}

function OnboardingChat({ state, onRefresh }: { state: DashboardState; onRefresh: () => void }) {
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const agent = useEveAgent({
    headers: () => ({ "X-Nido-User": "deyvi", "X-Nido-Channel": "group", ...householdHeader() }),
    onFinish: () => onRefresh(),
  });
  const isBusy = agent.status === "busy" || agent.status === "resuming";

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [agent.messages.length, agent.status]);

  const send = (text: string) => {
    const clean = text.trim();
    if (!clean || isBusy) return;
    setDraft("");
    void agent.send(clean);
  };

  return (
    <div className="belo-card" style={{ width: "100%", overflow: "hidden" }}>
      <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--belo-border)" }}>
        <div className="belo-overline" style={{ color: "var(--belo-mint)" }}>PASO 1 · CONTALE A NIDO</div>
        <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>¿Cómo quieren manejar la plata de la casa?</div>
      </div>

      <div style={{ maxHeight: 260, minHeight: 120, overflowY: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
        {agent.messages.length === 0 && (
          <div style={{ color: "var(--belo-text-secondary)", fontSize: 13, lineHeight: 1.5 }}>
            Escribilo como se lo dirías a tu pareja. Nido lo convierte en una propuesta de acuerdo que firman los dos. Por ejemplo:
            <button
              type="button"
              className="quick-chip"
              style={{ textAlign: "left", whiteSpace: "normal", padding: "8px 12px", marginTop: 10, display: "block" }}
              onClick={() => send(EXAMPLE)}
            >
              “{EXAMPLE}”
            </button>
          </div>
        )}
        {agent.messages.map((m) => {
          const text = m.parts
            .filter((p): p is { type: "text"; text: string } => p.type === "text")
            .map((p) => p.text)
            .join("\n")
            .trim();
          if (!text) return null;
          return (
            <div key={m.id} className={`msg-bubble ${m.role === "user" ? "msg-user" : "msg-assistant"}`}>
              <div className="msg-markdown">
                <ReactMarkdown>{text}</ReactMarkdown>
              </div>
            </div>
          );
        })}
        {isBusy && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--belo-mint)" }}>
            <Loader2 size={14} className="spin" /> Nido está armando la propuesta…
          </div>
        )}
        {agent.error && <div className="badge badge-block">{agent.error.message}</div>}
        <div ref={endRef} />
      </div>

      <form
        className="chat-composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <input
          className="chat-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={isBusy}
          placeholder="Ej: 50/50, presupuesto 1500 USD, OK de los dos arriba de 200…"
          aria-label="Reglas del hogar"
        />
        <button className="belo-btn-primary" type="submit" disabled={isBusy} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Send size={14} /> Enviar
        </button>
      </form>
    </div>
  );
}

export function OnboardingScreen({ state, onUpdated, onRefresh }: Props) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const useSuggested = async () => {
    setBusy(true);
    try {
      const r = await nidoApi.propose("deyvi", {}, false);
      if (r.state) onUpdated(r.state);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="onboarding-shell">
      <div style={{ textAlign: "center", maxWidth: 640 }}>
        <div className="hero-chip">
          <Sparkles size={13} /> Nido × belo
        </div>
        <h1 className="onboarding-title">La caja común del hogar, sin cuenta conjunta</h1>
        <p className="onboarding-sub">
          Cada uno sigue con su cuenta de belo y su privacidad. Firman un acuerdo y Nido paga los gastos de la casa respetando el reparto.
        </p>
      </div>

      {!state ? (
        <div className="belo-card card-pad" style={{ color: "var(--belo-text-secondary)", fontSize: 13 }}>
          Conectando con Nido… levantá el agente con <code>npm run dev</code> en <code>nido/agent</code>.
        </div>
      ) : (
        <>
          <AccountStatus state={state} />
          <div style={{ width: "100%", maxWidth: 680, display: "flex", flexDirection: "column", gap: 14 }}>
            <OnboardingChat state={state} onRefresh={onRefresh} />

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => void useSuggested()}>
                <Wand2 size={14} /> Usar el acuerdo sugerido (60/40)
              </button>
              <button type="button" className="btn-ghost" onClick={() => setEditing(true)}>
                <Sliders size={14} /> Editar a mano
              </button>
            </div>

            {state.draft ? (
              <>
                <div className="belo-overline" style={{ textAlign: "center" }}>PASO 2 · FIRMEN LOS DOS</div>
                <DraftCard state={state} onUpdated={onUpdated} variant="onboarding" />
              </>
            ) : (
              <div style={{ textAlign: "center", fontSize: 12, color: "var(--belo-text-muted)" }}>
                Cuando haya una propuesta, aparece acá para que la firmen los dos. Hasta entonces Nido no paga nada.
              </div>
            )}
          </div>
        </>
      )}

      {editing && state && (
        <AgreementEditor state={state} proposer="deyvi" onClose={() => setEditing(false)} onUpdated={onUpdated} />
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { useEveAgent } from "eve/react";
import ReactMarkdown from "react-markdown";
import { ArrowLeft, ArrowRight, Loader2, SlidersHorizontal } from "lucide-react";
import { householdHeader } from "../household";

const EXAMPLE = "Queremos repartir los gastos 50/50, con un presupuesto de 1.500 USD por mes. Para pagos de más de 200 USD queremos aprobar los dos.";

export function OnboardingChat({ onRefresh, onBack, onEdit }: { onRefresh: () => void; onBack: () => void; onEdit: () => void }) {
  const [rules, setRules] = useState("");
  const [sendError, setSendError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const textArea = useRef<HTMLTextAreaElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const sent = useRef("");
  const agent = useEveAgent({
    headers: () => ({ "X-Nido-User": "deyvi", "X-Nido-Channel": "group", ...householdHeader() }),
    onFinish: onRefresh,
    onError: () => {
      setSendError(true);
      setRules((current) => current || sent.current);
    },
  });
  const busy = submitting || agent.status === "busy" || agent.status === "resuming";

  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [agent.messages, agent.status]);

  const send = async () => {
    const text = rules.trim();
    if (!text || busy) return;
    sent.current = text;
    setSubmitting(true);
    setSendError(false);
    try {
      await agent.send(text);
      setRules((current) => current === text ? "" : current);
    } catch {
      setSendError(true);
      setRules(text);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="ob-paper ob-chat" aria-label="Reglas propias">
      <button className="ob-text-btn ob-back" type="button" disabled={busy} onClick={onBack}><ArrowLeft size={15} /> Volver al acuerdo sugerido</button>
      <h2>Sus propias reglas</h2>
      <p className="ob-note">Contale a Nido cómo quieren repartir los gastos y cuándo necesitan aprobar juntos.</p>
      {agent.messages.length > 0 && (
        <div className="ob-history" role="log" aria-label="Conversación sobre las reglas" ref={history}>
          {agent.messages.map((m) => {
            const text = m.parts.filter((p): p is { type: "text"; text: string } => p.type === "text").map((p) => p.text).join("\n").trim();
            return text ? <div key={m.id} className="ob-message"><strong>{m.role === "user" ? "Vos" : "Nido"}</strong><ReactMarkdown>{text}</ReactMarkdown></div> : null;
          })}
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <label htmlFor="ob-rules">Reglas del hogar</label>
        <textarea id="ob-rules" ref={textArea} value={rules} onChange={(e) => setRules(e.target.value)} disabled={busy}
          placeholder="Por ejemplo, mitad y mitad para el súper y el alquiler…" rows={4} />
        <button className="ob-text-btn ob-example" type="button" disabled={busy} onClick={() => { setRules(EXAMPLE); textArea.current?.focus(); }}>Usar un ejemplo</button>
        {(sendError || agent.error) && <p className="ob-error" role="alert">Nido no pudo completar la propuesta. Podés reintentar, usar el acuerdo sugerido o editar las reglas a mano.</p>}
        <button className="ob-primary" type="submit" disabled={!rules.trim() || busy}>
          {busy ? <><Loader2 className="spin" size={17} /> Preparando propuesta…</> : <>Preparar propuesta <ArrowRight size={17} /></>}
        </button>
        {busy && <span className="ob-sr-only" role="status">Nido está preparando la propuesta</span>}
      </form>
      <button className="ob-text-btn ob-manual" type="button" disabled={busy} onClick={onEdit}><SlidersHorizontal size={15} /> Editar a mano</button>
    </section>
  );
}

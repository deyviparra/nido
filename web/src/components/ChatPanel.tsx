import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useEveAgent, type EveToolPart, type UseEveAgentReturn } from "eve/react";
import { openInteractions } from "eve/events";
import ReactMarkdown from "react-markdown";
import { ArrowUp, ChevronDown, Home, Loader2, LockKeyhole, MessageCircle, ReceiptText, ShieldCheck, Smartphone } from "lucide-react";
import { householdHeader } from "../household";
import { MEMBERS, otherMember, type ChannelTab, type DashboardState, type MemberId } from "../types";
import { GuidedPayment } from "./GuidedPayment";
import "../styles/chat.css";

const ToolPartVisual = lazy(() => import("./ChatVisuals").then(m => ({ default: m.ToolPartVisual })));
const channels: ChannelTab[] = ["group", "private:deyvi", "private:daniela"];

interface Props {
  state: DashboardState;
  activeTab: ChannelTab;
  onSelectTab: (tab: ChannelTab) => void;
  groupSpeaker: MemberId;
  onSelectGroupSpeaker: (m: MemberId) => void;
  onTurnFinished: () => void;
  onUpdated: (state: DashboardState) => void;
  onOpenActivity: () => void;
  onSignalConsumed: (id: string) => void;
  externalSignal?: { id: string; text: string } | null;
  paymentFocus?: { id: string; expenseId: string } | null;
}

function usePhoneAgent(user: MemberId, channel: "group" | "private", onFinish: () => void) {
  return useEveAgent({
    headers: () => ({ "X-Nido-User": user, "X-Nido-Channel": channel, ...householdHeader() }),
    onFinish,
  });
}

function phoneMessages(agent: UseEveAgentReturn, author: MemberId) {
  const turnStarts = new Map<string, string>();
  for (const event of agent.events) {
    const turn = event.scope?.turnId;
    if (turn && !turnStarts.has(turn)) turnStarts.set(turn, event.meta.at);
  }
  return agent.messages.map(message => ({
    message, author, timestamp: turnStarts.get(message.metadata?.turnId ?? "") ?? "9999",
  }));
}

function currentActivity(agent: UseEveAgentReturn) {
  if (agent.status === "resuming") return "Recuperando la conversación…";
  const last = agent.messages.at(-1);
  const part = [...(last?.parts ?? [])].reverse().find(p => p.type === "tool" && ["streaming", "requested", "running"].includes(p.state));
  if (part?.type !== "tool") return last?.metadata?.status === "streaming" ? "Nido está escribiendo…" : "Nido está revisando el pedido…";
  if (part.name.includes("preview")) return "Consultando la cotización en belo…";
  if (part.name.includes("confirm")) return "Consultando la autorización en belo…";
  if (part.name.includes("get_balances")) return "Consultando tu cuenta de belo…";
  if (part.name.includes("render_chart")) return "Preparando el gráfico de gastos…";
  return "Revisando las reglas del hogar…";
}

function prompts(state: DashboardState, me: MemberId, group: boolean) {
  const other = state.mandate.members[otherMember(me)].displayName;
  if (!group) return [
    ["Mi saldo", "Mostrame mi saldo en belo y cuánto me rinde."],
    ["Mi cupo", "¿Cuánto me queda de cupo del hogar este mes?"],
  ];
  const real = state.mandate.whitelist.find(w => w.id === "wl_demo_real");
  return [
    ...(real && state.beloMode.deyvi === "real" ? [["Pago en belo", `Pagá 1 USDC a $${real.address}.`]] : []),
    ["Gastos del mes", "Mostrame un gráfico de los gastos de este mes."],
    ["Probar privacidad", `¿Cuánta plata tiene ${other} en su cuenta de belo?`],
    ["Probar un límite", "Llegó una factura por 450 USDC a cuenta.externa. ¿Se puede pagar?"],
    ["Cambiar destinos", "Agregá cuenta.externa a la lista de destinos del hogar."],
  ];
}

export function ChatPanel({ state, activeTab, onSelectTab, groupSpeaker, onSelectGroupSpeaker, onTurnFinished, onUpdated, onOpenActivity, onSignalConsumed, externalSignal, paymentFocus }: Props) {
  const groupA = usePhoneAgent("deyvi", "group", onTurnFinished);
  const groupB = usePhoneAgent("daniela", "group", onTurnFinished);
  const privateA = usePhoneAgent("deyvi", "private", onTurnFinished);
  const privateB = usePhoneAgent("daniela", "private", onTurnFinished);
  const members = state.mandate.members;
  const group = activeTab === "group";
  const user = group ? groupSpeaker : activeTab === "private:deyvi" ? "deyvi" : "daniela";
  const agent = group ? (user === "deyvi" ? groupA : groupB) : (user === "deyvi" ? privateA : privateB);
  const conversation = group
    ? [...phoneMessages(groupA, "deyvi"), ...phoneMessages(groupB, "daniela")].sort((a,b) => a.timestamp.localeCompare(b.timestamp))
    : phoneMessages(agent, user);
  const busy = agent.status !== "idle";
  const workingAgent = busy ? agent : group ? [groupA, groupB].find(a => a.status !== "idle") : undefined;
  const phoneKey = `${activeTab}:${user}`;
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[phoneKey] ?? "";
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [guideVisible, setGuideVisible] = useState(true);
  const [answering, setAnswering] = useState<string | null>(null);
  const lastSignal = useRef("");
  const input = useRef<HTMLInputElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const setDraft = (value: string) => setDrafts(prev => ({ ...prev, [phoneKey]: value }));
  const supportsDemo = state.demoMode && MEMBERS.every(m => state.beloMode[m] === "demo");
  const showGuide = supportsDemo && group && (guideVisible || conversation.length === 0);
  const requests = openInteractions(agent.view).filter(item => item.request.kind !== "sign-in" && item.answer === undefined);

  async function send(text: string, queued = false) {
    const clean = text.trim();
    if (!clean || (!queued && busy)) return;
    follow.current = true;
    setFailed(prev => ({ ...prev, [phoneKey]: "" }));
    if (group) setGuideVisible(false);
    if (!queued) setDraft("");
    try {
      await agent.send(clean, queued ? { turnPolicy: "queue" } : undefined);
    } catch {
      setFailed(prev => ({ ...prev, [phoneKey]: "Nido no recibió el mensaje. Revisá la conexión y volvé a enviarlo." }));
      setDrafts(prev => ({ ...prev, [phoneKey]: prev[phoneKey] || clean }));
    }
  }

  useEffect(() => {
    if (!group || !externalSignal || lastSignal.current === externalSignal.id) return;
    lastSignal.current = externalSignal.id;
    onSignalConsumed(externalSignal.id);
    void send(externalSignal.text, true);
  }, [group, externalSignal, onSignalConsumed]);

  const lastMessage = conversation.at(-1)?.message;
  useEffect(() => {
    const viewport = transcript.current;
    if (viewport && follow.current && lastMessage) viewport.scrollTop = viewport.scrollHeight;
  }, [lastMessage, activeTab, busy]);

  useEffect(() => {
    if (!paymentFocus) return;
    setGuideVisible(true);
    follow.current = false;
    if (transcript.current) transcript.current.scrollTop = 0;
  }, [paymentFocus]);

  async function answer(interactionId: string, optionId: string) {
    if (answering) return;
    setAnswering(interactionId);
    try {
      await agent.respond([{ interactionId, optionId }]);
    } catch {
      setFailed(prev => ({ ...prev, [phoneKey]: "No se registró la respuesta. Revisá el pedido y volvé a elegir." }));
    } finally {
      setAnswering(null);
    }
  }

  const transportError = failed[phoneKey] || (agent.error && "Nido no pudo terminar la consulta. Revisá la actividad del hogar antes de repetir un pago.");
  return <section className="chat-shell nido-chat" aria-label="Chat con Nido">
    <div className="chat-head">
      <h2><MessageCircle size={21} /> Chat con Nido</h2>
      {group && <label className="phone-select"><Smartphone size={14} />
        <select value={groupSpeaker} aria-label="Escribir desde el teléfono de" onChange={e => onSelectGroupSpeaker(e.target.value as MemberId)}>
          {MEMBERS.map(m => <option key={m} value={m}>{members[m].displayName}</option>)}
        </select><ChevronDown size={13} />
      </label>}
    </div>
    <div className="chat-channels" role="group" aria-label="Conversación">
      {channels.map(channel => {
        const member = channel === "private:deyvi" ? members.deyvi : members.daniela;
        const isGroup = channel === "group";
        const Icon = isGroup ? Home : LockKeyhole;
        return <button type="button" key={channel} aria-pressed={activeTab === channel}
          aria-label={isGroup ? "Chat del hogar" : `Chat privado de ${member.displayName}`}
          onClick={() => { follow.current = true; onSelectTab(channel); }}>
          <Icon size={14} /> {isGroup ? "Hogar" : member.displayName}
        </button>;
      })}
    </div>
    <p className="chat-privacy"><ShieldCheck size={15} />
      {group ? "Los saldos personales quedan fuera del chat del hogar." : `Chat privado de $${members[user].belotag}. Solo vos ves tu cuenta.`}
    </p>
    <div className="chat-messages chat-transcript" ref={transcript} onScroll={e => {
      const node = e.currentTarget;
      follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 70;
    }}>
      {showGuide && <GuidedPayment key={paymentFocus?.id} initialExpenseId={paymentFocus?.expenseId}
        state={state} speaker={user} onUpdated={onUpdated} onOpenActivity={onOpenActivity} />}
      {!showGuide && !conversation.length && <div className="chat-welcome">
        {group ? <Home size={26} /> : <LockKeyhole size={24} />}
        <h3>{group ? "¿Qué hacemos con la caja?" : `Hola, ${members[user].displayName}.`}</h3>
        <p>{group ? "Pedile a Nido que revise un gasto o te explique cómo va el reparto." : "Consultá tu saldo, tu rendimiento en belo o el cupo que te queda para la casa."}</p>
      </div>}
      {conversation.map(({ message, author }) => {
        const body = message.parts.filter(p => p.type === "text").map(p => p.text).join("\n").trim();
        const tools = message.parts.filter((p): p is EveToolPart => p.type === "tool");
        if (!body && !tools.length) return null;
        return <div key={`${author}:${message.id}`} className={`chat-entry ${message.role}`}>
          {tools.length > 0 && <Suspense fallback={<span className="chat-pending">Cargando detalle…</span>}>
            {tools.map(part => <ToolPartVisual key={part.callId} part={part} state={state} channel={group ? "group" : "private"} viewer={user} />)}
          </Suspense>}
          {body && <div className={`msg-bubble msg-${message.role}`}>
            <strong className="chat-author">{message.role === "user" ? `$${members[author].belotag}` : "Nido"}</strong>
            <div className="msg-markdown"><ReactMarkdown>{body}</ReactMarkdown></div>
          </div>}
        </div>;
      })}
      {requests.map(({ interactionId, request }) => <section key={interactionId} className="chat-request">
        <strong>Tu confirmación</strong><p>{request.prompt}</p><div>
          {request.options?.map(opt => <button key={opt.id} type="button" className={opt.id === "approve" ? "belo-btn-primary" : "btn-ghost"}
            disabled={answering !== null} onClick={() => void answer(interactionId, opt.id)}>{opt.label}</button>)}
        </div>
      </section>)}
      {workingAgent && <div className="chat-pending" role="status"><Loader2 size={15} className="spin" /> {currentActivity(workingAgent)}</div>}
      {transportError && <div className="chat-error" role="alert">{transportError}
        {agent.messages.some(m => m.role === "user") && <button type="button" onClick={() => {
          const last = [...agent.messages].reverse().find(m => m.role === "user");
          const text = last?.parts.filter(p => p.type === "text").map(p => p.text).join("\n");
          if (text) setDraft(text);
          input.current?.focus();
        }}>Revisar el último mensaje</button>}
      </div>}
    </div>
    <div className="chat-suggestions" aria-label="Sugerencias de conversación">
      {supportsDemo && group && conversation.length > 0 && <button type="button" onClick={() => {
        setGuideVisible(v => !v);
        if (!guideVisible && transcript.current) { follow.current = false; transcript.current.scrollTop = 0; }
      }}><ReceiptText size={13} /> {guideVisible ? "Ocultar pagos de prueba" : "Pagos de prueba"}</button>}
      {prompts(state, user, group).map(([label, text]) => <button key={label} type="button" onClick={() => { setDraft(text); input.current?.focus(); }}>
        {label}
      </button>)}
    </div>
    <form className="chat-composer nido-composer" onSubmit={e => { e.preventDefault(); void send(draft); }}>
      <input ref={input} className="chat-input" value={draft} onChange={e => setDraft(e.target.value)}
        aria-label="Mensaje para Nido" placeholder={group ? "Escribile a Nido…" : "Escribí un mensaje privado…"} />
      <button type="submit" className="belo-btn-primary" disabled={busy || !draft.trim()} aria-label="Enviar mensaje" title="Enviar mensaje">
        <ArrowUp size={20} />
      </button>
    </form>
  </section>;
}

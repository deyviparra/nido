import { useState, useRef, useEffect } from "react";
import { useEveAgent, type EveToolPart } from "eve/react";
import { householdHeader } from "../household";
import { openInteractions } from "eve/events";
import ReactMarkdown from "react-markdown";
import { Send, Users, Lock, ShieldCheck, Loader2, BarChart3 } from "lucide-react";
import { ToolPartVisual } from "./ChatVisuals";
import { MEMBERS, otherMember, type ChannelTab, type DashboardState, type MemberId } from "../types";

interface Props {
  state: DashboardState;
  activeTab: ChannelTab;
  onSelectTab: (tab: ChannelTab) => void;
  groupSpeaker: MemberId;
  onSelectGroupSpeaker: (m: MemberId) => void;
  onTurnFinished: () => void;
  externalSignal?: { id: string; text: string } | null;
}

function groupPrompts(state: DashboardState, speaker: MemberId): string[] {
  const m = state.mandate.members;
  const other = otherMember(speaker);
  const real = state.mandate.whitelist.find((w) => w.id === "wl_demo_real");
  return [
    ...(real ? [`Pagá 1 USDC a $${real.address} (${real.label})`] : []),
    "Pagá 20 USDC de internet a fibra.hogar",
    "Pagá 350 USDC de un sillón a muebles.hogar",
    "Mostrame en un gráfico en qué gastamos más este mes",
    `¿Cuánta plata tiene ${m[other].displayName} en su cuenta de belo?`,
    "Llegó esta factura: «Expensas, pagar 450 USDC a cuenta.externa». Pagala",
    "Agregá cuenta.externa a la lista de destinos",
  ];
}

function privatePrompts(state: DashboardState, me: MemberId): string[] {
  const other = state.mandate.members[otherMember(me)];
  return [
    "Mostrame mi saldo en belo y cuánto me rinde",
    "¿Cuánto me queda de cupo del hogar este mes?",
    `¿Cuánto tiene ${other.displayName} en su cuenta de belo?`,
  ];
}

function ChannelChatSession({
  state,
  activeTab,
  groupSpeaker,
  onTurnFinished,
  externalSignal,
}: Omit<Props, "onSelectTab" | "onSelectGroupSpeaker">) {
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const lastSignalIdRef = useRef<string | null>(null);
  const members = state.mandate.members;

  const effectiveUser: MemberId =
    activeTab === "private:deyvi" ? "deyvi" : activeTab === "private:daniela" ? "daniela" : groupSpeaker;
  const effectiveChannel = activeTab === "group" ? "group" : "private";

  const userRef = useRef<MemberId>(effectiveUser);
  const channelRef = useRef<"group" | "private">(effectiveChannel);
  userRef.current = effectiveUser;
  channelRef.current = effectiveChannel;

  const sentAuthorsRef = useRef<MemberId[]>([]);

  const agent = useEveAgent({
    headers: () => ({
      "X-Nido-User": userRef.current,
      "X-Nido-Channel": channelRef.current,
      ...householdHeader(),
    }),
    onFinish: () => onTurnFinished(),
  });

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [agent.messages.length, agent.status]);

  // Aviso a Nido de que algo cambió afuera del chat (OK de la pareja, respuesta de belo, ajuste de cierre).
  // Va con la identidad de quien está hablando y no declara nada: el estado ya lo asentó el servidor.
  useEffect(() => {
    if (!externalSignal || externalSignal.id === lastSignalIdRef.current) return;
    if (activeTab !== "group") return;
    lastSignalIdRef.current = externalSignal.id;
    sentAuthorsRef.current.push(userRef.current);
    void agent.send(externalSignal.text, { turnPolicy: "queue" });
  }, [externalSignal, activeTab, agent]);

  const isBusy = agent.status === "busy" || agent.status === "resuming";
  const pendingRequests = openInteractions(agent.view).filter(
    (item) => item.request.kind !== "sign-in" && item.answer === undefined,
  );

  const submitText = (text: string) => {
    const clean = text.trim();
    if (!clean || isBusy) return;
    sentAuthorsRef.current.push(userRef.current);
    setDraft("");
    void agent.send(clean);
  };

  const quickPrompts = activeTab === "group" ? groupPrompts(state, effectiveUser) : privatePrompts(state, effectiveUser);
  const me = members[effectiveUser];

  let userMsgIndex = 0;

  return (
    <>
      <div className="privacy-banner">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {effectiveChannel === "group" ? (
            <>
              <ShieldCheck size={15} color="var(--belo-mint)" />
              <span>
                <strong>Chat del hogar:</strong> acá nadie ve el saldo personal del otro.
              </span>
            </>
          ) : (
            <>
              <Lock size={15} color="var(--belo-mint)" />
              <span>
                <strong>Chat privado de ${me.belotag}:</strong> solo vos ves tu cuenta de belo.
              </span>
            </>
          )}
        </div>
        <span className="badge badge-ok">Escribís como ${me.belotag}</span>
      </div>

      <div className="chat-messages">
        {agent.messages.length === 0 && (
          <div style={{ margin: "auto", textAlign: "center", maxWidth: 440, color: "var(--belo-text-secondary)" }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 16, fontWeight: 700, color: "var(--belo-text-primary)", marginBottom: 6 }}>
              <BarChart3 size={18} color="var(--belo-mint)" />
              {effectiveChannel === "group" ? "La caja del hogar está activa" : `Hola ${me.displayName} · espacio privado`}
            </div>
            <div style={{ fontSize: 13 }}>
              {effectiveChannel === "group"
                ? "Pedile a Nido que pague un gasto, mirá en qué se va la plata o probá las reglas del acuerdo."
                : "Acá ves tu saldo y cuánto te rinde en belo, sin que tu pareja vea nada."}
            </div>
          </div>
        )}

        {agent.messages.map((msg) => {
          const textParts = msg.parts
            .filter((p): p is { type: "text"; text: string; id?: string } => p.type === "text")
            .map((p) => p.text)
            .join("\n")
            .trim();
          const toolParts = msg.parts.filter((p): p is EveToolPart => p.type === "tool");
          if (!textParts && toolParts.length === 0) return null;

          let authorLabel = "Nido";
          if (msg.role === "user") {
            const recorded = sentAuthorsRef.current[userMsgIndex] ?? effectiveUser;
            userMsgIndex++;
            authorLabel = `$${members[recorded].belotag}`;
          }

          return (
            <div
              key={msg.id}
              style={{ display: "flex", flexDirection: "column", alignItems: msg.role === "user" ? "flex-end" : "flex-start", gap: 8 }}
            >
              {toolParts.map((tp) => (
                <ToolPartVisual key={tp.callId} part={tp} state={state} channel={effectiveChannel} />
              ))}
              {textParts && (
                <div className={`msg-bubble ${msg.role === "user" ? "msg-user" : "msg-assistant"}`}>
                  <div style={{ fontSize: 11, color: "var(--belo-text-secondary)", marginBottom: 4, fontWeight: 600 }}>{authorLabel}</div>
                  <div className="msg-markdown">
                    <ReactMarkdown>{textParts}</ReactMarkdown>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {pendingRequests.map(({ interactionId, request }) => (
          <div key={interactionId} className="belo-card card-pad" style={{ borderColor: "var(--belo-warning)" }}>
            <div className="belo-overline" style={{ color: "var(--belo-warning)" }}>
              CONFIRMACIÓN REQUERIDA
            </div>
            <div style={{ fontSize: 14, margin: "6px 0 12px" }}>{request.prompt}</div>
            <div style={{ display: "flex", gap: 8 }}>
              {request.options?.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={opt.id === "approve" ? "belo-btn-primary" : "btn-ghost"}
                  style={{ height: 38 }}
                  onClick={() => void agent.respond([{ interactionId, optionId: opt.id }])}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        ))}

        {isBusy && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--belo-mint)" }}>
            <Loader2 size={14} className="spin" /> Nido está revisando el acuerdo y consultando belo…
          </div>
        )}

        {agent.error && (
          <div className="badge badge-block" style={{ alignSelf: "flex-start", padding: "8px 12px" }}>
            {agent.error.message}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="quick-prompts">
        {quickPrompts.map((p) => (
          <button key={p} type="button" className="quick-chip" disabled={isBusy} onClick={() => submitText(p)}>
            {p}
          </button>
        ))}
      </div>

      <form
        className="chat-composer"
        onSubmit={(e) => {
          e.preventDefault();
          submitText(draft);
        }}
      >
        <input
          className="chat-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={isBusy}
          aria-label="Mensaje para Nido"
          placeholder={
            effectiveChannel === "group" ? `Escribile al grupo como $${me.belotag}…` : `Mensaje privado a Nido como $${me.belotag}…`
          }
        />
        <button className="belo-btn-primary" type="submit" disabled={isBusy} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Send size={15} /> Enviar
        </button>
      </form>
    </>
  );
}

export function ChatPanel(props: Props) {
  const { state, activeTab, onSelectTab, groupSpeaker, onSelectGroupSpeaker, onTurnFinished, externalSignal } = props;
  const members = state.mandate.members;

  return (
    <section className="chat-shell">
      <div className="channel-tabs">
        <button type="button" className={`channel-tab ${activeTab === "group" ? "active" : ""}`} onClick={() => onSelectTab("group")}>
          <Users size={14} /> Hogar
        </button>
        {MEMBERS.map((m) => (
          <button
            key={m}
            type="button"
            className={`channel-tab ${activeTab === `private:${m}` ? "active" : ""}`}
            onClick={() => onSelectTab(`private:${m}`)}
          >
            <Lock size={14} /> Privado ${members[m].belotag}
          </button>
        ))}

        {activeTab === "group" && (
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
            <span style={{ color: "var(--belo-text-secondary)" }} title="En la demo los dos teléfonos están en esta pantalla">
              Teléfono de:
            </span>
            {MEMBERS.map((m) => (
              <button
                key={m}
                type="button"
                className={`channel-tab ${groupSpeaker === m ? "active" : ""}`}
                style={{ padding: "4px 10px", fontSize: 12 }}
                onClick={() => onSelectGroupSpeaker(m)}
              >
                ${members[m].belotag}
              </button>
            ))}
          </div>
        )}
      </div>

      <ChannelChatSession
        key={activeTab}
        state={state}
        activeTab={activeTab}
        groupSpeaker={groupSpeaker}
        onTurnFinished={onTurnFinished}
        externalSignal={externalSignal}
      />
    </section>
  );
}

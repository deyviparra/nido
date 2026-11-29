import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Activity, CalendarDays, ChevronDown, CirclePause, CirclePlay, FilePenLine, LayoutDashboard, LoaderCircle, MessagesSquare, RefreshCw, RotateCcw, WifiOff } from "lucide-react";
import { HouseholdPanel } from "./components/HouseholdPanel";
import { AuditPanel } from "./components/AuditPanel";
import { AgreementEditor } from "./components/AgreementEditor";
import { OnboardingScreen } from "./components/OnboardingScreen";
import { DemoBanner } from "./DemoBanner";
import { nidoApi } from "./api";
import type { ChannelTab, DashboardState, MemberId, MonthPhase } from "./types";
import "./styles/workspace.css";

const PHASES: Array<[MonthPhase, number]> = [["start", 3], ["mid", 15], ["end", 28]];
const ChatPanel = lazy(() => import("./components/ChatPanel").then(module => ({ default: module.ChatPanel })));
type Panel = "summary" | "chat" | "activity";

class ChatBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="chat-unavailable" role="alert">
      <h2>No pudimos abrir el asistente</h2>
      <p>El acuerdo y los pagos guardados siguen disponibles en el hogar.</p>
      <button type="button" className="btn-ghost" onClick={() => window.location.reload()}><RefreshCw size={15} /> Volver a cargar</button>
    </div>;
  }
}

export default function App() {
  const [state, setState] = useState<DashboardState | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<Panel>("chat");
  const [activeTab, setActiveTab] = useState<ChannelTab>("group");
  const [groupSpeaker, setGroupSpeaker] = useState<MemberId>("deyvi");
  const [externalSignal, setExternalSignal] = useState<{ id: string; text: string } | null>(null);
  const [paymentFocus, setPaymentFocus] = useState<{ id: string; expenseId: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [session, setSession] = useState(0);
  const sequence = useRef(0);
  const scenarioMenu = useRef<HTMLDetailsElement>(null);

  const applyState = useCallback((next: DashboardState) => {
    sequence.current++;
    setState(next);
    setOffline(false);
  }, []);

  const refreshState = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const next = await nidoApi.state();
      if (request !== sequence.current) return;
      if (!next) throw new Error();
      applyState(next);
    } catch {
      if (request === sequence.current) setOffline(true);
    }
  }, [applyState]);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      await refreshState();
      if (live) timer = setTimeout(poll, 4000);
    };
    void poll();
    return () => { live = false; sequence.current++; clearTimeout(timer); };
  }, [refreshState]);

  useEffect(() => {
    const compact = window.matchMedia("(max-width: 840px)");
    const updatePanel = () => {
      if (!compact.matches) setPanel(current => current === "summary" ? "chat" : current);
    };
    compact.addEventListener("change", updatePanel);
    const closeOutside = (event: PointerEvent) => {
      if (scenarioMenu.current && !scenarioMenu.current.contains(event.target as Node)) scenarioMenu.current.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      compact.removeEventListener("change", updatePanel);
    };
  }, []);

  const changePhase = async (phase: MonthPhase, full = false) => {
    if (busy) return;
    if (scenarioMenu.current) scenarioMenu.current.open = false;
    const warning = full
      ? "¿Reiniciar la demo? Se borrarán el acuerdo, los pagos y las conversaciones de esta vista."
      : "¿Cambiar de día? Se reemplazarán los movimientos y las aprobaciones de la demo. El acuerdo se conserva.";
    if ((full || state?.expenses.some(e => !e.id.startsWith("exp_seed_"))) && !window.confirm(warning)) return;
    setBusy(true);
    setError("");
    try {
      const next = await nidoApi.reset(phase, full);
      if (!next) throw new Error();
      applyState(next);
      setActiveTab("group");
      setGroupSpeaker("deyvi");
      setExternalSignal(null);
      setPaymentFocus(null);
      setSession(s => s + 1);
      setPanel("chat");
    } catch {
      setError("No pudimos cargar el escenario. Volvé a intentarlo desde el selector de demo.");
    } finally {
      setBusy(false);
    }
  };

  const pause = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await nidoApi.setPaused(groupSpeaker, state?.mandate.status !== "paused");
      if (result.state) applyState(result.state);
      if (!result.ok || !result.state) throw new Error();
    } catch {
      setError("No pudimos verificar el cambio. Revisá el estado de la caja antes de volver a intentarlo.");
      void refreshState();
    } finally {
      setBusy(false);
    }
  };

  if (!state) return (
    <main className="connection-view">
      <img src="/nido-mark.svg" width="48" height="48" alt="Nido" />
      <h1>{offline ? "Tu hogar está fuera de línea" : "Abriendo tu hogar…"}</h1>
      {offline ? <><p>Revisá la conexión para cargar el acuerdo y los movimientos.</p><button className="btn-ghost" onClick={() => void refreshState()}><RefreshCw size={16}/> Reintentar</button></> : <LoaderCircle className="spin" size={21} aria-label="Cargando" />}
    </main>
  );

  const { mandate } = state;
  const members = mandate.members;
  const simulated = state.beloMode.deyvi === "demo" && state.beloMode.daniela === "demo";
  const paused = mandate.status === "paused";
  const day = Math.max(1, Math.floor((Date.now() - Date.parse(mandate.cycleStartedAt)) / 86400000) + 1);
  const currentPhase = PHASES.reduce((a, b) => Math.abs(a[1] - day) <= Math.abs(b[1] - day) ? a : b)[0];
  const askNido = (text: string) => {
    setPanel("chat");
    setActiveTab("group");
    setExternalSignal({ id: crypto.randomUUID(), text });
  };
  const pending = state.pendingApprovals.length;

  return (
    <>
      {simulated && <DemoBanner />}
      {offline && <div className="connection-note" role="status"><WifiOff size={15} /> Sin conexión. Mostramos la última actualización.</div>}
      {mandate.status === "draft"
        ? <OnboardingScreen state={state} onUpdated={applyState} onRefresh={() => void refreshState()} />
        : <div className="app-shell">
          <header className="workspace-bar">
            <div className="wordmark" aria-label="Nido con belo"><img src="/nido-mark.svg" width="36" height="36" alt="" /><span>Nido</span><i>×</i><b>belo</b></div>
            <div className="workspace-actions">
              <button type="button" className="toolbar-action" onClick={() => setEditing(true)}><FilePenLine size={16} /> Acuerdo</button>
              <button type="button" className={`toolbar-action ${paused ? "is-paused" : ""}`} disabled={busy} onClick={() => void pause()} title={`Como $${members[groupSpeaker].belotag}`}>
                {paused ? <CirclePlay size={16} /> : <CirclePause size={16} />}{paused ? "Reactivar" : "Pausar"}
              </button>
            </div>
          </header>
          {editing && <AgreementEditor state={state} proposer={groupSpeaker} onClose={() => setEditing(false)} onUpdated={(next) => {
            applyState(next);
            if (window.matchMedia("(max-width: 840px)").matches) setPanel("summary");
          }} />}
          <div className="workspace-heading">
            <div>
              <div className="home-title"><h1>Caja del hogar</h1><span className={`home-status ${paused ? "is-paused" : ""}`}>{paused ? "En pausa" : "Activa"}</span></div>
              <p>{members.deyvi.displayName} y {members.daniela.displayName} <span aria-hidden="true">·</span> Día {day} del ciclo</p>
            </div>
            {state.demoMode && simulated && <details className="scenario-menu" ref={scenarioMenu} onKeyDown={e => {
              if (e.key === "Escape" && scenarioMenu.current) {
                scenarioMenu.current.open = false;
                scenarioMenu.current.querySelector("summary")?.focus();
              }
            }}>
              <summary aria-label="Escenario de demo"><CalendarDays size={16} /> Escenario<span className="scenario-qualifier">de demo</span><ChevronDown size={14} /></summary>
              <div className="scenario-content"><p>Cargar gastos de ejemplo</p>
                {PHASES.map(([id, number]) => <button type="button" key={id} aria-pressed={id === currentPhase} disabled={busy || id === currentPhase} onClick={() => void changePhase(id)}>Día {number} {id === currentPhase && <small>Actual</small>}</button>)}
                <button type="button" className="reset-scenario" disabled={busy} onClick={() => void changePhase(currentPhase, true)}><RotateCcw size={14}/> Reiniciar demo</button>
              </div>
            </details>}
          </div>
          {error && <div className="action-error" role="alert">{error}</div>}
          {paused && <div className="pause-note" role="status"><CirclePause size={16}/> La caja está en pausa. Reactivala para iniciar nuevos pagos.</div>}
          <main className="main-grid" data-panel={panel}>
            <nav className="panel-nav" aria-label="Secciones del hogar">
              <button className="summary-nav" type="button" aria-pressed={panel === "summary"} onClick={() => setPanel("summary")}><LayoutDashboard size={16} /> Resumen</button>
              <button type="button" aria-pressed={panel === "chat"} onClick={() => setPanel("chat")}><MessagesSquare size={16} /> Asistente</button>
              <button type="button" aria-pressed={panel === "activity"} onClick={() => setPanel("activity")}><Activity size={16} /> Actividad {pending > 0 && <span className="pending-count">{pending}</span>}</button>
            </nav>
            <div className="panel-summary">
              <HouseholdPanel state={state} onUpdated={applyState} onSettleNow={(from, to, amountUsd) => {
                setGroupSpeaker(from);
                askNido(`Hagamos el ajuste de cierre: transferir ${amountUsd.toFixed(2)} USDC desde mi cuenta ($${members[from].belotag}) a $${members[to].belotag} para dejar el reparto exacto.`);
              }} />
            </div>
            <div className="panel-chat">
              <ChatBoundary key={session}><Suspense fallback={<div role="status" className="chat-loading"><LoaderCircle className="spin" size={18} /> Abriendo el asistente…</div>}>
                <ChatPanel key={session} state={state} activeTab={activeTab} onSelectTab={setActiveTab} groupSpeaker={groupSpeaker} onSelectGroupSpeaker={setGroupSpeaker} onTurnFinished={() => void refreshState()} externalSignal={externalSignal}
                paymentFocus={paymentFocus} onUpdated={applyState} onOpenActivity={() => setPanel("activity")} onSignalConsumed={id => setExternalSignal(current => current?.id === id ? null : current)} />
              </Suspense></ChatBoundary>
            </div>
            <div className="panel-activity">
              <AuditPanel key={session} state={state} onUpdated={applyState} onAskNido={askNido} onOpenChat={expenseId => {
                setPanel("chat");
                setActiveTab("group");
                setPaymentFocus({ id: crypto.randomUUID(), expenseId });
              }} />
            </div>
          </main>
        </div>}
    </>
  );
}

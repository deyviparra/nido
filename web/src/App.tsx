import { useCallback, useEffect, useState } from "react";
import { PauseCircle, PlayCircle, RotateCcw, Settings } from "lucide-react";
import { HouseholdPanel } from "./components/HouseholdPanel";
import { ChatPanel } from "./components/ChatPanel";
import { AuditPanel } from "./components/AuditPanel";
import { AgreementEditor } from "./components/AgreementEditor";
import { OnboardingScreen } from "./components/OnboardingScreen";
import { nidoApi } from "./api";
import type { ChannelTab, DashboardState, MemberId, MonthPhase } from "./types";

const PHASES: Array<[MonthPhase, string]> = [
  ["start", "Día 3"],
  ["mid", "Día 15"],
  ["end", "Día 28"],
];

export default function App() {
  const [state, setState] = useState<DashboardState | null>(null);
  const [phase, setPhase] = useState<MonthPhase>("end");
  const [activeTab, setActiveTab] = useState<ChannelTab>("group");
  const [groupSpeaker, setGroupSpeaker] = useState<MemberId>("deyvi");
  const [externalSignal, setExternalSignal] = useState<{ id: string; text: string } | null>(null);
  const [editing, setEditing] = useState(false);

  const refreshState = useCallback(async () => {
    try {
      const next = await nidoApi.state();
      if (next) setState(next);
    } catch {
      // El agente todavía no levantó
    }
  }, []);

  useEffect(() => {
    void refreshState();
    const id = setInterval(() => void refreshState(), 4000);
    return () => clearInterval(id);
  }, [refreshState]);

  const changePhase = async (nextPhase: MonthPhase, full = false) => {
    setPhase(nextPhase);
    const next = await nidoApi.reset(nextPhase, full);
    if (next) setState(next);
  };

  // El acuerdo sin firmar ES el onboarding: no hay forma de saltearlo.
  if (!state || state.mandate.status === "draft") {
    return <OnboardingScreen state={state} onUpdated={setState} onRefresh={() => void refreshState()} />;
  }

  const isPaused = state.mandate.status === "paused";
  const members = state.mandate.members;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">N</div>
          <div>
            <div style={{ fontWeight: 800, fontSize: 16, letterSpacing: "-0.02em" }}>
              Nido <span style={{ color: "var(--belo-mint)", fontWeight: 600 }}>× belo</span>
            </div>
            <div style={{ fontSize: 12, color: "var(--belo-text-secondary)" }}>
              Caja del hogar · {members.deyvi.displayName} &amp; {members.daniela.displayName} · acuerdo v{state.mandate.version}
            </div>
          </div>
        </div>

        {state.demoMode && (
          <div className="demo-switch" title="Recarga los gastos de demo en otro momento del mes (el acuerdo firmado se conserva)">
            <span className="demo-label">Modo demo</span>
            {PHASES.map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`channel-tab ${phase === id ? "active" : ""}`}
                style={{ padding: "5px 10px", fontSize: 12 }}
                onClick={() => void changePhase(id)}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              className="btn-ghost"
              style={{ padding: "5px 8px" }}
              onClick={() => {
                if (window.confirm("¿Reiniciar toda la demo? Se borra el acuerdo firmado y se vuelve al onboarding.")) {
                  void changePhase(phase, true);
                }
              }}
              title="Reiniciar toda la demo (vuelve al onboarding)"
              aria-label="Reiniciar toda la demo"
            >
              <RotateCcw size={14} />
            </button>
          </div>
        )}

        <div className="topbar-actions">
          <button type="button" className="btn-ghost" onClick={() => setEditing(true)} title="Proponer cambios al acuerdo">
            <Settings size={14} /> Acuerdo
          </button>
          <button
            type="button"
            className={isPaused ? "belo-btn-primary" : "btn-danger-pill"}
            style={isPaused ? { height: 36, padding: "0 14px", fontSize: 13 } : undefined}
            onClick={async () => {
              const r = await nidoApi.togglePause(groupSpeaker);
              if (r.state) setState(r.state);
            }}
            title={`Como $${members[groupSpeaker].belotag}`}
          >
            {isPaused ? <PlayCircle size={15} /> : <PauseCircle size={15} />}
            {isPaused ? "Reactivar" : "Pausar"}
          </button>
        </div>
      </header>

      {editing && (
        <AgreementEditor state={state} proposer={groupSpeaker} onClose={() => setEditing(false)} onUpdated={setState} />
      )}

      <main className="main-grid">
        <HouseholdPanel
          state={state}
          onUpdated={setState}
          onSettleNow={(from, to, amountUsd) => {
            setActiveTab("group");
            setGroupSpeaker(from);
            setExternalSignal({
              id: `settle_${Date.now()}`,
              text: `Hagamos el ajuste de cierre: transferir ${amountUsd.toFixed(2)} USDC desde mi cuenta ($${members[from].belotag}) a $${members[to].belotag} para dejar el reparto exacto.`,
            });
          }}
        />
        <ChatPanel
          state={state}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          groupSpeaker={groupSpeaker}
          onSelectGroupSpeaker={setGroupSpeaker}
          onTurnFinished={() => void refreshState()}
          externalSignal={externalSignal}
        />
        <AuditPanel
          state={state}
          onUpdated={setState}
          onAskNido={(text) => {
            setActiveTab("group");
            setExternalSignal({ id: `sig_${Date.now()}`, text });
          }}
        />
      </main>
    </div>
  );
}

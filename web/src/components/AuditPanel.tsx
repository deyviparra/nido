import { useEffect, useState } from "react";
import { householdHeader } from "../household";
import { ShieldCheck, ShieldAlert, Clock, CheckCircle2, Smartphone } from "lucide-react";
import { nidoApi } from "../api";
import { otherMember, type DashboardState, type MemberId } from "../types";

interface Props {
  state: DashboardState;
  onUpdated: (next: DashboardState) => void;
  /** Avisa a Nido en el chat grupal que algo cambió (el estado ya lo asentó el servidor). */
  onAskNido: (text: string) => void;
}

interface MockPendingTx {
  id: string;
  accountId: MemberId;
  amount: string;
  currency: string;
  address?: string;
  addressType?: string;
}

const EVALS_COUNT = 25;

export function AuditPanel({ state, onUpdated, onAskNido }: Props) {
  const [mockPending, setMockPending] = useState<MockPendingTx[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { mandate, auditLog, expenses } = state;

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch("/eve/v1/mock-belo/api/pending", { headers: householdHeader() });
        if (res.ok && active) {
          const json = (await res.json()) as { pending?: MockPendingTx[] };
          setMockPending(json.pending ?? []);
        }
      } catch {
        // simulador apagado
      }
    };
    void poll();
    const id = setInterval(() => void poll(), 3000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  const partnerRequests = expenses.filter((e) => e.state === "ESPERANDO_PAREJA");

  const decidePartner = async (expenseId: string, approver: MemberId, decision: "approve" | "reject") => {
    setBusyId(expenseId);
    setError(null);
    try {
      const r = await nidoApi.decideExpense(approver, expenseId, decision);
      if (r.state) onUpdated(r.state);
      if (r.ok === false) {
        setError(r.reason ?? "No se pudo registrar la respuesta.");
        return;
      }
      const e = expenses.find((x) => x.id === expenseId);
      onAskNido(
        decision === "approve"
          ? `${mandate.members[approver].displayName} ya respondió el pedido de OK de "${e?.concept ?? expenseId}". Revisá cómo quedó y, si está aprobado, seguí con el pago.`
          : `${mandate.members[approver].displayName} respondió el pedido de OK de "${e?.concept ?? expenseId}". Revisá cómo quedó y contale al grupo.`,
      );
    } finally {
      setBusyId(null);
    }
  };

  const decideBelo = async (tx: MockPendingTx, decision: "approve" | "reject") => {
    setBusyId(tx.id);
    setError(null);
    try {
      const res = await fetch(`/eve/v1/mock-belo/api/decide/${encodeURIComponent(tx.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...householdHeader() },
        body: JSON.stringify({ decision }),
      });
      if (!res.ok) {
        setError("El simulador de belo no respondió.");
        return;
      }
      setMockPending((prev) => prev.filter((t) => t.id !== tx.id));
      // El servidor lee el estado real del simulador y asienta; el navegador no declara nada.
      const r = await nidoApi.syncBelo(tx.id);
      if (r.state) onUpdated(r.state);
      const e = expenses.find((x) => x.beloTransactionId === tx.id);
      onAskNido(`Llegó la respuesta de belo para "${e?.concept ?? `${tx.amount} ${tx.currency}`}". Revisá cómo quedó y publicá el recibo explicado.`);
    } finally {
      setBusyId(null);
    }
  };

  const phoneCards = [
    ...partnerRequests.map((e) => {
      const approver = otherMember(e.payer);
      return (
        <div key={e.id} className="belo-hero-card card-pad" style={{ marginBottom: 10 }}>
          <div className="phone-header">
            <Smartphone size={15} color="var(--belo-mint)" /> Teléfono de {mandate.members[approver].displayName} · Nido
          </div>
          <div style={{ fontSize: 13, color: "#c6f6e2" }}>
            {e.requestedBy === e.payer
              ? `${mandate.members[e.payer].displayName} quiere pagar desde su cuenta y necesita tu OK:`
              : `${mandate.members[e.requestedBy]?.displayName ?? "Tu pareja"} pidió un pago desde la cuenta de ${mandate.members[e.payer].displayName} y necesita tu OK:`}
          </div>
          <div className="belo-num" style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>
            {e.amount} {e.currency}
          </div>
          <div style={{ fontSize: 12, color: "#c6f6e2", marginTop: 2 }}>
            {e.concept} · {e.recipientLabel}
          </div>
          {e.reason && <div style={{ fontSize: 11, color: "#c6f6e2", marginTop: 6, opacity: 0.85 }}>{e.reason}</div>}
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button type="button" className="belo-btn-primary" style={{ flex: 1, height: 38, fontSize: 13 }} disabled={busyId === e.id} onClick={() => void decidePartner(e.id, approver, "approve")}>
              Dar el OK
            </button>
            <button type="button" className="btn-danger-pill" style={{ height: 38, fontSize: 13 }} disabled={busyId === e.id} onClick={() => void decidePartner(e.id, approver, "reject")}>
              Rechazar
            </button>
          </div>
        </div>
      );
    }),
    ...mockPending.map((tx) => {
      const owner = mandate.members[tx.accountId] ?? mandate.members.daniela;
      return (
        <div key={tx.id} className="belo-hero-card card-pad" style={{ marginBottom: 10 }}>
          <div className="phone-header">
            <Smartphone size={15} color="var(--belo-mint)" /> Teléfono de {owner.displayName} · app belo (simulada)
          </div>
          <div className="belo-num" style={{ fontSize: 22, fontWeight: 800 }}>
            {tx.amount} {tx.currency}
          </div>
          <div style={{ fontSize: 12, color: "#c6f6e2", marginTop: 2 }}>
            Para <strong>${tx.address}</strong> desde ${owner.belotag}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button type="button" className="belo-btn-primary" style={{ flex: 1, height: 38, fontSize: 13 }} disabled={busyId === tx.id} onClick={() => void decideBelo(tx, "approve")}>
              Aprobar en belo
            </button>
            <button type="button" className="btn-danger-pill" style={{ height: 38, fontSize: 13 }} disabled={busyId === tx.id} onClick={() => void decideBelo(tx, "reject")}>
              Rechazar
            </button>
          </div>
        </div>
      );
    }),
  ];

  return (
    <aside className="col-scroll audit-col">
      {phoneCards.length > 0 && (
        <div>
          <div className="belo-overline" style={{ margin: "2px 4px 8px", color: "var(--belo-mint)" }}>
            PEDIDOS EN LOS TELÉFONOS
          </div>
          {phoneCards}
          {error && <div className="badge badge-block" style={{ marginBottom: 10 }}>{error}</div>}
        </div>
      )}

      <div>
        <div className="belo-overline" style={{ margin: "2px 4px 8px" }}>
          REGLAS DEL ACUERDO
        </div>
        <div className="list-group">
          <div className="list-row">
            <span className="rule-label">Pago normal</span>
            <span className="badge badge-ok">hasta {mandate.partnerApprovalThresholdUsd} USD · confirma quien paga</span>
          </div>
          <div className="list-row">
            <span className="rule-label">OK de la pareja</span>
            <span className="badge badge-warn">más de {mandate.partnerApprovalThresholdUsd} USD o fuera de cupo</span>
          </div>
          <div className="list-row">
            <span className="rule-label">Límite por pago</span>
            <span className="badge badge-block">más de {mandate.hardMaxPerOpUsd} USD se frena</span>
          </div>
          {mandate.whitelist
            .filter((w) => w.maxPerOpUsd)
            .map((w) => (
              <div className="list-row" key={w.id}>
                <span className="rule-label">Límite de {w.label}</span>
                <span className="badge badge-block">{w.maxPerOpUsd} USD</span>
              </div>
            ))}
          <div className="list-row">
            <span className="rule-label">Destinos autorizados</span>
            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--belo-mint)" }}>{mandate.whitelist.length} (cambiarlos pide las dos firmas)</span>
          </div>
        </div>
      </div>

      <div>
        <div className="belo-overline" style={{ margin: "2px 4px 8px" }}>
          AUDITORÍA EN VIVO
        </div>
        <div className="list-group">
          {auditLog.slice(0, 12).map((a) => (
            <div className="list-row" key={a.id} style={{ alignItems: "flex-start" }}>
              <div className="icon-circle" style={{ width: 28, height: 28, marginTop: 2 }}>
                {a.severity === "block" ? (
                  <ShieldAlert size={14} color="var(--belo-danger)" />
                ) : a.severity === "warn" ? (
                  <Clock size={14} color="var(--belo-warning)" />
                ) : (
                  <ShieldCheck size={14} color="var(--belo-mint)" />
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 6, alignItems: "center" }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "var(--belo-text-secondary)" }}>
                    {a.actor} · {a.channel === "group" ? "grupo" : "privado"}
                  </span>
                  <span className={`badge ${a.severity === "block" ? "badge-block" : a.severity === "warn" ? "badge-warn" : "badge-ok"}`}>
                    {a.severity === "block" ? "Frenado" : a.severity === "warn" ? "Atención" : "OK"}
                  </span>
                </div>
                <div style={{ fontSize: 12, marginTop: 4, color: "var(--belo-text-primary)", lineHeight: 1.4 }}>{a.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="belo-card card-pad" style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <CheckCircle2 size={18} color="var(--belo-mint)" />
        <div style={{ fontSize: 12, color: "var(--belo-text-secondary)" }}>
          <strong style={{ color: "var(--belo-text-primary)" }}>{EVALS_COUNT} evals determinísticas</strong> cubren privacidad, lista de destinos, firmas,
          aprobaciones, débitos, duplicados y asentamiento.
        </div>
      </div>
    </aside>
  );
}

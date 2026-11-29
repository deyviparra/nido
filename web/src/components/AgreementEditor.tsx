import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Plus, Trash2, Undo2, X } from "lucide-react";
import { nidoApi } from "../api";
import type { DashboardState, MandateChanges, MemberId, RecipientInput } from "../types";

interface Props {
  state: DashboardState;
  proposer: MemberId;
  onClose: () => void;
  onUpdated: (next: DashboardState) => void;
}

const SHARE_MIN = 10;
const SHARE_MAX = 90;

const ADDRESS_LABEL: Record<string, string> = {
  BELOTAG: "$belotag del destino",
  ALIAS: "Alias",
  CVU: "CVU (22 dígitos)",
  CBU: "CBU (22 dígitos)",
  EMAIL: "Email de la cuenta de belo",
};

const ADDRESS_PLACEHOLDER: Record<string, string> = {
  BELOTAG: "ej. expensas.edificio",
  ALIAS: "ej. consorcio.av.mayo",
  CVU: "0000003100000000000000",
  CBU: "0110000000000000000000",
  EMAIL: "ej. administracion@edificio.com",
};

const norm = (a: string) => a.trim().replace(/^[$@]/, "").toLowerCase();

/**
 * Edición manual del acuerdo. No cambia nada vigente: arma una PROPUESTA que después firman los dos.
 * Parte de la propuesta pendiente si existe, si no del acuerdo vigente.
 */
export function AgreementEditor({ state, proposer, onClose, onUpdated }: Props) {
  const { mandate, draft } = state;
  const base = draft?.changes ?? {};
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = dialog.current;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    modal?.showModal();
    return () => {
      modal?.close();
      document.body.style.overflow = previous;
    };
  }, []);

  const [share, setShare] = useState(base.deyviSharePercent ?? mandate.members.deyvi.sharePercent);
  const [budget, setBudget] = useState(base.householdBudgetUsd ?? mandate.householdBudgetUsd);
  const [threshold, setThreshold] = useState(base.partnerApprovalThresholdUsd ?? mandate.partnerApprovalThresholdUsd);
  const [hardMax, setHardMax] = useState(base.hardMaxPerOpUsd ?? mandate.hardMaxPerOpUsd);
  const [deyviTag, setDeyviTag] = useState(base.deyviBelotag ?? mandate.members.deyvi.belotag);
  const [toRemove, setToRemove] = useState<Set<string>>(new Set(base.removeRecipientIds ?? []));
  const [toAdd, setToAdd] = useState<RecipientInput[]>(base.addRecipients ?? []);

  const [label, setLabel] = useState("");
  const [address, setAddress] = useState("");
  const [addressType, setAddressType] = useState("BELOTAG");
  const [limit, setLimit] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);

  // Un aviso de error deja de ser cierto en cuanto la persona cambia los datos
  useEffect(() => {
    setAddError(null);
  }, [label, address, addressType, limit]);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const m = mandate.members;
  const deyviBudget = Math.round((budget * share) / 100);
  const danielaBudget = Math.round((budget * (100 - share)) / 100);

  const changes = useMemo<MandateChanges>(() => {
    const c: MandateChanges = {};
    if (share !== m.deyvi.sharePercent) c.deyviSharePercent = share;
    if (budget !== mandate.householdBudgetUsd) c.householdBudgetUsd = budget;
    if (threshold !== mandate.partnerApprovalThresholdUsd) c.partnerApprovalThresholdUsd = threshold;
    if (hardMax !== mandate.hardMaxPerOpUsd) c.hardMaxPerOpUsd = hardMax;
    const cleanTag = deyviTag.trim().replace(/^[$@]/, "");
    if (cleanTag && cleanTag !== m.deyvi.belotag) c.deyviBelotag = cleanTag;
    if (toAdd.length) c.addRecipients = toAdd;
    if (toRemove.size) c.removeRecipientIds = [...toRemove];
    return c;
  }, [share, budget, threshold, hardMax, deyviTag, toAdd, toRemove, m, mandate]);

  /** Valida el formulario de destino nuevo. Devuelve el destino listo o un error legible. */
  const buildPending = (): { recipient?: RecipientInput; error?: string } => {
    const addr = address.trim().replace(/^[$@]/, "");
    if (!addr) return { error: "Completá la dirección del destino." };
    if (addr.length < 3) return { error: "La dirección es demasiado corta." };
    if ((addressType === "CVU" || addressType === "CBU") && !/^\d{22}$/.test(addr)) {
      return { error: `El ${addressType} tiene que tener 22 dígitos.` };
    }
    const existing = mandate.whitelist.find((w) => norm(w.address) === norm(addr));
    if (existing) return { error: toRemove.has(existing.id) ? `Para conservar "${existing.label}", elegí Deshacer en la lista.` : `Ya está autorizado como "${existing.label}".` };
    if (toAdd.some(r => norm(r.address) === norm(addr))) return { error: "Ese destino ya está en la propuesta." };
    if (addressType === "EMAIL" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) return { error: "Revisá el email del destino." };
    const max = Number(limit);
    if (limit && !(Number.isSafeInteger(max) && max >= 1)) return { error: "Ingresá un límite en dólares enteros, de al menos 1 USD." };
    return {
      recipient: { label: label.trim() || addr, address: addr, addressType, category: "hogar", ...(max > 0 ? { maxPerOpUsd: Math.round(max) } : {}) },
    };
  };

  const resetForm = () => {
    setLabel("");
    setAddress("");
    setLimit("");
    setAddError(null);
  };

  const addRecipient = () => {
    const { recipient, error } = buildPending();
    if (!recipient) {
      setAddError(error ?? null);
      return;
    }
    setToAdd((prev) => [recipient, ...prev.filter((r) => norm(r.address) !== norm(recipient.address))]);
    setJustAdded(recipient.label);
    resetForm();
    setAdding(false);
  };

  const submit = async () => {
    // Si quedó un destino escrito sin agregar, no se pierde: entra en la propuesta (o se avisa el error).
    let finalChanges = changes;
    if (adding && (address.trim() || label.trim() || limit.trim())) {
      const { recipient, error } = buildPending();
      if (!recipient) {
        setAddError(error ?? null);
        return;
      }
      const add = [...toAdd.filter((r) => norm(r.address) !== norm(recipient.address)), recipient];
      finalChanges = { ...changes, addRecipients: add };
    }
    setSaving(true);
    setErrors([]);
    try {
      const r = await nidoApi.propose(proposer, finalChanges, false);
      if (r.state) onUpdated(r.state);
      if (!r.ok || !r.state) {
        setErrors(r.errors ?? [r.reason ?? "No se pudo crear la propuesta."]);
        return;
      }
      onClose();
    } catch {
      setErrors(["No pudimos guardar la propuesta. Revisá la conexión y volvé a intentarlo."]);
    } finally {
      setSaving(false);
    }
  };

  const numberInput = (id: string, value: number, set: (n: number) => void) => (
    <input id={id} className="chat-input field" type="number" min={1} value={value || ""} onChange={(e) => set(Number(e.target.value))} />
  );

  return (
    <dialog ref={dialog} className="belo-card card-pad modal-card" aria-labelledby="agreement-title" onCancel={e => { e.preventDefault(); if (!saving) onClose(); }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <div>
            <h2 id="agreement-title">Acuerdo del hogar</h2>
          </div>
          <button type="button" className="btn-ghost editor-close" onClick={onClose} disabled={saving} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>
        <p style={{ fontSize: 12, color: "var(--belo-text-secondary)", margin: "0 0 14px" }}>
          Revisá el reparto, los límites y los destinos. La propuesta entra en vigor cuando firman los dos.
        </p>

        <div className="belo-overline" style={{ marginBottom: 6 }}>REPARTO Y PRESUPUESTO</div>
        <div className="belo-card card-pad" style={{ background: "var(--belo-surface-elevated)", marginBottom: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 600 }}>
            <span>
              <span className="belo-tag">${m.deyvi.belotag}</span> aporta {share}%
            </span>
            <span style={{ color: "#b6a6ff" }}>
              ${m.daniela.belotag} aporta {100 - share}%
            </span>
          </div>
          <input
            type="range"
            min={SHARE_MIN}
            max={SHARE_MAX}
            step={5}
            value={share}
            onChange={(e) => setShare(Number(e.target.value))}
            style={{ width: "100%", accentColor: "#33f0a8", margin: "10px 0" }}
            aria-label="Reparto"
          />
          <label className="field-label" htmlFor="ag-budget">Presupuesto mensual del hogar (USD)</label>
          {numberInput("ag-budget", budget, setBudget)}
          <div style={{ fontSize: 12, color: "var(--belo-text-secondary)", marginTop: 6 }}>
            Cupos: {m.deyvi.displayName} {deyviBudget} USD · {m.daniela.displayName} {danielaBudget} USD
          </div>
        </div>

        <div className="belo-overline" style={{ marginBottom: 6 }}>CONTROL</div>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 10, marginBottom: 14 }}>
          <div>
            <label className="field-label" htmlFor="ag-threshold">Pedir OK de la pareja para pagos de más de (USD)</label>
            {numberInput("ag-threshold", threshold, setThreshold)}
          </div>
          <div>
            <label className="field-label" htmlFor="ag-hardmax">Límite por pago (USD)</label>
            {numberInput("ag-hardmax", hardMax, setHardMax)}
          </div>
          <div style={{ gridColumn: "1 / -1" }}>
            <label className="field-label" htmlFor="ag-belotag">
              $belotag de {m.deyvi.displayName} ({state.beloMode.deyvi === "real" ? "cuenta real" : "cuenta demo"})
            </label>
            <input id="ag-belotag" className="chat-input field" value={deyviTag} onChange={(e) => setDeyviTag(e.target.value)} />
          </div>
        </div>

        <div className="editor-section-head">
          <span className="belo-overline">DESTINOS AUTORIZADOS ({mandate.whitelist.length - toRemove.size + toAdd.length})</span>
          <span className="editor-hint">Nido solo puede pagarle a estos destinos.</span>
        </div>
        <div className="list-group dest-list">
          {/* Los nuevos primero: así se ve enseguida lo que se agregó */}
          {toAdd.map((r) => (
            <div className="dest-row is-new" key={r.address}>
              <div className="dest-info">
                <div className="dest-name">
                  {r.label} <span className="badge badge-warn">Nuevo</span>
                </div>
                <div className="dest-meta">
                  <span className="belo-tag">{r.addressType === "BELOTAG" ? "$" : ""}{r.address}</span>
                  {" · "}
                  {r.maxPerOpUsd ? `límite propio ${r.maxPerOpUsd} USD` : `límite general ${hardMax} USD`}
                </div>
              </div>
              <button
                type="button"
                className="btn-ghost dest-action"
                aria-label={`Descartar ${r.label}`}
                onClick={() => setToAdd((prev) => prev.filter((x) => x.address !== r.address))}
              >
                <X size={13} /> Descartar
              </button>
            </div>
          ))}
          {mandate.whitelist.map((w) => {
            const removing = toRemove.has(w.id);
            return (
              <div className={`dest-row ${removing ? "is-removed" : ""}`} key={w.id}>
                <div className="dest-info">
                  <div className="dest-name">
                    {w.label}
                    {removing && <span className="badge badge-block">Se quita</span>}
                  </div>
                  <div className="dest-meta">
                    <span className="belo-tag">{w.addressType === "BELOTAG" ? "$" : ""}{w.address}</span>
                    {" · "}
                    {w.maxPerOpUsd ? `límite propio ${w.maxPerOpUsd} USD` : `límite general ${hardMax} USD`}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-ghost dest-action"
                  aria-label={removing ? `Deshacer quitar ${w.label}` : `Quitar ${w.label}`}
                  onClick={() =>
                    setToRemove((prev) => {
                      const next = new Set(prev);
                      if (next.has(w.id)) next.delete(w.id);
                      else next.add(w.id);
                      return next;
                    })
                  }
                >
                  {removing ? <Undo2 size={13} /> : <Trash2 size={13} color="var(--belo-danger)" />}
                  {removing ? "Deshacer" : "Quitar"}
                </button>
              </div>
            );
          })}
        </div>
        {justAdded && !adding && (
          <div className="dest-ok" role="status">
            <CheckCircle2 size={14} /> Agregaste <strong>{justAdded}</strong>. Rige cuando firmen los dos la propuesta.
          </div>
        )}

        {!adding ? (
          <button type="button" className="btn-ghost dest-add-toggle" onClick={() => setAdding(true)}>
            <Plus size={14} /> Agregar destino
          </button>
        ) : (
          <div className="dest-form" role="group" aria-label="Agregar un destino nuevo">
            <div className="dest-form-title">Nuevo destino</div>
            <div className="dest-form-grid">
              <div>
                <label className="field-label" htmlFor="nd-label">Nombre</label>
                <input id="nd-label" className="chat-input field" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ej. Expensas del edificio" />
              </div>
              <div>
                <label className="field-label" htmlFor="nd-type">Tipo</label>
                <select id="nd-type" className="chat-input field" value={addressType} onChange={(e) => setAddressType(e.target.value)}>
                  <option value="BELOTAG">$belotag (belo)</option>
                  <option value="ALIAS">Alias</option>
                  <option value="CVU">CVU</option>
                  <option value="CBU">CBU</option>
                  <option value="EMAIL">Email de belo</option>
                </select>
              </div>
              <div className="span-2">
                <label className="field-label" htmlFor="nd-address">{ADDRESS_LABEL[addressType] ?? "Dirección"}</label>
                <input
                  id="nd-address"
                  className="chat-input field"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={ADDRESS_PLACEHOLDER[addressType] ?? ""}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addRecipient();
                    }
                  }}
                />
              </div>
              <div className="span-2">
                <label className="field-label" htmlFor="nd-limit">Límite propio por pago (USD, opcional)</label>
                <input
                  id="nd-limit"
                  className="chat-input field"
                  type="number"
                  min={1}
                  value={limit}
                  onChange={(e) => setLimit(e.target.value)}
                  placeholder={`Si lo dejás vacío rige el general (${hardMax} USD)`}
                />
              </div>
            </div>
            {addError && <div className="dest-error" role="alert">{addError}</div>}
            <div className="dest-form-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setAdding(false);
                  setLabel("");
                  setAddress("");
                  setLimit("");
                }}
              >
                Cancelar
              </button>
              <button type="button" className="belo-btn-primary" style={{ flex: 1 }} disabled={!address.trim()} onClick={addRecipient}>
                <Plus size={14} /> Agregar a la propuesta
              </button>
            </div>
          </div>
        )}
        <div style={{ height: 14 }} />

        {errors.length > 0 && (
          <div role="alert" className="badge badge-block" style={{ display: "block", padding: "8px 10px", marginBottom: 10, whiteSpace: "normal" }}>
            {errors.join(" ")}
          </div>
        )}

        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn-ghost" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="belo-btn-primary" style={{ flex: 1 }} disabled={saving} onClick={() => void submit()}>
            {saving ? "Armando propuesta…" : Object.keys(changes).length ? "Proponer cambios para firmar" : "Proponer el acuerdo tal como está"}
          </button>
        </div>
    </dialog>
  );
}

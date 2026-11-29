import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, PieChart, Pie, Cell } from "recharts";
import { TrendingUp, ShieldCheck, ShieldAlert, Clock, ArrowUpRight, Wallet, PenTool } from "lucide-react";
import type { EveToolPart } from "eve/react";
import type { DashboardState, MemberId } from "../types";

const CHART_COLORS = ["#33F0A8", "#B6A5FF", "#C6F6E2", "#FBBF24", "#60A5FA", "#F472B6"];
const numbers = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

interface ChartPayload {
  widget: "chart";
  chartType: "bar" | "donut";
  title: string;
  subtitle?: string;
  unit: string;
  total: number;
  data: Array<{ label: string; value: number }>;
}

const tooltipStyle = {
  background: "#161816",
  border: "1px solid #2b2e2b",
  borderRadius: 12,
  fontSize: 12,
  color: "#fff",
};

function ChartWidget({ payload }: { payload: ChartPayload }) {
  return (
    <div className="belo-card card-pad" style={{ width: "100%", maxWidth: 520, marginTop: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>{payload.title}</div>
          {payload.subtitle && <div style={{ fontSize: 12, color: "var(--belo-text-secondary)", marginTop: 2 }}>{payload.subtitle}</div>}
        </div>
        <span className="badge badge-ok">
          {numbers.format(payload.total)} {payload.unit}
        </span>
      </div>

      <div style={{ width: "100%", height: 220, marginTop: 14 }}>
        <ResponsiveContainer width="100%" height="100%">
          {payload.chartType === "donut" ? (
            <PieChart>
              <Pie data={payload.data} dataKey="value" nameKey="label" cx="50%" cy="50%" innerRadius={52} outerRadius={84} paddingAngle={3} stroke="#111211" strokeWidth={2}>
                {payload.data.map((_, i) => (
                  <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip contentStyle={tooltipStyle} formatter={(val) => [`${numbers.format(Number(val))} ${payload.unit}`, "Monto"]} />
            </PieChart>
          ) : (
            <BarChart data={payload.data} margin={{ top: 6, right: 8, left: -12, bottom: 4 }}>
              <XAxis dataKey="label" tick={{ fill: "#a1a6a1", fontSize: 11 }} axisLine={{ stroke: "#2b2e2b" }} tickLine={false} />
              <YAxis tick={{ fill: "#a1a6a1", fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: "rgba(51, 240, 168, 0.06)" }} contentStyle={tooltipStyle} formatter={(val) => [`${numbers.format(Number(val))} ${payload.unit}`, "Monto"]} />
              <Bar dataKey="value" radius={[8, 8, 0, 0]}>
                {payload.data.map((_, i) => (
                  <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                ))}
              </Bar>
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
        {payload.data.map((d, i) => (
          <span
            key={d.label}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, background: "var(--belo-surface-elevated)", padding: "4px 10px", borderRadius: 999 }}
          >
            <span style={{ width: 8, height: 8, borderRadius: 999, background: CHART_COLORS[i % CHART_COLORS.length] }} />
            <span style={{ color: "var(--belo-text-secondary)" }}>{d.label}:</span>
            <strong className="belo-num">{numbers.format(d.value)} {payload.unit}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

function BeloBalanceCard({ data }: { data: Array<{ currencyCode: string; name?: string; available: string; yield?: { rate?: string } }> }) {
  return (
    <div className="belo-card" style={{ width: "100%", maxWidth: 460, overflow: "hidden", marginTop: 4 }}>
      <div style={{ padding: "12px 14px", borderBottom: "1px solid var(--belo-border)", display: "flex", alignItems: "center", gap: 8 }}>
        <Wallet size={15} color="var(--belo-mint)" />
        <span className="belo-overline" style={{ color: "var(--belo-text-primary)" }}>TU PLATA EN BELO (SOLO VOS LA VES)</span>
      </div>
      {data.slice(0, 6).map((b) => (
        <div className="list-row" key={b.currencyCode}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{b.currencyCode}</div>
            {b.yield?.rate && (
              <span className="belo-pill-yield" style={{ marginTop: 4 }}>
                <TrendingUp size={11} /> rinde {b.yield.rate} anual
              </span>
            )}
          </div>
          <div className="belo-num" style={{ fontWeight: 700, fontSize: 16 }}>
            {b.available}
          </div>
        </div>
      ))}
    </div>
  );
}

function findApprovalLink(o: Record<string, unknown>): string | undefined {
  const approval = o.approval && typeof o.approval === "object" ? o.approval as Record<string, unknown> : {};
  for (const url of [o.approvalUrl, o.approvalLink, o.approval_url, approval.url, approval.link, approval.approvalUrl, approval.approvalLink]) {
    if (typeof url === "string" && /^https:\/\//i.test(url)) return url;
  }
}

function accountOf(partName: string): MemberId | null {
  if (partName.startsWith("belo-real")) return "deyvi";
  if (partName.startsWith("belo-partner")) return "daniela";
  return null;
}

function BeloQuoteCard({ quote, account, state, awaiting = false }: { quote: Record<string, unknown>; account: MemberId | null; state: DashboardState; awaiting?: boolean }) {
  const debits = Array.isArray(quote.debits) ? (quote.debits as Array<{ currency: string; amount: string }>) : [];
  const mode = account ? state.beloMode[account] : "demo";
  const link = findApprovalLink(quote);
  return (
    <div className="belo-card card-pad" style={{ width: "100%", maxWidth: 460, borderColor: "rgba(51,240,168,0.35)", marginTop: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <span>
          <span className="belo-overline" style={{ color: "var(--belo-mint)" }}>{awaiting ? "Autorización en belo" : "Cotización de belo"}</span>
          {account && <span className="belo-tag" style={{ fontSize: 12, marginLeft: 6 }}>${state.mandate.members[account].belotag}</span>}
        </span>
        <span className={`badge ${mode === "real" ? "badge-ok" : "badge-warn"}`}>
          <ArrowUpRight size={12} /> {mode === "real" ? "Cuenta real" : "Cuenta demo"}
        </span>
      </div>
      <div className="belo-num" style={{ fontSize: 26, fontWeight: 800, marginTop: 6 }}>
        {String(quote.amount ?? "")} {String(quote.currency ?? "")}
      </div>
      <div style={{ fontSize: 13, color: "var(--belo-text-secondary)", marginTop: 2 }}>
        Destino: <strong className="belo-tag">{String(quote.address ?? "")}</strong> ({String(quote.addressType ?? "")})
      </div>
      {debits.length > 0 && (
        <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--belo-border)", fontSize: 12 }}>
          <div className="belo-overline" style={{ marginBottom: 4 }}>SE DESCUENTA DE</div>
          {debits.map((d, i) => (
            <div key={i} className="belo-num" style={{ fontWeight: 600 }}>
              • {d.amount} {d.currency}
            </div>
          ))}
        </div>
      )}
      {link && mode === "real" && (
        <a className="belo-btn-primary" style={{ marginTop: 12, display: "inline-flex", textDecoration: "none" }} href={link} target="_blank" rel="noreferrer">
          Aprobar en belo
        </a>
      )}
    </div>
  );
}

function RouteVerdictCard({ out, state }: { out: Record<string, unknown>; state: DashboardState }) {
  const verdict = String(out.verdict ?? "");
  const route = out.route as { projectedDeyviPercent?: number; projectedDanielaPercent?: number; recommendedPayer?: MemberId } | undefined;
  const isBlocked = verdict === "BLOQUEADO";
  const isWaiting = verdict === "ESPERANDO_PAREJA";
  const label = isBlocked ? "Frenado por el acuerdo" : isWaiting ? "Espera el OK de la pareja" : "Permitido";
  const payer = route?.recommendedPayer;

  return (
    <div
      className="belo-card card-pad"
      style={{
        width: "100%",
        maxWidth: 480,
        marginTop: 4,
        borderColor: isBlocked ? "rgba(255,107,107,0.4)" : isWaiting ? "rgba(251,191,36,0.4)" : "rgba(51,240,168,0.35)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span className="belo-overline">REVISIÓN DEL ACUERDO</span>
        <span className={`badge ${isBlocked ? "badge-block" : isWaiting ? "badge-warn" : "badge-ok"}`}>
          {isBlocked ? <ShieldAlert size={12} /> : isWaiting ? <Clock size={12} /> : <ShieldCheck size={12} />}
          {label}
        </span>
      </div>
      {typeof out.reason === "string" && isBlocked && (
        <div style={{ fontSize: 13, marginTop: 8, color: "var(--belo-text-secondary)" }}>{out.reason}</div>
      )}
      {route && payer && typeof route.projectedDeyviPercent === "number" && !isBlocked && (
        <>
          <div style={{ fontSize: 13, marginTop: 8 }}>
            Paga <strong className="belo-tag">${state.mandate.members[payer].belotag}</strong> (
            {state.beloMode[payer] === "real" ? "belo real" : "cuenta demo"}) → reparto proyectado{" "}
            <strong className="belo-num">
              {route.projectedDeyviPercent}% / {route.projectedDanielaPercent}%
            </strong>
          </div>
          <div className="split-bar" style={{ marginTop: 8 }}>
            <div className="split-deyvi" style={{ width: `${route.projectedDeyviPercent}%` }} />
            <div className="split-daniela" style={{ width: `${route.projectedDanielaPercent}%` }} />
          </div>
        </>
      )}
    </div>
  );
}

function DraftProposedCard({ out }: { out: Record<string, unknown> }) {
  const summary = Array.isArray(out.summary) ? (out.summary as string[]) : [];
  return (
    <div className="belo-card card-pad" style={{ width: "100%", maxWidth: 480, marginTop: 4, borderColor: "rgba(51,240,168,0.35)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span className="belo-overline" style={{ color: "var(--belo-mint)" }}>PROPUESTA DE ACUERDO</span>
        <span className="badge badge-warn">
          <PenTool size={12} /> Falta firmar
        </span>
      </div>
      <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
        {summary.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </div>
  );
}

export function ToolPartVisual({ part, state, channel, viewer }: { part: EveToolPart; state: DashboardState; channel: "group" | "private"; viewer: MemberId }) {
  const out = part.state === "streaming" ? undefined : part.output;
  const obj = out && typeof out === "object" ? (out as Record<string, unknown>) : null;

  if (part.name.endsWith("nido_render_chart") && obj?.widget === "chart" && typeof obj.title === "string" && typeof obj.total === "number" &&
      Array.isArray(obj.data) && obj.data.every(d => d && typeof d.label === "string" && Number.isFinite(d.value))) {
    return <ChartWidget payload={obj as unknown as ChartPayload} />;
  }
  if (obj && obj.widget === "mandate_draft" && obj.ok === true) {
    return <DraftProposedCard out={obj} />;
  }
  // El saldo real solo se dibuja en el chat privado (en el grupo la lectura ni siquiera se ejecuta).
  if (channel === "private" && accountOf(part.name) === viewer && part.name.endsWith("belo_get_balances") && obj && Array.isArray(obj.data)) {
    return <BeloBalanceCard data={obj.data as Array<{ currencyCode: string; available: string; yield?: { rate?: string } }>} />;
  }
  if (obj && (part.name.endsWith("belo_preview_transfer") || part.name.endsWith("belo_confirm_transfer"))) {
    const tx = [obj, obj.transaction, obj.data].find((o): o is Record<string, unknown> =>
      !!o && typeof o === "object" && "id" in o && typeof o.id === "string");
    const awaiting = part.name.endsWith("belo_confirm_transfer");
    if (tx && (!awaiting || (findApprovalLink(tx) && ["awaiting_approval", "requires_approval", "pending_approval"].includes(String(tx.status).toLowerCase())))) {
      return <BeloQuoteCard quote={tx} account={accountOf(part.name)} state={state} awaiting={awaiting} />;
    }
  }
  if (part.name.endsWith("nido_route_expense") && obj && typeof obj.verdict === "string") {
    return <RouteVerdictCard out={obj} state={state} />;
  }
  return null;
}

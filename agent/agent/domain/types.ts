export type MemberId = "deyvi" | "daniela";
export type ChannelScope = "group" | "private";

export interface CallerContext {
  memberId: MemberId | "local-dev";
  channel: ChannelScope;
}

export type ExpenseState =
  | "PROPUESTO"
  | "ESPERANDO_PAREJA"
  | "COTIZADO"
  | "ESPERANDO_BELO"
  | "PENDIENTE"
  | "CONFIRMADO"
  | "RECHAZADO"
  | "BLOQUEADO"
  | "DESCONOCIDO";

export interface WhitelistRecipient {
  id: string;
  label: string;
  category: string;
  addressType: string;
  address: string;
  /** Límite por pago propio de este destino (ej. alquiler). Si falta, rige el límite general. */
  maxPerOpUsd?: number;
}

export interface MemberMandateConfig {
  id: MemberId;
  displayName: string;
  belotag: string;
  sharePercent: number; // 0..100
  /** Cupo mensual derivado: presupuesto del hogar × sharePercent. */
  monthlyBudgetUsd: number;
  allowedDebitCurrencies: string[];
}

/**
 * draft  → el acuerdo todavía no fue firmado por ambos (ningún pago se ejecuta)
 * active → vigente
 * paused → pausa de emergencia (cualquiera de los dos, unilateral)
 */
export type MandateStatus = "draft" | "active" | "paused";

export interface Mandate {
  id: string;
  name: string;
  status: MandateStatus;
  baseCurrency: string;
  /** Presupuesto mensual total del hogar; los cupos individuales se derivan del reparto. */
  householdBudgetUsd: number;
  partnerApprovalThresholdUsd: number; // > este monto requiere OK de la pareja
  hardMaxPerOpUsd: number; // límite general por pago (bloqueo antes de cotizar)
  members: Record<MemberId, MemberMandateConfig>;
  whitelist: WhitelistRecipient[];
  /** Inicio del ciclo mensual del hogar: los cupos y el reparto cuentan desde acá. */
  cycleStartedAt: string;
  /** Quién firmó la versión vigente y cuándo. */
  signatures: Partial<Record<MemberId, string>>;
  version: number;
  updatedAt: string;
}

export interface RecipientInput {
  label: string;
  category?: string;
  addressType?: string;
  address: string;
  maxPerOpUsd?: number;
}

export interface MandateChanges {
  deyviSharePercent?: number;
  householdBudgetUsd?: number;
  partnerApprovalThresholdUsd?: number;
  hardMaxPerOpUsd?: number;
  deyviBelotag?: string;
  addRecipients?: RecipientInput[];
  removeRecipientIds?: string[];
}

export interface MandateDraft {
  id: string;
  proposedBy: MemberId;
  createdAt: string;
  changes: MandateChanges;
  signatures: Partial<Record<MemberId, string>>;
}

export interface BeloDebitEntry {
  currency: string;
  amount: string;
}

export interface PreviewRecord {
  transactionId: string;
  accountId: MemberId;
  expenseId?: string;
  kind: "transfer" | "swap" | "pix_payout" | "other";
  amount: string;
  currency: string;
  usdEquivalent: number;
  destination?: string;
  addressType?: string;
  debits: BeloDebitEntry[];
  expiresAt?: string | null;
  createdAt: string;
  /** Último estado de belo observado por el servidor (no por el modelo). */
  observedStatus?: string;
  observedAt?: string;
}

export type DemoScenario = "groceries" | "furniture";

export interface ExpenseRecord {
  /** Destinatario de un ajuste interno al registrarlo. null identifica un pago a terceros. */
  settlementTo?: MemberId | null;
  demoScenario?: DemoScenario;
  routingExplanation?: string;
  id: string;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  concept: string;
  category: string;
  recipientLabel: string;
  destination: string;
  addressType: string;
  amount: string;
  currency: string;
  usdEquivalent: number;
  payer: MemberId;
  requestedBy: MemberId;
  state: ExpenseState;
  partnerApprovedBy?: MemberId;
  partnerApprovedAt?: string;
  beloTransactionId?: string;
  reason?: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  actor: "ORQUESTADOR" | "EXPLORER" | "SHADOW" | "JUEZ" | "HUMANO";
  severity: "info" | "warn" | "block";
  channel: ChannelScope;
  caller: string;
  action: string;
  detail: string;
}

export interface NidoDatabase {
  mandate: Mandate;
  draft: MandateDraft | null;
  expenses: ExpenseRecord[];
  previews: Record<string, PreviewRecord>;
  auditLog: AuditEntry[];
}

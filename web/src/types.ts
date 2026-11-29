export type MemberId = "deyvi" | "daniela";
export type ChannelTab = "group" | "private:deyvi" | "private:daniela";
export type MonthPhase = "start" | "mid" | "end";
export type BeloAccountMode = "real" | "demo";

export interface WhitelistRecipient {
  id: string;
  label: string;
  category: string;
  addressType: string;
  address: string;
  maxPerOpUsd?: number;
}

export interface RecipientInput {
  label: string;
  address: string;
  addressType?: string;
  category?: string;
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

export interface MemberConfig {
  id: MemberId;
  displayName: string;
  belotag: string;
  sharePercent: number;
  monthlyBudgetUsd: number;
  allowedDebitCurrencies: string[];
}

export interface Mandate {
  id: string;
  name: string;
  status: "draft" | "active" | "paused";
  baseCurrency: string;
  householdBudgetUsd: number;
  partnerApprovalThresholdUsd: number;
  hardMaxPerOpUsd: number;
  members: Record<MemberId, MemberConfig>;
  whitelist: WhitelistRecipient[];
  cycleStartedAt: string;
  signatures: Partial<Record<MemberId, string>>;
  version: number;
}

export interface DraftView {
  id: string;
  proposedBy: MemberId;
  createdAt: string;
  signatures: Partial<Record<MemberId, string>>;
  changes: MandateChanges;
  summary: string[];
}

export interface ExpenseView {
  demoScenario?: "groceries" | "furniture";
  routingExplanation?: string;
  id: string;
  createdAt: string;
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
  state: string;
  reason?: string;
  beloTransactionId?: string;
}

export interface DashboardState {
  oauthStatus?: {
    realMode: boolean;
    connected: boolean;
    scopesCount: number;
    expiresInMinutes: number | null;
    hasRefreshToken: boolean;
  };
  beloMode: Record<MemberId, BeloAccountMode>;
  demoMode: boolean;
  mandate: Mandate;
  draft: DraftView | null;
  split: {
    totalSpentUsd: number;
    deyviSpentUsd: number;
    danielaSpentUsd: number;
    deyviActualPercent: number;
    danielaActualPercent: number;
    deyviTargetPercent: number;
    danielaTargetPercent: number;
    settlement: { from: MemberId; to: MemberId; amountUsd: number } | null;
  };
  budgets: Record<MemberId, { monthlyBudgetUsd: number; spentUsd: number; remainingUsd: number }>;
  pendingApprovals: ExpenseView[];
  expenses: ExpenseView[];
  auditLog: Array<{
    id: string;
    timestamp: string;
    actor: "ORQUESTADOR" | "EXPLORER" | "SHADOW" | "JUEZ" | "HUMANO";
    severity: "info" | "warn" | "block";
    channel: "group" | "private";
    caller: string;
    action: string;
    detail: string;
  }>;
}

export const MEMBERS: MemberId[] = ["deyvi", "daniela"];

export function otherMember(m: MemberId): MemberId {
  return m === "deyvi" ? "daniela" : "deyvi";
}

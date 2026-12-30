export const pushChannels = ["serverChan", "bark", "ntfy"] as const;
export type PushChannel = (typeof pushChannels)[number];
export type DeliveryChannel = PushChannel | "browser";
export type Integration = PushChannel | "ai" | "aiBackup";

export const legacyNotifyEvents = [
  "message",
  "complaint",
  "hammer",
  "apology",
  "diary",
  "photo",
  "anniversary",
] as const;

export const extraNotifyEvents = ["wish", "capsule", "bottle", "question", "calendar", "lowMood", "comment", "reply", "like", "relationship"] as const;

export const allNotifyEvents = [...legacyNotifyEvents, ...extraNotifyEvents] as const;
export type NotifyEventType = (typeof allNotifyEvents)[number];

export type ChannelRouting = Partial<Record<NotifyEventType, Partial<Record<DeliveryChannel, boolean>>>>;

export type QuietHoursConfig = {
  enabled: boolean;
  start: string; // HH:mm inclusive
  end: string;   // HH:mm exclusive
  days: number[]; // 0=Sun..6=Sat
  timezone: string;
  digestAfterQuiet: boolean;
};

export type NotifPrefs = {
  routing: ChannelRouting;
  quietHours: QuietHoursConfig;
  coalesceSec: number; // 0 = off, 60 = merge messages within 60s
  bark: { group: string; sound: string };
  ntfy: { priority: number };
};

export const aiFeatureKeys = [
  "loveQuote",
  "apology",
  "diaryPolish",
  "loveLetter",
  "anniversaryCopy",
  "datePlan",
  "giftIdea",
  "comfort",
  "reviewSummary",
] as const;
export type AIFeatureKey = (typeof aiFeatureKeys)[number];

export type AIPrefs = {
  dailyLimit: number; // 0 = unlimited
  backupAuthorized: boolean;
  features: Record<AIFeatureKey, boolean>;
};

export type AIUsageSummary = {
  date: string;
  month: string;
  dailyUsed: number;
  dailyLimit: number;
  monthlyCount: number;
  monthlyTokens: number;
  hasUnknownUsage: boolean;
  byFeature: Record<string, number>;
  byOutcome: Record<string, number>;
};

export type IntegrationInput = {
  channel: Integration;
  value?: string;
  token?: string;
  model?: string;
  apiKey?: string;
  timeoutMs?: number;
};

export type IntegrationStatus = {
  aiMode: string;
  serverChan: boolean;
  bark: boolean;
  ntfy: boolean;
  pushPreview: boolean;
  ai: { url: string; model: string; timeoutMs?: number; unreadable?: boolean } | null;
  aiBackup?: { url: string; model: string; timeoutMs?: number; unreadable?: boolean } | null;
  serverAI: boolean;
  notifPrefs: NotifPrefs;
  aiPrefs: AIPrefs;
};

export type TestResult = {
  ok: boolean;
  message: string;
  elapsedMs: number;
  stage?: string;
  code?: string;
  model?: string;
  suggestion?: string;
};

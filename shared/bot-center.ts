import { taipeiToday } from "./erp-query-history";

/** Stable identities. More can be added later without a migration. */
export const INITIAL_BOTS = [
  { code: "SOCIAL_EDITOR", label: "社群小編" },
  { code: "CONTENT_EXPERT", label: "內容專家" },
  { code: "CEO", label: "CEO" },
  { code: "FINANCE", label: "財務會計" },
] as const;

export const BOT_STATUSES = ["idle", "working", "blocked", "done"] as const;
export type BotStatus = (typeof BOT_STATUSES)[number];
export const BOT_STATUS_LABELS: Record<BotStatus, string> = {
  idle: "待命",
  working: "進行中",
  blocked: "受阻",
  done: "已完成",
};

export const BOT_REVIEW_STATUSES = ["pending", "approved", "rejected", "external"] as const;
export type BotReviewStatus = (typeof BOT_REVIEW_STATUSES)[number];
export const BOT_REVIEW_LABELS: Record<BotReviewStatus, string> = {
  pending: "待審",
  approved: "通過",
  rejected: "退回",
  external: "外部已處理",
};

/** 「不採用」＝審稿者決定這則／這篇不用，不必改寫：存成 rejected，理由固定為此字串，BOT 協定不變（V0.34.4）。 */
export const BOT_SKIP_REASON = "不採用";
export const BOT_SKIP_LABEL = "不採用";
/** 退回且理由是 BOT_SKIP_REASON 就顯示為不採用；其餘照 BOT_REVIEW_LABELS。 */
export const isBotSkipped = (status: BotReviewStatus, reason: string | null | undefined): boolean => status === "rejected" && reason === BOT_SKIP_REASON;
export const botReviewLabel = (status: BotReviewStatus, reason: string | null | undefined): string => isBotSkipped(status, reason) ? BOT_SKIP_LABEL : BOT_REVIEW_LABELS[status];

export const BOT_LIMITS = {
  code: 32,
  label: 40,
  summary: 200,
  title: 120,
  body: 4000,
  reason: 500,
  externalRef: 80,
} as const;

/** Multi-item drafts and review images (V0.15.0, user 2026-11-09). */
export const BOT_DRAFT_KINDS = ["general", "post", "patrol"] as const;
export type BotDraftKind = (typeof BOT_DRAFT_KINDS)[number];
export const BOT_DRAFT_KIND_LABELS: Record<BotDraftKind, string> = { general: "一般", post: "貼文", patrol: "海巡" };
export const BOT_ITEM_LIMITS = { items: 50, title: 120, body: 4000, ref: 80 } as const;
export const BOT_IMAGE_LIMITS = { bytes: 2_097_152, perTarget: 10, types: ["image/jpeg", "image/png", "image/webp"] as const } as const;
export type BotImageType = (typeof BOT_IMAGE_LIMITS.types)[number];

/** V0.22.0 平台選項：新寫入只收這三種（不分大小寫），以標準寫法保存；既有自由文字照原樣顯示。 */
export const BOT_PLATFORMS = ["FB", "IG", "Threads"] as const;
export type BotPlatform = (typeof BOT_PLATFORMS)[number];
export function canonicalBotPlatform(value: string): BotPlatform | null {
  const lower = value.trim().toLowerCase();
  return BOT_PLATFORMS.find(platform => platform.toLowerCase() === lower) ?? null;
}

/** V0.22.0 拍板事項：BOT 自填類別（1–20 字）、金額（分）、期限、2–5 個選項（每個最多 80 字）。 */
export const BOT_DECISION_LIMITS = { category: 20, options: { min: 2, max: 5, length: 80 } } as const;
export interface BotDecisionView {
  category: string;
  /** 金額以「分」為單位（≥0）；沒有金額為 null。 */
  amount: number | null;
  deadline: string | null;
  options: string[] | null;
  chosenOption: number | null;
  /** 仍待決定、但期限已過：不能再決定。 */
  expired: boolean;
}

export const BOT_PAGE_SIZE = 50;
/** 狀態列（V0.34.8）：最近 24 小時沒有實際工作、但 14 天內有過動態的 BOT 才提醒；從未工作或沉寂超過 14 天視為安靜，不提醒。 */
export const BOT_QUIET_HOURS = 24;
export const BOT_DORMANT_DAYS = 14;
export const BOT_WORK_TYPES = ["general", "article_published", "threads_patrol"] as const;
export type BotWorkType = (typeof BOT_WORK_TYPES)[number];

export interface BotProfileView {
  id: number;
  code: string;
  label: string;
  status: BotStatus;
  summary: string;
  updatedAt: string;
  /** V0.34.8：WEB 依實際工作自行判斷的最近動態（回報紀錄、完成、送出、送審、巡視取最新）；不含狀態回報，BOT 不必更新狀態。沒有任何動態為 null。 */
  lastActivityAt: string | null;
  lastActivity: BotLastActivity | null;
}

export const BOT_ACTIVITY_KIND_LABELS = { completion: "完成", delivery: "送出", draft: "送審", report: "回報", session: "巡視" } as const;
export type BotActivityKind = keyof typeof BOT_ACTIVITY_KIND_LABELS;
export interface BotLastActivity { kind: BotActivityKind; title: string; at: string }

export interface BotReviewerView {
  displayName: string | null;
  employeeNo: string | null;
}

export interface BotDraftView {
  revisionNumber: number;
  previousDraftId: number | null;
  supersededById: number | null;
  id: number;
  botCode: string;
  botLabel: string;
  externalRef: string | null;
  title: string;
  body: string;
  status: BotReviewStatus;
  reason: string | null;
  reviewedAt: string | null;
  reviewer: BotReviewerView | null;
  createdAt: string;
  pushStatus: "queued" | "sending" | "accepted" | "failed" | null;
  kind: BotDraftKind;
  /** Multi-item drafts only: how many items are in each review state. Null for a single draft. */
  itemCounts: { total: number; pending: number; approved: number; rejected: number; skipped?: number; external?:number } | null;
  /** Single draft: when the BOT reported it carried the approved work out. */
  sentAt: string | null;
  imageCount: number;
  /** 拍板事項才有；一般稿、貼文、海巡為 null。 */
  decision: BotDecisionView | null;
  /** 海巡稿連結的巡視場次（V0.22.0）。 */
  sessionId: number | null;
}

export interface BotDraftItemView {
  id: number;
  seq: number;
  ref: string | null;
  title: string;
  body: string;
  status: BotReviewStatus;
  reason: string | null;
  reviewedAt: string | null;
  sentAt: string | null;
}

export interface BotReviewImageView { id: number; itemId: number | null; contentType: BotImageType; bytes: number }

export interface BotDraftDetail { draft: BotDraftView; items: BotDraftItemView[]; images: BotReviewImageView[] }

export interface BotReportView {
  id: number;
  botCode: string;
  botLabel: string;
  title: string;
  body: string;
  reportedAt: string;
}

export interface BotCompletionView {
  id: number;
  botCode: string;
  botLabel: string;
  title: string;
  detail: string;
  completedAt: string;
  workType: BotWorkType;
  eventRef: string | null;
}

export interface BotSentItemSummary {id:number;draftId:number|null;seq:number|null;title:string;sentAt:string;platform:string}
export interface BotSentItemView extends BotSentItemSummary {body:string;draftTitle:string;botCode:string;botLabel:string;platform:string;url:string;approvalSource:"cyweb"|"chat"|"line"|"other";approvalNote:string;sessionLabel:string;sourceText:string;sourceAuthor:string;sourceUrl:string}
export interface BotDeliveryDetail {item:BotSentItemView;images:(BotReviewImageView & {deliveryImage?:boolean})[]}
/**
 * 場次狀態（V0.30.0）：open 進行中（已登錄、BOT 尚未回報結果）、pending 待審核、toSend 待留言、
 * waitingImages 等待圖片、done 已完成。小編重新查核（待查核）不是獨立狀態，BOT 會重新送審，故算待審核。
 */
export type BotPatrolStatus = "open" | "pending" | "toSend" | "waitingImages" | "done";
export const BOT_PATROL_STATUS_LABELS: Record<BotPatrolStatus, string> = { open: "進行中", pending: "待審核", toSend: "待留言", waitingImages: "等待圖片", done: "已完成" };
/** BOT 回報的場次則數上限（防止異常值）。 */
export const BOT_PATROL_COUNT_MAX = 999;
export interface BotPatrolCounts {pendingReview:number|null;toSend:number|null;waitingImages:number|null;skipped:number|null;abandoned:number|null}
export interface BotPatrolStatusInput {
  /** 連結的 CY Web 稿件（只看最新版）：待審則數、已通過尚未送出則數；沒有連結稿件時 linked=false。 */
  linked: boolean; linkedPending: number; linkedAwaiting: number;
  counts: BotPatrolCounts; completed: boolean;
}
export interface BotPatrolDerived {status: BotPatrolStatus; pending: number; toSend: number; waitingImages: number}
/** 是否曾回報任何則數（五欄皆 null＝從未回報，沿用舊推算）。 */
export const patrolCountsReported = (c: BotPatrolCounts) => [c.pendingReview, c.toSend, c.waitingImages, c.skipped, c.abandoned].some(v => v !== null);
/**
 * 狀態只看結構化則數與連結稿件，不看 note。待審／待留言取「連結稿件」與「BOT 回報」較大者（避免同一則算兩次）。
 * 有待審 → 待審核；BOT 已明確結束 → 已完成；有待留言 → 待留言；有待圖 → 等待圖片；
 * 已回報則數而三者皆 0 → 已完成；沒有回報則數：有連結稿件 → 已完成，否則進行中。
 */
export function derivePatrolStatus(input: BotPatrolStatusInput): BotPatrolDerived {
  const c = input.counts, reported = patrolCountsReported(c);
  const pending = Math.max(input.linkedPending, c.pendingReview ?? 0), toSend = Math.max(input.linkedAwaiting, c.toSend ?? 0), waitingImages = c.waitingImages ?? 0;
  const status: BotPatrolStatus = pending > 0 ? "pending" : input.completed ? "done" : toSend > 0 ? "toSend" : waitingImages > 0 ? "waitingImages"
    : reported || input.linked ? "done" : "open";
  return { status, pending, toSend, waitingImages };
}
export interface BotPatrolSummary {
  id:number;label:string;note:string;day:string;
  /** 卡片右側「送出 N 則」：當日場次＝全部成果；補送列＝今日送出數。 */
  sent:number;
  /** 場次累計全部成果（不分日期），視窗標題使用。 */
  sentTotal:number;
  status:BotPatrolStatus;pendingItems:number;awaitingItems:number;waitingImages:number;skipped:number|null;abandoned:number|null;draftIds:number[];
  /** 較早日期場次在今日收到補送成果的列。 */
  late?:boolean;
}
export interface BotPatrolSessionItem {id:number;draftId:number;seq:number;title:string;body:string;status:BotReviewStatus}
export interface BotSentItemPage<T=BotSentItemView> {day:string;items:T[];more:boolean;nextBefore:string|null}

export interface BotCredentialView {
  botCode: string;
  botLabel: string;
  configured: boolean;
  createdAt: string | null;
  revokedAt: string | null;
}

export interface BotProgressState {
  bots: BotProfileView[];
  credentials: BotCredentialView[];
  canManageCredentials: boolean;
  pushReady: boolean;
  pushSettings: {botCode:string;configured:boolean;enabled:boolean;updatedAt:string|null}[];
}

export interface BotCenterState extends BotProgressState {
  workSummary: {
    articles: { count: number; published:BotSentItemPage<BotSentItemSummary> };
    /** count 保留巡視批次 API；主卡用 sentToday 顯示今日實際送出則數，toSend 是尚未退回也尚未送出的海巡則數。 */
    patrols: { count: number; latest: BotCompletionView | null; sentToday: number; toSend: number; reports:BotCompletionView[];sessions:BotPatrolSummary[] };
    /** 待核准（V0.22.0）：只計內容稿（不含拍板），單位為件。patrolItems 為待審的則數。 */
    pending: { count: number; posts: number; patrolDrafts: number; patrolItems: number; other: number };
    /** 拍板結案（V0.22.0）：尚未逾期的待決定事項，最近期限在前，最多 3 筆。 */
    decisions: { count: number; items: { id: number; title: string; deadline: string | null }[] };
  };
  botCode: string | null;
  botStats: Record<string, { todayCompleted: number; draftCounts: Record<BotReviewStatus, number> }>;
  drafts: BotDraftView[];
  draftStatus: BotReviewStatus | "all";
  draftCounts: Record<BotReviewStatus, number>;
  draftsMore: boolean;
  draftNextBefore: number | null;
  reports: BotReportView[];
  reportsMore: boolean;
  reportNextBefore: number | null;
  timeline: BotCompletionView[];
  timelineDate: string;
  timelineMore: boolean;
  timelineNextBefore: string | null;
}

/** Inclusive start and exclusive end of a Taipei calendar day, as UTC ISO timestamps. */
export function taipeiDayRange(day: string): { start: string; end: string } {
  const startMs = Date.parse(`${day}T00:00:00+08:00`);
  return { start: new Date(startMs).toISOString(), end: new Date(startMs + 86_400_000).toISOString() };
}

export function taipeiTodayRange(now = new Date()): { day: string; start: string; end: string } {
  const day = taipeiToday(now);
  return { day, ...taipeiDayRange(day) };
}


export interface BotAttentionItem {
  code: string;
  label: string;
  kind: "blocked" | "quiet";
  /** 晶片文字：「<label>・受阻 MM/DD HH:mm」或「<label>・最後動態 MM/DD HH:mm」（台北時間）。 */
  text: string;
  /** 受阻原因（BOT 回報的摘要）；只有受阻才有。 */
  summary: string;
  /** 受阻時間（blocked）或最後動態時間（quiet）。 */
  at: string;
  lastActivityAt: string | null;
  lastActivity: BotLastActivity | null;
}

type AttentionBot = Pick<BotProfileView, "code" | "label" | "lastActivityAt" | "lastActivity"> & Partial<Pick<BotProfileView, "status" | "summary" | "updatedAt">>;

/** 受阻中：BOT 最後回報的狀態是 blocked，且之後沒有任何實際工作動態（有動態＝視為已排除）。 */
export function botIsBlocked(bot: Pick<AttentionBot, "status" | "updatedAt" | "lastActivityAt">): boolean {
  if (bot.status !== "blocked") return false;
  const at = Date.parse(bot.updatedAt ?? ""), work = bot.lastActivityAt ? Date.parse(bot.lastActivityAt) : NaN;
  return Number.isFinite(at) && !(Number.isFinite(work) && work > at);
}

const taipeiMonthDayClock = (ms: number): string => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Taipei", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return `${p.month}/${p.day} ${p.hour}:${p.minute}`;
};

/** 最近動態一行文字「MM/DD HH:mm 送出：標題」；沒有動態為「尚無動態」。 */
export function botActivityText(bot: Pick<BotProfileView, "lastActivity">): string {
  const a = bot.lastActivity, ms = a ? Date.parse(a.at) : NaN;
  return a && Number.isFinite(ms) ? `${taipeiMonthDayClock(ms)} ${BOT_ACTIVITY_KIND_LABELS[a.kind]}：${a.title}` : "尚無動態";
}

/**
 * 頁首 BOT 狀態列：受阻（BOT 以 /progress 回報 blocked，且之後沒有實際工作）一律列出，附 BOT 的原因摘要，
 * 讓管理者直接去找 BOT；其餘只看實際工作事件：最近 24 小時內有動態＝正常；從未有動態或超過 14 天沒動態＝安靜（不提醒）；
 * 24 小時～14 天前最後有動態則列出提醒。待命／進行中／已完成的狀態與摘要不顯示。資料來自既有 /progress，不另外輪詢。
 */
export function botAttention(bots: readonly AttentionBot[], nowMs: number): { items: BotAttentionItem[]; normal: number } {
  const items: BotAttentionItem[] = [];
  for (const bot of bots) {
    const base = { code: bot.code, label: bot.label, lastActivityAt: bot.lastActivityAt, lastActivity: bot.lastActivity ?? null };
    if (botIsBlocked(bot)) {
      items.push({ ...base, kind: "blocked", text: `${bot.label}・受阻 ${taipeiMonthDayClock(Date.parse(bot.updatedAt!))}`, summary: bot.summary ?? "", at: bot.updatedAt! });
      continue;
    }
    const at = bot.lastActivityAt ? Date.parse(bot.lastActivityAt) : NaN, age = nowMs - at;
    if (Number.isFinite(at) && age > BOT_QUIET_HOURS * 3_600_000 && age <= BOT_DORMANT_DAYS * 86_400_000)
      items.push({ ...base, kind: "quiet", text: `${bot.label}・最後動態 ${taipeiMonthDayClock(at)}`, summary: "", at: bot.lastActivityAt! });
  }
  return { items, normal: bots.length - items.length };
}

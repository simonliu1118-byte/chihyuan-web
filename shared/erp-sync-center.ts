/** 帳號與系統 › ERP 同步：六個每日同步的名稱、預設時間與時間衝突的算法（使用者 2026-12-30）。 */
export const ERP_SYNC_KINDS = ["CUSTOMER", "SUPPLIER", "RECEIVABLE", "PAYABLE", "ITEM", "ITEM_DETAIL"] as const;
export type ErpSyncKind = typeof ERP_SYNC_KINDS[number];
export const ERP_SYNC_LABELS: Record<ErpSyncKind, string> = {
  CUSTOMER: "客戶", SUPPLIER: "供應商", RECEIVABLE: "未收款", PAYABLE: "應付帳款", ITEM: "商品全量", ITEM_DETAIL: "商品庫別輪替",
};
/** 沒有設定過的開始時間（台灣時間）。 */
export const ERP_SYNC_DEFAULT_TIMES: Record<ErpSyncKind, string> = {
  CUSTOMER: "01:30", SUPPLIER: "01:40", RECEIVABLE: "02:00", PAYABLE: "02:10", ITEM: "02:30", ITEM_DETAIL: "03:30",
};
export const isErpSyncKind = (value: unknown): value is ErpSyncKind => ERP_SYNC_KINDS.includes(value as ErpSyncKind);
export const validSyncTime = (value: unknown): value is string => typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

/** 查詢程式的工作，一次一個；結果只列有發生的數字。 */
export interface ErpSyncRun {
  id: string; startedAt: string; completedAt: string | null; manual: boolean; status: "running" | "succeeded" | "failed";
  /** 未收款、應付帳款沒有逐筆數字。 */
  counts: { read: number; added: number; updated: number; retired: number; restored: number; failed: number } | null;
  /** 只重查查不到的商品。 */
  recheck?: boolean; error: string | null;
}
export interface ErpSyncItem {
  kind: ErpSyncKind; time: string; limit: number | null;
  /** 最近 7 次成功的實際執行分鐘；還沒有紀錄是 null。 */
  usual: number | null; longest: number | null; last: ErpSyncRun | null;
  /** 公司電腦的查詢程式太舊，還不能跑這一項。 */
  needsAgent: string | null;
}
export interface ErpSyncCode { field: string; code: string; count: number }
export interface ErpSyncOverview {
  items: ErpSyncItem[]; notFound: number; oldestCheckedAt: string | null; singlesToday: number;
  /** 最近一次客戶同步：網站對不到的代號、比上次多出來的代號。 */
  unmappedCodes: ErpSyncCode[]; newCodes: ErpSyncCode[];
}

export const clockMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const DAY = 24 * 60;
/** 晚上 18:00 以後算前一晚（負數），跨過午夜的先後順序才對。 */
export const nightMinutes = (time: string) => { const at = clockMinutes(time); return at >= 18 * 60 ? at - DAY : at; };
export const clockAfter = (time: string, minutes: number) => {
  const at = (clockMinutes(time) + minutes) % DAY;
  return String(Math.floor(at / 60)).padStart(2, "0") + ":" + String(at % 60).padStart(2, "0");
};
/**
 * 開始時前一個還沒跑完就要等它。查詢程式一次只做一個，照開始時間依序接著跑；
 * 等待會往後推，所以用推算出來的實際結束時間判斷，而不是只看兩兩重疊。
 */
export function syncTimeline<T extends { kind: ErpSyncKind; time: string; usual: number | null }>(items: readonly T[]) {
  const result = new Map<ErpSyncKind, { start: number; end: number; waitsFor: ErpSyncKind | null }>();
  let busyUntil = -DAY, busyKind: ErpSyncKind | null = null;
  for (const item of [...items].sort((a, b) => nightMinutes(a.time) - nightMinutes(b.time))) {
    const planned = nightMinutes(item.time), waits = planned < busyUntil, start = waits ? busyUntil : planned, end = start + (item.usual ?? 0);
    result.set(item.kind, { start, end, waitsFor: waits ? busyKind : null });
    if (end > busyUntil) { busyUntil = end; busyKind = item.kind; }
  }
  return result;
}
/** 上班時間：同步會讓公司的伺服器變慢。 */
export const inWorkHours = (time: string) => clockMinutes(time) >= 8 * 60 && clockMinutes(time) < 18 * 60;

import { ERP_SYNC_DEFAULT_TIMES, clockMinutes, type ErpSyncKind } from "../../shared/erp-sync-center";

type TimedKind = Exclude<ErpSyncKind, "ITEM_DETAIL">;
/** 每日同步的開始時間；沒有設定過用預設。 */
export async function syncStart(db: D1Database, kind: TimedKind): Promise<{ time: string; changedAt: string | null }> {
  const row = await db.prepare("SELECT start_time,updated_at FROM erp_sync_schedules WHERE kind=?").bind(kind)
    .first<{ start_time: string; updated_at: string }>();
  return { time: row?.start_time ?? ERP_SYNC_DEFAULT_TIMES[kind], changedAt: row?.updated_at ?? null };
}
/** 台灣時間已經到了開始時間、還在 30 分鐘內。每 5 分鐘的排程用；跨過午夜也算。 */
export function inStartWindow(time: string, now: number): boolean {
  const local = Math.floor((now + 8 * 3600000) / 60000) % 1440;
  return (local - clockMinutes(time) + 1440) % 1440 < 30;
}
/** 這個時段屬於哪一天（跨過午夜時算開始的那天）。 */
export const startDay = (time: string, now: number) =>
  new Date(now + 8 * 3600000 - (((Math.floor((now + 8 * 3600000) / 60000) % 1440) - clockMinutes(time) + 1440) % 1440) * 60000).toISOString().slice(0, 10);

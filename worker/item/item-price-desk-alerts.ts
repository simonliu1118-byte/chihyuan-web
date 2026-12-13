// 價格觀測室通知（CY Web 連動第二階段，使用者 2026-12-13）。
// 價格觀測室經 Service Binding 呼叫具名 entrypoint `PriceDeskNotifier.replaceAlerts`（worker/index.ts，沒有 HTTP 路由），
// 每 10 分鐘把「現在要看的商品」整份送來：只有品號和一個看不出價格的版本碼（signature）。CY Web 不存任何市場價或售價，
// 商品頁也不顯示；鈴鐺只提醒哪個商品要看，點了開價格觀測室那一件。
import { normalizePriceDeskItemNo } from "./item-price-desk-reader";

export interface PriceDeskAlertInput { itemNo: string; signature: string }
export interface PriceDeskAlertResult { flagged: number; changed: number; cleared: number; total: number }
export interface PriceDeskPendingItem { itemNo: string; name: string }
export interface PriceDeskPending { count: number; items: PriceDeskPendingItem[] }

export const MAX_PRICE_DESK_ALERTS = 1000;
/** 鈴鐺最多算 100 件（跟品名標籤一樣）。 */
export const MAX_PRICE_DESK_PENDING = 100;
const SIGNATURE = /^[0-9A-Za-z_-]{1,64}$/u;
export const NO_PRICE_DESK: PriceDeskPending = { count: 0, items: [] };

export class PriceDeskAlertInputError extends Error {}

/** Validates the whole list first; one bad entry rejects the call, so a half list never clears the rest. */
export function parsePriceDeskAlerts(raw: unknown): PriceDeskAlertInput[] {
  if (!Array.isArray(raw)) throw new PriceDeskAlertInputError("alerts must be an array");
  if (raw.length > MAX_PRICE_DESK_ALERTS) throw new PriceDeskAlertInputError("too many alerts");
  const byNo = new Map<string, string>();
  for (const entry of raw) {
    const value = entry && typeof entry === "object" ? entry as Record<string, unknown> : null;
    const itemNo = normalizePriceDeskItemNo(value?.itemNo);
    const signature = typeof value?.signature === "string" ? value.signature : "";
    if (!itemNo || !SIGNATURE.test(signature)) throw new PriceDeskAlertInputError("invalid alert");
    byNo.set(itemNo, signature);
  }
  return [...byNo].map(([itemNo, signature]) => ({ itemNo, signature }));
}

/**
 * Replaces the stored list with `raw`. Unchanged entries keep their time; a new or changed signature (the market lowest
 * moved) gets a new time, and those who saw the old one are reminded again. Entries no longer sent are removed together
 * with who saw them, so the same alert coming back later is a new reminder.
 */
export async function replacePriceDeskAlerts(db: D1Database, raw: unknown, now: string): Promise<PriceDeskAlertResult> {
  const alerts = parsePriceDeskAlerts(raw);
  const existing = new Map(((await db.prepare("SELECT item_no,signature FROM price_desk_alerts").all<{ item_no: string; signature: string }>()).results ?? [])
    .map(row => [row.item_no, row.signature]));
  const incoming = new Set(alerts.map(a => a.itemNo));
  const statements: D1PreparedStatement[] = [];
  let flagged = 0, changed = 0, cleared = 0;
  for (const alert of alerts) {
    const old = existing.get(alert.itemNo);
    if (old === alert.signature) {
      statements.push(db.prepare("UPDATE price_desk_alerts SET updated_at=? WHERE item_no=?").bind(now, alert.itemNo));
      continue;
    }
    if (old === undefined) flagged++; else changed++;
    statements.push(db.prepare("INSERT INTO price_desk_alerts(item_no,signature,flagged_at,updated_at) VALUES(?,?,?,?) ON CONFLICT(item_no) DO UPDATE SET signature=excluded.signature,flagged_at=excluded.flagged_at,updated_at=excluded.updated_at")
      .bind(alert.itemNo, alert.signature, now, now));
  }
  for (const itemNo of existing.keys()) {
    if (incoming.has(itemNo)) continue;
    cleared++;
    statements.push(db.prepare("DELETE FROM price_desk_alerts WHERE item_no=?").bind(itemNo));
    statements.push(db.prepare("DELETE FROM price_desk_alert_reads WHERE item_no=?").bind(itemNo));
  }
  if (statements.length) await db.batch(statements);
  return { flagged, changed, cleared, total: alerts.length };
}

/** Alerts this member has not seen yet, newest first, with CY Web's own 品名. Items no longer in CY Web are left out. */
export async function priceDeskPending(db: D1Database, memberId: number, allowed: boolean): Promise<PriceDeskPending> {
  if (!allowed) return NO_PRICE_DESK;
  const rows = (await db.prepare(
    "SELECT a.item_no,i.name FROM price_desk_alerts a JOIN items i ON i.item_no=a.item_no"
    + " WHERE NOT EXISTS(SELECT 1 FROM price_desk_alert_reads r WHERE r.member_id=? AND r.item_no=a.item_no AND r.signature=a.signature)"
    + " ORDER BY a.flagged_at DESC,a.item_no LIMIT ?",
  ).bind(memberId, MAX_PRICE_DESK_PENDING).all<{ item_no: string; name: string }>()).results ?? [];
  return { count: rows.length, items: rows.map(row => ({ itemNo: row.item_no, name: row.name })) };
}

/** Marks the current alert of each 品號 as seen by this member (only alerts that exist now). */
export async function markPriceDeskSeen(db: D1Database, memberId: number, raw: unknown, now: string): Promise<number> {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_PRICE_DESK_PENDING) throw new PriceDeskAlertInputError("invalid item list");
  const itemNos = [...new Set(raw.map(normalizePriceDeskItemNo))];
  if (itemNos.some(no => no === null)) throw new PriceDeskAlertInputError("invalid item list");
  const result = await db.prepare(
    "INSERT INTO price_desk_alert_reads(member_id,item_no,signature,read_at) SELECT ?,a.item_no,a.signature,? FROM price_desk_alerts a"
    + " WHERE a.item_no IN (SELECT value FROM json_each(?))"
    + " ON CONFLICT(member_id,item_no) DO UPDATE SET signature=excluded.signature,read_at=excluded.read_at",
  ).bind(memberId, now, JSON.stringify(itemNos)).run();
  return Number(result.meta.changes ?? 0);
}

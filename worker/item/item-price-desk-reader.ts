// Read-only view of CY Web items for 價格觀測室 (CYPriceDesk), reached only through a
// Cloudflare Service Binding to the named entrypoint `PriceDeskReader` (worker/index.ts);
// there is no public URL. The returned fields are a fixed list: 品號、品名、規格、單位、停用
// and the 網路售價 of 蝦皮(1)、MO店+(2)、酷澎(3). Cost, margin, wholesale, store and clinic
// prices are never selected, so they cannot leak (scripts/price-desk-reader.test.mjs).
import { formatScaled4 } from "../../shared/fixed-point";

/** Platform ids that 價格觀測室 compares (item_web_platforms 1 蝦, 2 MO, 3 酷). Mapped by id, never by name. */
export const PRICE_DESK_PLATFORM_IDS = [1, 2, 3] as const;
export type PriceDeskPlatformId = (typeof PRICE_DESK_PLATFORM_IDS)[number];
export type PriceDeskPrices = Record<`${PriceDeskPlatformId}`, number | null>;

export interface PriceDeskItem {
  itemNo: string;
  name: string;
  spec: string;
  unit: string;
  active: boolean;
  prices: PriceDeskPrices;
}

export interface PriceDeskPriceChange {
  platformId: PriceDeskPlatformId;
  at: string;
  before: number | null;
  after: number | null;
  actorName: string | null;
}

const MAX_ITEMS_PER_CALL = 100;
const MAX_CHANGES = 500;
const ITEM_NO_PATTERN = /^[\x21-\x7e]{1,64}$/u;

/** The only columns ever read from `items`. Keep cost / price columns out of this list. */
export const PRICE_DESK_ITEM_COLUMNS = ["id", "item_no", "name", "spec", "base_unit", "is_active"] as const;
/** Keys a PriceDeskItem may carry; the test asserts nothing else appears. */
export const PRICE_DESK_ITEM_KEYS = ["itemNo", "name", "spec", "unit", "active", "prices"] as const;

export function normalizePriceDeskItemNo(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const itemNo = value.trim();
  return ITEM_NO_PATTERN.test(itemNo) ? itemNo : null;
}

const emptyPrices = (): PriceDeskPrices => ({ "1": null, "2": null, "3": null });
const toNumber = (scaled4: number | null | undefined) => (scaled4 == null ? null : Number(formatScaled4(scaled4)));

interface ItemRow { id: number; item_no: string; name: string; spec: string | null; base_unit: string; is_active: number }

export async function readPriceDeskItems(db: D1Database, rawItemNos: readonly unknown[]): Promise<PriceDeskItem[]> {
  const itemNos = [...new Set(rawItemNos.map(normalizePriceDeskItemNo).filter((v): v is string => v !== null))].slice(0, MAX_ITEMS_PER_CALL);
  if (!itemNos.length) return [];
  const marks = itemNos.map(() => "?").join(",");
  const rows = (await db.prepare(`SELECT ${PRICE_DESK_ITEM_COLUMNS.join(",")} FROM items WHERE item_no IN (${marks})`).bind(...itemNos).all<ItemRow>()).results ?? [];
  if (!rows.length) return [];
  const ids = rows.map(row => row.id);
  const prices = (await db.prepare(
    `SELECT item_id, platform_id, price FROM item_online_prices WHERE item_id IN (${ids.map(() => "?").join(",")}) AND platform_id IN (${PRICE_DESK_PLATFORM_IDS.join(",")})`,
  ).bind(...ids).all<{ item_id: number; platform_id: number; price: number }>()).results ?? [];
  const byItem = new Map<number, PriceDeskPrices>();
  for (const row of prices) {
    const entry = byItem.get(row.item_id) ?? emptyPrices();
    entry[String(row.platform_id) as `${PriceDeskPlatformId}`] = toNumber(row.price);
    byItem.set(row.item_id, entry);
  }
  return rows.map(row => ({
    itemNo: row.item_no,
    name: row.name,
    spec: row.spec ?? "",
    unit: row.base_unit,
    active: row.is_active === 1,
    prices: byItem.get(row.id) ?? emptyPrices(),
  }));
}

const PLATFORM_KEY = /^網路價\/平台(\d+)$/u;

function parseJson(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  try { const value = JSON.parse(text); return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null; }
  catch { return null; }
}
const priceValue = (value: unknown) => {
  if (value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

/**
 * 網路價 history of one item for the three compared platforms, oldest first.
 * New audit rows carry metadata.onlinePlatformId; older rows are matched by
 * their key (`網路價/平台N` on create, `網路價/<platform name>` on update, using the current names).
 */
export async function readPriceDeskPriceChanges(db: D1Database, rawItemNo: unknown): Promise<PriceDeskPriceChange[]> {
  const itemNo = normalizePriceDeskItemNo(rawItemNo);
  if (!itemNo) return [];
  const item = await db.prepare("SELECT id FROM items WHERE item_no = ?").bind(itemNo).first<{ id: number }>();
  if (!item) return [];
  const names = (await db.prepare("SELECT id, name FROM item_web_platforms").all<{ id: number; name: string }>()).results ?? [];
  const idByName = new Map(names.map(row => [row.name, row.id]));
  const rows = (await db.prepare(`SELECT ae.occurred_at, ae.before_json, ae.after_json, ae.metadata_json, m.display_name
      FROM audit_events ae LEFT JOIN app_members m ON m.id = ae.actor_employee_id
     WHERE ae.entity_type = 'item' AND ae.entity_key = ? AND ae.action = 'item.price.changed'
     ORDER BY ae.occurred_at, ae.id LIMIT ${MAX_CHANGES * 4}`)
    .bind(String(item.id)).all<{ occurred_at: string; before_json: string | null; after_json: string | null; metadata_json: string | null; display_name: string | null }>()).results ?? [];
  const changes: PriceDeskPriceChange[] = [];
  for (const row of rows) {
    const before = parseJson(row.before_json) ?? {}, after = parseJson(row.after_json) ?? {};
    const key = [...Object.keys(after), ...Object.keys(before)].find(k => k.startsWith("網路價/"));
    if (!key) continue;
    const metadataId = Number(parseJson(row.metadata_json)?.onlinePlatformId);
    const platformId = Number.isSafeInteger(metadataId) && metadataId > 0 ? metadataId
      : Number(PLATFORM_KEY.exec(key)?.[1] ?? idByName.get(key.slice("網路價/".length)) ?? NaN);
    if (!(PRICE_DESK_PLATFORM_IDS as readonly number[]).includes(platformId)) continue;
    changes.push({
      platformId: platformId as PriceDeskPlatformId,
      at: row.occurred_at,
      before: priceValue(before[key]),
      after: priceValue(after[key]),
      actorName: row.display_name ?? null,
    });
  }
  return changes.slice(-MAX_CHANGES);
}

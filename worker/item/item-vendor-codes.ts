import type { ItemVendorCode, ItemVendorSource } from "../../shared/item";
import { vendorItemKey } from "../../shared/ordering";

/**
 * 商品 × 廠商對照表（V0.35.7，使用者 2026-12-30）：廠商品號、廠商品名掛在商品底下。
 * 還沒建檔的新品（沒品號，或品號還沒同步到商品）記在 ordering_vendor_items，等商品有了再搬過來。
 */
export interface VendorMemory { vendor_item_code: string; vendor_item_name: string }

export async function vendorMemory(db: D1Database, sourceId: number, itemCode: string, itemName: string): Promise<VendorMemory | null> {
  const key = vendorItemKey(itemCode, itemName);
  if (!key) return null;
  if (key.type === "CODE") {
    const stored = await db.prepare(`SELECT c.vendor_item_code,c.vendor_item_name FROM items i
      JOIN item_vendor_codes c ON c.item_id=i.id AND c.source_id=?2 WHERE i.item_no=?1`).bind(key.key, sourceId).first<VendorMemory>();
    if (stored) return stored;
  }
  return db.prepare("SELECT vendor_item_code,vendor_item_name FROM ordering_vendor_items WHERE source_id=? AND key_type=? AND item_key=?")
    .bind(sourceId, key.type, key.key).first<VendorMemory>();
}

/** 記住叫貨時填的廠商品號、品名；沒填的那一欄沿用原本記的（known）。 */
export function rememberVendorItem(db: D1Database, sourceId: number, itemCode: string, itemName: string,
  typed: { code: string; name: string }, known: VendorMemory | null, now: string): D1PreparedStatement[] {
  const key = vendorItemKey(itemCode, itemName);
  const code = typed.code || known?.vendor_item_code || "", name = typed.name || known?.vendor_item_name || "";
  if (!key || (!code && !name)) return [];
  const pending = db.prepare(`INSERT INTO ordering_vendor_items(source_id,key_type,item_key,vendor_item_code,vendor_item_name,updated_at)
    SELECT ?1,?2,?3,?4,?5,?6 WHERE ?2='NAME' OR NOT EXISTS(SELECT 1 FROM items WHERE item_no=?3)
    ON CONFLICT(source_id,key_type,item_key) DO UPDATE SET vendor_item_code=excluded.vendor_item_code,
      vendor_item_name=excluded.vendor_item_name,updated_at=excluded.updated_at`).bind(sourceId, key.type, key.key, code, name, now);
  if (key.type === "NAME") return [pending];
  return [
    db.prepare(`INSERT INTO item_vendor_codes(item_id,source_id,vendor_item_code,vendor_item_name,updated_at)
      SELECT id,?2,?3,?4,?5 FROM items WHERE item_no=?1
      ON CONFLICT(item_id,source_id) DO UPDATE SET vendor_item_code=excluded.vendor_item_code,
        vendor_item_name=excluded.vendor_item_name,updated_at=excluded.updated_at`).bind(key.key, sourceId, code, name, now),
    pending,
    db.prepare(`DELETE FROM ordering_vendor_items WHERE source_id=?1 AND key_type='CODE' AND item_key=?2
      AND EXISTS(SELECT 1 FROM items WHERE item_no=?2)`).bind(sourceId, key.key),
  ];
}

export const itemVendorCodesStatement = (db: D1Database, itemId: number) => db.prepare(`
  SELECT c.source_id AS sourceId,s.name AS sourceName,c.vendor_item_code AS code,c.vendor_item_name AS name,s.supplier_id AS supplierId
    FROM item_vendor_codes c JOIN ordering_sources s ON s.id=c.source_id WHERE c.item_id=? ORDER BY s.sort_order,s.id`).bind(itemId);

/** 商品頁能選的廠商：使用中的叫貨來源。 */
export async function itemVendorSources(db: D1Database): Promise<readonly ItemVendorSource[]> {
  return (await db.prepare("SELECT id,name FROM ordering_sources WHERE is_active=1 ORDER BY sort_order,id LIMIT 101").all<ItemVendorSource>()).results ?? [];
}

type VendorInput = Pick<ItemVendorCode, "sourceId" | "code" | "name">;
/** 商品頁儲存：整份取代；呼叫端已在同一批確認商品版本。 */
export const replaceItemVendorCodes = (db: D1Database, itemId: number, entries: readonly VendorInput[], now: string): D1PreparedStatement[] => [
  db.prepare("DELETE FROM item_vendor_codes WHERE item_id=?").bind(itemId),
  ...entries.map(row => db.prepare("INSERT INTO item_vendor_codes(item_id,source_id,vendor_item_code,vendor_item_name,updated_at) VALUES(?,?,?,?,?)")
    .bind(itemId, row.sourceId, row.code, row.name, now)),
];

import { unitFactorToBase } from "../../shared/unit-conversion";

export interface CodedItem { item_name: string; unit: string }

/**
 * 品號查品名、單位：以商品資料為準（使用者 2026-12-29）。
 * 商品還沒同步到的新品號，才用進貨輔助匯入的銷貨資料；兩邊都沒有就是沒建檔，品名由使用者自己填。
 */
export async function itemByCode(db: D1Database, code: string): Promise<CodedItem | null> {
  if (!code) return null;
  return await db.prepare("SELECT name AS item_name,base_unit AS unit FROM items WHERE item_no=?").bind(code).first<CodedItem>()
    ?? await db.prepare("SELECT item_name,unit FROM erp_sales_items WHERE item_code=? ORDER BY updated_at DESC,unit LIMIT 1").bind(code).first<CodedItem>();
}

/** 這個品號能選的單位：基本單位在前，其次是商品頁填的單位換算，標出等於幾個基本單位。 */
export async function itemUnits(db: D1Database, code: string): Promise<{ value: string; text: string }[]> {
  const rows = (await db.prepare(`SELECT i.base_unit,c.from_unit,c.quantity,c.to_unit FROM items i
    LEFT JOIN item_unit_conversions c ON c.item_id=i.id WHERE i.item_no=? ORDER BY c.sort_order,c.id`)
    .bind(code).all<{ base_unit: string; from_unit: string | null; quantity: number; to_unit: string }>()).results ?? [];
  if (!rows.length) return [];
  const base = rows[0].base_unit;
  const edges = rows.flatMap(row => row.from_unit ? [{ fromUnit: row.from_unit, quantityScaled4: row.quantity, toUnit: row.to_unit }] : []);
  return [...new Set([base, ...edges.flatMap(edge => [edge.fromUnit, edge.toUnit])])].map(unit => {
    if (unit === base) return { value: unit, text: unit };
    try {
      const factor = unitFactorToBase(base, edges, unit), quantity = Number(factor.numerator) / Number(factor.denominator);
      return { value: unit, text: `${unit}（${quantity.toLocaleString("en-US", { maximumFractionDigits: 4 })}${base}）` };
    } catch { return { value: unit, text: unit }; }
  });
}

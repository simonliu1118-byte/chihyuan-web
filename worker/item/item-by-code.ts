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

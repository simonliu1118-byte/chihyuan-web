import {describePhotoAudit,itemPhotosStatement,itemPhotoViews} from "./item-photos";
import { itemVendorCodesStatement } from "./item-vendor-codes";
import { formatScaled4 } from "../../shared/fixed-point";
import { ITEM_ERP_DELETED, ITEM_NAME_TAG_NONE } from "../../shared/item-name-tag";
import type {
  ItemCategoryRef,
  ItemDetail,
  ItemErpBatch,
  ItemListResult,
  ItemNumberHistoryRecord,
  ItemSearchQuery,
  ItemSummary,
  ItemUnitConversion,
  ItemVendorCode,
  ItemWebPlatform,
  ItemPriceHistoryRecord,
} from "../../shared/item";

type D1Scalar = string | number | null;

type ItemSummaryRow = {
  id: number;
  item_no: string;
  name: string;
  spec: string | null;
  base_unit: string;
  category_id: number | null;
  category_code: string | null;
  category_name: string | null;
  category_parent_id: number | null;
  cost: number | null;
  has_erp_cost: number;
  cost_tax_mode: "no_tax" | "inclusive" | "exclusive" | null;
  store_price: number | null;
  clinic_price: number | null;
  is_active: number;
  revision: number;
  updated_at: string;
  planned_item_no: string | null;
  erp_category_name: string | null;
};

type ItemDetailRow = ItemSummaryRow & {
  notes: string | null;
  created_at: string;
  erp_profile_json: string | null;
  erp_synced_at: string | null;
  warehouse_checked_at: string | null;
  header_checked_at: string | null;
  latest_sync_at: string | null;
  main_supplier_id: number | null;
};

type ItemUnitConversionRow = {
  id: number;
  from_unit: string;
  quantity: number;
  to_unit: string;
  sort_order: number;
};

type ItemNumberHistoryRow = {
  id: number;
  item_id: number;
  item_no: string;
  valid_from: string;
  valid_to: string | null;
  change_source: string | null;
  is_searchable: number;
  created_at: string;
};

export interface ItemRecordVersion {
  id: number;
  itemNo: string;
  revision: number;
  createdAt: string;
  currentNumberValidFrom: string;
}

const ITEM_SELECT_FIELDS = `
  i.id,
  i.item_no,
  i.name,
  i.spec,
  i.base_unit,
  c.id AS category_id,
  c.code AS category_code,
  c.name AS category_name,
  c.parent_id AS category_parent_id,
  i.cost,
  COALESCE(json_extract(i.erp_profile_json,'$.fields."標準進價"'),'')<>'' AS has_erp_cost,
  i.cost_tax_mode,
  i.store_price,
  i.clinic_price,
  i.is_active,
  i.revision,
  i.updated_at, i.planned_item_no, i.erp_category_name
`;

const ITEM_FROM = `
  FROM items AS i
  LEFT JOIN item_categories AS c ON c.id = i.item_category_id
`;

function toCategory(row: ItemSummaryRow): ItemCategoryRef | null {
  if (row.category_id == null || row.category_name == null) return null;
  return {
    id: row.category_id,
    code: row.category_code,
    name: row.category_name,
    parentId: row.category_parent_id,
  };
}

function formatOptionalScaled4(value: number | null): string | null {
  return value == null ? null : formatScaled4(value);
}

function toSummary(row: ItemSummaryRow): ItemSummary {
  return {
    id: row.id,
    itemNo: row.item_no,
    name: row.name,
    spec: row.spec,
    baseUnit: row.base_unit,
    category: toCategory(row),
    cost: row.has_erp_cost ? formatOptionalScaled4(row.cost) : null,
    costTaxMode: row.cost_tax_mode,
    storePrice: formatOptionalScaled4(row.store_price),
    clinicPrice: formatOptionalScaled4(row.clinic_price),
    isActive: row.is_active === 1,
    revision: row.revision,
    updatedAt: row.updated_at,
    plannedItemNo: row.planned_item_no,
    erpCategoryName: row.erp_category_name,
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function normalizeLimit(value: number | undefined): number {
  if (value == null || !Number.isInteger(value) || value <= 0) return 30;
  return Math.min(value, 100);
}

function optionalPositive(value: number | undefined): number | null {
  return value != null && Number.isInteger(value) && value > 0 ? value : null;
}

/** The list pages by 品號 ascending (V0.33.3), so the cursor is the last 品號 shown (UTF-8, base64url). */
function encodeCursor(itemNo: string): string {
  const bytes = new TextEncoder().encode(itemNo);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeCursor(cursor: string | undefined): string | null {
  if (!cursor) return null;
  if (!/^[A-Za-z0-9_-]{1,240}$/.test(cursor)) return null;
  try {
    const normalized = cursor.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const itemNo = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(Uint8Array.from(atob(padded), c => c.charCodeAt(0)));
    return itemNo.length > 0 && itemNo.length <= 160 ? itemNo : null;
  } catch {
    return null;
  }
}

export class ItemRepository {
  constructor(private readonly db: D1Database) {}

  async search(query: ItemSearchQuery): Promise<ItemListResult> {
    const where: string[] = [];
    const params: D1Scalar[] = [];
    const keyword = query.q?.trim() ?? "";

    if (keyword) {
      const like = `%${escapeLike(keyword)}%`;
      where.push(`(
        i.item_no LIKE ? ESCAPE '\\'
        OR i.name LIKE ? ESCAPE '\\'
        OR i.spec LIKE ? ESCAPE '\\'
        OR i.erp_category_name LIKE ? ESCAPE '\\'
        OR i.erp_barcode LIKE ? ESCAPE '\\'
        OR c.name LIKE ? ESCAPE '\\'
      )`);
      params.push(like, like, like, like, like, like);
    }

    const categoryId = optionalPositive(query.itemCategoryId);
    if (categoryId != null) {
      where.push("i.item_category_id = ?");
      params.push(categoryId);
    }

    if (query.erpCategories?.length) {
      where.push("i.erp_category_code IN (SELECT value FROM json_each(?))");
      params.push(JSON.stringify(query.erpCategories));
    }

    if (typeof query.isActive === "boolean") {
      where.push("i.is_active = ?");
      params.push(query.isActive ? 1 : 0);
    }

    // ERP 已刪除的品號平常不列出，清單等於 ERP；勾「ERP 已刪除」才顯示 (user 2026-12-26)。資料保留，舊單據照常，ERP 再出現就恢復。
    const deleted = query.nameTags?.includes(ITEM_ERP_DELETED) ?? false;
    const picked = query.nameTags?.filter((value) => value !== ITEM_ERP_DELETED) ?? [];
    if (picked.length) {
      // 品名開頭的 <標籤>；「正常」＝沒有顯示任何標籤（待確認、不是標籤的照原樣顯示，也算沒有）。
      const tag = "substr(i.name,2,instr(i.name,'>')-2)", tags = picked.filter((value) => value !== ITEM_NAME_TAG_NONE), any: string[] = [];
      if (tags.length) {
        any.push(`(substr(i.name,1,1)='<' AND ${tag} IN (SELECT value FROM json_each(?)))`);
        params.push(JSON.stringify(tags));
      }
      if (tags.length < picked.length) any.push(`(substr(i.name,1,1)<>'<' OR NOT EXISTS(
        SELECT 1 FROM item_name_tags t WHERE t.tag=${tag} AND t.status='confirmed' AND t.kind<>'notTag'))`);
      const live = `(i.erp_missing_since IS NULL AND (${any.join(" OR ")}))`;
      where.push(deleted ? `(${live} OR i.erp_missing_since IS NOT NULL)` : live);
    } else where.push(`i.erp_missing_since IS ${deleted ? "NOT " : ""}NULL`);

    // Z 開頭是 ERP 的費用／折讓／POS 代碼（運費、訂金、優惠券…），不是商品：清單不顯示 (user 2026-12-09).
    where.push("i.item_no NOT LIKE 'Z%'");

    const cursorNo = decodeCursor(query.cursor);
    if (query.cursor && cursorNo == null) return { items: [], nextCursor: null };
    if (cursorNo != null) {
      where.push("i.item_no > ?");
      params.push(cursorNo);
    }

    const limit = normalizeLimit(query.limit);
    params.push(limit + 1);
    const sql = `SELECT ${ITEM_SELECT_FIELDS} ${ITEM_FROM}
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY i.item_no
      LIMIT ?`;
    const result = await this.db.prepare(sql).bind(...params).all<ItemSummaryRow>();
    const rows = result.results ?? [];
    const hasMore = rows.length > limit;
    const visible = hasMore ? rows.slice(0, limit) : rows;
    const last = visible[visible.length - 1];

    return {
      items: visible.map(toSummary),
      nextCursor: hasMore && last ? encodeCursor(last.item_no) : null,
    };
  }

  async getPlatforms():Promise<readonly ItemWebPlatform[]> {
    const rows=await this.db.prepare(`SELECT p.id,p.name,p.sort_order,p.is_active,p.updated_at,
      (SELECT json_group_array(json_object('id',c.category_id,'name',json_extract(j.value,'$.name')))
       FROM item_platform_fee_categories c JOIN json_each(COALESCE(json_extract(r.rules_json,'$.categoryFees'),'[]')) j
       ON json_extract(j.value,'$.id')=c.category_id WHERE c.platform_id=p.id) AS fee_categories
      FROM item_web_platforms p LEFT JOIN item_platform_margin_rules r ON r.platform_id=p.id ORDER BY p.sort_order,p.id`)
     .all<{id:number;name:string;sort_order:number;is_active:number;updated_at:string;fee_categories:string}>();
    return (rows.results??[]).map(p=>({id:p.id,name:p.name,sortOrder:p.sort_order,isActive:p.is_active===1,updatedAt:p.updated_at,
      feeCategories:JSON.parse(p.fee_categories) as {id:string;name:string}[]}));
  }

  /** Website edits only: ERP sync keeps its history in ERP and writes no 修改紀錄 (user 2026-12-09). */
  async listPriceHistory(itemId:number):Promise<readonly ItemPriceHistoryRecord[]> {
    const result=await this.db.prepare(`SELECT id,action,occurred_at,before_json,after_json FROM audit_events
      WHERE entity_type='item' AND entity_key=?1 AND action IN ('item.price.changed','item.vendor_codes_changed','item.photos_changed')
      ORDER BY id DESC LIMIT 100`)
      .bind(String(itemId)).all<{id:number;action:string;occurred_at:string;before_json:string|null;after_json:string|null}>();
    return (result.results??[]).map(row=>({
      id:row.id,action:row.action,occurredAt:row.occurred_at,
      ...(row.action==="item.photos_changed"?{before:{},after:{"商品照片":describePhotoAudit(JSON.parse(row.after_json??"{}"))}}:{before:row.before_json?JSON.parse(row.before_json) as Record<string,string|null>:{},
      after:row.after_json?JSON.parse(row.after_json) as Record<string,string|null>:{}}),
    }));
  }

  async getDetail(itemId: number): Promise<ItemDetail | null> {
    const results = await this.db.batch([
      this.db.prepare(`SELECT ${ITEM_SELECT_FIELDS}, i.notes, i.created_at,i.erp_profile_json,i.erp_synced_at,
        (SELECT id FROM suppliers WHERE supplier_no=trim(json_extract(i.erp_profile_json,'$.fields.主供應商'))) AS main_supplier_id,
        checks.checked_at AS warehouse_checked_at,checks.header_checked_at,
        (SELECT completed_at FROM item_erp_sync_runs WHERE kind='ITEM_SYNC' AND status='succeeded' ORDER BY completed_at DESC LIMIT 1) AS latest_sync_at
        ${ITEM_FROM} LEFT JOIN item_erp_detail_checks checks ON checks.item_id=i.id WHERE i.id = ? LIMIT 1`).bind(itemId),
      this.db.prepare(`
        SELECT id, from_unit, quantity, to_unit, sort_order
          FROM item_unit_conversions
         WHERE item_id = ?
         ORDER BY sort_order ASC, id ASC
      `).bind(itemId),
      this.db.prepare("SELECT condition,unit,price,sort_order FROM item_wholesale_prices WHERE item_id=? ORDER BY sort_order,id").bind(itemId),
      this.db.prepare("SELECT platform_id,price FROM item_online_prices WHERE item_id=? ORDER BY platform_id").bind(itemId),
      this.db.prepare("SELECT platform_id,category_id FROM item_platform_fee_selections WHERE item_id=? ORDER BY platform_id").bind(itemId),
      this.db.prepare(`SELECT warehouse_code,warehouse_name,warehouse_kind,location,safety_stock,reorder_point,economic_quantity,
        last_count_date,last_in_date,last_out_date,read_at
        FROM item_erp_warehouses WHERE item_id=? ORDER BY warehouse_code`).bind(itemId),
      this.db.prepare("SELECT rows_json,read_at FROM item_erp_batches WHERE item_id=?").bind(itemId),
      itemVendorCodesStatement(this.db, itemId),
      itemPhotosStatement(this.db, itemId),
    ]);

    const master = (results[0]?.results?.[0] ?? null) as ItemDetailRow | null;
    if (!master) return null;
    const batches = (results[6]?.results?.[0] ?? null) as { rows_json: string; read_at: string } | null;
    const conversions = (results[1]?.results ?? []) as ItemUnitConversionRow[];
    return {
      ...toSummary(master),
      platformFeeCategories: ((results[4]?.results??[]) as {platform_id:number;category_id:string}[]).map(row=>({platformId:row.platform_id,categoryId:row.category_id})),
      notes: master.notes,
      erpProfile: master.erp_profile_json?JSON.parse(master.erp_profile_json):null,
      mainSupplierId: master.main_supplier_id,
      erpSyncedAt: master.erp_synced_at,
      erpSingleCheckedAt: master.header_checked_at||null,
      erpWarehouseCheckedAt:master.warehouse_checked_at||null,
      erpLatestSuccessfulSyncAt:master.latest_sync_at,
      erpWarehouses:(results[5]?.results??[]) as unknown as NonNullable<ItemDetail["erpWarehouses"]>,
      erpBatches: batches ? { readAt: batches.read_at, rows: JSON.parse(batches.rows_json) as ItemErpBatch[] } : null,
      vendorCodes: (results[7]?.results ?? []) as unknown as ItemVendorCode[],
      photos: itemPhotoViews(results[8]?.results),
      createdAt: master.created_at,
      wholesalePrices: ((results[2]?.results??[]) as {condition:string;unit:string;price:number;sort_order:number}[]).map(row=>({condition:row.condition,unit:row.unit,price:formatScaled4(row.price),sortOrder:row.sort_order})),
      onlinePrices: ((results[3]?.results??[]) as {platform_id:number;price:number}[]).map(row=>({platformId:row.platform_id,price:formatScaled4(row.price)})),
      unitConversions: conversions.map<ItemUnitConversion>((row) => ({
        id: row.id,
        fromUnit: row.from_unit,
        quantity: formatScaled4(row.quantity),
        toUnit: row.to_unit,
        sortOrder: row.sort_order,
      })),
    };
  }

  async listNumberHistory(itemId: number, limit = 50): Promise<readonly ItemNumberHistoryRecord[]> {
    const boundedLimit = Math.max(1, Math.min(Number.isInteger(limit) ? limit : 50, 100));
    const result = await this.db.prepare(`
      SELECT id, item_id, item_no, valid_from, valid_to, change_source, is_searchable, created_at
        FROM item_number_history
       WHERE item_id = ?
       ORDER BY valid_to DESC, id DESC
       LIMIT ?
    `).bind(itemId, boundedLimit).all<ItemNumberHistoryRow>();
    return (result.results ?? []).map((row) => ({
      id: row.id,
      itemId: row.item_id,
      itemNo: row.item_no,
      validFrom: row.valid_from,
      validTo: row.valid_to,
      changeSource: row.change_source,
      isSearchable: row.is_searchable === 1,
      createdAt: row.created_at,
    }));
  }

  async getRecordVersion(itemId: number): Promise<ItemRecordVersion | null> {
    const row = await this.db.prepare(`
      SELECT i.id,
             i.item_no,
             i.revision,
             i.created_at,
             COALESCE((SELECT MAX(h.valid_to) FROM item_number_history AS h WHERE h.item_id = i.id), i.created_at) AS current_valid_from
        FROM items AS i
       WHERE i.id = ?
       LIMIT 1
    `).bind(itemId).first<{
      id: number;
      item_no: string;
      revision: number;
      created_at: string;
      current_valid_from: string;
    }>();
    if (!row) return null;
    return {
      id: row.id,
      itemNo: row.item_no,
      revision: row.revision,
      createdAt: row.created_at,
      currentNumberValidFrom: row.current_valid_from,
    };
  }

  async itemNumberExists(itemNo: string, excludeItemId: number | null = null): Promise<boolean> {
    const row = await this.db.prepare(`
      SELECT 1 AS present
        FROM items
       WHERE item_no = ?
         AND (? IS NULL OR id <> ?)
       LIMIT 1
    `).bind(itemNo, excludeItemId, excludeItemId).first<{ present: number }>();
    return row?.present === 1;
  }

  async categoryExists(categoryId: number | null, requireActive: boolean): Promise<boolean> {
    if (categoryId == null) return true;
    const row = await this.db.prepare(`
      SELECT 1 AS present
        FROM item_categories
       WHERE id = ?
         ${requireActive ? "AND is_active = 1" : ""}
       LIMIT 1
    `).bind(categoryId).first<{ present: number }>();
    return row?.present === 1;
  }
}

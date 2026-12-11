import type {
  ContractorDetail,
  ContractorPrice,
  ContractorPriceHistoryEntry,
  ContractorListResult,
  ContractorSearchQuery,
  ContractorSummary,
} from "../../shared/contractor-outsourcing";
import { formatScaled4 } from "../../shared/fixed-point";
import { allowedUnits, unitDisplayLabel, type UnitConversionEdge } from "../../shared/unit-conversion";
import { taipeiToday } from "../../shared/erp-query-history";

type D1Scalar = string | number | null;

type ContractorRow = {
  id: number;
  entity_type: "person" | "organization";
  display_name: string;
  billing_method: "single" | "monthly";
  legal_name: string | null;
  tax_id: string | null;
  phone: string | null;
  phone2?: string | null;
  address?: string | null;
  note?: string | null;
  is_active: number;
  created_at?: string;
  updated_at: string;
  revision: number;
};

export interface ContractorRecordState {
  id: number;
  displayName: string;
  isActive: boolean;
  revision: number;
}

export interface PricingItemRef {
  id: number;
  itemNo: string;
  itemName: string;
  baseUnit: string;
  conversions: readonly UnitConversionEdge[];
  allowedUnits: ReadonlySet<string>;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function encodeCursor(id: number): string {
  return btoa(String(id)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeCursor(cursor: string | undefined): number | null {
  if (!cursor) return null;
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(cursor)) return null;
  try {
    const normalized = cursor.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const id = Number(atob(padded));
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

function toSummary(row: ContractorRow): ContractorSummary {
  return {
    id: row.id,
    entityType: row.entity_type,
    displayName: row.display_name,
    billingMethod: row.billing_method,
    legalName: row.legal_name,
    taxId: row.tax_id,
    phone: row.phone,
    phone2: row.phone2 ?? null,
    isActive: row.is_active === 1,
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}

interface HistoryRow { item_id: number; effective_date: string; unit_price: number; pricing_unit: string }
interface ConversionRow { item_id: number; base_unit: string; from_unit: string | null; quantity: number | null; to_unit: string | null }

export const pricingUnitLabel = unitDisplayLabel;

export class ContractorRepository {
  constructor(private readonly db: D1Database) {}

  async search(query: ContractorSearchQuery): Promise<ContractorListResult> {
    const where: string[] = [];
    const params: D1Scalar[] = [];
    const keyword = query.q?.trim() ?? "";
    if (keyword) {
      const like = `%${escapeLike(keyword)}%`;
      where.push("(c.display_name LIKE ? ESCAPE '\\' OR c.legal_name LIKE ? ESCAPE '\\' OR c.tax_id LIKE ? ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\' OR c.phone2 LIKE ? ESCAPE '\\')");
      params.push(like, like, like, like, like);
    }
    if (query.entityType) {
      where.push("c.entity_type = ?");
      params.push(query.entityType);
    }
    if (query.isActive != null) {
      where.push("c.is_active = ?");
      params.push(query.isActive ? 1 : 0);
    }
    const cursor = decodeCursor(query.cursor);
    if (query.cursor && cursor == null) return { items: [], nextCursor: null };
    if (cursor != null) {
      where.push("c.id < ?");
      params.push(cursor);
    }
    const limit = query.limit != null && Number.isInteger(query.limit) && query.limit > 0
      ? Math.min(query.limit, 100)
      : 30;
    params.push(limit + 1);
    const result = await this.db.prepare(`
      SELECT c.id, c.entity_type, c.display_name,c.billing_method, c.legal_name, c.tax_id, c.phone, c.phone2,
             c.is_active, c.updated_at, c.revision
        FROM contractors AS c
        ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY c.id DESC
       LIMIT ?
    `).bind(...params).all<ContractorRow>();
    const rows = result.results ?? [];
    const hasMore = rows.length > limit;
    const visible = hasMore ? rows.slice(0, limit) : rows;
    const last = visible[visible.length - 1];
    return { items: visible.map(toSummary), nextCursor: hasMore && last ? encodeCursor(last.id) : null };
  }

  async getDetail(contractorId: number, today = taipeiToday()): Promise<ContractorDetail | null> {
    const results = await this.db.batch([
      this.db.prepare(`
        SELECT id, entity_type, display_name,billing_method, legal_name, tax_id, phone, phone2, address, note,
               is_active, created_at, updated_at, revision
          FROM contractors WHERE id = ? LIMIT 1
      `).bind(contractorId),
      this.db.prepare(`
        SELECT id, name, title, phone, mobile, note, sort_order, is_active
          FROM contractor_contacts
         WHERE contractor_id = ?
         ORDER BY sort_order, id
      `).bind(contractorId),
      this.db.prepare(`
        SELECT p.id, p.item_id, i.item_no, i.name AS item_name,
               p.pricing_unit, p.unit_price, p.note, p.revision, p.updated_at
          FROM contractor_pricing AS p
          JOIN items AS i ON i.id = p.item_id
         WHERE p.contractor_id = ?
         ORDER BY i.item_no, p.id
      `).bind(contractorId),
      this.db.prepare(`
        SELECT item_id, effective_date, unit_price, pricing_unit FROM contractor_price_history
         WHERE contractor_id = ? ORDER BY item_id, effective_date DESC
      `).bind(contractorId),
      this.db.prepare(`
        SELECT i.id AS item_id, i.base_unit, c.from_unit, c.quantity, c.to_unit
          FROM items i LEFT JOIN item_unit_conversions c ON c.item_id = i.id
         WHERE i.id IN (SELECT item_id FROM contractor_pricing WHERE contractor_id = ?)
         ORDER BY i.id, c.sort_order, c.id
      `).bind(contractorId),
    ]);
    const row = (results[0]?.results?.[0] ?? null) as ContractorRow | null;
    if (!row) return null;
    const contacts = (results[1]?.results ?? []) as Array<{
      id: number; name: string; title: string | null; phone: string | null; mobile: string | null;
      note: string | null; sort_order: number; is_active: number;
    }>;
    const pricing = (results[2]?.results ?? []) as Array<{
      id: number; item_id: number; item_no: string; item_name: string; pricing_unit: string;
      unit_price: number; note: string | null; revision: number; updated_at: string;
    }>;
    return {
      ...toSummary(row),
      address: row.address ?? null,
      note: row.note ?? null,
      createdAt: row.created_at ?? row.updated_at,
      contacts: contacts.map((contact) => ({
        id: contact.id,
        name: contact.name,
        title: contact.title,
        phone: contact.phone,
        mobile: contact.mobile,
        note: contact.note,
        sortOrder: contact.sort_order,
        isActive: contact.is_active === 1,
      })),
      pricing: this.resolvePricing(pricing, (results[3]?.results ?? []) as HistoryRow[], (results[4]?.results ?? []) as ConversionRow[], today),
      canDelete: !(await this.hasBusinessUse(contractorId)),
    };
  }

  private resolvePricing(
    pricing: ReadonlyArray<{ id: number; item_id: number; item_no: string; item_name: string; pricing_unit: string; unit_price: number; note: string | null; revision: number; updated_at: string }>,
    history: readonly HistoryRow[],
    conversions: readonly ConversionRow[],
    today: string,
  ): ContractorPrice[] {
    const unitsByItem = new Map<number, { base: string; edges: UnitConversionEdge[] }>();
    for (const row of conversions) {
      const entry = unitsByItem.get(row.item_id) ?? { base: row.base_unit, edges: [] };
      if (row.from_unit && row.to_unit && row.quantity != null) entry.edges.push({ fromUnit: row.from_unit, quantityScaled4: row.quantity, toUnit: row.to_unit });
      unitsByItem.set(row.item_id, entry);
    }
    return pricing.map((price) => {
      const entries = history.filter((row) => row.item_id === price.item_id);
      const current = entries.find((row) => row.effective_date <= today) ?? null;
      const unit = current?.pricing_unit ?? price.pricing_unit;
      const units = unitsByItem.get(price.item_id);
      return {
        id: price.id,
        itemId: price.item_id,
        itemNo: price.item_no,
        itemName: price.item_name,
        pricingUnit: unit,
        pricingUnitLabel: units ? pricingUnitLabel(unit, units.base, units.edges) : unit,
        unitPrice: formatScaled4(current?.unit_price ?? price.unit_price),
        effectiveDate: current?.effective_date ?? price.updated_at.slice(0, 10),
        olderCount: current ? entries.filter((row) => row.effective_date < current.effective_date).length : 0,
        upcomingCount: entries.filter((row) => row.effective_date > today).length,
        note: price.note,
        revision: price.revision,
        updatedAt: price.updated_at,
      };
    });
  }

  async priceHistory(contractorId: number, itemId: number, today = taipeiToday()): Promise<ContractorPriceHistoryEntry[]> {
    const [rows, ref] = await Promise.all([
      this.db.prepare(`
        SELECT h.id, h.effective_date, h.unit_price, h.pricing_unit, h.note,
               COALESCE(m.display_name, m.employee_no) AS created_by_name
          FROM contractor_price_history h LEFT JOIN app_members m ON m.id = h.created_by
         WHERE h.contractor_id = ? AND h.item_id = ? ORDER BY h.effective_date DESC
      `).bind(contractorId, itemId).all<{ id: number; effective_date: string; unit_price: number; pricing_unit: string; note: string | null; created_by_name: string | null }>(),
      this.resolvePricingItem(itemId),
    ]);
    const list = rows.results ?? [];
    const currentId = list.find((row) => row.effective_date <= today)?.id ?? null;
    return list.map((row) => ({
      id: row.id,
      effectiveDate: row.effective_date,
      unitPrice: formatScaled4(row.unit_price),
      pricingUnit: row.pricing_unit,
      pricingUnitLabel: ref ? pricingUnitLabel(row.pricing_unit, ref.baseUnit, ref.conversions) : row.pricing_unit,
      note: row.note,
      createdBy: row.created_by_name,
      isCurrent: row.id === currentId,
    }));
  }

  async getRecordState(contractorId: number): Promise<ContractorRecordState | null> {
    const row = await this.db.prepare(`
      SELECT id, display_name, is_active, revision
        FROM contractors WHERE id = ? LIMIT 1
    `).bind(contractorId).first<{ id: number; display_name: string; is_active: number; revision: number }>();
    return row ? { id: row.id, displayName: row.display_name, isActive: row.is_active === 1, revision: row.revision } : null;
  }

  async existingContactIds(contractorId: number): Promise<ReadonlySet<number>> {
    const result = await this.db.prepare("SELECT id FROM contractor_contacts WHERE contractor_id = ?").bind(contractorId).all<{ id: number }>();
    return new Set((result.results ?? []).map((row) => row.id));
  }

  async hasBusinessUse(contractorId: number): Promise<boolean> {
    const row = await this.db.prepare(`
      SELECT (EXISTS(SELECT 1 FROM outsourcing_orders WHERE contractor_id = ?1)
           OR EXISTS(SELECT 1 FROM outsourcing_statements WHERE contractor_id = ?1)
           OR EXISTS(SELECT 1 FROM contractor_stock_events WHERE contractor_id = ?1)
           OR EXISTS(SELECT 1 FROM contractor_stock_movements WHERE contractor_id = ?1)) AS used
    `).bind(contractorId).first<{ used: number }>();
    return Number(row?.used ?? 0) === 1;
  }

  async hasPriceOn(contractorId: number, itemId: number, effectiveDate: string): Promise<boolean> {
    const row = await this.db.prepare("SELECT 1 AS found FROM contractor_price_history WHERE contractor_id=? AND item_id=? AND effective_date=? LIMIT 1")
      .bind(contractorId, itemId, effectiveDate).first<{ found: number }>();
    return !!row;
  }

  async getCurrentPrice(contractorId: number, itemId: number): Promise<{ id: number; revision: number; pricingUnit: string; unitPriceScaled4: number; note: string | null } | null> {
    const row = await this.db.prepare(`
      SELECT id, revision, pricing_unit, unit_price, note
        FROM contractor_pricing
       WHERE contractor_id = ? AND item_id = ?
       LIMIT 1
    `).bind(contractorId, itemId).first<{ id: number; revision: number; pricing_unit: string; unit_price: number; note: string | null }>();
    return row ? { id: row.id, revision: row.revision, pricingUnit: row.pricing_unit, unitPriceScaled4: row.unit_price, note: row.note } : null;
  }

  async resolvePricingItem(itemId: number): Promise<PricingItemRef | null> {
    const results = await this.db.batch([
      this.db.prepare("SELECT id, item_no, name, base_unit FROM items WHERE id = ? LIMIT 1").bind(itemId),
      this.db.prepare("SELECT from_unit, quantity, to_unit FROM item_unit_conversions WHERE item_id = ? ORDER BY sort_order, id").bind(itemId),
    ]);
    const item = (results[0]?.results?.[0] ?? null) as { id: number; item_no: string; name: string; base_unit: string } | null;
    if (!item) return null;
    const conversions = (results[1]?.results ?? []).map((row) => {
      const typed = row as { from_unit: string; quantity: number; to_unit: string };
      return { fromUnit: typed.from_unit, quantityScaled4: typed.quantity, toUnit: typed.to_unit };
    });
    return {
      id: item.id,
      itemNo: item.item_no,
      itemName: item.name,
      baseUnit: item.base_unit,
      conversions,
      allowedUnits: allowedUnits(item.base_unit, conversions),
    };
  }
}

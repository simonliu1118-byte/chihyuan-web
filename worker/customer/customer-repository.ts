import { type ErpCustomerProfile } from "../../shared/customer-erp-sync";
import type { ErpLockedProfile } from "./customer-validation";
import type {
  CustomerAddress,
  CustomerContact,
  CustomerDetail,
  CustomerListResult,
  CustomerLookupRef,
  CustomerNote,
  CustomerPhone,
  CustomerSearchQuery,
  CustomerSummary,
  CustomerTaxIdMatch,
} from "../../shared/customer";
import type { ProfileNoteCategory, ProspectStage } from "../../shared/customer";

type D1Scalar = string | number | null;
type CustomerChildTable =
  | "customer_phones"
  | "customer_contacts"
  | "customer_addresses"
  | "customer_notes";

type CustomerSummaryRow = {
  id: number;
  customer_no: string | null;
  short_name: string;
  full_name: string | null;
  tax_id: string | null;
  payment_terms: string | null;
  invoice_type: string | null;
  category_id: number | null;
  category_code: string | null;
  category_name: string | null;
  region_id: number | null;
  region_code: string | null;
  region_name: string | null;
  owner_department_id: number | null;
  owner_department_code: string | null;
  owner_department_name: string | null;
  owner_employee_id: number | null;
  owner_employee_no: string | null;
  owner_display_name: string | null;
  status_id: number | null;
  status_code: string | null;
  status_name: string | null;
  erp_synced_at: string | null;
  erp_missing_since: string | null;
  erp_salesperson: string | null;
  revision: number;
  updated_at: string;
};

type CustomerDetailRow = CustomerSummaryRow & {
  updated_by_id: number | null;
  updated_by_employee_no: string | null;
  updated_by_display_name: string | null;
  erp_profile_json: string | null;
  created_at: string;
};

type CustomerPhoneRow = {
  id: number;
  kind: "PHONE" | "FAX";
  phone_number: string;
  extension: string | null;
  note: string | null;
  sort_order: number;
};

type CustomerContactRow = {
  id: number;
  name: string;
  department_name: string | null;
  title: string | null;
  phone: string | null;
  mobile: string | null;
  note: string | null;
  sort_order: number;
  is_active: number;
};

type CustomerAddressRow = {
  id: number;
  postal_code: string | null;
  address: string;
  note: string | null;
  sort_order: number;
};

type CustomerNoteRow = {
  id: number;
  content: string;
  is_important: number;
  sort_order: number;
};

type TaxIdMatchRow = {
  id: number;
  customer_no: string | null;
  short_name: string;
  full_name: string | null;
  status_id: number | null;
  status_code: string | null;
  status_name: string | null;
};

type ReferenceStateRow = {
  category_ok: number;
  status_ok: number;
  region_ok: number;
  department_ok: number;
  employee_ok: number;
};

export interface CustomerReferenceIds {
  customerCategoryId: number | null;
  customerStatusId: number | null;
  regionId: number | null;
  ownerDepartmentId: number | null;
  ownerEmployeeId: number | null;
}

export interface CustomerReferenceErrors {
  customerCategoryId?: string;
  customerStatusId?: string;
  regionId?: string;
  ownerDepartmentId?: string;
  ownerEmployeeId?: string;
}

export interface CustomerRecordVersion {
  id: number;
  customerNo: string | null;
  revision: number;
}

export interface CustomerOwnedChildIds {
  phoneIds: readonly number[];
  contactIds: readonly number[];
  addressIds: readonly number[];
  noteIds: readonly number[];
}

export interface CustomerForeignChildIds {
  phoneIds: readonly number[];
  contactIds: readonly number[];
  addressIds: readonly number[];
  noteIds: readonly number[];
}

const CUSTOMER_SELECT_FIELDS = `
    c.id,
    c.customer_no,
    c.short_name,
    c.full_name,
    c.tax_id,
    c.payment_terms,
    c.invoice_type,
    cc.id AS category_id,
    cc.code AS category_code,
    cc.name AS category_name,
    r.id AS region_id,
    r.code AS region_code,
    r.name AS region_name,
    d.id AS owner_department_id,
    d.code AS owner_department_code,
    d.name AS owner_department_name,
    m.id AS owner_employee_id,
    m.employee_no AS owner_employee_no,
    m.display_name AS owner_display_name,
    cs.id AS status_id,
    cs.code AS status_code,
    cs.name AS status_name,
    c.erp_synced_at,
    c.erp_missing_since,
    json_extract(c.erp_profile_json,'$.fields.業務人員') AS erp_salesperson,
    c.revision,
    c.updated_at
`;

const CUSTOMER_FROM = `
  FROM customers AS c
  LEFT JOIN customer_categories AS cc ON cc.id = c.customer_category_id
  LEFT JOIN regions AS r ON r.id = c.region_id
  LEFT JOIN departments AS d ON d.id = c.owner_department_id
  LEFT JOIN app_members AS m ON m.id = c.owner_employee_id
  LEFT JOIN customer_statuses AS cs ON cs.id = c.customer_status_id
`;

const CUSTOMER_SUMMARY_SELECT = `SELECT ${CUSTOMER_SELECT_FIELDS} ${CUSTOMER_FROM}`;
const CUSTOMER_DETAIL_SELECT = `SELECT ${CUSTOMER_SELECT_FIELDS},
  c.created_at, c.erp_profile_json, ub.id AS updated_by_id, ub.employee_no AS updated_by_employee_no, ub.display_name AS updated_by_display_name
  ${CUSTOMER_FROM} LEFT JOIN app_members AS ub ON ub.id = c.updated_by`;

function toLookup(
  id: number | null,
  code: string | null,
  name: string | null,
): CustomerLookupRef | null {
  if (id == null || name == null) return null;
  return { id, code, name };
}

function toSummary(row: CustomerSummaryRow): CustomerSummary {
  return {
    id: row.id,
    customerNo: row.customer_no,
    shortName: row.short_name,
    fullName: row.full_name,
    taxId: row.tax_id,
    paymentTerms: row.payment_terms,
    invoiceType: row.invoice_type,
    category: toLookup(row.category_id, row.category_code, row.category_name),
    region: toLookup(row.region_id, row.region_code, row.region_name),
    ownerDepartment: toLookup(
      row.owner_department_id,
      row.owner_department_code,
      row.owner_department_name,
    ),
    ownerEmployee:
      row.owner_employee_id == null
        ? null
        : {
            id: row.owner_employee_id,
            employeeNo: row.owner_employee_no,
            displayName: row.owner_display_name,
          },
    status: toLookup(row.status_id, row.status_code, row.status_name),
    erpSyncedAt: row.erp_synced_at ?? null,
    erpMissingSince: row.erp_missing_since ?? null,
    erpSalesperson: row.erp_salesperson ?? null,
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

/**
 * 客戶清單照客戶代號由 A 到 Z 排，沒有代號的（只在網站上的客戶）放最下面、新建的在前（V0.34.29，使用者 2026-12-27：
 * 「沒代號的放最下面」，比照商品照品號排）。游標記住最後一筆的客戶代號；沒代號的那段記住 id。
 */
type CustomerCursor = { customerNo: string } | { id: number };

function encodeCursor(row: { id: number; customer_no: string | null }): string {
  const value = row.customer_no != null ? "n" + row.customer_no : "i" + row.id;
  const bytes = new TextEncoder().encode(value);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeCursor(cursor: string | undefined): CustomerCursor | null {
  if (!cursor) return null;
  if (!/^[A-Za-z0-9_-]{1,240}$/.test(cursor)) return null;
  try {
    const normalized = cursor.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const value = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(Uint8Array.from(atob(padded), c => c.charCodeAt(0)));
    if (value.startsWith("n") && value.length > 1 && value.length <= 161) return { customerNo: value.slice(1) };
    const id = Number(value.slice(1));
    return value.startsWith("i") && /^\d+$/.test(value.slice(1)) && Number.isSafeInteger(id) && id > 0 ? { id } : null;
  } catch {
    return null;
  }
}

function normalizeLimit(value: number | undefined): number {
  if (value == null) return 30;
  if (!Number.isInteger(value) || value <= 0) return 30;
  return Math.min(value, 100);
}

function positiveList(value: number | readonly number[] | undefined): readonly number[] {
  if (value == null) return [];
  return uniquePositiveIds(typeof value === "number" ? [value] : value);
}

function uniquePositiveIds(ids: readonly number[]): readonly number[] {
  return [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
}

export class CustomerRepository {
  constructor(private readonly db: D1Database) {}

  async search(query: CustomerSearchQuery): Promise<CustomerListResult> {
    const where: string[] = [];
    const params: D1Scalar[] = [];
    const keyword = query.q?.trim() ?? "";

    if (keyword) {
      const like = `%${escapeLike(keyword)}%`;
      where.push(`(
        c.customer_no LIKE ? ESCAPE '\\'
        OR c.short_name LIKE ? ESCAPE '\\'
        OR c.full_name LIKE ? ESCAPE '\\'
        OR c.tax_id LIKE ? ESCAPE '\\'
      )`);
      params.push(like, like, like, like);
    }

    const filters: readonly [string, readonly number[]][] = [
      ["c.customer_category_id", positiveList(query.customerCategoryId)],
      ["c.region_id", positiveList(query.regionId)],
      ["c.owner_department_id", positiveList(query.ownerDepartmentId)],
      ["c.owner_employee_id", positiveList(query.ownerEmployeeId)],
    ];
    for (const [column, values] of filters) {
      if (!values.length) continue;
      where.push(`${column} IN (${values.map(() => "?").join(",")})`);
      params.push(...values);
    }
    // ERP 已刪除的客戶平常不列出（V0.34.22，比照商品）。篩選「ERP 已刪除」與客戶狀態同一組，任一符合即列（V0.34.26）：
    // 只勾 ERP 已刪除＝只列已刪除；同時勾狀態＝該狀態的現有客戶＋已刪除。
    const statuses = positiveList(query.customerStatusId);
    const statusSql = statuses.length ? `c.customer_status_id IN (${statuses.map(() => "?").join(",")})` : null;
    if (query.erpDeleted) {
      where.push(statusSql ? `(c.erp_missing_since IS NOT NULL OR (c.erp_missing_since IS NULL AND ${statusSql}))` : "c.erp_missing_since IS NOT NULL");
    } else {
      where.push("c.erp_missing_since IS NULL");
      if (statusSql) where.push(statusSql);
    }
    if (statusSql) params.push(...statuses);

    if (query.hasCode === "yes") where.push("c.customer_no IS NOT NULL");
    if (query.hasCode === "no") where.push("c.customer_no IS NULL");

    const cursor = decodeCursor(query.cursor);
    if (query.cursor && cursor == null) {
      return { items: [], nextCursor: null };
    }
    if (cursor && "customerNo" in cursor) {
      where.push("(c.customer_no > ? OR c.customer_no IS NULL)");
      params.push(cursor.customerNo);
    } else if (cursor) {
      where.push("(c.customer_no IS NULL AND c.id < ?)");
      params.push(cursor.id);
    }

    const limit = normalizeLimit(query.limit);
    params.push(limit + 1);
    const sql = `${CUSTOMER_SUMMARY_SELECT}
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY c.customer_no IS NULL, c.customer_no, c.id DESC
      LIMIT ?`;

    const result = await this.db.prepare(sql).bind(...params).all<CustomerSummaryRow>();
    const rows = result.results ?? [];
    const hasMore = rows.length > limit;
    const visible = hasMore ? rows.slice(0, limit) : rows;
    const last = visible[visible.length - 1];

    return {
      items: visible.map(toSummary),
      nextCursor: hasMore && last ? encodeCursor(last) : null,
    };
  }

  async getDetail(customerId: number): Promise<CustomerDetail | null> {
    const statements = [
      this.db.prepare(`${CUSTOMER_DETAIL_SELECT} WHERE c.id = ? LIMIT 1`).bind(customerId),
      this.db.prepare(`
        SELECT id, kind, phone_number, extension, note, sort_order
          FROM customer_phones
         WHERE customer_id = ?
         ORDER BY sort_order ASC, id ASC
      `).bind(customerId),
      this.db.prepare(`
        SELECT id, name, department_name, title, phone, mobile, note, sort_order, is_active
          FROM customer_contacts
         WHERE customer_id = ?
         ORDER BY sort_order ASC, id ASC
      `).bind(customerId),
      this.db.prepare(`
        SELECT id, postal_code, address, note, sort_order
          FROM customer_addresses
         WHERE customer_id = ?
         ORDER BY sort_order ASC, id ASC
      `).bind(customerId),
      this.db.prepare(`
        SELECT id, content, is_important, sort_order
          FROM customer_notes
         WHERE customer_id = ?
         ORDER BY sort_order ASC, id ASC
      `).bind(customerId),
      this.db.prepare("SELECT id, category, content, sort_order FROM customer_profile_notes WHERE customer_id = ? ORDER BY sort_order, id").bind(customerId),
      this.db.prepare(`SELECT p.id, p.item_id, i.item_no, i.name AS item_label, p.item_name, p.stage, p.brand, p.note, p.sort_order
          FROM customer_prospect_items AS p LEFT JOIN items AS i ON i.id = p.item_id
         WHERE p.customer_id = ? ORDER BY p.sort_order, p.id`).bind(customerId),
    ];

    const results = await this.db.batch(statements);
    const master = (results[0]?.results?.[0] ?? null) as CustomerDetailRow | null;
    if (!master) return null;

    const phones = (results[1]?.results ?? []) as CustomerPhoneRow[];
    const contacts = (results[2]?.results ?? []) as CustomerContactRow[];
    const addresses = (results[3]?.results ?? []) as CustomerAddressRow[];
    const notes = (results[4]?.results ?? []) as CustomerNoteRow[];
    const profileNotes = (results[5]?.results ?? []) as { id: number; category: ProfileNoteCategory; content: string; sort_order: number }[];
    const prospects = (results[6]?.results ?? []) as { id: number; item_id: number | null; item_no: string | null; item_label: string | null; item_name: string | null;
      stage: ProspectStage | null; brand: string | null; note: string | null; sort_order: number }[];

    return {
      ...toSummary(master),
      erpProfile: master.erp_profile_json ? JSON.parse(master.erp_profile_json) as ErpCustomerProfile : null,
      createdAt: master.created_at,
      updatedBy: master.updated_by_id == null ? null : { id: master.updated_by_id, employeeNo: master.updated_by_employee_no, displayName: master.updated_by_display_name },
      phones: phones.map<CustomerPhone>((row) => ({
        id: row.id,
        kind: row.kind,
        phoneNumber: row.phone_number,
        extension: row.extension,
        note: row.note,
        sortOrder: row.sort_order,
      })),
      contacts: contacts.map<CustomerContact>((row) => ({
        id: row.id,
        name: row.name,
        departmentName: row.department_name,
        title: row.title,
        phone: row.phone,
        mobile: row.mobile,
        note: row.note,
        sortOrder: row.sort_order,
        isActive: row.is_active === 1,
      })),
      addresses: addresses.map<CustomerAddress>((row) => ({
        id: row.id,
        postalCode: row.postal_code,
        address: row.address,
        note: row.note,
        sortOrder: row.sort_order,
      })),
      notes: notes.map<CustomerNote>((row) => ({
        id: row.id,
        content: row.content,
        isImportant: Number(row.is_important) === 1,
        sortOrder: row.sort_order,
      })),
      profileNotes: profileNotes.map(row => ({ id: row.id, category: row.category, content: row.content, sortOrder: row.sort_order })),
      prospectItems: prospects.map(row => ({ id: row.id, item: row.item_id == null ? null : { id: row.item_id, itemNo: row.item_no ?? "", name: row.item_label ?? "" },
        itemName: row.item_name, stage: row.stage, brand: row.brand, note: row.note, sortOrder: row.sort_order })),
    };
  }

  async findTaxIdMatches(
    taxId: string,
    excludeCustomerId: number | null = null,
    limit = 10,
  ): Promise<readonly CustomerTaxIdMatch[]> {
    const boundedLimit = Math.max(1, Math.min(Math.trunc(limit), 20));
    const result = await this.db
      .prepare(`
        SELECT
          c.id,
          c.customer_no,
          c.short_name,
          c.full_name,
          cs.id AS status_id,
          cs.code AS status_code,
          cs.name AS status_name
        FROM customers AS c
        LEFT JOIN customer_statuses AS cs ON cs.id = c.customer_status_id
        WHERE c.tax_id = ?1
          AND (?2 IS NULL OR c.id <> ?2)
        ORDER BY c.id DESC
        LIMIT ?3
      `)
      .bind(taxId, excludeCustomerId, boundedLimit)
      .all<TaxIdMatchRow>();

    return (result.results ?? []).map((row) => ({
      id: row.id,
      customerNo: row.customer_no,
      shortName: row.short_name,
      fullName: row.full_name,
      status: toLookup(row.status_id, row.status_code, row.status_name),
    }));
  }

  async customerNumberExists(
    customerNo: string,
    excludeCustomerId: number | null = null,
  ): Promise<boolean> {
    const row = await this.db
      .prepare(`
        SELECT 1 AS found
          FROM customers
         WHERE customer_no = ?1
           AND (?2 IS NULL OR id <> ?2)
         LIMIT 1
      `)
      .bind(customerNo, excludeCustomerId)
      .first<{ found: number }>();
    return row != null;
  }

  /** ERP 管理的客戶（曾由 ERP 同步）由 ERP 來、網站不能改的欄位與目前值；網站客戶回傳 null（V0.34.22）。 */
  async erpLockedProfile(customerId: number): Promise<ErpLockedProfile | null> {
    const row = await this.db.prepare(`SELECT customer_no,short_name,full_name,tax_id,customer_category_id,region_id,
        owner_department_id,owner_employee_id,erp_profile_json FROM customers WHERE id=?1 AND erp_synced_at IS NOT NULL`).bind(customerId)
      .first<{ customer_no: string|null; short_name: string; full_name: string|null; tax_id: string|null; customer_category_id: number|null;
        region_id: number|null; owner_department_id: number|null; owner_employee_id: number|null; erp_profile_json: string|null }>();
    if (!row) return null;
    const locked: ErpLockedProfile = { customerNo: row.customer_no, shortName: row.short_name, fullName: row.full_name, taxId: row.tax_id };
    // 分類、地區、負責部門（部門別，使用者 2026-12-30）、負責業務一律由 ERP 管，ERP 空白時網站也不能自己填（使用者 2026-12-27：「ERP有同步就不能自己填」）。
    locked.customerCategoryId = row.customer_category_id;
    locked.regionId = row.region_id;
    locked.ownerDepartmentId = row.owner_department_id;
    locked.ownerEmployeeId = row.owner_employee_id;
    return locked;
  }

  async getRecordVersion(customerId: number): Promise<CustomerRecordVersion | null> {
    const row = await this.db
      .prepare(`
        SELECT id, customer_no, revision
          FROM customers
         WHERE id = ?1
         LIMIT 1
      `)
      .bind(customerId)
      .first<{ id: number; customer_no: string | null; revision: number }>();

    if (!row) return null;
    return { id: row.id, customerNo: row.customer_no, revision: row.revision };
  }

  async validateReferences(ids: CustomerReferenceIds): Promise<CustomerReferenceErrors> {
    const row = await this.db
      .prepare(`
        SELECT
          CASE WHEN ?1 IS NULL OR EXISTS(
            SELECT 1 FROM customer_categories WHERE id = ?1 AND is_active = 1
          ) THEN 1 ELSE 0 END AS category_ok,
          CASE WHEN ?2 IS NULL OR EXISTS(
            SELECT 1 FROM customer_statuses WHERE id = ?2 AND is_active = 1
          ) THEN 1 ELSE 0 END AS status_ok,
          CASE WHEN ?3 IS NULL OR EXISTS(
            SELECT 1 FROM regions WHERE id = ?3 AND is_active = 1
          ) THEN 1 ELSE 0 END AS region_ok,
          CASE WHEN ?4 IS NULL OR EXISTS(
            SELECT 1 FROM departments WHERE id = ?4 AND is_active = 1
          ) THEN 1 ELSE 0 END AS department_ok,
          CASE WHEN ?5 IS NULL OR EXISTS(
            SELECT 1 FROM app_members WHERE id = ?5 AND is_active = 1
          ) THEN 1 ELSE 0 END AS employee_ok
      `)
      .bind(
        ids.customerCategoryId,
        ids.customerStatusId,
        ids.regionId,
        ids.ownerDepartmentId,
        ids.ownerEmployeeId,
      )
      .first<ReferenceStateRow>();

    if (!row) throw new Error("CUSTOMER_REFERENCE_VALIDATION_FAILED");

    const errors: CustomerReferenceErrors = {};
    if (row.category_ok !== 1) errors.customerCategoryId = "客戶分類不存在或已停用";
    if (row.status_ok !== 1) errors.customerStatusId = "客戶狀態不存在或已停用";
    if (row.region_ok !== 1) errors.regionId = "地區不存在或已停用";
    if (row.department_ok !== 1) errors.ownerDepartmentId = "負責部門不存在或已停用";
    if (row.employee_ok !== 1) errors.ownerEmployeeId = "負責人員不存在或已停用";
    return errors;
  }

  async findForeignChildIds(
    customerId: number,
    ids: CustomerOwnedChildIds,
  ): Promise<CustomerForeignChildIds> {
    return {
      phoneIds: await this.findIdsNotOwnedBy("customer_phones", customerId, ids.phoneIds),
      contactIds: await this.findIdsNotOwnedBy("customer_contacts", customerId, ids.contactIds),
      addressIds: await this.findIdsNotOwnedBy("customer_addresses", customerId, ids.addressIds),
      noteIds: await this.findIdsNotOwnedBy("customer_notes", customerId, ids.noteIds),
    };
  }

  private async findIdsNotOwnedBy(
    table: CustomerChildTable,
    customerId: number,
    rawIds: readonly number[],
  ): Promise<readonly number[]> {
    const ids = uniquePositiveIds(rawIds);
    if (ids.length === 0) return [];

    const placeholders = ids.map(() => "?").join(", ");
    const result = await this.db
      .prepare(`SELECT id FROM ${table} WHERE customer_id = ? AND id IN (${placeholders})`)
      .bind(customerId, ...ids)
      .all<{ id: number }>();
    const owned = new Set((result.results ?? []).map((row) => row.id));
    return ids.filter((id) => !owned.has(id));
  }
}

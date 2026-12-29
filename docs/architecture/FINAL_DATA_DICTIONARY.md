# CY Web Final Data Dictionary — Initial D1 Schema Draft

> Project: Chihyuan Enterprise Management System (CY Web)
>
> Status: **schema-aligned draft for initial D1 freeze review**.
>
> Source order: current explicit user decisions → confirmed Business Decisions → `CANONICAL_DATA_MODEL.md` → validated Legacy/GAS business semantics.
>
> This document defines the initial CY Web relational contract. It does **not** copy the Legacy Google Sheet layout, JSON-cell shapes, GAS refresh limitations, or old readable IDs.

## 1. Physical conventions

### 1.1 IDs

- Normal business/master entities use D1 / SQLite `INTEGER PRIMARY KEY`.
- Internal IDs are technical and immutable.
- ERP/business identifiers such as Customer number and Item number are separate fields and are never relational keys.
- Normal users do not need to see internal database IDs.

Forward migration `0007_retired_entity_ids.sql` adds `entity_id_high_watermarks`: `table_name TEXT PRIMARY KEY` (allowlisted table names), `last_id INTEGER NOT NULL` (positive safe integer). Deletion triggers retain each table's highest retired ID in the same transaction. Canonical create statements for Customer, Item, Defect, Sales Order, Outsourcing Order, Contractor, WorkLog, Visit and Frequent Item explicitly allocate above both current IDs and this watermark. Existing IDs and Audit payloads are unchanged. Migration seeds retained numeric Audit identities where available; it cannot infer previously deleted IDs with no retained evidence or disentangle existing ambiguous history.

This table is application data included in backup/recovery. It must remain even when all records of a table are deleted or Audit is pruned; resetting it independently can reintroduce identity reuse. Child rows and non-deletable Quote/BOM history retain their existing allocation model. No automatic identity rewrite or historical Audit repair is introduced.

### 1.2 Dates and timestamps

Forward migration `0008_program_catalog_state.sql` adds the operational singleton `program_catalog_state`: `id INTEGER PRIMARY KEY CHECK(id=1)`, `attempted_day TEXT NOT NULL` (scheduled Taiwan day, YYYY-MM-DD, boundary 03:00), `attempted_at TEXT NOT NULL`, `attempt_token TEXT NOT NULL`, nullable `completed_at TEXT`, `catalog_json TEXT`, `failure_json TEXT` (the latter two constrained to valid JSON when present). A conditional upsert claims only a newer day; completion updates require the same token. Successful public Release snapshots survive a failed day. The catalog reader overlays only trusted release fields on current source-owned names/descriptions/links. GET never writes this table. It contains no account or business data and is excluded from portable business backup data/schema fingerprints; the business portable schema stays `0007_retired_entity_ids` and its old snapshots remain compatible.

- Date-only business fields: `TEXT`, canonical `YYYY-MM-DD`.
- Timestamps: `TEXT`, UTC RFC3339 / ISO-8601; UI converts for display.

### 1.3 Boolean

SQLite `INTEGER` constrained to `0 / 1`.

### 1.4 Decimal storage

Persisted numeric business values avoid binary floating point:

```text
quantity / work days / unit price / cost / score  INTEGER scaled4 (x 10,000)
formal TWD stored totals                           INTEGER money2  (x 100)
```

API/application mappers expose normal decimal values. Exact SMART ERP line/tax/document rounding timing remains deferred to the later ERP integration project.

### 1.5 Mutable-row metadata

Mutable aggregate/master rows normally retain:

```text
created_at
created_by
updated_at
updated_by
revision
```

`revision` starts at 1 and is incremented on successful updates for optimistic concurrency.

Per BD-053, ordinary edits keep only the latest modifier/time. They do not create unlimited field-by-field history.

### 1.6 Delete / relation policy

- Referenced master/reference records use `RESTRICT` and are normally inactivated/retired rather than deleted.
- Pure child rows may use `CASCADE` when their owning aggregate is legally hard-deletable.
- Historical business facts are never cascade-deleted merely because a display/master value changes.
- Visit-linked Customer Contacts are retained once referenced; Visit also keeps its person snapshot.

## 2. Shared Identity / CY Web authorization

CY Web reuses the shared Identity authority. It does not recreate passwords, PINs, OTP, recovery, or a second Admin/Super Admin hierarchy.

### `app_members`

| Column | Type | Null | Rule |
| --- | --- | --- | --- |
| `id` | INTEGER PK | no | local immutable key |
| `identity_employee_id` | TEXT | no | UNIQUE shared Identity subject |
| `employee_no` | TEXT | yes | optional company reference |
| `display_name` | TEXT | yes | 1–120 字元；CYID 姓名唯讀快取，權威仍為 CYID；不得以本地欄位更改身分 |
| `is_active` | INTEGER bool | no | default 1 |
| `created_at` | TEXT utc_ts | no | |
| `updated_at` | TEXT utc_ts | no | |

### `app_member_module_access`

Direct CY Web-local Employee × Module authority.

| Column | Type | Null | Rule |
| --- | --- | --- | --- |
| `member_id` | INTEGER FK app_members | no | target CY Web member |
| `module_code` | TEXT | no | fixed CY Web module code |
| `enabled` | INTEGER bool | no | direct grant state |
| `updated_at` | TEXT utc_ts | no | |
| `updated_by` | INTEGER FK app_members | yes | actor |

Primary key `(member_id, module_code)`.

Current fixed business module codes are `CUSTOMERS / ITEMS / DEFECTS / ORDERS / OUTSOURCING / WORKLOGS`. Super Admin does not require stored rows; all modules are implicit/locked TRUE.

### `module_access_groups` / `module_access_group_modules` / `module_access_group_applications` / `app_member_module_groups`

權限群組 (BD-057, migration 0015). Administration state; module grants are materialized into `app_member_module_access`, system access is synced to CYID.

| Table | Column | Type | Null | Rule |
| --- | --- | --- | --- | --- |
| `module_access_groups` | `id` | INTEGER PK | no | |
| | `name` | TEXT UNIQUE | no | 1–60 characters |
| | `revision` | INTEGER | no | optimistic concurrency, starts at 1 |
| | `created_at` / `updated_at` | TEXT utc_ts | no | |
| | `created_by` / `updated_by` | INTEGER FK app_members | yes | actor |
| `module_access_group_modules` | `group_id` | INTEGER FK | no | cascade on group delete |
| | `module_code` | TEXT | no | CY Web module code validated by the service (no CHECK list, so new modules need no rebuild) |
| `module_access_group_applications` | `group_id` | INTEGER FK | no | cascade on group delete |
| | `application_id` | TEXT | no | CYID application id (2–64); the core CY Web application is refused by the service |
| `app_member_module_groups` | `member_id` | INTEGER PK FK app_members | no | one group per person |
| | `group_id` | INTEGER FK | no | RESTRICT; deleting a group removes memberships first |
| | `assigned_at` | TEXT utc_ts | no | |
| | `assigned_by` | INTEGER FK app_members | yes | actor |

### Legacy application tags

`app_tags`, `app_tag_modules`, and `app_member_tags` remain in the initial schema for historical/development compatibility and possible future grouping metadata. They are **not** forward runtime Module Access authority.

Migration `0005_direct_module_access.sql` copies recognizable pre-existing development tag grants once into direct grants so the authority transition does not silently remove existing development access.

Shared Identity owns Workspace Role and App entry; CY Web direct Module Access is an independent application-local dimension.

## 3. Common lookup/configuration

The following lookup tables use stable IDs/codes and editable display names:

- `departments`
- `customer_categories`
- `customer_statuses`
- `regions`
- `item_categories`

Common mutable lookup columns are generally:

`id`, `code UNIQUE`, `name`, `sort_order`, `is_active`, `updated_at`, `updated_by`.

`regions` is controlled Taiwan county/city reference data and may additionally carry `group_code`.

`item_categories.parent_id` supports an explicit hierarchy.

Referenced lookup rows are normally disabled rather than hard-deleted. Fixed workflow states are not stored as administrator-created lookup rows.

## 4. Item domain

### `items`

| Column | Type | Null | Rule |
| --- | --- | --- | --- |
| `id` | INTEGER PK | no | immutable Item identity |
| `item_no` | TEXT | no | UNIQUE current SMART ERP item number |
| `name` | TEXT | no | |
| `spec` | TEXT | yes | |
| `base_unit` | TEXT | no | |
| `item_category_id` | INTEGER FK item_categories | yes | RESTRICT |
| `cost` | INTEGER scaled4 | yes | `>= 0` |
| `cost_tax_mode` | TEXT code | yes | `inclusive / exclusive / no_tax`；NULL 僅容納既有待補資料，新增／修改必填，舊 none 經 0069 轉 NULL |
| `store_price` | INTEGER scaled4 | yes | `>= 0` |
| `clinic_price` | INTEGER scaled4 | yes | `>= 0` |
| `notes` | TEXT | yes | |
| `is_active` | INTEGER bool | no | default 1 |
| `created_at`, `created_by` | metadata |  | |
| `updated_at`, `updated_by` | metadata |  | last modification |
| `revision` | INTEGER | no | default 1 |

The initial field set follows validated GAS/Legacy business semantics. Exact future ERP-owned/read-only/synchronized classification is deferred by BD-052.

**V0.33.0（0092）起新增 ERP 同步欄位**（高雄 ERP 寫入，網站唯讀）：`erp_barcode`、`erp_category_code`、`erp_category_name`、`erp_supplier_code`、`erp_supplier_name`、`erp_standard_price`、`erp_item_attribute`（皆 TEXT 可空）、`erp_profile_json`（TEXT，`json_valid`，完整 ERP 品號資料）、`erp_synced_at`、`erp_missing_since`（TEXT 可空）、`planned_item_no`（TEXT 可空，非 NULL 時 UNIQUE）。`cost` 取 ERP 標準進價、`store_price` 取 ERP 售價定價一（V0.33.4）。附屬表見文末 0092 段落。

### `item_number_history`

`id`, `item_id`, `item_no`, `valid_from`, `valid_to`, `change_source`, `is_searchable`, `created_at`.

Old SMART ERP Item numbers remain searchable until explicitly retired per BD-011.

Indexes: `item_no`; `(item_id, valid_from DESC)`.

### `item_unit_conversions`

`id`, `item_id`, `from_unit`, `quantity scaled4 > 0`, `to_unit`, `sort_order`.

Unique `(item_id, from_unit, to_unit)`. Cycles/unresolved conversion paths are rejected by service-layer validation.

## 5. Customer domain

### `customers`

| Column | Type | Null | Rule |
| --- | --- | --- | --- |
| `id` | INTEGER PK | no | immutable Customer identity |
| `customer_no` | TEXT | yes | SMART ERP number; UNIQUE when present |
| `short_name` | TEXT | no | Legacy `custshortName` |
| `full_name` | TEXT | yes | Legacy `custfullName` |
| `tax_id` | TEXT | yes | indexed; duplicates allowed with warning |
| `customer_category_id` | INTEGER FK | yes | RESTRICT |
| `region_id` | INTEGER FK regions | yes | RESTRICT |
| `owner_department_id` | INTEGER FK departments | yes | RESTRICT |
| `owner_employee_id` | INTEGER FK app_members | yes | RESTRICT |
| `customer_status_id` | INTEGER FK | yes | RESTRICT |
| `created_at`, `created_by` | metadata |  | |
| `updated_at`, `updated_by` | metadata |  | last modification only |
| `revision` | INTEGER | no | default 1 |

A Customer/prospect exists immediately with an internal `id`; `customer_no` may remain NULL until SMART ERP qualification. Changing/correcting `customer_no` does not change Customer identity.

Indexes include Customer number partial unique, `tax_id`, `short_name`, owner, status and region query paths.

### `customer_phones`

`id`, `customer_id`, `kind` (`PHONE`/`FAX`, 0046), `phone_number`, `extension`, `note`, `sort_order`, `created_at`, `updated_at`.

### `customer_contacts`

`id`, `customer_id`, `name`, `department_name`, `title`, `phone`, `mobile`, `note`, `sort_order`, `is_active`, `created_at`, `updated_at`.

If a Contact has been referenced by a Visit, hard deletion is blocked; use inactive/retirement semantics instead.

### `customer_addresses`

`id`, `customer_id`, `postal_code`, `address`, `note`, `sort_order`, `created_at`, `updated_at`.

Address edits do not silently rewrite `customers.region_id`.

### `customer_notes`

`id`, `customer_id`, `content`, `sort_order`, creation/update actor/timestamps.

This replaces the old fixed JSON `importantNotes[]` cell shape.

### `customer_visits`

| Column | Type | Null | Rule |
| --- | --- | --- | --- |
| `id` | INTEGER PK | no | |
| `customer_id` | INTEGER FK customers | no | Visit cannot be name-only |
| `visit_date` | TEXT date | no | |
| `contact_id` | INTEGER FK customer_contacts | yes | RESTRICT if referenced |
| `person_snapshot` | TEXT | yes | visit-time person text |
| `employee_id` | INTEGER FK app_members | no | visiting/responsible employee |
| `content` | TEXT | yes | visit detail |
| creation/update metadata + `revision` |  |  | |

Visit always belongs to a real Customer, even if that Customer has no ERP number yet.

### `customer_frequent_items`

`id`, `customer_id`, `item_id` nullable, `custom_item_name` nullable, `custom_category_name` nullable, `sort_order`, timestamps.

Exactly one item source is used:

- formal Item: `item_id` present and custom fields empty; or
- unfiled entry: `item_id NULL`, `custom_item_name` required.

Text matching never silently links a free-text entry to an Item.

## 6. Customer-item quotation history

CY Web Quote is a Customer + Item price-history record, not the formal SMART ERP quotation document.

### `customer_item_quotes`

`id`, `customer_id`, `item_id`, `quote_date`, `employee_id`, `item_no_snapshot`, `item_name_snapshot`, `spec_snapshot`, creation/update actor/timestamps, `revision`.

One row represents one Customer + one Item quotation event. A genuine new commercial quotation creates a new history row. Correction of an existing event is an explicit audited correction.

### `quote_price_breaks`

`id`, `quote_id`, `quantity scaled4 > 0`, `unit`, `unit_price scaled4 >= 0`, `note`, `sort_order`.

Indexes support Customer/date and Item/date history queries.

## 7. Sales Work Order domain

CY Web owns the field/pre-ERP work order and fulfillment workflow. SMART ERP owns the authoritative formal sales order.

### `sales_work_orders`

| Column | Type | Null | Rule |
| --- | --- | --- | --- |
| `id` | INTEGER PK | no | internal identity |
| `work_order_ref` | TEXT | no | UNIQUE user-facing/system reference |
| `customer_id` | INTEGER FK customers | yes | nullable only for name-only field entry |
| `customer_no_snapshot` | TEXT | yes | NULL before formal customer number/reconciliation |
| `customer_name_snapshot` | TEXT | no | always required |
| `order_date` | TEXT date | no | |
| `operator_employee_id` | INTEGER FK app_members | no | |
| `note` | TEXT | yes | |
| `status_code` | TEXT | no | fixed lifecycle code |
| `erp_no` | TEXT | yes | SMART ERP sales-order number |
| `hide_price_on_sales_document` | INTEGER bool | no | default 0 |
| `invoice_type_code` | TEXT code | yes | `two_copy / three_copy` |
| `receipt_option_code` | TEXT code | yes | `with_receipt / without_receipt` |
| `voided_at`, `voided_by` | metadata | yes | |
| creation/update actor/timestamps + `revision` |  |  | |

Customer modes:

1. **Lookup mode** — `customer_id` present; name comes from the selected Customer. `customer_no_snapshot` may still be NULL if the Customer is not yet in ERP.
2. **Name-only field mode** — `customer_id NULL`, `customer_no_snapshot NULL`, `customer_name_snapshot` required. Internal staff later reconcile the exact Customer.

No fuzzy/automatic Customer guessing is allowed. ERP fill/correction uses the controlled BD-034 action with audited before/after values.

Workflow codes:

```text
created
issued
waiting_stock
picked
shipped
voided
```

### `sales_work_order_items`

`id`, `sales_work_order_id`, `item_id`, `item_no_snapshot`, `item_name_snapshot`, `spec_snapshot`, `quantity scaled4 > 0`, `unit_snapshot`, `unit_price scaled4 >= 0`, `note`, `sort_order`.

Initial Order lines require a formal Item lookup; no free-text/unfiled Order line is part of the initial schema.

## 8. Defect domain

### `defect_reports`

`id`, `reported_date`, `customer_id`, `customer_no_snapshot`, `customer_name_snapshot`, `item_id`, `item_no_snapshot`, `item_name_snapshot`, `spec_snapshot`, `owner_employee_id`, `defect_description`, `handling`, `status_code`, creation/update actor/timestamps, `revision`.

Workflow:

```text
created -> processing -> resolved
```

Explicit `resolved -> processing` reopen is allowed. Edit/delete boundaries follow BD-033.

## 9. Contractor / pricing domain

### `contractors`

`id`, `entity_type (person / organization)`, `display_name`, `legal_name`, `tax_id`, `phone`, `phone2`（0099，連絡電話2）, `address`, `note`, `is_active`, creation/update actor/timestamps, `revision`.

### `contractor_contacts`

`id`, `contractor_id`, `name`, `title`, `phone`, `mobile`, `note`, `sort_order`, `is_active`.

### `contractor_pricing`

`id`, `contractor_id`, `item_id`, `pricing_unit`, `unit_price scaled4 >= 0`, `note`, `updated_at`, `updated_by`, `revision`.

Unique `(contractor_id, item_id)` — one current price per Contractor + Item.

### `contractor_price_history`（0099）

`id`, `contractor_id` FK RESTRICT, `item_id` FK RESTRICT, `effective_date`（`YYYY-MM-DD`）, `unit_price`（INTEGER，`>= 0`，與 `contractor_pricing.unit_price` 同為每計價單位單價）, `pricing_unit`（非空）, `note`, `created_at`, `created_by` FK `app_members`。`UNIQUE(contractor_id,item_id,effective_date)`，索引 `idx_contractor_price_history_lookup(contractor_id,item_id,effective_date)`。migration 為每筆既有 `contractor_pricing` 補一列（生效日＝`date(updated_at)`）。某日適用價格＝生效日 ≤ 該日的最新一列；該日之前沒有任何生效價格時，第一列往前適用；完全沒有歷史列才退回 `contractor_pricing`。

## 10. BOM / recipe domain

### `bom_recipes`

`id`, `recipe_ref UNIQUE`, `finished_item_id`, `output_quantity scaled4 > 0`, `output_unit`, `is_active`, creation/update actor/timestamps, `revision`.

V0.33.18（0099）起一個成品只有一份 BOM：唯一索引 `ux_bom_recipes_finished_item(finished_item_id)`；`recipe_ref` 保留為相容欄位，伺服器一律設為成品品號，畫面不顯示。（原「同成品可有多個配方」已取消。）

### `bom_components`

`id`, `bom_recipe_id`, `component_item_id`, `quantity scaled4 > 0`, `unit`, `sort_order`.

Unique `(bom_recipe_id, component_item_id, unit)` in the initial schema.

## 11. Outsourcing domain

### `outsourcing_orders`

| Column | Type | Null | Rule |
| --- | --- | --- | --- |
| `id` | INTEGER PK | no | |
| `outsourcing_ref` | TEXT | no | UNIQUE user-facing/system reference |
| `status_code` | TEXT | no | fixed workflow code |
| `operator_employee_id` | INTEGER FK | no | |
| `contractor_id` | INTEGER FK contractors | no | |
| `contractor_name_snapshot` | TEXT | no | historical display |
| `order_date` | TEXT date | no | |
| `outbound_date` | TEXT date | yes | set when outbound confirmed |
| `paid_at`, `paid_by` | metadata | yes | |
| `voided_at`, `voided_by` | metadata | yes | |
| creation/update actor/timestamps + `revision` |  |  | |

Workflow:

```text
pending_outbound -> outbound -> received -> priced -> paid
```

`voided` is terminal for a cancelled confirmed outbound. Merely creating an outsourcing order does not change contractor-held stock.

### `outsourcing_order_parts`

`id`, `outsourcing_order_id`, optional `bom_recipe_id`, optional `finished_item_id`, finished-item number/name/spec snapshots where applicable, `component_item_id`, component number/name/spec snapshots, `quantity scaled4 > 0`, `unit_snapshot`, `note`, `sort_order`.

### `outsourcing_receipts`

`id`, `outsourcing_order_id UNIQUE`, `received_date`, `operator_employee_id`, `created_at`.

Initial workflow supports one completed receipt per order; partial receipts are not in initial scope.

### `outsourcing_receipt_items`

`id`, `receipt_id`, `item_id`, optional `bom_recipe_id`, item number/name/spec snapshots, `quantity scaled4 > 0`, `unit_snapshot`, `note`, `sort_order`.

Selected `bom_recipe_id` records which BOM was actually used for consumption logic.

### `outsourcing_pricings`

`id`, `outsourcing_order_id UNIQUE`, `priced_date`, `operator_employee_id`, `total_amount money2 >= 0`, `created_at`, `revision`.

### `outsourcing_pricing_items`

`id`, `pricing_id`, `item_id`, item number/name/unit snapshots, `quantity scaled4`, `unit_price scaled4`, `subtotal money2`, `note`, `sort_order`.

Exact quantity × price rounding is deferred to the financial helper/ERP verification; storage scales are already fixed.

## 12. Contractor stock ledger

### `contractor_stock_movements`

| Column | Type | Null | Rule |
| --- | --- | --- | --- |
| `id` | INTEGER PK | no | |
| `contractor_id` | INTEGER FK | no | |
| `item_id` | INTEGER FK | no | component/material Item |
| `related_finished_item_id` | INTEGER FK items | yes | optional Legacy adjustment context |
| `movement_type` | TEXT code | no | fixed movement code |
| `quantity_delta` | INTEGER scaled4 | no | signed, non-zero |
| `occurred_at` | TEXT utc_ts | no | |
| `operator_employee_id` | INTEGER FK | no | |
| `outsourcing_order_id` | INTEGER FK | yes | |
| `outsourcing_receipt_id` | INTEGER FK | yes | |
| `reversal_of_movement_id` | INTEGER self-FK | yes | |
| `reason` | TEXT | yes | |
| `created_at` | TEXT utc_ts | no | |

Movement codes:

```text
outbound_supply
receipt_consumption
manual_adjustment
reversal
```

Current contractor-held stock is derived from movement totals. Legacy `materialStock` is not a second authoritative balance.

## 13. WorkLog / scoring domain

Legacy Desktop remains the behavior reference, but WorkLog JSON is normalized relationally.

### `work_log_categories`

`id`, `code UNIQUE`, `name`, `input_mode (boolean / quantity)`, `unit_label`, `sort_order`, `is_active`, `updated_at`, `updated_by`.

`input_mode` reflects the current Legacy distinction between checkbox-like categories and quantity-count categories.

### `work_log_platforms`

`id`, `code UNIQUE`, `name`, `sort_order`, `is_active`, `updated_at`, `updated_by`.

### `work_log_scoring_rows`

`id`, optional `work_log_category_id`, optional `custom_name`, `score_value scaled4`, `description`, `note`, `sort_order`, `is_active`, `updated_at`, `updated_by`.

Each configured WorkLog category may have one scoring-reference row. Custom scoring/reference rows that are not tied to a category use `custom_name`.

Production names/points/descriptions remain runtime D1 configuration per BD-042.

### `work_log_scoring_config`

Singleton/current configuration:

`id=1`, `target_average_daily_score scaled4`, `minimum_average_daily_score scaled4`, `updated_at`, `updated_by`, `revision`.

### `work_logs`

| Column | Type | Null | Rule |
| --- | --- | --- | --- |
| `id` | INTEGER PK | no | |
| `work_log_ref` | TEXT | no | UNIQUE system/display reference |
| `log_date` | TEXT date | no | Legacy filling/record date |
| `date_from` | TEXT date | no | work interval start |
| `date_to` | TEXT date | no | `>= date_from` |
| `work_days` | INTEGER scaled4 | no | `> 0`, fractions allowed |
| `type_code` | TEXT | no | current WorkLog type semantic |
| `employee_id` | INTEGER FK app_members | no | owner |
| `status_code` | TEXT | no | fixed workflow |
| `reviewed_by` | INTEGER FK | yes | current effective review only |
| `reviewed_at` | TEXT utc_ts | yes | current effective review only |
| `review_remark` | TEXT | yes | current effective overall review only |
| `final_score` | INTEGER scaled4 | yes | current finalized score |
| `average_daily_score` | INTEGER scaled4 | yes | current finalized score / work days |
| creation/update actor/timestamps + `revision` |  |  | |

Workflow:

```text
created -> pending_review -> reviewed
```

Owner submit/withdraw and Admin review follow the confirmed workflow.

Cancel-review performs:

```text
reviewed -> pending_review
```

and clears the current effective review header values. No historical review-version table is kept. The cancel action itself remains in Audit per BD-051.

### `work_log_entries`

`id`, `work_log_id`, `entry_type_code`, `content`, optional `platform_id`, `review_remark`, `review_score scaled4`, `sort_order`.

`review_remark` and `review_score` are **current review values**, not historical snapshots. Cancel-review clears them.

### `work_log_entry_categories`

`id`, `work_log_entry_id`, `work_log_category_id`, `quantity scaled4 > 0`, `sort_order`.

Unique `(work_log_entry_id, work_log_category_id)`.

## 14. Shared CY Web Audit Core

All CY Web modules use the same Audit Core. This scope does not currently extend to CYAccountingWeb, CYInvoice or other separately developed Apps.

### `audit_events`

| Column | Type | Null | Rule |
| --- | --- | --- | --- |
| `id` | INTEGER PK | no | |
| `entity_type` | TEXT | no | stable entity/module code |
| `entity_key` | TEXT | no | canonical target key |
| `action` | TEXT | no | stable action code |
| `actor_employee_id` | INTEGER FK app_members | yes | automated/system action may be NULL |
| `occurred_at` | TEXT utc_ts | no | |
| `status_from` | TEXT | yes | meaningful transition only |
| `status_to` | TEXT | yes | meaningful transition only |
| `request_id` | TEXT | yes | optional correlation |
| `before_json` | TEXT JSON | yes | minimal relevant values only |
| `after_json` | TEXT JSON | yes | minimal relevant values only |
| `metadata_json` | TEXT JSON | yes | compact non-relational detail |

`entity_key` is TEXT deliberately: normal integer row IDs are encoded as their decimal string, while operational entities such as a textual backup ID can use the same Audit Core without a second audit table.

Storage rules:

- ordinary CRUD does not emit a new Audit row for every save;
- Customer/general edit screens retain only latest `updated_at / updated_by`;
- meaningful workflow, financial/reference, authorization, review, restore and other important operations create Audit events;
- only necessary before/after fields are stored;
- no full-row snapshots unless a later explicit requirement justifies them;
- no images, PDFs, files, large blobs or secrets;
- normal Timeline and Admin/SA detailed Audit Log use this same event source;
- retention/pruning is supported later, but no arbitrary fixed duration is frozen before real production volume is known.

Indexes:

- `(entity_type, entity_key, occurred_at DESC)`;
- `(occurred_at DESC)`;
- `(actor_employee_id, occurred_at DESC)`.

No action/time index is added initially unless real query usage justifies the write/storage cost.

## 15. Backup operational catalog

Backup content/provider rules are defined by `BACKUP_ARCHITECTURE.md`.

### `backup_sets`

`backup_id TEXT PRIMARY KEY`, `created_at`, `schema_version`, `data_sha256`, `data_byte_length`, `total_record_count`, `status_code`.

### `backup_copies`

`id`, `backup_id`, `provider_code`, `status_code`, `object_prefix`, `verified_at`, `last_error_code`, `updated_at`.

Unique `(backup_id, provider_code)`.

Provider credentials/secrets are never stored here. Backup catalog rows are operational metadata and are excluded from the exported business payload where required to avoid recursive backup growth.

## 16. Initial fixed workflow codes

### Sales Work Order

```text
created
issued
waiting_stock
picked
shipped
voided
```

### Defect

```text
created
processing
resolved
```

### Outsourcing

```text
pending_outbound
outbound
received
priced
paid
voided
```

### WorkLog

```text
created
pending_review
reviewed
```

These are application contracts, not freely administrator-created Settings values.

## 17. Constraint / index baseline

Initial schema includes:

- D1 foreign-key enforcement;
- partial unique Customer number when present;
- unique current Item number;
- unique current Contractor + Item pricing;
- unique human/display reference fields where declared;
- one completed receipt and one pricing record per Outsourcing order in the initial workflow;
- positive quantity/work-day checks;
- boolean checks;
- WorkLog date-range ordering;
- WorkLog reviewed/non-reviewed current-review-field consistency;
- indexes tied to actual Customer/Item lookup, workflow lists, history/timeline and stock-balance paths;
- no speculative index set merely because a column exists.

Cross-row/business rules that SQLite cannot express cleanly remain server-side validation responsibilities.

## 18. Deliberately deferred, non-blocking items

The following do not block the clean initial D1 schema:

1. Exact SMART ERP field ownership/read-only/sync mapping — future ERP integration project.
2. Exact SMART ERP monetary line/tax/document rounding timing — future financial integration verification.
3. Exact display format of generated references such as `work_order_ref`, `outsourcing_ref`, `recipe_ref`, `work_log_ref`.
4. Chihyuan production WorkLog categories/platforms/scoring values — runtime D1 configuration, not Public-source constants.
5. Final Audit retention duration — decide after real event volume/storage cost is measurable.
6. Detailed modern UI/UX, data-refresh behavior and removal/replacement of Legacy GAS refresh-warning flows — discuss/finalize during the dedicated UI/UX implementation phase.

## 19. Legacy fields intentionally not copied as canonical columns

Examples:

- `Users.pin` — shared Identity replaces local PIN auth;
- Customer phones/contacts/addresses/notes JSON — normalized child tables;
- Order `items / flags / history` JSON — normalized columns/children/Audit;
- WorkLog `content / history` JSON — normalized entries/categories/review fields/Audit;
- BOM `parts` JSON — normalized recipe/components;
- Contractor `pricing / materialStock / logs` JSON — normalized pricing/stock ledger/Audit;
- `Outsourcing.isPriced` — workflow/pricing/payment facts are authoritative;
- `StockAdjustLogs.newQty` — balance derives from movement ledger;
- rendered free-text `logText/history[]` — presentation is generated from structured data/Audit;
- Legacy `priceLog` — ordinary Item edits retain latest modifier/time rather than unlimited change strings;
- Legacy technical readable IDs — internal PKs are technical; human references use explicit `*_ref` fields where useful.

## 20. Validation / next gate

Current SQL draft: `migrations/0001_initial.sql`.

Local zero-dependency schema validator: `scripts/validate_schema.py`.

The current reviewed draft has been executed successfully against in-memory SQLite with foreign keys enabled and core contract smoke checks. Before production:

```text
Final Data Dictionary + SQL one-to-one review
        ↓
local/dev D1 migration apply
        ↓
D1 constraint / query smoke validation
        ↓
API validation + error contract
        ↓
Worker / app foundation
```

Any schema change after production launch uses a forward migration. Production D1 is never hand-edited as an undocumented source of truth.

## 21. Store monthly todos (forward migration 0034)

The exact physical columns, CHECKs and indexes are defined in `migrations/0034_store_monthly.sql`; temporal rules and API are in [STORE_MONTHLY_TODOS.md](STORE_MONTHLY_TODOS.md).

| Table | Key and durable content |
| --- | --- |
| `store_monthly_settings` | Singleton `id=1`, optimistic version, first/generated month, ordered stores/items JSON, actor/time. Stores, items and store applicability retain inclusive `from` / exclusive `until` month periods. |
| `store_monthly_rows` | Stable text PK `month:storeId`, unique month/store, store name/order snapshots, creation time. |
| `store_monthly_cells` | Composite row/item PK, independent version, completed boolean, nullable completion date, actor/time; incomplete requires null date. Missing cell means not applicable. |
| `store_monthly_events` | Monotonic event ID, optional row/item for configuration events, actor/time/kind, before/after JSON, request key/hash. Unique actor/request key provides idempotency. |

All four are durable portable-backup tables; no identity authority or browser-local store is introduced. Migration 0034 also widens the existing `app_member_module_access` module CHECK while preserving all existing grants.

## 22. Store contact / progress revision (forward migration 0035)

- Orders and blacklist gain `honorific`: non-null empty / MR / MS, independent of the raw customer name.
- Orders gain `call_result`: non-null empty / ORDERED / OUT_OF_STOCK / DISCONTINUED, applying to the whole order.
- Orders drop physical `arrived_date`; existing ARRIVED becomes ORDERED. The historical table CHECK still accepts ARRIVED, but the current API cannot write it.
- `notified_at` is the actual confirmation clock; optional `notified_date` is the work date. Immutable historical event snapshots retain their old fields.
- Exact backup upgrades and current behavior: [STORE_CUSTOMER_ORDERS.md](STORE_CUSTOMER_ORDERS.md).

## 23. Store order display numbering (forward migration 0036)

`store_customer_orders.list_sequence` persists oldest-first display positions. Migration initializes by order_date / chronological created_at / id. Insert and order-date move shift only the affected interval atomically with the business mutation. Presentation shifts do not change other orders' content versions. Indexes cover descending list_sequence and the order-date / creation-time sort. Exact older portable backups derive the same positions into empty current targets; current backups preserve them.

## 24. Store unorderable result (forward migration 0037)

`call_result` additionally accepts UNORDERABLE. Like OUT_OF_STOCK and DISCONTINUED it locks the called result, closes after notification and makes pickup inapplicable. Migration rebuilds the order parent and three FK children preserving all IDs, versions and immutable events, then restores indexes; no FK disabling or historical event deletion. A bounded preflight aborts before DDL if their total exceeds 5000 rows. Exact known pre-0037 backup schemas may upgrade into empty current targets; unknown schemas remain rejected. Notification customerNote is appended to the existing note atomically (10 codepoints per entry, existing total 300 limit), with raw event snapshots recording the change; no extra column.

## 25. Store notification, optional pricing and blacklist lifecycle (0038–0040)

V0.9.62 also sets closed_at on cancellation. Its raw order event stores the previous status and a rollback snapshot only for a blacklist created/reactivated by that cancellation. Within five minutes the order can reopen; the associated blacklist returns to inactive only if its version and subsequent-operation guards still match. Already-active blacklist content is untouched. Immutable first cancellation source snapshots remain unique per order; repeat cancellations append full dated item snapshots to the canonical operations timeline, without replacing the original source. No additional schema or bulk migration.

V0.9.64 / migration0041 adds NO_HOLD to the blacklist action CHECK, preserving all columns/IDs/immutable snapshots in the parent, source events and operations tables with FK enabled and a combined5000-row preflight. Manual removal requires an operations-only reason; it does not replace blacklist.reason. Monthly items_json entries may include optional note (300 characters); generated_through advances to next month on the sixteenth Taipei day. Inapplicable pre-generated cells remain stored for history/restoration and are filtered by authoritative periods; no new monthly column or destructive backfill.

- `store_blacklist.joined_date` is the Taipei calendar joining date; `action_detail` is required by the application for OTHER. `activation_at` records the latest creation/reactivation instant for same-date sorting; original `created_at` and ID remain unchanged. Inactive rows remain visible and do not enforce restrictions. Reactivation uses the new-entry workflow with contact matching, expected versions and a transaction snapshot guard.
- `store_customer_orders.customer_code` is optional. `closed_at` starts the five-minute final-date correction/rollback period; historical NULL stays locked. `notification_attempts` and `last_unreached_date` hold the current consecutive failed-contact attempts, cleared on successful notification; immutable events retain previous attempts.
- `store_customer_order_lines.price_pending=1` projects unitPrice NULL while the legacy numeric column stores 0; known zero has flag0. Until all lines are priced, displayed total/balance are blank, deposit is allowed, pickup is rejected. `metadata_mode` selects empty/BOOK/SPEC with publisher/author/specification text; presentation joins only populated fields.
- `store_blacklist_operations` contains immutable parent-scoped timeline entries: id, blacklist_id, optional source_order_id, actor, at, kind, before_json, after_json, reason, optional unique legacy_event_id. Index `(blacklist_id,id DESC)` supports twenty-entry cursor pages. Existing `store_blacklist_events` remains the immutable cancellation source; 0040 copies its IDs and original summary JSON bytes into operations, linked by legacy_event_id. New mutations append operations and audit in the same transaction; cancellations retain the source-event write as well.
- 0038 bounds blacklist rows at5000, 0039 bounds orders+lines+blacklist at5000, 0040 bounds blacklist+source events at5000 before DDL/copy. Contacts preserve every digit while moving a single number to mobile (contact1) and prioritizing mobile numbers. Old zero prices remain known0; old closed orders get no invented grace period. Portable backup includes all new fields/table; only exact known historical schemas upgrade into an empty current target, preserving FK/source snapshots and enforcing existing scope/integrity checks.

## 26. Store blacklist contact indexes and store repairs (0042–0044)

- 0042 adds partial indexes on `store_blacklist(phone)`, `(mobile)` and `(line_name)` for non-empty values. Blacklist matching reads only rows with an equal phone or LINE name, and the guard compares only those rows (V0.9.66).
- 0043 rebuilds `app_member_module_access` to add `STORE_REPAIRS` to the module CHECK, keeping every existing grant, and recreates index `(member_id,enabled,module_code)`.
- `store_repairs`: one repair slip, one product.
  - Identity: `id`, `list_sequence` (UNIQUE, taken inside the INSERT).
  - Intake: `received_date`, `customer_code`, `customer_name` (1–40), `honorific` (`''/MR/MS`), `mobile`, `phone`, `line_name` (at least one non-empty), `product_kind` (`LOW_FREQUENCY/STEAM/INFRARED/BLANKET/OTHER`), `product_text`, `serial_no`, `fault`, `purchase_date` (NULL = no date), `accessories`.
  - Workflow: `status` (`RECEIVED/INSPECTED/SENT/REPAIRED/NOTIFIED/RETURNED`), `inspect_result` (`''/GOOD/BAD`), `inspect_problem`, `cancelled` (0/1, a reason is required when 1), `cancelled_at`, `cancel_reason`.
  - Shipping: `send_carrier`, `send_tracking`, `sent_at`, `return_method`, `return_carrier`, `return_tracking`.
  - Milestone dates, NULL meaning "no date": `inspected_date`, `sent_date`, `repaired_date`, `notified_date`, `returned_date`.
  - Other timestamps: `notified_at`, `closed_at` (starts the five-minute rollback period).
  - Mutable-row metadata: `version`, `created_at/by`, `updated_at/by`.
  - Indexes `(status,received_date)` and `(list_sequence DESC)`.
- `store_repair_events`: immutable timeline with `repair_id`, `actor`, `at`, `kind`, `before_json`, `after_json`, `reason`, `request_key`; UNIQUE `(actor,request_key)` makes retries idempotent; index `(repair_id,id DESC)`.
- 0044 `store_repair_photos`: metadata only. Columns: `repair_id`, `object_key` (UNIQUE, R2 key under `store-repairs/<id>/`), `bytes` (≤ 1 MiB), `width`/`height` (≤ 2000), `created_at/by`; index `(repair_id,id)`. The JPEG bytes live in the existing `HR_FILES` R2 bucket and are not part of the portable backup.

## 27. Ordering draft item index (0045)

- 0045 adds `ordering_lines(item_code,order_id)` for the add-to-order lookup (`GET /draft-items`), which finds drafts and still-pending sent orders holding the same item code. No data change.

## 28. Portable backup schema level (V0.9.81)

Since V0.9.81 a portable backup records the source database's last migration and restores by table and column name. The "only exact known historical schemas" wording in §21–§25 now applies only to `formatVersion 1` packages, handled by the frozen `worker/backup/legacy-v1.ts`. Each new migration bumps `CURRENT_MIGRATION` in `worker/backup/portable-backup.ts` and no longer pins a schema fingerprint. See `BACKUP_ARCHITECTURE.md`.

## 29. Customer faxes and visit subject (0046, V0.9.95)

- `customer_phones.kind` is `PHONE` or `FAX` (default `PHONE`). A customer keeps up to three faxes as `FAX` rows; `customers.fax` is dropped and its value moved to a `FAX` row. A portable backup from before 0046 is upgraded the same way on restore (`UPGRADES` in `worker/backup/portable-backup.ts`).
- Phones store digits only; an extension stays in `extension`. Contact `phone` stores `digits` or `digits#extension`; the screen shows `(02)2345-6789 #12345` and `0912-345-678`.
- `customer_visits.subject` is a required short subject of at most 16 characters for new and edited visits (existing rows default to an empty string); `content` keeps the full text.
- Worker limits (user 2026-11-03): `customer_no` at most 10 letters or digits (case kept, as in ERP), `short_name` at most 10 characters, `tax_id` exactly 8 digits, important notes single-line, at most 5, postal code 3 or 6 digits.

## 0051 出機與定期維護

新增 `store_equipment_records`（含 machines_json、maintenance、version）、`store_maintenance_visits`（UNIQUE customer_code＋planned_month；completed、completion_date、note、version）、`store_equipment_plans`（equipment_id＋visit_id、active、retained、snapshot_json）、`store_equipment_events`（equipment_id／visit_id二擇一、actor＋request_key唯一、request_hash）與 `store_equipment_state`（id=1、version）。完整欄位／FK／CHECK以 `migrations/0051_store_equipment_maintenance.sql` 為唯一實體來源；業務語意見 [出機與維護](STORE_EQUIPMENT_MAINTENANCE.md)。全部納入 portable backup。


## 0052 維護矩陣索引

僅新增 `store_equipment_records(maintenance,customer_code)` 與已完成 `store_maintenance_visits(completion_date,customer_code)` 索引。沿用0051的表與欄位，不刪除或改寫既有無日期到訪；矩陣和新登記必填日期語意見[維護契約](STORE_EQUIPMENT_MAINTENANCE.md)。

## 0054 BOT 管理中心

`app_member_module_access.module_code` 增加 `BOT_CENTER`，既有授權原列搬回。新增 `bot_profiles`、`bot_drafts`、`bot_reports`、`bot_completions`（納入可攜備份）與 `bot_ingest_credentials`（只存憑證雜湊，不進備份）。審核只更新 `bot_drafts` 的狀態、理由、審核人與時間。完整欄位以 `migrations/0054_bot_center.sql` 為準，語意見 [BOT_CENTER.md](BOT_CENTER.md)。

## 0055 盤點紀錄

`stocktake_records` 保留 ERP 已清除底稿的單號、日期、原代次、來源狀態、歸檔同步 ID、確認者／時間及 ERP 完成時間；`stocktake_record_items` 每個品號一筆名稱摘要；`stocktake_record_participants` 保留參與者名稱快照及初盤／複盤時間；`stocktake_record_differences` 只保存差異／未完成列及填寫人，精確萬分位合計存 TEXT。四表納入 portable backup。完整欄位／FK 以 `migrations/0055_stocktake_records.sql` 為準；歸檔條件、清除邊界及 API 見 [盤點契約](STORE_STOCKTAKE.md#erp-已清除的盤點單與過去盤點紀錄v0121)。

## V0.20.0 平台費用及優惠規則（0071）

`item_platform_margin_rules`：platform_id INTEGER PRIMARY KEY FK→item_web_platforms(id)，revision INTEGER>0，rules_json TEXT且json_valid，updated_at TEXT，updated_by INTEGER FK→app_members(id)。`item_platform_margin_rule_versions`同欄位，主鍵(platform_id,revision)，作完整不可覆寫歷史。

rules_json為`shared/item-online-margin.ts`的PlatformMarginRules：基本／活動費目、shipping、滿件折扣及互斥券，數值以最多四位小數字串傳輸，revision與平台id冗餘供快照追溯。完整白名單與驗證在Worker；沒有商品成本／售價複本、AI憑證或提案表。兩表納入可攜備份，舊備份補空表。更新current、版本、Audit為同批原子操作。

## V0.20.1 平台品類鍵與商品選擇（0072）

`item_platform_fee_categories`：platform_id INTEGER FK→item_web_platforms(id)，category_id TEXT（1至80字元），聯合主鍵(platform_id,category_id)。這是目前rules_json.categoryFees的鍵投影，供商品外鍵約束；名稱、金額及方式仍只存版本化rules_json，不在投影重複。V0.33.35 起 rules_json.categoryFees[] 可帶選填 `activityValue`（活動時費率，字串，同 value 格式；沒有＝活動時也用 value），只存在 JSON，不進投影表、沒有 migration。V0.33.36 起 rules_json 可帶選填 `deliveryMethods[]`（出貨方式：name、feePercent、shippingFee、freeThreshold｜null，最多 5 筆；有它時 shipping.enabled 必須為 false），同樣只存在 JSON、沒有 migration；舊規則沒有＝空陣列。

`item_platform_fee_selections`：item_id INTEGER FK→items(id) ON DELETE CASCADE、platform_id INTEGER、category_id TEXT，主鍵(item_id,platform_id)，複合外鍵(platform_id,category_id)→item_platform_fee_categories ON DELETE RESTRICT。索引(platform_id,category_id,item_id)支援使用中品類查核。兩表納入備份；不變更items成本／價格，也不猜舊商品品類。蝦皮與Mo+對應0061已固定的platform id1／2，顯示名稱可改，識別仍維持原平台。

## V0.32.0 委外代工收回驗收／入庫單（0091）

V0.32.0：migration `0091_outsourcing_flow_v2.sql` 委外代工改版（收回驗收／入庫單）。新增 `outsourcing_inspections`（`outsourcing_order_id`、`inspected_date`、`note`、`cancelled_at`、`source_receipt_id`、建立者）、`outsourcing_inspection_items`（`order_product_id`、`item_id`、`unit`、`counted_qty`、`passed_qty`、`rework_qty`、`deducted_qty`、`rework_returned_qty`、`deduction_mode` per_unit／percent／lump、`deduction_value`、`reason`；CHECK 合格＋重做＋扣款＝點收）、`outsourcing_stock_ins`（`stock_in_ref` UNIQUE，`MI`+yyyymmdd+3 位流水號、`stock_in_date`、`erp_no`、`note`、`cancelled_at`）、`outsourcing_stock_in_items`（`inspection_item_id`、`passed_qty`、`deducted_qty`、`bom_recipe_id`、`unit`、`pricing_unit`、`unit_price` 快照、`deduction_amount` money2）。`contractor_stock_movements` 新增 `stock_in_id`（BOM 扣料改在入庫）；`outsourcing_statement_lines.receipt_item_id` 改為 `stock_in_item_id`（UNIQUE，表重建、列 id 與金額不變）；`outsourcing_statement_adjustments` 新增 `source_stock_in_item_id`（非 NULL＝自動扣款列，同一入庫明細至多一列）。舊 `outsourcing_receipts`／`outsourcing_receipt_items` 停止新增、保留作歷史；每筆有效舊交貨轉成「合格＝點收」的驗收＋一張入庫單，已取消者轉為已取消的驗收，轉換前後各工單已交數量、廠商料件結餘、對帳單總額完全一致。同步 portable backup 欄位、升級步驟與 `CURRENT_MIGRATION`。

## V0.33.0 商品 ERP 同步（0092）

- `items` 新增欄位見 §4。`item_erp_warehouses`：`item_id`（FK `items`，CASCADE）、`warehouse_code`、`warehouse_name`、`warehouse_kind`、`location`、`safety_stock`、`reorder_point`、`economic_quantity`（皆 TEXT）、`read_at`；`PRIMARY KEY(item_id,warehouse_code)`。
- `item_erp_detail_checks`：`item_id` PK（FK `items`，CASCADE）、`checked_at`、`attempted_at`、`header_checked_at`（TEXT，預設空字串）；索引 `idx_item_erp_detail_rotation(attempted_at,item_id)`、`idx_item_erp_detail_oldest(checked_at,item_id)`。
- `item_erp_sync_settings`：單列（`id=1`），`detail_limit`（1–1000）、`detail_time`（`HH:mm`）。
- `item_erp_sync_runs`：`id` TEXT PK、`kind`（`ITEM_SYNC／ITEM_DETAIL_SYNC／ITEM_NO`）、`trigger_type`（`scheduled／manual／single`）、`scheduled_day`、`started_at`、`completed_at`、`status`（`running／succeeded／failed`）、`read_count／added_count／updated_count／retired_count／restored_count／failed_count`、`error_message`、`work_json`（`json_valid`）；`UNIQUE(kind,scheduled_day)`，並以部分唯一索引 `idx_item_erp_sync_running(kind) WHERE status='running'` 限制同種類同時一筆執行中。
- `item_erp_sync_pages`：`(run_id,lower_code)` PK、`upper_code`、`codes_json`（`json_valid`）；全量同步各品號範圍的暫存證據，用來在結尾偵測缺漏。
- `erp_item_queries` 重建：`query_type` 加入 `ITEM_SYNC`，新增 `item_sync_run_id`（FK `item_erp_sync_runs`）；索引 `idx_item_erp_sync_jobs(item_sync_run_id,status)`、`idx_erp_query_priority(status,(item_sync_run_id IS NOT NULL),created_at,id)`。
- 以上新表納入 portable backup，`CURRENT_MIGRATION` 同步。

## V0.33.8–V0.33.16 人事（0093–0098）

- 0093：`hr_employees.profile_details`（TEXT 可空，`json_valid` 且為物件）、`hr_education.graduation`（`畢業／肄業`）、`hr_employee_files(employee_id,kind)`（PK；`kind IN ('portrait','personnel-form')`；`file_id` UNIQUE、`file_name`、`created_at`、`created_by`）。
- 0094：`hr_payroll_sync_state.kind` 允許 `labor／pension／health／tax／health_supplement`；表重建，原列保留。
- 0095：`hr_salary_records.net_guaranteed`（0／1）、`attendance_amount`（`>= 0`，預設 0）、`updated_at`、`updated_by`。
- 0096：`hr_salary_item_types.kind`（`allowance／bonus`，預設 `allowance`）。
- 0097：`hr_shift_types.is_flexible`（0／1）與新增班別「彈」；`hr_schedule_days.store_support`（0／1）。
- 0098：`hr_month_closes`：`(store_id,month)` PK（`store_id` FK `hr_stores`、`month` 長度 7）、`closed_at`、`closed_by`、`revision`。

## V0.31.4 / V0.33.18 / V0.33.20（0090、0099、0100）

- 0090：`erp_sales_items` 主鍵改為 `(item_code,unit)`，`erp_sales_daily` 主鍵改為 `(item_code,unit,sale_date)`，索引 `idx_erp_sales_daily_date(sale_date,item_code,unit)`；單位缺值存空字串，舊資料沿用各品號原單位。
- 0099：`contractors.phone2`、`contractor_price_history`、`ux_bom_recipes_finished_item`（見 §9、§10）。
- 0100：`erp_item_queries` 重建，`query_type` 加入 `OFFICIAL_DOWNLOAD`；部分唯一索引 `idx_erp_official_download_pending(json_extract(keyword,'$.url')) WHERE query_type='OFFICIAL_DOWNLOAD' AND status IN ('QUEUED','RUNNING')`。該類型工作無擁有者、`item_no='HR_HEALTH_PREMIUM'`，下載內容不存入佇列。

## V0.33.22 商品品名標籤（0101）

`item_name_tags`：`tag` TEXT 主鍵（1～20 字，品名開頭 `<` `>` 之間的文字）、`kind` TEXT NOT NULL（`ended`／`outOfStock`／`lastFew`／`changed`／`special`／`notTag`）、`status` TEXT NOT NULL（`confirmed`／`pending`）、`suggested_kind` TEXT（規則建議，無建議為 NULL，只允許前五種）、`first_seen_at` TEXT NOT NULL、`confirmed_at` TEXT、`confirmed_by` INTEGER FK→app_members(id) ON DELETE SET NULL、`updated_at` TEXT NOT NULL；索引 `idx_item_name_tags_status(status, first_seen_at)`。待確認列的 `kind` 先放建議分類（無建議為 `notTag`），不影響顯示——只有 `confirmed` 且非 `notTag` 才顯示成標籤。

`app_member_module_access.module_code` CHECK 新增 `ITEMS_NAME_TAG_NOTICE`（商品－品名標籤通知）。

## V0.34.35 商品大類（0120）

`item_category_groups`：`prefix` TEXT 主鍵（ERP 商品分類代號第一碼）、`name` TEXT NOT NULL（1～10 字）、`updated_at` TEXT NOT NULL、`updated_by` INTEGER FK `app_members(id)` ON DELETE SET NULL。

## V0.33.24 班表確認（0102）

`hr_roster_confirmations`：`(store_id,month)` 複合主鍵（`store_id` FK `hr_stores`、`month` 長度 7）、`confirmed_at`、`confirmed_by`（`app_members.id`）。有一列即該門市該月班表已確認；沒有取消確認，也不刪除。

`hr_roster_confirm_cells`：`(store_id,month,employee_id,work_date)` 複合主鍵；`kind`（`shift`／`hours`／`off`／`leave`）、`off_mark`、`shift_type_id`、`leave_type_id`、`hours`、`start_time`、`end_time`、`marker`、`rest_label`、`note`、`store_support`，欄位語意同 `hr_schedule_days`。確認當下由 `hr_schedule_days` 複製，與目前班表比對，不同的格子顯示紅字；銷假時用來還原格子。比對只看顯示內容，不含備註與例／休標籤。

## V0.33.29 價格觀測室通知（0103）

`price_desk_alerts`：`item_no` 主鍵（長度 1–64，CY Web 品號）、`signature`（長度 1–64，價格觀測室算的雜湊，看不出價格）、`flagged_at`（這個雜湊第一次送來的時間，鈴鐺依此排序）、`updated_at`。由 `PriceDeskNotifier.replaceAlerts` 整份取代；不含任何價格。

`price_desk_alert_reads`：`(member_id,item_no)` 複合主鍵（`member_id` FK `app_members` ON DELETE CASCADE）、`signature`（看過時的雜湊）、`read_at`。雜湊和 `price_desk_alerts` 相同就不再提醒；品號離開清單時一併刪除。

### 薪資匯款帳戶（0104）

`hr_bank_accounts`：`employee_id` 主鍵（FK `hr_employees`）、`bank_code`（3 碼數字）、`bank_name`（1–60）、`branch_code`（4 碼數字）、`branch_name`（1–60）、`account_no`（1–16 位數字，不含連字號）、`account_name`（1–60）、`updated_at`、`updated_by`（`app_members.id`）、`updated_via`（`self`｜`hr`）。API 只回遮罩帳號；完整帳號只經稽核過的 reveal。

`hr_bank_account_changes`：`id`、`employee_id`（FK）、`changed_at`、`changed_by`、`via`（`self`｜`hr`）、`acknowledged_at`、`acknowledged_by`。不存帳號內容；鈴鐺以 `via='self' AND acknowledged_at IS NULL` 計人數，薪資匯款資料以 `changed_at` 判斷「本月帳戶已變更」。

`hr_bank_directory`：`(bank_code, branch_code)` 複合主鍵、`bank_name`、`branch_name`。官方財金公司清單的下載結果（不含總機構列），不進備份。

### 人事法規修改提案（0106）

`hr_legal_change_proposals`：`id`、`law_key`（`law:*` 或 NULL）、`title`、`summary`（白話原因）、`legal_source`、`changes_json`（白名單變更陣列，欄位 `target/code/field/from/to`；白名單由程式 `hr-legal-proposals.ts` 強制）、`proposed_by`、`proposed_at`、`status`（pending／applied／rejected）、`decided_by`（member id）、`decided_at`、`decision_note`。`app_member_module_access.module_code` CHECK 新增 `HR_LEGAL_CONFIRM`（人事－法規更新確認）。

- 0111 `stocktake_manual_records`: hand-entered stocktake records (V0.33.54). Columns: `id`, `record_date`, `sheet_no`, `content` (free text, <=2000), `first_person`, `recount_person`, `note`, `created_by`, `created_name`, `created_at`, `updated_by`, `updated_at`. Separate from ERP-archived `stocktake_records`; audit `stocktake.manual_record_created|updated|deleted` on entity `stocktake_record`. Included in the portable backup.
- 0113 `store_order_ordering_links`: link of one 門市訂購 line to the 叫貨單 line it was added to (V0.34.3). Columns: `id`, `store_order_id`, `store_order_line_id` (UNIQUE), `ordering_order_id`, `ordering_line_id`, `quantity`, `created_at`, `created_by`. All four FKs are ON DELETE CASCADE (line removed / draft deleted or voided / store lines rebuilt by an edit drop the link). Audit `ordering.store_order_added`, `store_order.ordering_linked`, `store_order.auto_ordered`. Included in the portable backup.
- 0110 `application_display_order`: sidebar order of registered web Apps (V0.33.52). Columns: `application_id` (PK), `position` (1–100, UNIQUE), `updated_at`, `updated_by`. Replaced as a whole on save; audit `application_order.updated`. Included in the portable backup.
- 0108 `item_photos`: metadata only (V0.33.47). Columns: `item_id`, `position` (1–3, cover = 1), `file_id` (UNIQUE, R2 object id), `width`, `height`, `bytes`, `thumb_bytes`, `created_at`, `created_by`, `created_by_name`. PK `(item_id, position)`. Bodies live in the private R2 bucket `ITEM_FILES` and are not in the portable backup.
- 0114 `work_log_types`: Admin-configured 日誌類型 (V0.34.11). Columns: `id`, `code` (UNIQUE), `name`, `sort_order`, `is_active`, `updated_at`, `updated_by`. No seeded values; `work_logs.type_code` holds the code without a foreign key. The same migration adds nullable `work_logs.returned_by`, `returned_at`, `return_reason` (set together, only on a `created` record).
- 0115 `work_log_entry_platforms`: platforms selected on one work entry (V0.34.13). Columns: `work_log_entry_id` (FK, ON DELETE CASCADE), `work_log_platform_id` (FK, ON DELETE RESTRICT), `sort_order`; UNIQUE(entry, platform). The same migration adds nullable `work_log_platforms.color` (`#rrggbb`) and copies existing `work_log_entries.platform_id`, which now holds the first selected platform. No seeded values.

`list_snapshots`：`(kind,part)` 複合主鍵；`kind` 為 `items`／`customers`、`part` 段號、`built_at` 製作時間（同一版各段相同）、`row_count`、`body`（JSON 陣列）。暫存資料，不進備份。

ERP 查不到與財務設定（V0.35.4，0126）：`erp_missing_reviews(entity ITEM/CUSTOMER/SUPPLIER, record_id, missing_since, decision 空白＝待確認／KEEP＝保留, decided_at, decided_by)`，PK 為前兩欄；`finance_settings(id=1, document_kinds_json {bill,receipt:[{code,name,isActive}]}, revision, updated_at, updated_by)`。

跳票處理（V0.35.5，0127）：`finance_receipt_notices.bounce_count` 跳票次數、`replaces_id` 補收的是哪一張跳票；往來紀錄動作 `represent` 為重新提示。

商品 × 廠商對照（V0.35.7，0128）：`item_vendor_codes` 一個商品在一個叫貨來源最多一組；`vendor_item_code` 廠商品號、`vendor_item_name` 廠商品名（各 200 字內，至少填一個）。

票據銀行（V0.35.3，0125）：`finance_receipt_notices.bank` 簡稱、`bank_code`、`branch`、`branch_code`、`receipt_no`；`hr_bank_directory_lists(bank_code, bank_name, branch_count, options_json)`。

財務對帳與應付（V0.35.10，0129）：`finance_receipt_notices.bills_json` 對帳時勾的結帳單與未收金額、`difference_as` 差額處理（OPEN／CREDIT／REFUND／PARTIAL／DEDUCT）、`erp_check` WAIT／OVERDUE、`erp_left` 更新後的剩餘未收；`finance_payables.tax` 應付稅額、`vouchers_json` 進退貨單；`finance_payable_marks.mark` RECONCILED 已對帳／PAID 已付款／TAIPEI 台北代付；`finance_settings.separate_suppliers_json` 應付分開列的廠商編號。

ERP 同步時間（V0.35.12，0131）：`erp_sync_schedules.kind` 同步項目、`start_time` 台灣時間 `HH:mm`；`erp_sync_times.run_id` 同步紀錄或工作編號、`kind`、`manual` 手動、`succeeded` 成功、`started_at` 查詢程式開始、`completed_at` 完成、`error_message` 失敗原因。

業務模組順序（V0.35.13，0132）：`member_navigation_orders.business_keys_json` 模組鍵陣列，例如 `["customers","store"]`。

業務代號（V0.35.11，0130）：`erp_salesperson_codes.code` ERP 業務人員／採購人員代號（大寫）、`name` 顯示名稱（1～20 字，不是個人的代號）、`member_id` 對到的網站成員；兩者擇一。與成員工號相同的代號不用設定。

財務（V0.35.0，0124）：`finance_erp_snapshots(kind PK, fetched_at, query_id, requested_at, error_message)`；`finance_receivables(customer_code PK, customer_name, unpaid, bills_json)`；`finance_payables(payable_no PK, supplier_no, supplier_name, document_date, invoice_no, amount)`；`finance_payable_marks(payable_no PK, mark, method, paid_date, note, 標記當時的單據欄位與 amount, marked_at, marked_by)`；`finance_receipt_notices`（`method` TRANSFER／CHECK／CASH，`status` PENDING／RECONCILED／AWAITING／CLEARED／BOUNCED／CLOSED／WITHDRAWN，`attention` REMINDED／REPLIED，`owner_unread`，`revision`）；`finance_receipt_events(notice_id, action, status_to, body, member_id, occurred_at)`。

# CY Web Canonical Data Model — Current Working Model

> Project: Chihyuan Enterprise Management System (CY Web)
>
> Status: consolidated logical model through BD-054. The lower-level initial schema contract is now drafted in `FINAL_DATA_DICTIONARY.md`. This file remains the logical-model layer, not a governance rules source and not a physical migration file.
>
> The pre-consolidation draft is preserved at `archive/CANONICAL_DATA_MODEL_PRE_CONSOLIDATION.md`.

## 1. Scope and source of truth

CY Web starts with a clean production D1 database. The current GAS / Google Sheets test dataset is not migrated (BD-047).

The canonical model therefore optimizes for the new system's business semantics rather than compatibility with Legacy Sheet headers, readable Legacy IDs, old aliases, or old JSON cell shapes.

Core rules:

- one business entity + one semantic meaning = one canonical field/source;
- relationships use stable internal IDs, never mutable names/business numbers;
- ERP-owned identifiers are separate from CY Web internal identity;
- formal historical documents preserve explicit snapshots where required by BD-006;
- query-critical relationships/fields are relational, not opaque JSON;
- workflow state codes are stable application contracts; configurable classifications are lookup data;
- ordinary CRUD keeps latest-modified metadata, while meaningful business actions use structured audit under BD-053/054.

## 2. Naming and physical-ID direction

### Database

D1/SQL uses `snake_case`.

### API / TypeScript

TypeScript may expose `camelCase` through one schema/mapper boundary, with one-to-one semantic mapping to database fields.

### Internal IDs

Per BD-005, internal IDs are technical immutable keys. A simple D1/SQLite integer primary key is acceptable unless a later concrete requirement justifies an opaque external/public ID or another physical key type.

Business numbers such as SMART ERP Customer/Item numbers remain separate fields.

## 3. Shared Identity and application authorization

CY Web reuses the shared Identity authority rather than recreating a local username/PIN account system (BD-037).

Candidate local application structures:

### `app_members`

- `id`
- `identity_employee_id` — stable shared Identity subject/reference
- `employee_no` and nullable `display_name` (1–120 字) are local **CYID-owned** member display projections; CYID remains the sole source of employee names and identities. The cache is refreshed from signed-in principals or authorized CYID admin snapshots; it is not a second identity authority. CY Web department metadata remains app-local where applicable.
- `is_active`
- `created_at`, `updated_at`

### `app_member_module_access`

Direct CY Web-local Employee × Module grants are the forward authorization source.

- target: `app_members.id`;
- module: one fixed CY Web business module code;
- grant state: enabled/disabled;
- last-change actor/time retained for audit correlation.

Workspace Role and Module Access are independent. Super Admin receives all modules implicitly and does not depend on stored grant rows. Identity Admin / Super Admin manage eligible Employee grants under the anti-self-escalation rules in the Identity contract.

### 權限群組 (`module_access_groups`, `module_access_group_modules`, `module_access_group_applications`, `app_member_module_groups`)

BD-057: a named set of CY Web modules and other CY systems; a member belongs to at most one group and has exactly the group's set. Module changes are materialized into `app_member_module_access` for every member, which stays the only runtime module authority; system access is owned by CYID and synced there after each write. Leaving a group, or deleting it, keeps the member's current access.

### Legacy App tags

`app_tags / app_tag_modules / app_member_tags` remain available as historical or future grouping metadata, but they no longer determine runtime Module Access. A one-time forward migration may project known development tag grants into direct Employee grants.

Shared `SUPER_ADMIN / ADMIN / USER` semantics remain owned by CYCloud Identity; CY Web configuration authority follows current Identity rules plus BD-043 where still applicable.

## 4. Reference and lookup data

Candidate lookup entities:

- `departments`
- `customer_categories`
- `customer_statuses`
- `regions` — controlled Taiwan county/city references
- `item_categories` — supports hierarchy
- `work_log_categories`
- `work_log_platforms`
- typed WorkLog scoring configuration/reference rows

Configurable lookup identity is stable and separate from editable display labels (BD-010).

Workflow states such as Order/Outsourcing lifecycle codes are not administrator-created lookup rows.

## 5. Customer domain

### `customers`

Candidate fields:

- `id`
- `customer_no` nullable; SMART ERP-owned; unique when present; controlled changes allowed by BD-048
- `short_name`
- `full_name`
- `tax_id` nullable; indexed; duplicates allowed with strong warning (BD-016)
- `customer_category_id`
- `region_id` — customer-level county/city classification (BD-008/009)
- `owner_department_id`
- `owner_employee_id`
- `customer_status_id`
- `created_at`, `updated_at`, `created_by`, `updated_by`, `revision`

A Customer/prospect may exist before `customer_no` exists. ERP qualification is derived from whether a current customer number is present (BD-001/013/048).

`closed_business / 已歇業` remains visible/status information but does not by itself block normal CY Web workflows (BD-035).

### `customer_phones`

- `id`
- `customer_id`
- `phone_number`
- `extension`
- `note`
- `sort_order`

### `customer_contacts`

- `id`
- `customer_id`
- `name`
- `department_name`
- `title`
- `phone`
- `mobile`
- `note`
- `sort_order`
- active/retirement metadata as needed

### `customer_addresses`

- `id`
- `customer_id`
- `postal_code`
- `address`
- `note`
- `sort_order`

Addresses do not silently determine or overwrite `customers.region_id` (BD-009).

### `customer_notes`

Ordered highlighted/customer notes without the Legacy fixed-three JSON-cell limitation.

- `id`
- `customer_id`
- `content`
- `sort_order`
- latest-modified metadata as appropriate

### `customer_visits`

- `id`
- `customer_id` required
- `visit_date`
- `contact_id` nullable
- `person_snapshot`
- `employee_id`
- `content`
- latest-modified metadata

Visit-time person text is preserved even when a Contact relation exists (BD-015). A Visit is always attached to a real Customer internal identity; name-only Visit records are not allowed.

### `customer_frequent_items`

- `id`
- `customer_id`
- `item_id` nullable
- `custom_item_name` nullable
- optional free-text category/display fields for unfiled entries
- `sort_order`

A row is either an explicit formal Item relation or a free-text customer-information entry. Text matching never auto-links to Item; formal linkage requires explicit selection (BD-023/039).

## 6. Customer-item quotation history

CY Web Quote is not the formal SMART ERP quotation document (BD-020/021).

### `customer_item_quotes`

- `id`
- `customer_id`
- `item_id`
- `quote_date`
- `employee_id`
- Item display snapshots needed to preserve the historical quote context
- `created_at`, `updated_at`, actor/revision fields

One record represents one Customer + one Item quotation event. A genuine new commercial quotation creates a new history record rather than overwriting the previous one.

### `quote_price_breaks`

- `id`
- `quote_id`
- `quantity`
- `unit`
- `unit_price`
- `note`
- `sort_order`

Corrections of an existing quote-history record are permitted only as explicit audited corrections (BD-022).

## 7. Item domain

### `items`

- `id`
- `item_no` — current SMART ERP Item number; unique current value
- `name`
- `spec`
- `base_unit`
- `item_category_id`
- `cost`
- `cost_tax_mode`
- `store_price`
- `clinic_price`
- `notes`
- active/status fields as required
- latest-modified metadata/revision

Formal Item master creation remains conceptually ERP-owned (BD-004). Per BD-052, the **initial CY Web field set follows the validated Legacy/GAS business fields now**; exact `ERP-owned / CY Web extension / read-only / synchronized` classification is deferred until the future SMART ERP integration project inspects the real approved ERP interface.

**ERP 同步後的欄位歸屬（V0.33.0 起，migration 0092）**：商品主檔由高雄 ERP 建立與更新，ERP 欄位在網站唯讀；`cost` 取 ERP「標準進價」，`store_price` 取 ERP「售價定價一」（V0.33.4），皆由同步寫入。保留網站維護的欄位為診所價、批發價、網路價、平台品類、成本稅別、單位換算與備註。`items` 另有同步欄位：`erp_barcode`、`erp_category_code`／`erp_category_name`（商品分類）、`erp_supplier_code`／`erp_supplier_name`、`erp_standard_price`、`erp_item_attribute`、`erp_profile_json`（完整「ERP 品號資料」結構化 JSON，成本欄位依 `ERP_ITEM_COST` 權限過濾後才回傳）、`erp_synced_at`、`erp_missing_since`（全量同步後以品號再向 ERP 確認仍查不到而標為停用的時間；之後 ERP 又出現則清空並恢復使用中）與 `planned_item_no`（預定新品號，唯一，部分索引）。附屬表：`item_erp_warehouses`（每商品每庫別的儲位、安全存量、補貨點、經濟批量、庫性，`PRIMARY KEY(item_id,warehouse_code)`）、`item_erp_detail_checks`（庫別輪替的檢查／嘗試時間）、`item_erp_sync_settings`（單列，每晚輪替筆數 1–1000 與開始時間）、`item_erp_sync_runs`（每次單頭全量、庫別輪替或單筆同步一列：種類 `ITEM_SYNC／ITEM_DETAIL_SYNC／ITEM_NO`、觸發 `scheduled／manual／single`、讀到／新增／更新／停用／恢復／失敗筆數與錯誤；同種類同日排程唯一、同種類同時只有一筆 `running`）、`item_erp_sync_pages`（全量同步各範圍的暫存證據，用於結尾偵測缺漏）。ERP 同步不寫商品修改紀錄。語意見 [ITEM_ERP_SYNC_DESIGN.md](ITEM_ERP_SYNC_DESIGN.md)。

### `item_number_history`

Supports ERP-authorized Item-number changes (BD-004/011):

- `id`
- `item_id`
- `item_no`
- `valid_from`
- `valid_to` nullable
- `change_source`
- retirement/searchability metadata as needed

Old Item numbers remain searchable until explicitly retired. New transactions use the current Item number.

### `item_unit_conversions`

- `id`
- `item_id`
- `from_unit`
- `quantity`
- `to_unit`
- `sort_order`

Validation must reject invalid/cyclic/unresolved conversion graphs.

General Item edits do not require unlimited field-by-field history. Important controlled Item-number operations remain explicit business/audit events where applicable under BD-053/054.

## 8. Sales work-order domain

CY Web owns the field/pre-ERP work order and operational fulfillment workflow; SMART ERP owns the authoritative formal sales order (BD-024).

### `sales_work_orders`

- `id`
- system-generated human/display reference separate from the technical PK
- `customer_id` nullable only for the confirmed name-only field-entry flow
- `customer_no_snapshot` nullable
- `customer_name_snapshot` required
- `order_date`
- `operator_employee_id`
- `note`
- `status_code`
- `erp_no` nullable until ERP handoff
- `hide_price_on_sales_document`
- `invoice_type_code` nullable stable value/code
- `receipt_option_code` nullable stable value/code
- void metadata when applicable
- latest-modified metadata/revision

Permitted customer-entry modes follow BD-031:

```text
A. lookup/select a Customer
   customer_id = present
   customer_no may be present or absent on the Customer
   displayed name comes from Customer master and is snapshotted for the work order

B. field name only
   customer_id = null
   customer_no snapshot = null
   customer-name snapshot = required free text
   internal staff later performs deliberate reconciliation
```

CY Web does not fuzzy-match, auto-link, or silently merge the name-only Order entry with a Customer.

Candidate stable lifecycle codes:

```text
created
issued
waiting_stock
picked
shipped
voided
```

`waiting_stock` is optional in the flow. ERP first-fill changes the work order into the issued phase. ERP data fill/correction uses the single contextual action defined in BD-034.

Hard delete is limited to the pre-ERP condition defined by BD-029. After ERP issuance the explicit termination action is `voided / 作廢`.

### `sales_work_order_items`

- `id`
- `sales_work_order_id`
- `item_id` required in the initial schema because the validated Legacy/current workflow selects a formal Item
- `item_no_snapshot`
- `item_name_snapshot`
- `spec_snapshot`
- `quantity`
- `unit_snapshot`
- `unit_price`
- `note`
- `sort_order`

Formal snapshots follow BD-006. An unfiled/free-text Order item is not part of the initial confirmed workflow.

## 9. Defect domain

### `defect_reports`

- `id`
- `reported_date`
- `customer_id`
- Customer number/name snapshots as used by the historical record
- `item_id`
- Item number/name/spec snapshots
- `owner_employee_id`
- `defect_description`
- `handling`
- `status_code`
- latest-modified metadata/revision

Lifecycle:

```text
created -> processing -> resolved
```

A resolved record may be explicitly reopened to processing (BD-028). Edit/delete boundaries follow BD-033.

## 10. Contractor domain

### `contractors`

- `id`
- `entity_type` — `person / organization`
- `display_name`
- `legal_name` nullable
- `tax_id` nullable
- `phone` nullable — 連絡電話1
- `phone2` nullable — 連絡電話2（0099）
- `address` nullable
- `note` nullable
- `is_active` — 停用不刪除；從未被代工單、對帳單、庫存異動使用過的廠商才可刪除
- latest-modified metadata/revision

### `contractor_contacts`

- `id`
- `contractor_id`
- `name`
- `title`
- `phone`
- `mobile`
- `note`
- `sort_order`

### `contractor_pricing`

One current price per Contractor + Item (BD-038):

- `id`
- `contractor_id`
- `item_id`
- `pricing_unit`
- `unit_price`
- `note`
- updated timestamp/actor/revision

Historical paid/priced outsourcing records retain their transaction-time pricing facts. V0.33.18（0099）起現行價只是「今天生效的價格」的鏡像，生效日歷史見下節 `contractor_price_history`。

### `contractor_price_history` (0099)

`id`, `contractor_id`, `item_id`, `effective_date` (YYYY-MM-DD), `unit_price` (scaled4 per pricing unit), `pricing_unit`, `note`, `created_at`, `created_by`; `UNIQUE(contractor_id,item_id,effective_date)`. Seeded from `contractor_pricing` (effective date = `date(updated_at)`). The effective price on a date is the latest entry with `effective_date <= date`; when no entry is effective yet on that date (入庫先於訂價), the earliest entry applies backwards (V0.33.18); only a contractor/item with no history rows at all falls back to `contractor_pricing`. `contractor_pricing` mirrors the price effective on the day of the last adjustment (a future-dated adjustment becomes the current price only on that day). Stock-in lines keep the price snapshot of the stock-in date.

## 11. BOM / recipe domain

### `bom_recipes`

V0.33.18 (0099): `UNIQUE(finished_item_id)` — one BOM per finished item; `recipe_ref` is kept for compatibility and always equals the finished item's item_no. There is no separate BOM name; the BOM is identified by the finished item (品號＋品名). Delete is allowed only for a BOM never used by an outsourcing order/receipt/stock-in, otherwise it is deactivated.

- `id`
- system/display reference separate from the technical PK
- `finished_item_id`
- `output_quantity`
- `output_unit`
- active metadata
- latest-modified metadata/revision

~~Multiple BOM variants are allowed for the same finished Item (BD-036).~~ 已由 V0.33.18（0099）取代：一個成品只有一份 BOM（`UNIQUE(finished_item_id)`）。

### `bom_components`

- `id`
- `bom_recipe_id`
- `component_item_id`
- `quantity`
- `unit`
- `sort_order`

Receiving records preserve which BOM was actually selected so later BOM edits do not rewrite historical consumption.

## 12. Outsourcing domain

### `outsourcing_orders`

- `id`
- system/display reference separate from the technical PK
- `status_code`
- `operator_employee_id`
- `contractor_id`
- `contractor_name_snapshot`
- `order_date`
- `outbound_date` nullable until confirmed
- payment/void metadata where applicable
- latest-modified metadata/revision

Lifecycle:

> **已由 V0.32.0（0091）取代。** 下列 `pending_outbound -> outbound -> received -> priced -> paid` 是 BD-026／040 時期的單一狀態欄設計，現行實作不存狀態欄：代工單狀態由資料即時算出（待發料／生產中／待入庫／重做中／已交齊／已結案），計價與付款屬對帳單。流程為發料 → 收回驗收 → 入庫 → 計價（對帳單）→ 付款，見 `CONTRACTOR_OUTSOURCING_MODULE_CONTRACT.md`；本節的 `outsourcing_receipts`／`outsourcing_receipt_items`／`outsourcing_pricings` 已停止新增並保留作歷史。V0.32.0 之後新增的表見文末 0091 段落。

```text
pending_outbound -> outbound -> received -> priced -> paid
```

`voided` is a terminal state used when a confirmed outbound is cancelled (BD-040).

A planned `pending_outbound` order does not change actual contractor-held stock. Stock changes only when outbound is confirmed (BD-026).

Hard delete is allowed only before confirmed outbound (BD-027). Inventory-affecting outbound facts are not ordinary editable fields after confirmation; corrections use controlled reversal/correction events (BD-032).

### `outsourcing_order_parts`

- `id`
- `outsourcing_order_id`
- `bom_recipe_id` nullable where appropriate
- `finished_item_id` nullable where appropriate
- applicable finished-item snapshots
- `component_item_id`
- applicable component-item snapshots
- quantity/unit facts
- `note`
- `sort_order`

### `outsourcing_receipts`

- `id`
- `outsourcing_order_id`
- `received_date`
- `operator_employee_id`

The initial workflow represents one completed receipt per order; partial/multiple receiving is not silently introduced without a later explicit requirement.

### `outsourcing_receipt_items`

- `id`
- `receipt_id`
- `item_id`
- `bom_recipe_id` — the finished item's BOM (一成品一份 since V0.33.18; BD-036's "multiple variants" no longer applies)
- `quantity`
- `unit_snapshot`
- applicable Item snapshots
- `note`
- `sort_order`

### `outsourcing_pricings`

- `id`
- `outsourcing_order_id`
- `priced_date`
- `operator_employee_id`
- `total_amount`
- revision/creation metadata

### `outsourcing_pricing_items`

- `id`
- `pricing_id`
- `item_id`
- `item_no_snapshot`
- `item_name_snapshot`
- `unit_snapshot`
- `quantity`
- `unit_price`
- `subtotal`
- `note`
- `sort_order`

## 13. Contractor stock ledger

Physical/business movements are authoritative; a mutable balance is not an independent source of truth.

### `contractor_stock_movements`

- `id`
- `contractor_id`
- `item_id`
- optional related finished Item context
- `movement_type`
- signed `quantity_delta`
- `occurred_at`
- `operator_employee_id`
- `outsourcing_order_id` nullable
- `outsourcing_receipt_id` nullable
- reversal/correction reference fields as needed
- `reason` nullable

Candidate movement types include:

- `outbound_supply`
- `receipt_consumption`
- `manual_adjustment`
- explicit reversal

Current stock is derived from movement totals. If a balance cache is later introduced for performance, it remains derived/transactionally maintained rather than a second authority.

## 14. WorkLog / scoring domain

### `work_logs`

- `id`
- system/display reference separate from the technical PK
- `log_date` — Legacy/GAS 「填寫日期」
- `date_from`
- `date_to`
- `work_days` required and `> 0`; fractional values allowed (BD-041)
- `type_code`
- `employee_id`
- `status_code`
- current effective review actor/time/remark
- current finalized score and average-daily score
- latest-modified metadata/revision

Lifecycle remains conceptually:

```text
created -> pending_review -> reviewed
```

Owner submit/withdraw and Admin review remain controlled actions. Per BD-051, an explicit cancel-review action returns `reviewed -> pending_review`, clears the currently effective review/scoring values, and keeps the cancellation Audit event; the cancelled score payload is **not** retained as a separate review version in the initial schema.

Legacy `singleDay` is derivable from an equal start/end date and does not need to be a second stored authority.

### `work_log_entries`

- `id`
- `work_log_id`
- `entry_type_code`
- `content`
- `platform_id` nullable
- `remark` nullable
- `score_snapshot` nullable/finalized as applicable
- `sort_order`

### `work_log_entry_categories`

- `id`
- `work_log_entry_id`
- `work_log_category_id`
- `quantity`

### `work_log_categories`

Configurable category identity plus an explicit input mode (`boolean` / `quantity`) replaces the Legacy hardcoded category-name special case.

### `work_log_platforms`

Stable configurable platform/channel identity.

### `work_log_scoring_rows`

Typed scoring/reference rows preserve Legacy/confirmed semantics such as category-linked reference scores, descriptions, notes, and custom/extra rows without storing the whole configuration as one opaque Settings object.

### `work_log_scoring_config`

Typed current scoring settings such as minimum/target average values where configured.

Scoring category/rule descriptions, custom rows, platform lists, display order, active state and production scoring values are runtime/configuration data rather than Chihyuan-specific Public-source constants (BD-042).

Finalized WorkLog scores remain frozen against later global configuration changes while the review remains active (BD-012/051).

## 15. Audit and domain history

### `audit_events`

CY Web uses one shared in-App Audit Core and one common event foundation across modules (BD-054).

Candidate event fields:

- `id`
- `entity_type`
- `entity_id`
- `action`
- `actor_employee_id`
- `occurred_at`
- optional `status_from` / `status_to`
- optional request/correlation ID
- compact optional before/after/metadata JSON

Rules:

- ordinary CRUD does not create a new Audit row on every save; aggregate/master rows keep the latest `updated_at / updated_by` per BD-053;
- meaningful workflow, authorization, stock, review, ERP-handoff, configuration and recovery actions create structured Audit events;
- only the minimum useful before/after facts are stored;
- no files, images, PDFs, large record copies or secrets are stored in Audit payloads;
- normal business timeline and Admin/SA detailed Audit Log are two projections of the same event store, not duplicate histories;
- the Audit Core must support later retention/pruning, but no arbitrary retention period is frozen before production volume is measurable.

This shared Audit Core is scoped to CY Web. It does not require CYAccountingWeb, CYInvoice or other independently developed Apps to share this implementation at this stage.

Hard-delete policy follows BD-030: master records may be physically deleted only while never referenced; once referenced they remain identifiable and are retired/inactivated/statused instead.

## 16. Backup/recovery model boundary

Backup data is not part of the live business relational model.

Per BD-044 through BD-050:

- D1 remains the live authoritative database;
- R2 is the daily operational backup tier;
- GCS is the lower-frequency cross-cloud disaster-recovery tier;
- one logical backup is exported from D1 once and the exact same bytes/manifest/hash are reused across provider copies;
- `BackupService` / provider boundaries own create/list/verify/restore/retention behavior;
- backup sets use the portable `CYBackupSet` outer contract (`manifest.json` plus `data-0001.json` and on; one `data.json` before V0.34.32) and SHA-256/read-back verification;
- restore is Super Admin-only and double-confirmed;
- provider credentials and production infrastructure identifiers remain outside Public Git.

App-local backup set/copy catalog rows may exist as operational metadata and may later move behind the shared CY Backup Service boundary defined by BD-050.

## 17. Decimal/date baseline

Per BD-017 through BD-019 and the current Data Dictionary direction:

```text
quantity scale           up to 4 decimal places
unit price / cost scale  up to 4 decimal places
formal TWD amount scale  2 decimal places baseline
```

Initial D1 physical storage uses scaled integers rather than binary floating point. Exact line/tax/document rounding timing/method remains deferred until the later SMART ERP financial-behavior verification; this does not block the initial schema.

Date-only business fields use a consistent `YYYY-MM-DD` representation. Timestamps use an explicit UTC convention with presentation conversion at the application boundary.

## 18. Removed Legacy-only structures

The production canonical model intentionally does **not** include structures whose sole purpose was importing the unused Legacy test dataset, including:

- `legacy_id_map`;
- `legacy_customer_id`, `legacy_item_id`, and similar migration-only columns;
- imported old JSON cell-shape compatibility tables;
- Sheet-row-order identity;
- Legacy readable ID-format preservation solely for migration.

Legacy audits remain useful for feature/workflow understanding only.

Other Legacy implementation fields are normalized or retired where a newer canonical source exists, including opaque history/log arrays, `materialStock` as an authoritative balance, and `Outsourcing.isPriced` as a competing workflow source.

## 19. Data-Dictionary status

The previous list of genuinely unresolved Data-Dictionary questions has now been reduced by BD-051 through BD-054 and the initial `FINAL_DATA_DICTIONARY.md` draft:

- Order name-only versus linked-Customer capture is defined by BD-031;
- initial fields follow validated Legacy/GAS business semantics while SMART ERP field ownership is deferred by BD-052;
- required snapshot fields are now enumerated in the Data Dictionary from the actual workflow/document boundaries;
- scaled physical decimal storage is selected; only future ERP rounding timing remains deferred;
- WorkLog cancel-review/version evidence is defined by BD-051;
- ordinary edit metadata versus structured Audit and the one-core/cost boundary are defined by BD-053/054;
- the Data Dictionary now proposes concrete FK/delete behavior, indexes, uniqueness, partial uniqueness and optimistic concurrency.

Remaining items are implementation verification rather than unanswered current business semantics. They include exact SQL syntax/index tuning, generated display-reference formatting, runtime production WorkLog values, final Audit retention after real usage is measurable, and future SMART ERP integration/rounding behavior.

The current lower-level source for schema work is:

`docs/architecture/FINAL_DATA_DICTIONARY.md`

## 20. Next gate

```text
Final Data Dictionary verification
        ↓
D1 SQL schema + forward migrations
        ↓
API/validation/error contracts
        ↓
Worker/app foundation
        ↓
module implementation
```

There is no Legacy-data importer/cutover gate under BD-047.

The forward `0007_retired_entity_ids` model preserves a per-table retired-ID high-water mark for nine standalone deletable business entities. Canonical inserts allocate above existing and retired IDs; deletes record retirement atomically. The watermark survives Audit pruning and portable/tiered backup recovery. This implements immutable technical identities without rebuilding or renumbering current business tables; see `FINAL_DATA_DICTIONARY.md` and `AUDIT_CORE.md` for scope and historical-evidence limitations.

## 21. Derived program-release metadata

Forward migration `0008_program_catalog_state` adds one operational row for the public Release catalog and daily refresh coordination. A single Cloudflare cron at 03:00 Asia/Taipei claims that day's attempt atomically across instances before querying GitHub. The row retains the last successful snapshot, safe failure classification and attempt token; old completions cannot overwrite a newer day. Browser GETs only read this shared state, never fetch GitHub or mutate the row. This is derived public metadata, not business, Identity, credential or permission authority, and is excluded from portable business backup data and its schema fingerprint.


## WO-0.9.20 人事資料（第一期）

D1 migration `0017_hr_phase1.sql` 新增 `hr_employees`、`hr_emergency_contacts`、`hr_education`、`hr_work_history`、`hr_status_changes`、`hr_seniority_exclusions`、`hr_salary_records`、`hr_salary_allowances`、`hr_salary_item_types`、`hr_minimum_wages`；全部為人事資料範疇，不改既有 CYID Authority。每一名人事員工可選填唯一的本地 `app_members.id` 綁定；人事狀態由追加式生效異動決定，薪資異動不可修改或刪除，主檔不得刪除。證號預設遮罩且 reveal 稽核留存遮罩值。詳見 [HR_MODULE_DESIGN.md](HR_MODULE_DESIGN.md) 及 [HR_MODULE_CONTRACT.md](HR_MODULE_CONTRACT.md)。

## WO-0.9.24 人事第二期 2a
`0018_hr_phase2a.sql` 增設 `hr_stores`、`hr_job_titles`、`hr_shift_types`、`hr_leave_types`、`hr_holidays`、`hr_schedule_days`、`hr_schedule_months`、`hr_roster_approvals`、`hr_attendance_days`，以及員工所屬門市／職稱、班表排序、僱用型態、排班方式及不須檢核欄位。格子唯一鍵 `(employee_id,work_date)`；備註唯一鍵 `(store_id,month)`；出勤唯一鍵 `(employee_id,work_date)`，不得直接刪除出勤資料。各格排班修改在 `db.batch` 加一筆 `hr_roster.updated` 稽核，出勤修改在同一批寫 `hr_attendance.updated`；自動例休標記保留在 `rest_label`。詳見 [HR_MODULE_DESIGN.md](HR_MODULE_DESIGN.md) §5 及 [HR_MODULE_CONTRACT.md](HR_MODULE_CONTRACT.md)。

## WO-0.9.25 2b 資料模型
0019_hr_phase2b.sql 新增 hr_leave_records（batch_id 聚合同次申請、取消不刪除）、hr_leave_attachments（metadata only，R2 實體備份未納入）、hr_annual_leave_years（員工／服務年度唯一）、hr_overtime_days（員工／日期唯一與 revision）、hr_comp_time_grants（補休與國定假日換休）、hr_comp_time_settlements（轉加班費結清）。hr_leave_types 增加額度、合併、附件及法規資訊並新增「院」；查詢期間即時計算遞延與到期，不使用排程。

## 出機與定期維護（0051）

`store_equipment_records` 保存一批出機及各機身資料；`store_maintenance_visits` 是客戶編號＋預計年月唯一到訪；`store_equipment_plans` 建立多筆出機對一次到訪的關聯與已完成摘要；`store_equipment_events` 保存精簡操作歷程；`store_equipment_state` 協調原子修改。沿用 STORE_REPAIRS 使用權與共用 Audit。詳細語意見 [STORE_EQUIPMENT_MAINTENANCE](STORE_EQUIPMENT_MAINTENANCE.md)，forward schema 以0051為準。

## BOT 管理中心（0054）

`bot_profiles` 保存 BOT 身份與目前進度；`bot_drafts` 保存待審稿與審核結果；`bot_reports` 保存回報；`bot_completions` 保存完成項目。`bot_ingest_credentials` 只存連線憑證雜湊，不進可攜備份。通過或退回只寫審稿結果。詳見 [BOT_CENTER.md](BOT_CENTER.md)，forward schema 以 0054 為準。

## 0055 盤點紀錄

`stocktake_records` 保留 ERP 已清除底稿的單號、日期、原代次、來源狀態、歸檔同步 ID、確認者／時間及 ERP 完成時間；`stocktake_record_items` 每個品號一筆名稱摘要；`stocktake_record_participants` 保留參與者名稱快照及初盤／複盤時間；`stocktake_record_differences` 只保存差異／未完成列及填寫人，精確萬分位合計存 TEXT。四表納入 portable backup。完整欄位／FK 以 `migrations/0055_stocktake_records.sql` 為準；歸檔條件、清除邊界及 API 見 [盤點契約](STORE_STOCKTAKE.md#erp-已清除的盤點單與過去盤點紀錄v0121)。

## V0.21.0 每月薪資（0073～0076；已審查並部署）

新增`hr_payroll_profiles`追加式生效設定（同日更正以id版序取最後版本）、`hr_payroll_rule_versions`官方表／原文／生效／內容hash、`hr_payroll_sync_state`有界同步租約與隔離狀態、`hr_payroll_runs`來源及計算快照／revision／狀態、`hr_payroll_consumptions`結清唯一消耗、`hr_payroll_day_reviews`特殊出勤確認與`hr_attendance_correction_grants`帳號／門市能力；`hr_leave_records.payroll_protection`結構化保護事由。最低工資仍沿原表追加，不複製主檔。新增表及欄納入同一可攜備份／空庫復原，舊備份缺表為空、缺欄為NULL；已發薪快照不覆寫。詳見[HR_PAYROLL_CONTRACT](HR_PAYROLL_CONTRACT.md)。

Build2：`hr_payroll_legal_cases`按員工／事件追加產假、公傷核對期間、原工資／平均日工資及每月抵充來源；`hr_payroll_supplement_versions`保留官方補充保費原文／版本／生效／雙hash；`hr_payroll_corrections`記前期已發薪來源、後月差額、類型／依據／同意／原因、requestKey及revision；`hr_payroll_correction_uses`交易內唯一保留套用，撤回未發薪才釋放。四表全部納入同一備份與空庫還原，CURRENT_MIGRATION升0076；不改已發薪快照或主檔。投保profile追加可選稅務／補充保費事實，實際計算缺必要資料時禁止確認。

V0.30.6：migration `0086_hr_holiday_note.sql` 增加 `hr_holidays.note TEXT NOT NULL DEFAULT ''`（選填備註，API 上限 500 字），同步 portable backup 欄位及 migration level；不更動既有日期與名稱。門市、職稱、班別排序沿用 sort_order。

V0.30.7：migration `0088_hr_official_updates.sql`：hr_holidays.source manual/official（舊資料預設 manual）；hr_holiday_exclusions 記錄人工刪除；hr_official_update_state 保存每年／法源檢查時間、成功時間、錯誤、修正日期、待核對、lease、半年 claim。三表皆納入 portable backup。

V0.31.1：migration `0089_ordering_receipt_note.sql` 增加 `ordering_receipts.note TEXT NOT NULL DEFAULT ''`（到貨備註，選填，API 上限 200 字；單張登記、修改到貨、跨單批次登記皆可帶 `note`，批次時每張到貨紀錄存同一備註；修改備註寫入修改紀錄）。同步 portable backup 欄位及 `CURRENT_MIGRATION`。

V0.31.4：migration `0090_erp_sales_unit.sql` 重建 `erp_sales_daily`（主鍵 `(item_code, unit, sale_date)`）與 `erp_sales_items`（主鍵 `(item_code, unit)`），舊資料保留並沿用各品號原單位（無則空字串）。同步 `CURRENT_MIGRATION`。

V0.32.0：migration `0091_outsourcing_flow_v2.sql` 委外代工改版（收回驗收／入庫單）。新增 `outsourcing_inspections`（`outsourcing_order_id`、`inspected_date`、`note`、`cancelled_at`、`source_receipt_id`、建立者）、`outsourcing_inspection_items`（`order_product_id`、`item_id`、`unit`、`counted_qty`、`passed_qty`、`rework_qty`、`deducted_qty`、`rework_returned_qty`、`deduction_mode` per_unit／percent／lump、`deduction_value`、`reason`；CHECK 合格＋重做＋扣款＝點收）、`outsourcing_stock_ins`（`stock_in_ref` UNIQUE，`MI`+yyyymmdd+3 位流水號、`stock_in_date`、`erp_no`、`note`、`cancelled_at`）、`outsourcing_stock_in_items`（`inspection_item_id`、`passed_qty`、`deducted_qty`、`bom_recipe_id`、`unit`、`pricing_unit`、`unit_price` 快照、`deduction_amount` money2）。`contractor_stock_movements` 新增 `stock_in_id`（BOM 扣料改在入庫）；`outsourcing_statement_lines.receipt_item_id` 改為 `stock_in_item_id`（UNIQUE，表重建、列 id 與金額不變）；`outsourcing_statement_adjustments` 新增 `source_stock_in_item_id`（非 NULL＝自動扣款列，同一入庫明細至多一列）。舊 `outsourcing_receipts`／`outsourcing_receipt_items` 停止新增、保留作歷史；每筆有效舊交貨轉成「合格＝點收」的驗收＋一張入庫單，已取消者轉為已取消的驗收，轉換前後各工單已交數量、廠商料件結餘、對帳單總額完全一致。同步 portable backup 欄位、升級步驟與 `CURRENT_MIGRATION`。

`0098_hr_month_close.sql` 新增 `hr_month_closes(store_id,month)`：一列即該門市該月已月結，解除月結時刪除該列並寫 `hr_month_close.reopened` 稽核（含原因）。月結後該門市員工在該月的班表、出勤打卡、加班與補休結清、請假與銷假一律拒絕（409），檢查同時放進寫入的同一個 `db.batch`；確認薪資須先月結。

`0102_hr_roster_confirm.sql`新增 `hr_roster_confirmations(store_id,month)`（一列即該門市該月班表已確認，沒有取消確認）與 `hr_roster_confirm_cells(store_id,month,employee_id,work_date,…)`（確認當下每一格的快照）。確認後的班表只能經 `PUT` 帶異動原因修改；銷假時格子還原成快照內容。已列入備份欄位表與 `validate_schema.py`。

`0103_price_desk_alerts.sql` 新增 `price_desk_alerts(item_no PK,signature,flagged_at,updated_at)`（價格觀測室每 10 分鐘整份重送的「要看的品號」，不含價格）與 `price_desk_alert_reads(member_id,item_no PK,signature,read_at)`（誰看過哪個品號的哪個雜湊；`member_id` FK `app_members` ON DELETE CASCADE）。兩表列在備份的 `EPHEMERAL_TABLES`，不進可攜備份；已列入 `validate_schema.py`。

`0099_outsourcing_master_redesign.sql` 新增 `contractors.phone2`、`contractor_price_history`（由現行單價補一筆歷史）與 `bom_recipes(finished_item_id)` 唯一索引（一個成品一份 BOM）。

`0100_erp_official_download.sql` 重建 `erp_item_queries`，`query_type` 加入 `OFFICIAL_DOWNLOAD`（公司電腦代下載官方檔案；無擁有者、`item_no='HR_HEALTH_PREMIUM'`、參數 JSON 在 `keyword`、不保存下載內容），並以唯一索引 `idx_erp_official_download_pending` 限制同一網址一筆 `QUEUED`／`RUNNING`。

V0.33.0（0092）商品 ERP 同步：`items` 新增 `erp_barcode`、`erp_category_code`、`erp_category_name`、`erp_supplier_code`、`erp_supplier_name`、`erp_standard_price`、`erp_item_attribute`、`erp_profile_json`（`json_valid`）、`erp_synced_at`、`erp_missing_since`、`planned_item_no`（唯一部分索引 `idx_items_planned_item_no`）；新增 `item_erp_warehouses`、`item_erp_detail_checks`、`item_erp_sync_settings`、`item_erp_sync_runs`、`item_erp_sync_pages`（欄位見 §7）。`erp_item_queries` 重建：`query_type` 加入 `ITEM_SYNC`，新增 `item_sync_run_id`（FK `item_erp_sync_runs`），並加上索引 `idx_item_erp_sync_jobs`、`idx_erp_query_priority`。既有商品 ID、網站欄位與關聯保留；`item_erp_detail_checks` 為每個既有商品補一列。五張新表納入 portable backup。

V0.33.8（0093）人事主檔與掃描留檔：`hr_employees.profile_details`（可空 JSON 物件，人事選填欄位、專長與條件）、`hr_education.graduation`（`畢業`／`肄業`，可空）；新增 `hr_employee_files(employee_id,kind)`（`kind` 為 `portrait`／`personnel-form`，每員工每類一列；`file_id` UNIQUE、`file_name`、`created_at`、`created_by`；員工刪除時 CASCADE）。檔案本體（JPEG）在私有 R2 `HR_FILES`，路徑在每位員工自己的下方；D1 備份只含中繼資料。

V0.33.10（0094）一般健保與補充保費分開更新：`hr_payroll_sync_state` 重建，`kind` 由四類（`labor／pension／health／tax`）擴為五類，加入 `health_supplement`；原有檢查時間、成功時間、錯誤、阻擋旗標、租約與 revision 逐列保留，不改任何版本資料。

V0.33.11（0095）薪資紀錄實領、全勤與修改紀錄：`hr_salary_records` 新增 `net_guaranteed`（0／1，約定實領，只有月薪可選）、`attendance_amount`（整數 ≥ 0，全勤獎金，0＝不適用）、`updated_at`、`updated_by`（修改薪資紀錄時寫入）。

V0.33.12（0096）薪資項目性質：`hr_salary_item_types.kind`（`allowance` 津貼／`bonus` 獎金，預設 `allowance`，既有項目維持津貼）。津貼只能放進薪資異動，獎金只能放進每月薪資的「本月加給」；已被薪資異動或薪資單使用的項目不可改名稱／性質或刪除，只能停用。

V0.33.15（0097）彈性班別：`hr_shift_types.is_flexible`（0／1）與新增班別「彈」（名稱「彈性」，名義時間 09:00–18:00、休息 12:00–13:00、正常工時 480 分鐘，程式不使用這些時間）；`hr_schedule_days.store_support`（0／1，非店長／門市人員在班別日勾選「支援門市」，該日才計入每日門市人力）。

V0.33.16（0098）人事月結：`hr_month_closes(store_id,month)`（`closed_at`、`closed_by`、`revision`；一列即已月結）。解除月結刪除該列並寫 `hr_month_close.reopened` 稽核。

0099 與 0100 見上段；V0.33.18 的協力廠商與 BOM 欄位語意見 §10、§11。

`0101_item_name_tags.sql` 新增 `item_name_tags(tag PK, kind, status, suggested_kind, first_seen_at, confirmed_at, confirmed_by→app_members ON DELETE SET NULL, updated_at)`：`kind` 為 `ended／outOfStock／lastFew／changed／special／notTag`，`status` 為 `confirmed／pending`；種子為原有 25 個標籤（`confirmed`，`confirmed_by` NULL）加「輔行訣五臟用藥法要」（`notTag`）。同時重建 `app_member_module_access`，`module_code` CHECK 加入 `ITEMS_NAME_TAG_NOTICE`（既有授權原樣保留）。備份新增 `item_name_tags`（CURRENT_MIGRATION＝`0101_item_name_tags`）。

`0104_hr_bank_accounts.sql`（V0.33.31）新增 `hr_bank_accounts(employee_id PK→hr_employees, bank_code, bank_name, branch_code, branch_name, account_no, account_name, updated_at, updated_by, updated_via)`、`hr_bank_account_changes(id, employee_id, changed_at, changed_by, via, acknowledged_at, acknowledged_by)` 與 `hr_bank_directory(bank_code, branch_code, bank_name, branch_name; PK 兩碼)`。前兩張與身分證字號一樣進可攜備份；`hr_bank_directory` 是可重新下載的官方清單，列在 `EPHEMERAL_TABLES`，不進備份。清單的下載狀態沿用 `hr_official_update_state` 的 `key='bank:directory'`。

`0106_hr_legal_change_proposals.sql`（V0.33.34）新增 `hr_legal_change_proposals(id, law_key, title, summary, legal_source, changes_json（json_valid 陣列）, proposed_by, proposed_at, status pending/applied/rejected, decided_by(app_members.id，無 FK), decided_at, decision_note)`，進可攜備份；並重建 `app_member_module_access` 的 `module_code` CHECK 加入 `HR_LEGAL_CONFIRM`（保留既有授權）。

`0107_item_wholesale_condition.sql`（V0.33.39）重建 `item_wholesale_prices`：新增 `condition TEXT NOT NULL DEFAULT ''`（≤200 字），唯一鍵改為 `UNIQUE(item_id, condition, unit)`；`unit` 是真正的銷售單位（基本單位或單位換算單位）。舊資料 `unit` 不是基本單位也不是換算單位者，文字搬到 `condition`，`unit` 設為基本單位。

`0108_hr_legal_schedules.sql`（V0.33.46）新增 `hr_legal_schedules(key PK（1～60 字）, law_key（GLOB 'law:*'）, effective_date（NULL 或 YYYY-MM-DD）, updated_at, updated_by)`，種子 `gender-equality-2026`／`law:gender`／施行日期 NULL；NULL＝照舊規定，填日期後事件日期在該日以後的假單改用新規定（規則在 `shared/hr-legal-schedule.ts`）。另新增假別 `hr_leave_types` 「育」育兒假（sort 19、法定、每事件 60 日、不給薪），施行日期填上前不開放申請。

`0111_stocktake_manual_records.sql`（V0.33.54）新增 `stocktake_manual_records`：`id`、`record_date`（YYYY-MM-DD）、`sheet_no`（選填，最多 40 字）、`content`（盤點內容，自由文字，最多 2000 字）、`first_person`／`recount_person`（選填自由文字，最多 40 字）、`note`（選填，最多 500 字）、`created_by`／`created_name`／`created_at`、`updated_by`／`updated_at`。與 ERP 歸檔的 `stocktake_records` 分開（後者有 NOT NULL 的 ERP 欄位與 UNIQUE(sheet_no, source_created_at)，SQLite 無法安全放寬）；列表依 (日期, 來源, id) 倒序合併。新增／修改／刪除各寫一筆 `stocktake_record` 異動（`stocktake.manual_record_created|updated|deleted`，含前後內容）。納入可攜備份。

`0113_store_order_ordering_links.sql`（V0.34.3）新增 `store_order_ordering_links`：`id`、`store_order_id`（FK 門市訂購，CASCADE）、`store_order_line_id`（FK 訂購品項，**UNIQUE**，CASCADE）、`ordering_order_id`（FK 叫貨單，CASCADE）、`ordering_line_id`（FK 叫貨明細，CASCADE）、`quantity`（本次加進叫貨明細的數量，>0）、`created_at`、`created_by`。一個訂購品項只連一次（「已加入」）；叫貨明細被刪、草稿被刪或作廢（尚未送出）時連結隨之消失，品項可再加入，但**已加進叫貨單的數量不會回扣**，由使用者自行處理。修改門市訂購會重建其品項，連結一併消失；取消門市訂購不動叫貨草稿（叫貨人員從備註看到客人）。納入備份。

`0110_application_display_order.sql`（V0.33.52）新增 `application_display_order`：`application_id`（PK）、`position`（1–100，UNIQUE）、`updated_at`、`updated_by`。只存側欄「工具」中網頁 App 的順序（超級管理員拖拉設定）；未列入的 App 排在後面、依名稱排序；整份清單在單一 D1 batch 取代並寫 `application_order.updated` 異動。納入備份；CYID 不變。

`0109_item_photos.sql`（V0.33.47）新增 `item_photos`：`item_id`（FK items，ON DELETE CASCADE）、`position`（1–3）、`file_id`（UNIQUE，R2 物件 id）、`width`、`height`、`bytes`、`thumb_bytes`、`created_at`、`created_by`、`created_by_name`；主鍵 `(item_id, position)`。只存中繼資料並納入可攜備份；JPEG 本體在私有 R2 `ITEM_FILES`（`items/<itemId>/<fileId>.jpg`、`…-thumb.jpg`），不在備份內。

`0114_worklog_return_and_types.sql`（V0.34.11）：`work_logs` 新增 `returned_by`（FK `app_members`）、`returned_at`、`return_reason`（三者同時有值，且只允許在 `status_code='created'`；重新送出清除，歷程在異動紀錄）；新增 `work_log_types`（`id`、`code` UNIQUE、`name`、`sort_order`、`is_active`、`updated_at`、`updated_by`），為設定中的「日誌類型」，`work_logs.type_code` 存代碼（不設 FK，保留舊值）。不種任何營運值。兩者皆納入備份。

`0115_worklog_platform_multi_color.sql`（V0.34.13）：新增 `work_log_entry_platforms`（`work_log_entry_id` FK `work_log_entries` ON DELETE CASCADE、`work_log_platform_id` FK `work_log_platforms` ON DELETE RESTRICT、`sort_order`；UNIQUE(entry, platform)），工作項目的平台以此表為準；`work_log_entries.platform_id` 保留，寫入第一個選取的平台（無平台為 NULL），只有在沒有任何關聯列時才讀它（migration 與部署之間舊版寫入的資料）。`work_log_platforms` 新增 `color`（`#rrggbb` 或 NULL）。不種任何營運值。納入備份。

`0116_customer_erp_sync.sql`（V0.34.22）：`customers` 新增 `erp_profile_json`（ERP 客戶非空欄位 JSON，`json_valid`）、`erp_synced_at`（最後一次由 ERP 寫入；非 NULL 表示由 ERP 管理）、`erp_missing_since`（ERP 已刪除，平常不列出，資料保留）與索引 `idx_customers_erp_sync_range`；新增 `customer_erp_sync_runs`（客戶全量同步紀錄，`kind='CUSTOMER_SYNC'`，每日一筆排程、同時只跑一筆）與 `customer_erp_sync_pages`（暫存，同步結束即清，不納入備份）；重建 `erp_item_queries`：`query_type` 加 `CUSTOMER_SYNC`，`item_sync_run_id` 改為通用背景工作編號（移除指向 `item_erp_sync_runs` 的 FK），7 個索引照舊。

`0117_customer_erp_sync_codes.sql`（V0.34.29）：`regions` 新增 `CYX` 嘉義縣/市（南部）、`NET` 網路與 `INTL` 國際（新區域 `OTHER` 其他），對應 ERP 通路別 CYI／E／INT；`customer_erp_sync_runs` 新增 `codes_json`（成功同步時目前 ERP 客戶的業務人員／型態別／通路別各代號、客戶數與是否對得到網站成員／客戶分類／地區，`json_valid`）。

`0118_supplier_erp_sync.sql`（V0.34.30）：新增 `suppliers`（ERP 供應廠商主檔：`supplier_no` UNIQUE、`short_name`、`full_name`、`tax_id`、`erp_profile_json`（非空 ERP 欄位，`json_valid`）、`erp_synced_at`、`erp_missing_since`（ERP 已刪除）、`site_note`（網站備註，最多 1000 字）、`revision`、`updated_at`、`updated_by`）與索引 `idx_suppliers_erp_sync_range`；新增 `supplier_erp_sync_runs`（全量同步紀錄，`kind='SUPPLIER_SYNC'`）與 `supplier_erp_sync_pages`（暫存，不備份）；重建 `erp_item_queries`：`query_type` 加 `SUPPLIER_SYNC`，7 個索引照舊。供應商只由同步建立，與叫貨的廠商 `ordering_sources` 無關聯。

`0119_backup_parts.sql`（V0.34.32）：新增 `backup_chunks`（備份匯出與隔離還原的暫存 JSON 片段，主鍵 `backup_id, seq`，用完即清）與 `backup_rehearsals`（一次隔離還原驗證的階段、進度、當日寫入筆數與可再繼續的時間；索引 `idx_backup_rehearsals_active`），兩者都不備份；`backup_sets` 新增 `format_version`（2 = 單一 data.json，3 = 分檔）、`part_count`、`manifest_json`（進行中才有）；`backup_copies` 新增 `uploaded_parts`、`verified_parts`。

`0120_item_category_groups.sql`（V0.34.35）：新增 `item_category_groups(prefix PK 一碼, name 1–10 字, updated_at, updated_by→app_members ON DELETE SET NULL)`，種子 7 筆（A–G）。商品大類只影響商品清單篩選的分組，不改商品資料；ERP 有但表內沒有的開頭，畫面先顯示代號。

`0121_list_snapshots.sql`（V0.34.41）新增 `list_snapshots(kind, part, built_at, row_count, body)`：商品、客戶的精簡清單，由 `items`、`customers` 算出，隨時可重做，**不進備份**（`EPHEMERAL_TABLES`）。另建索引 `items(erp_synced_at)`、`customers(updated_at)` 供查變動。清單欄位不得加入成本、價格、電話、地址、聯絡人。

`0122_ordering_source_supplier.sql`（V0.34.43）：`ordering_sources` 新增 `supplier_id`（FK `suppliers`，可空；部分唯一索引 `idx_ordering_sources_supplier`，一家供應商最多一個叫貨廠商）。有值時名稱、付款條件、備註由供應商來；公司內部來源為空。

`0123_item_erp_batches.sql`（V0.34.48）：新增 `item_erp_batches(item_id PK→items ON DELETE CASCADE, rows_json, read_at)`，`rows_json` 為 `[{batchNo,quantity,inDate,expiryDate}]`；`item_erp_warehouses` 新增 `last_count_date`、`last_in_date`、`last_out_date`。

`0127_receipt_bounce.sql`（V0.35.5）：`finance_receipt_notices` 新增 `bounce_count`、`replaces_id`（FK 自己，部分唯一索引 `idx_finance_receipts_replaces`）；`finance_receipt_events.action` 多 `represent`。

`0128_item_vendor_codes.sql`（V0.35.7）：新增 `item_vendor_codes(item_id→items CASCADE, source_id→ordering_sources CASCADE, vendor_item_code, vendor_item_name, updated_at, PK(item_id, source_id))`，兩欄不可同時空白，索引 `idx_item_vendor_codes_source`；`ordering_vendor_items` 的 `CODE` 列有對應商品者搬入後刪除，其餘（`NAME`、商品尚未同步）保留。

`0126_erp_missing_reviews_finance_settings.sql`（V0.35.4）：`erp_missing_reviews`（ERP 同步查不到、等超級管理員決定的商品／客戶／供應商，每筆一列；標為已刪除或 ERP 又查得到就刪列）、`finance_settings`（固定一列，結帳單與收款單的單別）。Migration 不帶任何單別。

`0125_receipt_bank_branch.sql`（V0.35.3）：`finance_receipt_notices` 新增 `bank_code`、`branch_code`、`branch`、`receipt_no` 與部分索引 `idx_finance_receipts_last_bank`；新增 `hr_bank_directory_lists(bank_code, bank_name PK, branch_count, options_json)`，是官方清單整理好的選單：代碼、名稱空白的一列是全部銀行，其他每家銀行一列是它的分行，下載時一起更新。

`0129_finance_settlement.sql`（V0.35.10）：`finance_receipt_notices` 加 `bills_json`、`difference_as`、`erp_check`、`erp_left`；`finance_receipt_events.action` 多 `difference`；`finance_payables` 加 `tax`、`vouchers_json`；`finance_payable_marks.mark` 改為 `RECONCILED`／`PAID`／`TAIPEI`（原 `PLANNED` 轉 `RECONCILED`）；`finance_settings` 加 `separate_suppliers_json`；`erp_item_queries.query_type` 多 `PAYABLE`、`BATCH_STOCK`（後者預留）。

`0131_erp_sync_schedules.sql`（V0.35.12）：`erp_sync_schedules(kind PK, start_time, updated_at, updated_by)` 存客戶、供應商、未收款、應付帳款、商品全量的每天開始時間，沒有列就用程式預設；庫別輪替的時間與個數仍在商品同步設定。`erp_sync_times` 每次同步結束記一筆實際起訖，保留 90 天，給時間估計用。同版起，叫貨草稿與尚未確認班表的自動儲存不寫 `audit_events`；送出時記一筆品項數、數量、備註。

`0132_member_navigation_orders.sql`（V0.35.13）：`member_navigation_orders(member_id PK, business_keys_json, updated_at)` 存每個人左邊目錄「業務模組」的順序；沒有紀錄用預設順序。只影響顯示，不給權限，不記異動。

`0130_customer_erp_codes.sql`（V0.35.11）：沒有客戶使用時刪除 `regions` 的 `CYX`；新增 `erp_salesperson_codes(code PK, name, member_id→app_members ON DELETE CASCADE, updated_at, updated_by)`，`name` 與 `member_id` 必填其中一個。沒有種子，資料由 客戶設定 › 業務代號 維護。

`0124_finance.sql`（V0.35.0）：`finance_erp_snapshots`（兩種 ERP 複本的更新狀況）、`finance_receivables`（一位客戶一列）、`finance_payables`（一張應付單一列）是可重做的 ERP 複本；`finance_payable_marks`、`finance_receipt_notices`、`finance_receipt_events` 是人工資料。`app_member_module_access` 加三個財務權限代碼。規則見 `FINANCE_MODULE_CONTRACT.md`。

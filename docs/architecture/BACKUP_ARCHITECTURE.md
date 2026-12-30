# CY Backup Architecture

> Scope: shared provider-neutral backup/recovery architecture used by CY Web and reusable by other CY-family applications. Application-specific migration/cutover status belongs in each application's own repository/TODO, not in this architecture contract.

## 1. Target topology

```text
Application D1 (live authoritative data)
        ↓
App-specific BackupService
        ↓ export once
Portable CYBackupSet
        ↓
CY Backup storage orchestration
        ├─ R2  — daily operational backup / routine restore
        └─ GCS — lower-frequency cross-cloud disaster recovery
```

D1 remains the live authoritative database after application cutover. R2 and GCS are backup targets, not live synchronization stores.

The derived public `program_catalog_state` singleton is explicitly excluded from portable business data; adding or populating this cache leaves existing business snapshots compatible. Other unknown tables still fail schema coverage checks. `0007_retired_entity_ids` is the fixed portable package format code stored in `backup_sets.schema_version`, not the database's migration level (that is the manifest's `schemaMigration`, V0.9.81). The program catalog (03:00 Taiwan) and the backup (03:30 Taiwan) are separate jobs dispatched by the single CY Web cron; enabling one does not enable the other.

### CY Web schema level and migrations (V0.9.81)

- A CY Web package written since V0.9.81 is `formatVersion 2`. Its manifest records `schemaMigration`: the last migration of the source database (for example `0045_ordering_draft_item_index`). The `schemaSha256` of the DDL is still written, for information only.
- A restore maps data by table and column name into a target that must match this code exactly (every table, every column).
  - A table the backup lacks restores empty. A column it lacks takes the database default, exactly as the migration gave existing rows.
  - A table or column the target does not have is refused, never dropped. A backup from a newer migration than the code is refused.
  - At the same migration the tables and columns must match exactly.
  - Reconciliation reads everything back and compares each table the backup had, over the backup's own columns.
- **Per migration**:
  - Bump `CURRENT_MIGRATION` in `worker/backup/portable-backup.ts`. A test checks that it equals the last file in `migrations/`.
  - Keep `schema-columns.ts` in step; this is already checked against the migration chain.
  - Add an entry to `UPGRADES` only when the migration changes what existing data means (moves, renames, drops or recomputes values, such as `0036` computing `list_sequence`). New tables, new columns with a default, indexes and wider checks need nothing.
  - No schema fingerprints are pinned any more, and LF/CRLF layouts no longer matter.
- Since V0.34.32 (0119) packages are `formatVersion 3` (section 4). The migration level and the mapping by name are unchanged. An `UPGRADES` entry after `0119` must also name every table its `apply` reads or writes in `tables`: only those tables are loaded into the Worker, everything else stays inside D1.
- `formatVersion 1` packages (before V0.9.81) are still restored. `worker/backup/legacy-v1.ts` recognises every deployed v1 fingerprint, applies the historical upgrades to bring the data to the 0045 layout (`v1-columns-0045.ts`), and the name-based restore continues from there. Both files are frozen.

## 2. Recovery tiers

### R2 — operational tier

Purpose:

- routine daily backup;
- normal in-app restore source while Cloudflare is healthy;
- short operational recovery window;
- provider-local access from Workers.

Policy:

- schedule: daily via the existing five-minute cron, 03:30–05:55 Taiwan time except 04:00 (reserved for HR);
- one tick does one bounded step: about 8 MB of work, where an uploaded byte counts twice and a verified byte once. R2 first, then GCS on replication days. More data means more steps, not a larger step. A tick with nothing left to do is only a few reads;
- the step size is set by the Worker's CPU time on the free plan. At 18 MB a night takes 7 ticks, or 14 with GCS, out of 29 (simulated 2026-12-27). About 40 MB still finishes in one GCS night; a copy that does not finish goes on the next night;
- manual and pre-restore backups use the same steps. The page asks for the next step while it is open; the nightly run finishes one whose page was closed;
- progress is stored per file in the catalog (`uploaded_parts`, `verified_parts`). `manifest.json` is uploaded last, so a copy with a manifest always has every file. A copy is `verified` only after every file and the manifest were read back with the right digest. There is no total size or row limit;
- a claim expires after ten minutes and the next step goes on from the saved file. A step cut off twice in a row does a single file, and then the copy fails, so it cannot hold up later nights. If no usable copy survives, allow one new same-day export under a distinct retry key. Replication retries use the staged snapshot or the verified R2 copy, never a new export. During an R2 upload outage, try GCS directly when scheduled;
- after 06:00 the next Super Admin reminder refresh reports unverified copies for the latest recorded daily and cross-cloud runs in the last week. This is an in-app notice, not an email or a missing-cron monitor;
- application retention: 30 rolling days of verified backup copies;
- read-back verification required after upload;
- normal restore selection prefers R2 when an equivalent valid copy exists.

### GCS — cross-cloud DR tier

Purpose:

- independent recovery source when Cloudflare/R2 is unavailable, compromised or otherwise unsuitable as the only recovery source;
- longer history outside the Cloudflare provider boundary.

Policy:

- scheduled replication days: Wednesday and Sunday, Taiwan local date;
- retention: 26 rolling weeks / 182 days;
- receives the exact same already-created portable backup-set bytes as the logical R2 backup;
- must never trigger a second D1 export for the same logical backup;
- manual/high-risk/pre-restore safety backup requests both providers regardless of weekday.

Expected normal scheduled RPO characteristics:

```text
R2 operational RPO       < 24 hours
GCS cross-cloud DR RPO   <= about 4 days
```

## 3. Logical backup identity

A logical backup is provider-neutral:

```text
backupId = one application backup event
```

One `backupId` can have multiple provider-copy states:

```text
R2 copy   verified / failed / pending / absent
GCS copy  verified / failed / pending / absent
```

Provider copies of one logical backup share the same portable payload/manifest bytes when both exist. User-facing history lists one logical backup once, with provider-copy health beneath it.

## 4. Portable package contract

Shared layout:

```text
<app-scope>/<backup-id>/
├─ manifest.json
├─ data-0001.json
├─ data-0002.json
└─ …
```

CY Web packages before V0.34.32 (and the other application's packages) hold one `data.json` instead.

Shared outer format:

```text
format        CYBackupSet
formatVersion 1 / 2 = one data.json, 3 = many data files
```

Required manifest semantics:

```text
format
formatVersion
backupId
appId
appVersion
schemaVersion
createdAtUtc
sourceDatabaseEngine
workspaceScope / tenant scope when applicable
recordCounts
totalRecordCount
dataObjectName              (formats 1 and 2)
dataSha256                  (formats 1 and 2)
dataByteLength              (formats 1 and 2)
parts[]                     (format 3: name, SHA-256, byte length and record count of each file)
```

### CY Web format 3 (V0.34.32, migration 0119)

- One D1 transaction turns every table into JSON chunks of about 256 KB in `backup_chunks`. That is the only export; the Worker never parses rows, it joins chunks into files of about 1 MB, hashes and uploads them.
- No file is larger than 1,950,000 bytes, because a restore sends each file back to D1 as one value and D1 refuses values over 2,000,000 bytes. A row larger than a chunk is alone in its chunk.
- `backup_chunks` and `backup_rehearsals` are working data and are not backed up. Chunks are deleted when both copies are settled; an older verified R2 copy can still feed a missing GCS copy.
- Each table keeps its record count in the manifest, and each file its own digest, so a damaged file is found without reading the others. The catalog keeps the digest of `manifest.json`, which stands for all of them.

`data.json` remains application-specific. The shared contract is the outer package/integrity contract, not a requirement for identical application schemas.

Provider-specific copy state, bucket IDs, object generations, bindings or credential metadata must not mutate the portable manifest.

## 5. Export once / replicate exact bytes

Required sequence:

```text
export application D1 once
→ serialize the data file(s) once
→ SHA-256 (exact bytes of each file)
→ build manifest.json once
→ create logical backupId
→ store + read-back verify R2
→ when GCS policy applies:
     replicate the same data + manifest.json bytes
     → read-back verify GCS
→ apply provider-specific retention
```

A failed GCS copy is retried from the already-created backup set. It must not query/export D1 again while pretending to be the same backup event.

## 6. BackupStorageProvider contract

Required common boundary:

```text
BackupStorageProvider
- putObject(key, bytes, metadata)
- getObject(key)
- listObjects(prefix)
- deleteObject(key, versionToken?)
```

Normalize provider metadata into portable fields such as:

```text
key
byteSize
timeCreated
versionToken?  // opaque provider token when applicable
```

Domain/orchestration code must not branch on GCS- or R2-specific token semantics.

## 7. Responsibility split

### App-specific BackupService

Owned by each application:

- application D1 export;
- deterministic serialization;
- application schema/version compatibility;
- portable manifest generation;
- record-count/domain validation;
- user authorization;
- Super Admin restriction where required;
- double-confirmation restore;
- application-specific restore ordering/writes;
- application audit evidence.

### BackupStorageProvider

Owned by provider adapter:

- object put/get/list/delete;
- provider authentication/binding mechanics;
- provider metadata/error normalization;
- read-back object access needed by integrity verification.

It does not know application tables, business roles or restore ordering.

### Shared CY Backup orchestration

Reusable infrastructure may own:

- provider adapters;
- provider-copy catalog;
- exact-byte storage verification;
- R2 → GCS replication;
- retention execution;
- storage health/retry state;
- app-scoped dataset routing.

Shared storage orchestration must not perform application D1 restore writes by itself.

## 8. Isolation boundary

Isolation is mandatory at logical and resource/credential levels.

### Logical isolation

- every package identifies its `appId`;
- listing/replication/recovery operations are scoped to the authenticated/authorized application;
- a caller cannot cross scope merely by changing an `appId` parameter.

### Resource / credential isolation

Each application uses app-scoped storage resources/bindings and least-privilege credentials. Do not share one broad credential across CY applications merely because storage orchestration is reusable.

Production bucket names, service-account payloads, tokens and exact resource identifiers remain deployment-private and must not be committed to this Public repository.

## 9. Logical catalog

Preferred semantics separate logical backup identity from provider copies:

```text
backup_sets
  backup_id
  app_id
  created_at
  app_version
  schema_version
  data_sha256
  data_byte_length
  record_count
  trigger_kind

backup_copies
  backup_id
  provider
  status
  verified_at
  storage_prefix
  version_token
  last_error
```

Exact table ownership may initially be app-local and later move behind shared orchestration. The user-facing meaning remains one logical backup with zero or more provider copies.

## 10. Retention rules

Application policy:

```text
R2  = 30 days
GCS = 182 days / 26 weeks
```

Rules:

- only verified copies count as recoverable;
- retention cleanup runs only after a new copy is successfully verified;
- cleanup failure does not invalidate the newly verified copy;
- a copy needed as pending replication source remains protected until replication resolves;
- provider lifecycle rules, if used, are secondary safety guards with thresholds longer than application retention;
- architecture/provider migration must not perform destructive bulk cleanup before replacement recovery acceptance.

## 11. Restore selection

Normal application restore flow:

```text
logical backup list
→ verify app scope + schema compatibility
→ prefer verified R2 copy
→ fallback to verified GCS copy of same backupId
→ load bytes
→ verify portable integrity
→ application-specific restore validation
→ required confirmation/authorization
→ controlled D1 restore
→ reconciliation + Audit
```

CY Web restores in steps, each resumable (`worker/backup/restore.ts`, `rehearsal.ts`):

```text
safety backup of the live database on R2 and GCS
→ load: each file, checked against its digest, becomes chunks in the target's own backup_chunks
→ apply: D1 inserts the chunks, parents before children, foreign keys on
→ reconcile: D1 compares every row and column with the chunks, then the totals
→ completed + Audit
```

- The target must be empty; this is checked again inside the first writing transaction. From then on the target belongs to that backup and cannot be reused, also after a failure.
- The D1 Free plan stops all writes of the account after 100,000 written rows a day (reset at 08:00 Taiwan time), and every index entry counts. One rehearsal uses at most 60,000 a day, then waits for the next day, so daily work and syncs keep their share. At the size of December 2026 (about 32,000 records) a full restore is estimated at a little over 100,000 written rows, so it spreads over two days. In a real disaster the budget can be raised or a paid plan used for the day; the steps are the same.
- Old one-file packages are read whole into the Worker, as before, within their old limit of 24 MiB and 100,000 records, and then follow the same steps.

GCS remains the independent recovery source for provider-wide Cloudflare disaster scenarios.

## 12. Migration / compatibility principles

When an application adopts or changes this architecture:

- preserve its last accepted backup/restore path until the replacement path passes application-specific acceptance;
- introduce format/provider changes additively and version compatibility explicitly;
- do not rewrite old accepted backup objects in place merely to attach new provider metadata;
- do not destructively change backup format and storage provider at the same instant without a tested compatibility path;
- keep rollback to the last accepted topology during the migration acceptance window;
- application-specific phase names, version numbers, current provider state and cutover dates belong in that application's own repository/status tracker, not here.

## 13. Acceptance matrix

A tiered/shared implementation is not complete until the applicable application proves:

1. one D1 export creates one logical `backupId`;
2. R2 read-back SHA-256/byte-length/record-count verification passes;
3. GCS copy of the same logical backup has identical portable bytes/digests;
4. forced GCS copy failure does not invalidate a valid R2 backup;
5. GCS retry does not re-export D1;
6. retention follows the 30-day R2 / 26-week GCS policy;
7. one logical backup is displayed once even when multiple provider copies exist;
8. R2-unavailable restore can fall back to a valid GCS copy;
9. cross-app listing/access is rejected;
10. pre-existing accepted backup formats remain readable for their declared compatibility window;
11. migration rollback remains possible until explicit cutover acceptance;
12. shared storage orchestration cannot perform application D1 restore writes on its own.

CY Web writes the shared outer `CYBackupSet` as `formatVersion 3` and reads 1 to 3. CYAccountingWeb currently preserves its already-accepted app-specific outer format during its governed migration; sharing storage/manifest concepts does not make the two applications' payloads or restore readers interchangeable.

Current per-application implementation progress is intentionally excluded from this document. Use each application's current `main`/`TODO` and deployment-private operational records.

### 商品成本稅別升級（0069，V0.19.0）

CURRENT_MIGRATION 為 0069_item_cost_tax_modes；資料表／備份欄位名稱未變，無新增成本主檔。restore 的既有版本升級鏈將 0069 之前 items.cost_tax_mode 的 none 轉 NULL（待補），不猜為 no_tax；inclusive／exclusive 保留。當前版本明確 no_tax 可完整往返。校驗仍先驗來源 hash／count，再升級並依欄位名還原及對帳。舊 Worker 不認 no_tax，未來回退部署須另核對 schema 相容性，不能只退版本。未執行正式備份／還原或正式 migration。

V0.19.0 Build1的CURRENT_MIGRATION更新為0070_item_cost_margin_permission，授權表欄位及備份表集不變；0069之前none轉NULL的升級仍有效。0070只擴充可接受權限碼，完整保留原授權，不自動產生ITEMS_COST_MARGIN。

### 平台費用與優惠版本（0071，V0.20.0）

CURRENT_MIGRATION為`0071_item_platform_margin_rules`。`item_platform_margin_rules`及`item_platform_margin_rule_versions`均納入可攜備份，欄位platform_id、revision、rules_json、updated_at、updated_by；先還原平台及成員，再還原兩表。完整規則快照保留每版，Audit只記版號。不含AI憑證、第二份商品價格或試算收據。

0070及更早備份升級時兩張新表為空（沿用按欄位補表機制），不補猜費率。測試涵蓋當前完整備份往返及0070備份升級。只新增migration檔及本機驗證，未對正式D1執行。

### 平台品類費率（0072，V0.20.1）

CURRENT_MIGRATION更新為0072_item_platform_fee_categories。納入item_platform_fee_categories(category_id,platform_id)及item_platform_fee_selections(category_id,item_id,platform_id)；恢復時依外鍵順序處理平台／商品、品類鍵、商品選擇。完整費率／名稱仍在既有rules_json及版本快照。

新包驗證完整費率、品類鍵及選擇往返；0071及0070舊包補空新表，不猜品類。舊規則缺categoryFees由服務讀為空清單，不覆寫歷史版本。未對正式D1執行migration或還原。

### 0090–0100 的可攜備份範圍（V0.33.21 現況）

`CURRENT_MIGRATION` 目前為 `0100_erp_official_download`（`worker/backup/portable-backup.ts`；測試要求它等於 `migrations/` 最後一個檔）。這段期間新增並**納入**可攜備份的表：`item_erp_warehouses`、`item_erp_detail_checks`、`item_erp_sync_settings`、`item_erp_sync_runs`（0092）、`hr_employee_files`（只有檔案中繼資料；JPEG 本體在私有 R2 `HR_FILES`，不在備份內）（0093）、`hr_month_closes`（0098）、`contractor_price_history`（0099）以及 0091 的委外驗收／入庫四表；既有表新增的欄位（`items` ERP 欄位、`hr_salary_records`、`hr_salary_item_types.kind`、`hr_shift_types.is_flexible`、`hr_schedule_days.store_support`、`contractors.phone2` 等）依欄位名稱還原，舊備份缺欄時取預設或 NULL。**不納入**（屬暫存／可重建）：`erp_item_queries`（含 `ITEM_SYNC`、`OFFICIAL_DOWNLOAD` 工作）、`item_erp_sync_pages`、`erp_sales_items`／`erp_sales_daily`／`erp_sales_days`（進貨輔助銷售歷史，重跑進貨輔助可重建）。

V0.34.3（0113）：`CURRENT_MIGRATION` 為 `0113_store_order_ordering_links`；新增納入備份的 `store_order_ordering_links`（門市訂購品項與叫貨單品項的連結）。純新增表，不需資料升級；舊備份補空表。

V0.33.54（0111）：`CURRENT_MIGRATION` 為 `0111_stocktake_manual_records`；新增納入備份的 `stocktake_manual_records`（手動新增的盤點紀錄）。

V0.33.52（0110）：`CURRENT_MIGRATION` 為 `0110_application_display_order`；新增納入備份的 `application_display_order`（側欄「工具」順序）。

V0.33.47（0108）：`CURRENT_MIGRATION` 為 `0109_item_photos`；新增納入備份的 `item_photos`（只有中繼資料；JPEG 本體在私有 R2 `ITEM_FILES`，不在備份內）。

V0.34.11（0114）：`CURRENT_MIGRATION` 為 `0114_worklog_return_and_types`；新增納入備份的 `work_log_types`（日誌類型），`work_logs` 多 `returned_by`／`returned_at`／`return_reason`。只新增資料表與可空欄位，不需資料升級；舊備份補空表、欄位為 NULL。

V0.34.13（0115）：`CURRENT_MIGRATION` 為 `0115_worklog_platform_multi_color`；新增納入備份的 `work_log_entry_platforms`，`work_log_platforms` 多可空欄位 `color`。0115 之前的備份還原時，依 `work_log_entries.platform_id` 產生平台關聯（與 migration 相同的複製）；`color` 為 NULL。

V0.34.22（0116）：`CURRENT_MIGRATION` 為 `0116_customer_erp_sync`；`customers` 多三個可空欄位 `erp_profile_json`／`erp_synced_at`／`erp_missing_since`，新增納入備份的 `customer_erp_sync_runs`；`customer_erp_sync_pages` 為暫存，不備份。舊備份三欄為 NULL，客戶視為網站自建，下次同步依客戶代號併入。

V0.34.29（0117）：`CURRENT_MIGRATION` 為 `0117_customer_erp_sync_codes`；`regions` 多 3 筆種子（23 `CYX` 嘉義縣/市、24 `NET` 網路、25 `INTL` 國際），`customer_erp_sync_runs` 多可空欄位 `codes_json`。0117 之前的備份還原時補上缺少的 3 個地區；`codes_json` 為 NULL。

V0.34.30（0118）：`CURRENT_MIGRATION` 為 `0118_supplier_erp_sync`；新增納入備份的 `suppliers` 與 `supplier_erp_sync_runs`；`supplier_erp_sync_pages` 為暫存，不備份。0118 之前的備份沒有供應商，還原後由下次同步補齊。

V0.34.48（0123）：`CURRENT_MIGRATION` 為 `0123_item_erp_batches`；新增納入備份的 `item_erp_batches`，舊備份還原後為空，由下次輪替補齊。

V0.35.5（0127）：`CURRENT_MIGRATION` 為 `0127_receipt_bounce`；收款通知多跳票次數、補收的原票。

V0.35.7（0128）：`CURRENT_MIGRATION` 為 `0128_item_vendor_codes`；新增納入備份的 `item_vendor_codes`，舊備份還原後為空，廠商資料仍在 `ordering_vendor_items`，下次叫貨寫入時搬過去。

V0.35.4（0126）：`CURRENT_MIGRATION` 為 `0126_erp_missing_reviews_finance_settings`；`erp_missing_reviews`、`finance_settings` 都列入備份。

V0.35.3（0125）：`CURRENT_MIGRATION` 為 `0125_receipt_bank_branch`；收款通知多銀行代碼、分行，`hr_bank_directory_lists` 可重建、列在 `EPHEMERAL_TABLES`。

V0.35.10（0129）：`CURRENT_MIGRATION` 為 `0129_finance_settlement`；收款通知多結帳單與差額，財務設定多分開列的廠商。0124～0128 的備份沒有這些欄位，還原後為預設值；舊標記 `PLANNED` 從未在正式站使用。

V0.35.12（0131）：`CURRENT_MIGRATION` 為 `0131_erp_sync_schedules`；新增納入備份的 `erp_sync_schedules`、`erp_sync_times`。較早的備份沒有這兩張表，還原後用預設時間。

V0.35.13（0132）：`CURRENT_MIGRATION` 為 `0132_member_navigation_orders`；新增納入備份的 `member_navigation_orders`。較早的備份沒有這張表，還原後用預設順序。

V0.35.11（0130）：`CURRENT_MIGRATION` 為 `0130_customer_erp_codes`；`regions` 種子少一筆（23 `CYX`），新增納入備份的 `erp_salesperson_codes`。0130 之前的備份沒有這張表，還原後是空的；備份裡沒有客戶使用的 `CYX` 一併移除。

V0.35.0（0124）：`CURRENT_MIGRATION` 為 `0124_finance`。`finance_erp_snapshots`、`finance_receivables`、`finance_payables` 是 ERP 複本，列在 `EPHEMERAL_TABLES`；標記、收款通知與往來紀錄納入備份。通知照片在 R2，不在備份內。

V0.34.43（0122）：`CURRENT_MIGRATION` 為 `0122_ordering_source_supplier`；`ordering_sources` 多 `supplier_id`，舊備份還原後為空。

V0.34.32（0119）：`CURRENT_MIGRATION` 為 `0119_backup_parts`；備份改為分檔（`formatVersion 3`，見第 4 節）。新增 `backup_chunks`、`backup_rehearsals` 都是暫存或進度，不備份；`backup_sets`／`backup_copies` 多進度欄位。不需資料升級；舊的單檔備份照舊可還原。

V0.34.35（0120）：`CURRENT_MIGRATION` 為 `0120_item_category_groups`；新增納入備份的 `item_category_groups`。0120 之前的備份沒有這張表，還原後保留種子的 7 個名稱，不需資料升級。

V0.34.41：`list_snapshots` 為可重做的暫存表，列在 `EPHEMERAL_TABLES`，匯出不含、還原後第一次打開頁面時自動重做。

V0.36.0（0133）：`CURRENT_MIGRATION` 為 `0133_sales_orders_v2`。舊的銷售工單兩張表沒有資料，還原 0133 之前的備份時略過；新增納入備份的 `sales_order_settings`。

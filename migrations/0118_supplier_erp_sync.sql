-- V0.34.30 供應商由高雄 ERP（PURI01）同步（使用者 2026-12-27：叫貨模組分「叫貨」「供應商」兩個頁籤）。
-- 1. suppliers：ERP 供應廠商主檔，只由同步建立；erp_profile_json＝ERP 全部欄位（只存非空值），
--    erp_missing_since 非空＝ERP 已刪除（資料保留，再出現就自動恢復）。site_note 是網站自己的備註。
--    叫貨的廠商（ordering_sources）不受影響：同步的供應商不會出現在叫貨的廠商，也不會建立草稿
--    （使用者 2026-12-27：「並不是所有廠商都需要放在叫貨這邊創建草稿 這件事很重要」）。
-- 2. supplier_erp_sync_runs／supplier_erp_sync_pages：仿 customer_erp_sync_*。
-- 3. erp_item_queries 重建：query_type 加 SUPPLIER_SYNC，其餘與 0116 相同。
CREATE TABLE suppliers (
  id INTEGER PRIMARY KEY,
  supplier_no TEXT NOT NULL UNIQUE CHECK(length(supplier_no) BETWEEN 1 AND 40),
  short_name TEXT NOT NULL,
  full_name TEXT,
  tax_id TEXT,
  erp_profile_json TEXT NOT NULL CHECK(json_valid(erp_profile_json)),
  erp_synced_at TEXT NOT NULL,
  erp_missing_since TEXT,
  site_note TEXT NOT NULL DEFAULT '' CHECK(length(site_note) <= 1000),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES app_members(id) ON DELETE SET NULL
);
CREATE INDEX idx_suppliers_erp_sync_range ON suppliers(supplier_no COLLATE NOCASE,id) WHERE erp_missing_since IS NULL;

CREATE TABLE supplier_erp_sync_runs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('SUPPLIER_SYNC')),
  trigger_type TEXT NOT NULL CHECK(trigger_type IN ('scheduled','manual')),
  scheduled_day TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  status TEXT NOT NULL CHECK(status IN ('running','succeeded','failed')),
  read_count INTEGER NOT NULL DEFAULT 0,
  added_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  retired_count INTEGER NOT NULL DEFAULT 0,
  restored_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  UNIQUE(kind,scheduled_day)
);
CREATE UNIQUE INDEX idx_supplier_erp_sync_running ON supplier_erp_sync_runs(kind) WHERE status='running';
CREATE INDEX idx_supplier_erp_sync_recent ON supplier_erp_sync_runs(started_at DESC,id DESC);

CREATE TABLE supplier_erp_sync_pages (
  run_id TEXT NOT NULL REFERENCES supplier_erp_sync_runs(id) ON DELETE CASCADE,
  lower_code TEXT NOT NULL,
  upper_code TEXT NOT NULL,
  codes_json TEXT NOT NULL CHECK(json_valid(codes_json)),
  PRIMARY KEY(run_id,lower_code)
);

CREATE TABLE erp_item_queries_next (
  id TEXT PRIMARY KEY,
  owner_member_id INTEGER,
  item_no TEXT NOT NULL CHECK(length(item_no) BETWEEN 1 AND 40),
  status TEXT NOT NULL CHECK(status IN ('QUEUED','RUNNING','DONE','NOT_FOUND','FAILED','EXPIRED')),
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  started_at TEXT, completed_at TEXT, elapsed_ms INTEGER, claim_hash TEXT,
  fields_json TEXT CHECK(fields_json IS NULL OR json_valid(fields_json)),
  warehouses_json TEXT CHECK(warehouses_json IS NULL OR json_valid(warehouses_json)),
  error_code TEXT,error_message TEXT,
  include_history INTEGER NOT NULL DEFAULT 0 CHECK(include_history IN (0,1)),
  history_from TEXT, history_to TEXT,
  batch_managed INTEGER CHECK(batch_managed IN (0,1)),
  batches_json TEXT CHECK(batches_json IS NULL OR json_valid(batches_json)),
  history_json TEXT CHECK(history_json IS NULL OR json_valid(history_json)),
  query_type TEXT NOT NULL DEFAULT 'ITEM_NO'
    CHECK(query_type IN ('ITEM_NO','ITEM_NAME','CUSTOMER_NO','CUSTOMER_NAME','SUPPLIER_NO','SUPPLIER_NAME',
      'PURCHASES','SALES','RECEIVABLE','ORDER','RESTOCK','STOCKTAKE_SYNC','STOCKTAKE_WRITE','ITEM_SYNC','OFFICIAL_DOWNLOAD','CUSTOMER_SYNC','SUPPLIER_SYNC')),
  keyword TEXT,
  items_json TEXT CHECK(items_json IS NULL OR json_valid(items_json)),
  target_code TEXT CHECK(target_code IS NULL OR length(target_code) BETWEEN 1 AND 40),
  receivable_scope TEXT CHECK(receivable_scope IS NULL OR receivable_scope IN ('CUSTOMER','SALESPERSON','ALL')),
  include_cost INTEGER NOT NULL DEFAULT 0 CHECK(include_cost IN (0,1)),
  result_json TEXT CHECK(result_json IS NULL OR json_valid(result_json)),
  progress_stage TEXT CHECK(progress_stage IS NULL OR progress_stage IN ('REPORT','STOCK')),
  progress_done INTEGER CHECK(progress_done IS NULL OR progress_done>=0),
  progress_total INTEGER CHECK(progress_total IS NULL OR progress_total>=0),
  not_before TEXT,
  item_sync_run_id TEXT,
  FOREIGN KEY(owner_member_id) REFERENCES app_members(id) ON DELETE RESTRICT
);
INSERT INTO erp_item_queries_next(
  id,owner_member_id,item_no,status,created_at,expires_at,started_at,completed_at,elapsed_ms,claim_hash,
  fields_json,warehouses_json,error_code,error_message,include_history,history_from,history_to,
  batch_managed,batches_json,history_json,query_type,keyword,items_json,target_code,receivable_scope,
  include_cost,result_json,progress_stage,progress_done,progress_total,not_before,item_sync_run_id)
SELECT id,owner_member_id,item_no,status,created_at,expires_at,started_at,completed_at,elapsed_ms,claim_hash,
  fields_json,warehouses_json,error_code,error_message,include_history,history_from,history_to,
  batch_managed,batches_json,history_json,query_type,keyword,items_json,target_code,receivable_scope,
  include_cost,result_json,progress_stage,progress_done,progress_total,not_before,item_sync_run_id
FROM erp_item_queries;
DROP TABLE erp_item_queries;
ALTER TABLE erp_item_queries_next RENAME TO erp_item_queries;
CREATE INDEX idx_erp_query_queue ON erp_item_queries(status,created_at);
CREATE INDEX idx_erp_query_retention ON erp_item_queries(completed_at);
CREATE INDEX idx_erp_item_query_type ON erp_item_queries(query_type,created_at);
CREATE INDEX idx_erp_query_owner ON erp_item_queries(owner_member_id,created_at);
CREATE INDEX idx_item_erp_sync_jobs ON erp_item_queries(item_sync_run_id,status);
CREATE INDEX idx_erp_query_priority ON erp_item_queries(status,(item_sync_run_id IS NOT NULL),created_at,id);
CREATE UNIQUE INDEX idx_erp_official_download_pending ON erp_item_queries(json_extract(keyword,'$.url'))
  WHERE query_type='OFFICIAL_DOWNLOAD' AND status IN ('QUEUED','RUNNING');

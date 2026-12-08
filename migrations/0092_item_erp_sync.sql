-- ERP owns the Kaohsiung item profile. Existing item IDs and website columns are preserved.
ALTER TABLE items ADD COLUMN erp_barcode TEXT;
ALTER TABLE items ADD COLUMN erp_category_code TEXT;
ALTER TABLE items ADD COLUMN erp_category_name TEXT;
ALTER TABLE items ADD COLUMN erp_supplier_code TEXT;
ALTER TABLE items ADD COLUMN erp_supplier_name TEXT;
ALTER TABLE items ADD COLUMN erp_standard_price TEXT;
ALTER TABLE items ADD COLUMN erp_item_attribute TEXT;
ALTER TABLE items ADD COLUMN erp_profile_json TEXT CHECK(erp_profile_json IS NULL OR json_valid(erp_profile_json));
ALTER TABLE items ADD COLUMN erp_synced_at TEXT;
ALTER TABLE items ADD COLUMN erp_missing_since TEXT;
ALTER TABLE items ADD COLUMN planned_item_no TEXT;
CREATE UNIQUE INDEX idx_items_planned_item_no ON items(planned_item_no) WHERE planned_item_no IS NOT NULL;

CREATE TABLE item_erp_warehouses (
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  warehouse_code TEXT NOT NULL,
  warehouse_name TEXT,
  warehouse_kind TEXT,
  location TEXT,
  safety_stock TEXT,
  reorder_point TEXT,
  economic_quantity TEXT,
  read_at TEXT NOT NULL,
  PRIMARY KEY(item_id, warehouse_code)
);

-- Rotation attempts are tracked separately so unchanged ERP master/warehouse rows stay untouched.
CREATE TABLE item_erp_detail_checks (
  item_id INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  checked_at TEXT NOT NULL DEFAULT '',
  attempted_at TEXT NOT NULL DEFAULT '',
  header_checked_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_item_erp_detail_rotation ON item_erp_detail_checks(attempted_at,item_id);
CREATE INDEX idx_item_erp_detail_oldest ON item_erp_detail_checks(checked_at,item_id);
INSERT INTO item_erp_detail_checks(item_id) SELECT id FROM items;

CREATE TABLE item_erp_sync_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  detail_limit INTEGER NOT NULL CHECK(detail_limit BETWEEN 1 AND 1000),
  detail_time TEXT NOT NULL CHECK(length(detail_time)=5)
);

CREATE TABLE item_erp_sync_runs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('ITEM_SYNC','ITEM_DETAIL_SYNC','ITEM_NO')),
  trigger_type TEXT NOT NULL CHECK(trigger_type IN ('scheduled','manual','single')),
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
  work_json TEXT CHECK(work_json IS NULL OR json_valid(work_json)),
  UNIQUE(kind,scheduled_day)
);
CREATE UNIQUE INDEX idx_item_erp_sync_running ON item_erp_sync_runs(kind) WHERE status='running';
CREATE INDEX idx_items_erp_sync_range ON items(item_no COLLATE NOCASE,id) WHERE is_active=1;
CREATE INDEX idx_item_erp_sync_recent ON item_erp_sync_runs(started_at DESC,id DESC);
CREATE INDEX idx_item_erp_sync_kind_recent ON item_erp_sync_runs(kind,started_at DESC,id DESC);
CREATE INDEX idx_item_erp_sync_success ON item_erp_sync_runs(kind,completed_at DESC) WHERE status='succeeded';

-- Temporary evidence: only one row per range. Its keys are used to detect gaps at the end,
-- without updating every master row with a new run identifier.
CREATE TABLE item_erp_sync_pages (
  run_id TEXT NOT NULL REFERENCES item_erp_sync_runs(id) ON DELETE CASCADE,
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
      'PURCHASES','SALES','RECEIVABLE','ORDER','RESTOCK','STOCKTAKE_SYNC','STOCKTAKE_WRITE','ITEM_SYNC')),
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
  item_sync_run_id TEXT REFERENCES item_erp_sync_runs(id),
  FOREIGN KEY(owner_member_id) REFERENCES app_members(id) ON DELETE RESTRICT
);
INSERT INTO erp_item_queries_next(
  id,owner_member_id,item_no,status,created_at,expires_at,started_at,completed_at,elapsed_ms,claim_hash,
  fields_json,warehouses_json,error_code,error_message,include_history,history_from,history_to,
  batch_managed,batches_json,history_json,query_type,keyword,items_json,target_code,receivable_scope,
  include_cost,result_json,progress_stage,progress_done,progress_total,not_before)
SELECT id,owner_member_id,item_no,status,created_at,expires_at,started_at,completed_at,elapsed_ms,claim_hash,
  fields_json,warehouses_json,error_code,error_message,include_history,history_from,history_to,
  batch_managed,batches_json,history_json,query_type,keyword,items_json,target_code,receivable_scope,
  include_cost,result_json,progress_stage,progress_done,progress_total,not_before
FROM erp_item_queries;
DROP TABLE erp_item_queries;
ALTER TABLE erp_item_queries_next RENAME TO erp_item_queries;
CREATE INDEX idx_erp_query_queue ON erp_item_queries(status,created_at);
CREATE INDEX idx_erp_query_retention ON erp_item_queries(completed_at);
CREATE INDEX idx_erp_item_query_type ON erp_item_queries(query_type,created_at);
CREATE INDEX idx_erp_query_owner ON erp_item_queries(owner_member_id,created_at);

CREATE INDEX idx_item_erp_sync_jobs ON erp_item_queries(item_sync_run_id,status);
CREATE INDEX idx_erp_query_priority ON erp_item_queries(status,(item_sync_run_id IS NOT NULL),created_at,id);

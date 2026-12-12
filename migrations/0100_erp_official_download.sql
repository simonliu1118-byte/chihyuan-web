-- V0.33.20: OFFICIAL_DOWNLOAD joins the ERP Agent queue. The company PC downloads an official file
-- (the 一般健保 premium table) that info.nhi.gov.tw refuses to serve to cloud IPs. The job keeps its
-- parameters as JSON in keyword and item_no='HR_HEALTH_PREMIUM'; the downloaded body is never stored.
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
      'PURCHASES','SALES','RECEIVABLE','ORDER','RESTOCK','STOCKTAKE_SYNC','STOCKTAKE_WRITE','ITEM_SYNC','OFFICIAL_DOWNLOAD')),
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

-- One pending download per official URL.
CREATE UNIQUE INDEX idx_erp_official_download_pending ON erp_item_queries(json_extract(keyword,'$.url'))
  WHERE query_type='OFFICIAL_DOWNLOAD' AND status IN ('QUEUED','RUNNING');

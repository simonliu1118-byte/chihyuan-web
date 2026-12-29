-- V0.35.10 收款對帳（使用者 2026-12-30）：會計從 ERP 未收款勾結帳單，隔天還沒沖掉就提醒。
-- bills_json 是對帳當時勾的結帳單與未收金額；difference_as 是溢收、少收的處理方式，OPEN＝還沒決定。
ALTER TABLE finance_receipt_notices ADD COLUMN bills_json TEXT CHECK (bills_json IS NULL OR json_valid(bills_json));
ALTER TABLE finance_receipt_notices ADD COLUMN difference_as TEXT CHECK (difference_as IS NULL OR difference_as IN ('OPEN','CREDIT','REFUND','PARTIAL','DEDUCT'));
-- WAIT＝等下一次未收款更新；OVERDUE＝更新後還在未收款。沖掉就清成 NULL。
ALTER TABLE finance_receipt_notices ADD COLUMN erp_check TEXT CHECK (erp_check IS NULL OR erp_check IN ('WAIT','OVERDUE'));
ALTER TABLE finance_receipt_notices ADD COLUMN erp_left REAL;
CREATE INDEX idx_finance_receipts_erp_check ON finance_receipt_notices(erp_check) WHERE erp_check IS NOT NULL;
CREATE INDEX idx_finance_receipts_difference ON finance_receipt_notices(id) WHERE difference_as = 'OPEN';

-- 往來紀錄多一種動作 difference（處理差額），重建 CHECK，保留既有紀錄。
CREATE TABLE finance_receipt_events_next (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  notice_id INTEGER NOT NULL REFERENCES finance_receipt_notices(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('create','edit','remind','reply','reconcile','difference','clear','bounce','represent','close','undo','withdraw')),
  status_to TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 500),
  member_id INTEGER REFERENCES app_members(id),
  occurred_at TEXT NOT NULL
);
INSERT INTO finance_receipt_events_next SELECT id,notice_id,action,status_to,body,member_id,occurred_at FROM finance_receipt_events;
DROP TABLE finance_receipt_events;
ALTER TABLE finance_receipt_events_next RENAME TO finance_receipt_events;
CREATE INDEX idx_finance_receipt_events_notice ON finance_receipt_events(notice_id, id);

-- 應付帳款（使用者 2026-12-30）：ERP 未結案應付明細表（ACPR12）每晚整份更新。vouchers_json 是 [憑證號碼,日期,未稅,稅額] 的清單。
ALTER TABLE finance_payables ADD COLUMN tax REAL NOT NULL DEFAULT 0;
ALTER TABLE finance_payables ADD COLUMN vouchers_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(vouchers_json));
-- 標記改成三種：RECONCILED＝已對帳（還沒付）、PAID＝已付款（等 ERP 沖帳）、TAIPEI＝台北代付。
-- 前兩種在 ERP 沖帳後跟著單子消失；台北代付一直保留。
CREATE TABLE finance_payable_marks_next (
  payable_no TEXT PRIMARY KEY CHECK (length(payable_no) BETWEEN 1 AND 60),
  mark TEXT NOT NULL CHECK (mark IN ('RECONCILED','PAID','TAIPEI')),
  method TEXT CHECK (method IS NULL OR method IN ('TRANSFER','CHECK','CASH')),
  paid_date TEXT,
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  supplier_no TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  document_date TEXT NOT NULL,
  invoice_no TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL,
  marked_at TEXT NOT NULL,
  marked_by INTEGER REFERENCES app_members(id),
  CHECK ((mark='RECONCILED' AND paid_date IS NULL) OR (mark<>'RECONCILED' AND paid_date IS NOT NULL))
);
INSERT INTO finance_payable_marks_next SELECT payable_no,CASE mark WHEN 'PLANNED' THEN 'RECONCILED' ELSE mark END,method,paid_date,note,
  supplier_no,supplier_name,document_date,invoice_no,amount,marked_at,marked_by FROM finance_payable_marks;
DROP TABLE finance_payable_marks;
ALTER TABLE finance_payable_marks_next RENAME TO finance_payable_marks;
CREATE INDEX idx_finance_payable_marks_paid ON finance_payable_marks(mark, paid_date);
-- 應付帳款要跟一般廠商分開列的廠商編號，由使用者在財務設定選，不寫在程式裡。
ALTER TABLE finance_settings ADD COLUMN separate_suppliers_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(separate_suppliers_json));

-- erp_item_queries 重建：query_type 加 PAYABLE（ACPR12）與 BATCH_STOCK（INVR05 批號庫存，下一版用，一起加免得再重建），其餘與 0118 相同。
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
      'PURCHASES','SALES','RECEIVABLE','ORDER','RESTOCK','STOCKTAKE_SYNC','STOCKTAKE_WRITE','ITEM_SYNC','OFFICIAL_DOWNLOAD','CUSTOMER_SYNC','SUPPLIER_SYNC',
      'PAYABLE','BATCH_STOCK')),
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

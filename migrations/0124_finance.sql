-- 財務模組（使用者 2026-12-29）：未收款、收款通知、應付帳款。ERP 只讀，網站上的通知與標記都不寫回 ERP。
-- 未收款、應付帳款是 ERP 最新一份的複本：每晚整份換掉、不留歷史，沒抓完整就保留前一份。
CREATE TABLE finance_erp_snapshots (
  kind TEXT PRIMARY KEY CHECK (kind IN ('RECEIVABLE','PAYABLE')),
  fetched_at TEXT,
  query_id TEXT,
  requested_at TEXT,
  error_message TEXT CHECK (error_message IS NULL OR length(error_message) <= 300)
);

-- 一位客戶一列；bills_json 是這位客戶的結帳單（含憑證）。
CREATE TABLE finance_receivables (
  customer_code TEXT PRIMARY KEY CHECK (length(customer_code) BETWEEN 1 AND 40),
  customer_name TEXT NOT NULL,
  unpaid REAL NOT NULL,
  bills_json TEXT NOT NULL CHECK (json_valid(bills_json))
);

-- 只有本幣（使用者 2026-12-29）；amount 是未付金額，退貨折讓為負數。
CREATE TABLE finance_payables (
  payable_no TEXT PRIMARY KEY CHECK (length(payable_no) BETWEEN 1 AND 60),
  supplier_no TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  document_date TEXT NOT NULL,
  invoice_no TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL
);

-- 人工標記，跟 ERP 複本分開存，換複本時不動。TAIPEI＝台北代付；PLANNED＝還沒付、先註記打算怎麼付。
-- 供應商、日期、金額是標記當時的內容，單子從 ERP 消失後仍看得到。
CREATE TABLE finance_payable_marks (
  payable_no TEXT PRIMARY KEY CHECK (length(payable_no) BETWEEN 1 AND 60),
  mark TEXT NOT NULL CHECK (mark IN ('TAIPEI','PLANNED')),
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
  CHECK ((mark='TAIPEI' AND paid_date IS NOT NULL) OR (mark='PLANNED' AND method IS NOT NULL AND paid_date IS NULL))
);
CREATE INDEX idx_finance_payable_marks_paid ON finance_payable_marks(mark, paid_date);

-- 收款通知：業務告知會計客戶付款了。跟 ERP 未收款各自獨立，沖帳不會讓通知消失；票據記到兌現為止。
CREATE TABLE finance_receipt_notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_no TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL CHECK (length(customer_name) BETWEEN 1 AND 200),
  method TEXT NOT NULL CHECK (method IN ('TRANSFER','CHECK','CASH')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  received_date TEXT NOT NULL,
  account_tail TEXT NOT NULL DEFAULT '',
  check_no TEXT NOT NULL DEFAULT '',
  bank TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  bill_no TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','RECONCILED','AWAITING','CLEARED','BOUNCED','CLOSED','WITHDRAWN')),
  -- 提醒的狀態：REMINDED＝會計已提醒；REPLIED＝業務已回覆。owner_unread＝業務還沒看（鈴鐺）。
  attention TEXT CHECK (attention IS NULL OR attention IN ('REMINDED','REPLIED')),
  owner_unread INTEGER NOT NULL DEFAULT 0 CHECK (owner_unread IN (0,1)),
  photo_id TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES app_members(id),
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  CHECK (method <> 'CHECK' OR (check_no <> '' AND due_date IS NOT NULL))
);
CREATE INDEX idx_finance_receipts_status ON finance_receipt_notices(status, received_date);
CREATE INDEX idx_finance_receipts_owner ON finance_receipt_notices(created_by, received_date);
CREATE INDEX idx_finance_receipts_customer ON finance_receipt_notices(customer_no, status);

-- 通知的來回訊息與處理經過，誰、何時、做了什麼。
CREATE TABLE finance_receipt_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  notice_id INTEGER NOT NULL REFERENCES finance_receipt_notices(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('create','edit','remind','reply','reconcile','clear','bounce','close','undo','withdraw')),
  status_to TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 500),
  member_id INTEGER REFERENCES app_members(id),
  occurred_at TEXT NOT NULL
);
CREATE INDEX idx_finance_receipt_events_notice ON finance_receipt_events(notice_id, id);

-- 新增可授權的模組：財務－收款通知、財務－對帳、財務－應付帳款。重建 module_code CHECK，保留既有授權。
ALTER TABLE app_member_module_access RENAME TO app_member_module_access_before_finance;
CREATE TABLE app_member_module_access (
 member_id INTEGER NOT NULL,
 module_code TEXT NOT NULL CHECK(module_code IN (
 'CUSTOMERS','ITEMS','ITEMS_COST_MARGIN','ITEMS_NAME_TAG_NOTICE','DEFECTS','ORDERS','OUTSOURCING','WORKLOGS',
 'ERP_ITEM_QUERY','ERP_CUSTOMER_QUERY','ERP_RECEIVABLE_QUERY','ERP_ITEM_COST',
 'ERP_SUPPLIER_QUERY','ERP_RESTOCK_ASSIST','ORDERING','ORDERING_CN_PURCHASE','STORE_CUSTOMER_ORDERS',
 'STORE_STOCKTAKE','STORE_MONTHLY_TODOS','STORE_REPAIRS','BOT_CENTER',
 'ANNOUNCEMENT_PUBLISH','PERSONAL_NOTICE_SEND','HR_LEGAL_CONFIRM',
 'FINANCE_RECEIPT_NOTICE','FINANCE_RECONCILE','FINANCE_PAYABLE')),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN(0,1)),
 updated_at TEXT NOT NULL,
 updated_by INTEGER,
 PRIMARY KEY(member_id,module_code),
 FOREIGN KEY(member_id) REFERENCES app_members(id) ON DELETE CASCADE,
 FOREIGN KEY(updated_by) REFERENCES app_members(id) ON DELETE RESTRICT
);
INSERT INTO app_member_module_access SELECT * FROM app_member_module_access_before_finance;
DROP TABLE app_member_module_access_before_finance;
CREATE INDEX idx_app_member_module_access_enabled ON app_member_module_access(member_id,enabled,module_code);

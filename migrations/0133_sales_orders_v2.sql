-- 銷售工單重新設計（使用者 2026-12-29～30）：業務在網站打單 → 內勤進 ERP → 讀回核價 → 列印 → 撿貨 → 出貨。
-- 舊表在正式環境沒有任何資料，直接換掉。ERP 是單價與金額的來源，網站只存最後讀回的一份。
DROP TABLE sales_work_order_items;
DROP TABLE sales_work_orders;

CREATE TABLE sales_work_orders (
  id INTEGER PRIMARY KEY,
  -- 同一次送出只會建立一張。
  request_key TEXT NOT NULL UNIQUE CHECK (length(request_key) BETWEEN 8 AND 80),
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  customer_no TEXT NOT NULL CHECK (length(trim(customer_no)) > 0),
  customer_name TEXT NOT NULL CHECK (length(trim(customer_name)) > 0),
  owner_member_id INTEGER NOT NULL REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  -- 業務指定的單據日期；空白＝輸入 ERP 當天。
  document_date TEXT,
  invoice_kind TEXT NOT NULL CHECK (invoice_kind IN ('GENERAL','TAX_ID','NONE')),
  hide_price INTEGER NOT NULL DEFAULT 0 CHECK (hide_price IN (0,1)),
  status_code TEXT NOT NULL CHECK (status_code IN ('waiting','problem','pricing','price_fix','cancelling','printing','picking','ready','shipped','sent','voided')),
  erp_no TEXT CHECK (erp_no IS NULL OR length(trim(erp_no)) > 0),
  stock_short INTEGER NOT NULL DEFAULT 0 CHECK (stock_short IN (0,1)),
  problem_code TEXT CHECK (problem_code IS NULL OR problem_code IN ('READ_FAILED','NOT_FOUND','CUSTOMER','LINES','PRICE')),
  problem_text TEXT,
  -- 以下是原始內容，完成 10 天後清空；單號、客戶、負責業務與各階段的人和時間永久保留。
  note TEXT,
  lines_json TEXT CHECK (lines_json IS NULL OR json_valid(lines_json)),
  erp_json TEXT CHECK (erp_json IS NULL OR json_valid(erp_json)),
  price_request_json TEXT CHECK (price_request_json IS NULL OR json_valid(price_request_json)),
  cancel_reason TEXT,
  -- [{ s: 狀態, at: 時間, by: 成員 }]，依時間先後。
  stages_json TEXT NOT NULL CHECK (json_valid(stages_json)),
  -- 正在讀取這張單據的 ERP 工作；讀完或逾時就清空。
  erp_query_id TEXT,
  finished_at TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  CHECK ((finished_at IS NOT NULL) = (status_code IN ('shipped','sent','voided')))
);
CREATE UNIQUE INDEX idx_sales_work_orders_erp_no ON sales_work_orders(erp_no) WHERE erp_no IS NOT NULL AND status_code <> 'voided';
CREATE INDEX idx_sales_work_orders_open ON sales_work_orders(status_code) WHERE finished_at IS NULL;
CREATE INDEX idx_sales_work_orders_finished ON sales_work_orders(finished_at DESC, id DESC) WHERE finished_at IS NOT NULL;
CREATE INDEX idx_sales_work_orders_content ON sales_work_orders(finished_at) WHERE finished_at IS NOT NULL AND lines_json IS NOT NULL;
CREATE INDEX idx_sales_work_orders_query ON sales_work_orders(erp_query_id) WHERE erp_query_id IS NOT NULL;
CREATE INDEX idx_sales_work_orders_customer ON sales_work_orders(customer_id);
CREATE TRIGGER retire_sales_work_orders_identity AFTER DELETE ON sales_work_orders BEGIN INSERT INTO entity_id_high_watermarks(table_name,last_id) VALUES('sales_work_orders',OLD.id) ON CONFLICT(table_name) DO UPDATE SET last_id=MAX(last_id,excluded.last_id); END;

-- 銷售工單設定：工作時間、各階段超時天數、銷貨單別；實際單別由使用者在網站設定，不寫在程式裡。
CREATE TABLE sales_order_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  settings_json TEXT NOT NULL CHECK (json_valid(settings_json)),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES app_members(id)
);

-- 新增可授權的模組：銷售工單－出貨作業。重建 module_code CHECK，保留既有授權。
ALTER TABLE app_member_module_access RENAME TO app_member_module_access_before_sales_orders;
CREATE TABLE app_member_module_access (
 member_id INTEGER NOT NULL,
 module_code TEXT NOT NULL CHECK(module_code IN (
 'CUSTOMERS','ITEMS','ITEMS_COST_MARGIN','ITEMS_NAME_TAG_NOTICE','DEFECTS','ORDERS','ORDERS_SHIPPING','OUTSOURCING','WORKLOGS',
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
INSERT INTO app_member_module_access SELECT * FROM app_member_module_access_before_sales_orders;
DROP TABLE app_member_module_access_before_sales_orders;
CREATE INDEX idx_app_member_module_access_enabled ON app_member_module_access(member_id,enabled,module_code);

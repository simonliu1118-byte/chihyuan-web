-- V0.32.0: 委外代工流程改版（docs/architecture/OUTSOURCING_FLOW_V2_DESIGN.md）。
-- 交貨拆成「收回驗收」與「入庫單」：驗收記點收／合格／退回重做／接收扣款，入庫單才扣 BOM 料、才進對帳。
-- 舊的 outsourcing_receipts／outsourcing_receipt_items 停止新增，保留作歷史（source_receipt_id 可追溯）。
-- 轉換保證：各代工單已交（入庫）數量、各廠商料件結餘、各對帳單總額轉換前後完全一致。

CREATE TABLE outsourcing_inspections (
 id INTEGER PRIMARY KEY,
 outsourcing_order_id INTEGER NOT NULL REFERENCES outsourcing_orders(id),
 inspected_date TEXT NOT NULL,
 note TEXT,
 cancelled_at TEXT,
 -- 由舊交貨批次轉換而來時指回舊批次；新建立的驗收為 NULL。
 source_receipt_id INTEGER REFERENCES outsourcing_receipts(id),
 created_at TEXT NOT NULL,
 created_by INTEGER NOT NULL REFERENCES app_members(id)
);
CREATE INDEX idx_outsourcing_inspections_order ON outsourcing_inspections(outsourcing_order_id,inspected_date);

CREATE TABLE outsourcing_inspection_items (
 id INTEGER PRIMARY KEY,
 inspection_id INTEGER NOT NULL REFERENCES outsourcing_inspections(id),
 order_product_id INTEGER NOT NULL REFERENCES outsourcing_order_products(id),
 item_id INTEGER NOT NULL REFERENCES items(id),
 unit TEXT NOT NULL,
 -- 以下數量皆為 scaled4、同一個 unit：點收 = 合格 + 退回重做 + 接收扣款。
 counted_qty INTEGER NOT NULL CHECK(counted_qty>0),
 passed_qty INTEGER NOT NULL CHECK(passed_qty>=0),
 rework_qty INTEGER NOT NULL DEFAULT 0 CHECK(rework_qty>=0),
 deducted_qty INTEGER NOT NULL DEFAULT 0 CHECK(deducted_qty>=0),
 -- 本批裡先前退回重做、這次回收的數量；只影響「重做中」統計。
 rework_returned_qty INTEGER NOT NULL DEFAULT 0 CHECK(rework_returned_qty>=0),
 -- per_unit：每件扣固定金額（deduction_value = 金額 money2）；percent：付單價的 N%（deduction_value = 0..100 整數）；
 -- lump：整批扣總額（deduction_value = 金額 money2）。沒有接收扣款時為 NULL。
 deduction_mode TEXT CHECK(deduction_mode IN ('per_unit','percent','lump')),
 deduction_value INTEGER CHECK(deduction_value IS NULL OR deduction_value>=0),
 reason TEXT,
 sort_order INTEGER NOT NULL DEFAULT 0,
 CHECK(passed_qty+rework_qty+deducted_qty=counted_qty),
 CHECK(rework_returned_qty<=counted_qty),
 CHECK(deduction_mode IS NULL OR deducted_qty>0),
 CHECK(deduction_mode<>'percent' OR deduction_value<=100)
);
CREATE INDEX idx_outsourcing_inspection_items_inspection ON outsourcing_inspection_items(inspection_id);
CREATE INDEX idx_outsourcing_inspection_items_product ON outsourcing_inspection_items(order_product_id);

CREATE TABLE outsourcing_stock_ins (
 id INTEGER PRIMARY KEY,
 stock_in_ref TEXT NOT NULL UNIQUE,
 outsourcing_order_id INTEGER NOT NULL REFERENCES outsourcing_orders(id),
 stock_in_date TEXT NOT NULL,
 erp_no TEXT,
 note TEXT,
 cancelled_at TEXT,
 created_at TEXT NOT NULL,
 created_by INTEGER NOT NULL REFERENCES app_members(id)
);
CREATE INDEX idx_outsourcing_stock_ins_order ON outsourcing_stock_ins(outsourcing_order_id,stock_in_date);

CREATE TABLE outsourcing_stock_in_items (
 id INTEGER PRIMARY KEY,
 stock_in_id INTEGER NOT NULL REFERENCES outsourcing_stock_ins(id),
 inspection_item_id INTEGER NOT NULL REFERENCES outsourcing_inspection_items(id),
 order_product_id INTEGER NOT NULL REFERENCES outsourcing_order_products(id),
 item_id INTEGER NOT NULL REFERENCES items(id),
 passed_qty INTEGER NOT NULL DEFAULT 0 CHECK(passed_qty>=0),
 deducted_qty INTEGER NOT NULL DEFAULT 0 CHECK(deducted_qty>=0),
 bom_recipe_id INTEGER REFERENCES bom_recipes(id),
 unit TEXT NOT NULL,
 pricing_unit TEXT,
 unit_price INTEGER,
 -- 這張入庫單負擔的扣款金額（money2，四捨五入到整數元）；對帳單自動帶成負數調整列。
 deduction_amount INTEGER NOT NULL DEFAULT 0 CHECK(deduction_amount>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 CHECK(passed_qty+deducted_qty>0),
 CHECK(unit_price IS NULL OR unit_price>=0)
);
CREATE INDEX idx_outsourcing_stock_in_items_stock_in ON outsourcing_stock_in_items(stock_in_id);
CREATE INDEX idx_outsourcing_stock_in_items_inspection ON outsourcing_stock_in_items(inspection_item_id);

-- 扣料改在入庫時寫入：consumption 指向入庫單。
ALTER TABLE contractor_stock_movements ADD COLUMN stock_in_id INTEGER REFERENCES outsourcing_stock_ins(id);
CREATE INDEX idx_contractor_stock_stock_in ON contractor_stock_movements(stock_in_id);

-- 對帳單的自動扣款列：source_stock_in_item_id 不為 NULL 者即為由入庫明細扣款自動產生的負數調整列；
-- 手動新增的其他費用／折讓為 NULL。同一入庫明細最多一列。
ALTER TABLE outsourcing_statement_adjustments ADD COLUMN source_stock_in_item_id INTEGER REFERENCES outsourcing_stock_in_items(id);
CREATE UNIQUE INDEX idx_outsourcing_adjustment_source ON outsourcing_statement_adjustments(source_stock_in_item_id)
  WHERE source_stock_in_item_id IS NOT NULL;

-- ===== 舊資料轉換 =====
-- id 沿用舊批次／明細的 id，方便對照與驗證。
INSERT INTO outsourcing_inspections(id,outsourcing_order_id,inspected_date,note,cancelled_at,source_receipt_id,created_at,created_by)
SELECT id,outsourcing_order_id,received_date,note,cancelled_at,id,created_at,created_by FROM outsourcing_receipts;

INSERT INTO outsourcing_inspection_items(id,inspection_id,order_product_id,item_id,unit,counted_qty,passed_qty,rework_qty,deducted_qty,rework_returned_qty,sort_order)
SELECT id,receipt_id,order_product_id,item_id,unit,quantity,quantity,0,0,0,sort_order FROM outsourcing_receipt_items;

-- 有效交貨批次各建一張入庫單（同日、同 ERP 單號），編號依入庫日補發：MI + yyyymmdd + 3 位序號。
INSERT INTO outsourcing_stock_ins(id,stock_in_ref,outsourcing_order_id,stock_in_date,erp_no,note,created_at,created_by)
SELECT r.id,
 'MI'||replace(r.received_date,'-','')||printf('%03d',ROW_NUMBER() OVER (PARTITION BY r.received_date ORDER BY r.id)),
 r.outsourcing_order_id,r.received_date,r.erp_no,r.note,r.created_at,r.created_by
FROM outsourcing_receipts r WHERE r.cancelled_at IS NULL;

INSERT INTO outsourcing_stock_in_items(id,stock_in_id,inspection_item_id,order_product_id,item_id,passed_qty,deducted_qty,bom_recipe_id,unit,pricing_unit,unit_price,deduction_amount,sort_order)
SELECT ri.id,ri.receipt_id,ri.id,ri.order_product_id,ri.item_id,ri.quantity,0,ri.bom_recipe_id,ri.unit,ri.pricing_unit,ri.unit_price,0,ri.sort_order
FROM outsourcing_receipt_items ri JOIN outsourcing_receipts r ON r.id=ri.receipt_id WHERE r.cancelled_at IS NULL;

-- 有效批次的 BOM 扣料改掛到入庫單（receipt_id 清空）；已取消批次的扣料與沖銷維持指向舊批次。
UPDATE contractor_stock_movements SET stock_in_id=receipt_id,receipt_id=NULL
WHERE receipt_id IN (SELECT id FROM outsourcing_stock_ins);

-- 對帳單明細改引用入庫明細（重建表，列的 id、金額原樣保留）。
CREATE TABLE outsourcing_statement_lines_v2 (
 id INTEGER PRIMARY KEY,
 statement_id INTEGER NOT NULL REFERENCES outsourcing_statements(id) ON DELETE CASCADE,
 stock_in_item_id INTEGER NOT NULL UNIQUE REFERENCES outsourcing_stock_in_items(id),
 pricing_unit TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(quantity>0),
 unit_price INTEGER,
 amount INTEGER,
 CHECK(unit_price IS NULL OR unit_price>=0)
);
INSERT INTO outsourcing_statement_lines_v2(id,statement_id,stock_in_item_id,pricing_unit,quantity,unit_price,amount)
SELECT id,statement_id,receipt_item_id,pricing_unit,quantity,unit_price,amount FROM outsourcing_statement_lines;
DROP TABLE outsourcing_statement_lines;
ALTER TABLE outsourcing_statement_lines_v2 RENAME TO outsourcing_statement_lines;
CREATE INDEX idx_outsourcing_statement_lines_statement ON outsourcing_statement_lines(statement_id);

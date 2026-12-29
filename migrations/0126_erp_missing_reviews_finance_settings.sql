-- 使用者 2026-12-29：同步查不到的商品、客戶、供應商先不標已刪除，列為待確認，由超級管理員決定。
-- decision 空白＝待確認，KEEP＝保留（不再提醒）；標為已刪除或 ERP 又查得到時，這列就刪掉。
CREATE TABLE erp_missing_reviews (
  entity TEXT NOT NULL CHECK (entity IN ('ITEM', 'CUSTOMER', 'SUPPLIER')),
  record_id INTEGER NOT NULL,
  missing_since TEXT NOT NULL,
  decision TEXT CHECK (decision IS NULL OR decision = 'KEEP'),
  decided_at TEXT,
  decided_by INTEGER REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  PRIMARY KEY (entity, record_id)
);
-- 「重查查不到的」只讀已標記的這些商品，不掃整張商品表。
CREATE INDEX idx_items_erp_missing ON items(id) WHERE erp_missing_since IS NOT NULL;
-- 財務設定只有一列；結帳單、收款單的單別由使用者在網站維護，這裡不放任何營運值。
CREATE TABLE finance_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  document_kinds_json TEXT NOT NULL CHECK (json_valid(document_kinds_json)),
  revision INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

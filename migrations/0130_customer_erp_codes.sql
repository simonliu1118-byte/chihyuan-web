-- V0.35.11 ERP 通路別已全部換成數字代號（使用者 2026-12-30），嘉義市、嘉義縣分開，移除「嘉義縣/市」。
-- 還有客戶掛著就不刪；2026-12-30 已確認沒有。
DELETE FROM regions WHERE id=23 AND code='CYX' AND NOT EXISTS (SELECT 1 FROM customers WHERE region_id=23);

-- ERP 業務人員代號對照（使用者 2026-12-30：不寫死，用設定的）：對到網站成員，或只給名稱（門市 POS、網路賣場這類不是個人的代號）。
-- 與成員工號相同的代號不用設定。實際對照由 客戶設定 › 業務代號 維護，這裡不放資料。
CREATE TABLE erp_salesperson_codes (
  code TEXT PRIMARY KEY CHECK (code = upper(trim(code)) AND length(code) BETWEEN 1 AND 20),
  name TEXT CHECK (name IS NULL OR length(trim(name)) BETWEEN 1 AND 20),
  member_id INTEGER REFERENCES app_members(id) ON DELETE CASCADE,
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES app_members(id) ON DELETE SET NULL,
  CHECK ((name IS NULL) <> (member_id IS NULL))
);

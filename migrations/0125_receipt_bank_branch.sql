-- V0.35.3 收款通知的票據分成銀行、分行（使用者 2026-12-29）；銀行存簡稱，代碼供修改時帶回清單。
ALTER TABLE finance_receipt_notices ADD COLUMN bank_code TEXT NOT NULL DEFAULT '';
ALTER TABLE finance_receipt_notices ADD COLUMN branch_code TEXT NOT NULL DEFAULT '';
ALTER TABLE finance_receipt_notices ADD COLUMN branch TEXT NOT NULL DEFAULT '';
-- 對帳時由會計填 ERP 收款單號；結帳單號沿用 bill_no。
ALTER TABLE finance_receipt_notices ADD COLUMN receipt_no TEXT NOT NULL DEFAULT '';
-- 選客戶時帶出最近一張票據的銀行：每位客戶只讀一列。
CREATE INDEX idx_finance_receipts_last_bank ON finance_receipt_notices(customer_id, id)
  WHERE method = 'CHECK' AND bank <> '' AND status <> 'WITHDRAWN';
-- 官方清單整理成選單：代碼、名稱空白的一列是全部銀行，其他每家銀行一列是它的分行。
-- 打開銀行或分行選單都只讀一列。可重新下載，不進備份。
CREATE TABLE hr_bank_directory_lists (
  bank_code TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  branch_count INTEGER NOT NULL,
  options_json TEXT NOT NULL CHECK (json_valid(options_json)),
  PRIMARY KEY (bank_code, bank_name)
);
INSERT INTO hr_bank_directory_lists(bank_code, bank_name, branch_count, options_json)
SELECT bank_code, bank_name, COUNT(*), json_group_array(json_object('code', branch_code, 'name', branch_name))
FROM (SELECT * FROM hr_bank_directory ORDER BY bank_code, bank_name, branch_code) GROUP BY bank_code, bank_name;
INSERT INTO hr_bank_directory_lists(bank_code, bank_name, branch_count, options_json)
SELECT '', '', SUM(branch_count), json_group_array(json_object('code', bank_code, 'name', bank_name))
FROM (SELECT * FROM hr_bank_directory_lists ORDER BY bank_code, bank_name) HAVING COUNT(*) > 0;

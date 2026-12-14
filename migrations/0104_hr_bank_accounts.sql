-- 薪資匯款帳戶（使用者 2026-12-14）：每位員工一組；本人可在「我的資料」自行修改，人事也可修改。
-- 帳號平常只回遮罩（****1234），完整帳號只經獨立的顯示 API，並寫稽核。
CREATE TABLE hr_bank_accounts (
 employee_id INTEGER PRIMARY KEY REFERENCES hr_employees(id),
 bank_code TEXT NOT NULL CHECK(length(bank_code)=3 AND bank_code NOT GLOB '*[^0-9]*'),
 bank_name TEXT NOT NULL CHECK(length(bank_name) BETWEEN 1 AND 60),
 branch_code TEXT NOT NULL CHECK(length(branch_code)=4 AND branch_code NOT GLOB '*[^0-9]*'),
 branch_name TEXT NOT NULL CHECK(length(branch_name) BETWEEN 1 AND 60),
 account_no TEXT NOT NULL CHECK(length(account_no) BETWEEN 1 AND 16 AND account_no NOT GLOB '*[^0-9]*'),
 account_name TEXT NOT NULL CHECK(length(account_name) BETWEEN 1 AND 60),
 updated_at TEXT NOT NULL,
 updated_by INTEGER,
 updated_via TEXT NOT NULL CHECK(updated_via IN('self','hr'))
);
-- 每次變更一列（不存帳號內容，只記誰、何時、經由誰）。薪資匯款資料用它判斷「本月帳戶已變更」，
-- 鈴鐺用 acknowledged_at 判斷人事是否已看過本人自行變更。
CREATE TABLE hr_bank_account_changes (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 employee_id INTEGER NOT NULL REFERENCES hr_employees(id),
 changed_at TEXT NOT NULL,
 changed_by INTEGER,
 via TEXT NOT NULL CHECK(via IN('self','hr')),
 acknowledged_at TEXT,
 acknowledged_by INTEGER
);
CREATE INDEX idx_hr_bank_changes_employee ON hr_bank_account_changes(employee_id,changed_at);
CREATE INDEX idx_hr_bank_changes_pending ON hr_bank_account_changes(via,acknowledged_at);
-- 官方金融機構代號總分支機構清單（財金公司開放資料），由排程／立即更新下載；可重新下載，不進備份。
CREATE TABLE hr_bank_directory (
 bank_code TEXT NOT NULL CHECK(length(bank_code)=3),
 branch_code TEXT NOT NULL CHECK(length(branch_code)=4),
 bank_name TEXT NOT NULL,
 branch_name TEXT NOT NULL,
 PRIMARY KEY(bank_code,branch_code)
);

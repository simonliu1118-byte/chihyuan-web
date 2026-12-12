-- 薪資設定：約定實領、全勤獎金（改由薪資紀錄決定）、修改紀錄。
ALTER TABLE hr_salary_records ADD COLUMN net_guaranteed INTEGER NOT NULL DEFAULT 0 CHECK(net_guaranteed IN(0,1));
ALTER TABLE hr_salary_records ADD COLUMN attendance_amount INTEGER NOT NULL DEFAULT 0 CHECK(attendance_amount>=0);
ALTER TABLE hr_salary_records ADD COLUMN updated_at TEXT;
ALTER TABLE hr_salary_records ADD COLUMN updated_by INTEGER;

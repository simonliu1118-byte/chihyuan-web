-- 薪資項目性質：津貼（每月固定，於薪資異動設定）／獎金（不固定，於每月薪資「本月加給」填寫）。既有項目維持津貼。
ALTER TABLE hr_salary_item_types ADD COLUMN kind TEXT NOT NULL DEFAULT 'allowance' CHECK(kind IN('allowance','bonus'));

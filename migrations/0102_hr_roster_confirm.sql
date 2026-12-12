-- 班表確認：門市＋月份一列即代表該月班表已確認（不可取消確認）；確認當下每一格的內容另存一份快照，
-- 之後與目前班表比對，不同的格子以紅字標示。確認後的修改只能走「班表異動」，並在稽核紀錄寫入原因。
CREATE TABLE hr_roster_confirmations (
 store_id INTEGER NOT NULL REFERENCES hr_stores(id),
 month TEXT NOT NULL CHECK(length(month)=7),
 confirmed_at TEXT NOT NULL,
 confirmed_by INTEGER NOT NULL,
 PRIMARY KEY(store_id,month)
);
CREATE TABLE hr_roster_confirm_cells (
 store_id INTEGER NOT NULL REFERENCES hr_stores(id),
 month TEXT NOT NULL CHECK(length(month)=7),
 employee_id INTEGER NOT NULL,
 work_date TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('shift','hours','off','leave')),
 off_mark TEXT,
 shift_type_id INTEGER,
 leave_type_id INTEGER,
 hours REAL,
 start_time TEXT,
 end_time TEXT,
 marker TEXT,
 rest_label TEXT,
 note TEXT NOT NULL DEFAULT '',
 store_support INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(store_id,month,employee_id,work_date)
);

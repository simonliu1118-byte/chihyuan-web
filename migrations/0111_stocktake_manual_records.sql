-- Hand-entered 盤點紀錄 (V0.33.54). Kept apart from stocktake_records: that table's
-- NOT NULL ERP columns (sync_job_id, source_created_at, source_status, archived_at) and
-- UNIQUE(sheet_no,source_created_at) belong to archived ERP sheets and cannot be relaxed
-- in SQLite without rebuilding it. Both sources are merged by date when listed.
CREATE TABLE stocktake_manual_records (
 id INTEGER PRIMARY KEY,
 record_date TEXT NOT NULL CHECK(record_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
 sheet_no TEXT CHECK(sheet_no IS NULL OR length(sheet_no) BETWEEN 1 AND 40),
 content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 2000),
 first_person TEXT CHECK(first_person IS NULL OR length(first_person) BETWEEN 1 AND 40),
 recount_person TEXT CHECK(recount_person IS NULL OR length(recount_person) BETWEEN 1 AND 40),
 note TEXT CHECK(note IS NULL OR length(note) BETWEEN 1 AND 500),
 created_by INTEGER NOT NULL REFERENCES app_members(id),
 created_name TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_by INTEGER REFERENCES app_members(id),
 updated_at TEXT NOT NULL
);
CREATE INDEX idx_stocktake_manual_records_date ON stocktake_manual_records(record_date,id);

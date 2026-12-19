-- Rebuild the FK family together. Never drop a parent with live cascading children.
ALTER TABLE app_members ADD COLUMN worklog_scoring INTEGER NOT NULL DEFAULT 0 CHECK(worklog_scoring IN (0,1));
CREATE TABLE work_logs_next (
    id INTEGER PRIMARY KEY,
    note TEXT,
    scoring_enabled INTEGER NOT NULL DEFAULT 1 CHECK(scoring_enabled IN (0,1)),
    log_date TEXT NOT NULL,
    date_from TEXT NOT NULL,
    date_to TEXT NOT NULL,
    work_days INTEGER NOT NULL CHECK (work_days > 0),
    type_code TEXT NOT NULL CHECK (length(trim(type_code)) > 0),
    employee_id INTEGER NOT NULL,
    status_code TEXT NOT NULL CHECK (status_code IN ('created', 'pending_review', 'reviewed')),
    reviewed_by INTEGER,
    reviewed_at TEXT,
    review_remark TEXT,
    final_score INTEGER,
    average_daily_score INTEGER,
    created_at TEXT NOT NULL,
    created_by INTEGER,
    updated_at TEXT NOT NULL,
    updated_by INTEGER,
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
    CHECK (date_to >= date_from),
    CHECK (
        (status_code = 'reviewed'
            AND reviewed_by IS NOT NULL
            AND reviewed_at IS NOT NULL
            AND final_score IS NOT NULL
            AND average_daily_score IS NOT NULL)
        OR
        (status_code <> 'reviewed'
            AND reviewed_by IS NULL
            AND reviewed_at IS NULL
            AND review_remark IS NULL
            AND final_score IS NULL
            AND average_daily_score IS NULL)
    ),
    FOREIGN KEY (employee_id) REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    FOREIGN KEY (reviewed_by) REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    FOREIGN KEY (created_by) REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    FOREIGN KEY (updated_by) REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
INSERT INTO work_logs_next(id,log_date,date_from,date_to,work_days,type_code,employee_id,status_code,reviewed_by,reviewed_at,review_remark,final_score,average_daily_score,created_at,created_by,updated_at,updated_by,revision) SELECT id,log_date,date_from,date_to,work_days,type_code,employee_id,status_code,reviewed_by,reviewed_at,review_remark,final_score,average_daily_score,created_at,created_by,updated_at,updated_by,revision FROM work_logs;
CREATE TABLE work_log_entries_next (
    id INTEGER PRIMARY KEY,
    work_log_id INTEGER NOT NULL,
    entry_type_code TEXT NOT NULL CHECK (length(trim(entry_type_code)) > 0),
    content TEXT,
    note TEXT,
    platform_id INTEGER,
    review_remark TEXT,
    review_score INTEGER,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (work_log_id) REFERENCES work_logs_next(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    FOREIGN KEY (platform_id) REFERENCES work_log_platforms(id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
INSERT INTO work_log_entries_next(id,work_log_id,entry_type_code,content,platform_id,review_remark,review_score,sort_order) SELECT id,work_log_id,entry_type_code,content,platform_id,review_remark,review_score,sort_order FROM work_log_entries;
CREATE TABLE work_log_entry_categories_next (
    id INTEGER PRIMARY KEY,
    work_log_entry_id INTEGER NOT NULL,
    work_log_category_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    sort_order INTEGER NOT NULL DEFAULT 0,
    UNIQUE (work_log_entry_id, work_log_category_id),
    FOREIGN KEY (work_log_entry_id) REFERENCES work_log_entries_next(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    FOREIGN KEY (work_log_category_id) REFERENCES work_log_categories(id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
INSERT INTO work_log_entry_categories_next(id,work_log_entry_id,work_log_category_id,quantity,sort_order) SELECT id,work_log_entry_id,work_log_category_id,quantity,sort_order FROM work_log_entry_categories;
DROP TABLE work_log_entry_categories;
DROP TABLE work_log_entries;
DROP TABLE work_logs;
ALTER TABLE work_logs_next RENAME TO work_logs;
ALTER TABLE work_log_entries_next RENAME TO work_log_entries;
ALTER TABLE work_log_entry_categories_next RENAME TO work_log_entry_categories;
CREATE INDEX idx_work_logs_employee_date
    ON work_logs(employee_id, log_date DESC);
CREATE INDEX idx_work_logs_status_date
    ON work_logs(status_code, log_date DESC);
CREATE INDEX idx_work_logs_interval
    ON work_logs(date_from, date_to);
CREATE INDEX idx_work_log_entries_log
    ON work_log_entries(work_log_id, sort_order);
CREATE TRIGGER retire_work_logs_identity AFTER DELETE ON work_logs BEGIN INSERT INTO entity_id_high_watermarks(table_name,last_id) VALUES('work_logs',OLD.id) ON CONFLICT(table_name) DO UPDATE SET last_id=MAX(last_id,excluded.last_id); END;

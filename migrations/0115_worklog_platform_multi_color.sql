-- 工作日誌：一個工作項目可複選多個平台，平台可設定顯示顏色。只新增欄位與資料表，不種任何營運值。
-- #rrggbb (lowercase) or NULL (neutral).
ALTER TABLE work_log_platforms ADD COLUMN color TEXT CHECK (
    color IS NULL OR (length(color) = 7 AND substr(color, 1, 1) = '#' AND substr(color, 2) NOT GLOB '*[^0-9a-f]*')
);

CREATE TABLE work_log_entry_platforms (
    work_log_entry_id INTEGER NOT NULL,
    work_log_platform_id INTEGER NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    UNIQUE (work_log_entry_id, work_log_platform_id),
    FOREIGN KEY (work_log_entry_id) REFERENCES work_log_entries(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    FOREIGN KEY (work_log_platform_id) REFERENCES work_log_platforms(id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

-- work_log_entries.platform_id stays (it now holds the first selected platform).
INSERT INTO work_log_entry_platforms (work_log_entry_id, work_log_platform_id, sort_order)
SELECT id, platform_id, 0 FROM work_log_entries WHERE platform_id IS NOT NULL;

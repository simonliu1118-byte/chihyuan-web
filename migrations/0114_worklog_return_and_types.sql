-- 工作日誌：主管退回（待確認 → 草稿，附理由）與可在設定維護的「日誌類型」。只新增欄位與資料表，不種任何營運值。
ALTER TABLE work_logs ADD COLUMN returned_by INTEGER REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE work_logs ADD COLUMN returned_at TEXT;
-- A return reason exists only on a draft, together with who returned it and when; submitting clears all three.
ALTER TABLE work_logs ADD COLUMN return_reason TEXT CHECK (
    (return_reason IS NULL AND returned_by IS NULL AND returned_at IS NULL)
    OR (status_code = 'created' AND length(trim(return_reason)) > 0 AND returned_by IS NOT NULL AND returned_at IS NOT NULL)
);

CREATE TABLE work_log_types (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE CHECK (length(trim(code)) > 0),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    updated_at TEXT NOT NULL,
    updated_by INTEGER,
    FOREIGN KEY (updated_by) REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

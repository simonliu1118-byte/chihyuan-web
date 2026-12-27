-- 分段備份（V0.34.32）：備份不再是一個大檔。D1 先把每張表整理成小段 JSON（backup_chunks），
-- Worker 每次只搬一部分到 R2／GCS，並記下進度，所以資料變大時每次的工作量不變。
-- 這兩張表是工作暫存，不進備份。隔離驗證時，隔離資料庫也用自己的 backup_chunks 暫存還原來源。
CREATE TABLE backup_chunks (
    backup_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    table_name TEXT NOT NULL,
    row_count INTEGER NOT NULL CHECK (row_count >= 0),
    -- 還原時才填：這一段的欄位名稱。
    columns_json TEXT,
    -- 還原進度：0 已載入、1 已寫入資料表、2 已核對。
    state INTEGER NOT NULL DEFAULT 0 CHECK (state IN (0, 1, 2)),
    rows_json TEXT NOT NULL,
    PRIMARY KEY (backup_id, seq)
);

-- format_version 2 = 一個 data.json（舊備份，仍可還原）；3 = 多個 data-0001.json 加 manifest.json。
ALTER TABLE backup_sets ADD COLUMN format_version INTEGER NOT NULL DEFAULT 2;
ALTER TABLE backup_sets ADD COLUMN part_count INTEGER NOT NULL DEFAULT 1;
-- 備份進行中的 manifest；兩端都結束後清空，之後以儲存端的 manifest.json 為準。
ALTER TABLE backup_sets ADD COLUMN manifest_json TEXT;
-- 已上傳的檔案數（part_count + 1 表示 manifest 也上傳了）與已讀回核對的檔案數。
ALTER TABLE backup_copies ADD COLUMN uploaded_parts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE backup_copies ADD COLUMN verified_parts INTEGER NOT NULL DEFAULT 0;

-- 一次隔離還原驗證的進度，可中斷後接續。
CREATE TABLE backup_rehearsals (
    id TEXT PRIMARY KEY,
    workspace_scope TEXT NOT NULL,
    backup_id TEXT NOT NULL,
    provider_code TEXT NOT NULL CHECK (provider_code IN ('r2', 'gcs')),
    target_generation TEXT NOT NULL,
    safety_backup_id TEXT,
    phase TEXT NOT NULL CHECK (phase IN ('safety_backup', 'load', 'apply', 'reconcile', 'completed', 'failed')),
    parts_done INTEGER NOT NULL DEFAULT 0,
    failures INTEGER NOT NULL DEFAULT 0,
    -- 免費版 D1 每天寫入筆數有限；當天用量與可再繼續的時間。
    write_day TEXT,
    rows_written INTEGER NOT NULL DEFAULT 0,
    resume_after TEXT,
    actor_member_id INTEGER NOT NULL,
    request_id TEXT NOT NULL,
    lease_until TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX idx_backup_rehearsals_active ON backup_rehearsals(workspace_scope, phase);

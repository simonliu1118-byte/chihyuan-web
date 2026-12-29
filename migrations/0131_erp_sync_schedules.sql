-- V0.35.12 帳號與系統 › ERP 同步（使用者 2026-12-30）：六個每日同步的開始時間集中設定，並記下每次實際跑多久。
-- 沒有設定過的用 shared/erp-sync-center.ts 的預設時間；商品庫別輪替仍用 item_erp_sync_settings（多一個每晚個數）。
CREATE TABLE erp_sync_schedules (
  kind TEXT PRIMARY KEY CHECK (kind IN ('CUSTOMER','SUPPLIER','RECEIVABLE','PAYABLE','ITEM')),
  start_time TEXT NOT NULL CHECK (start_time GLOB '[0-2][0-9]:[0-5][0-9]' AND start_time < '24:00'),
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES app_members(id) ON DELETE SET NULL
);

-- 每次同步從查詢程式開始做第一個工作算起，不含排隊等待。run_id 是同步紀錄或 ERP 查詢的 id。
CREATE TABLE erp_sync_times (
  run_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('CUSTOMER','SUPPLIER','RECEIVABLE','PAYABLE','ITEM','ITEM_DETAIL')),
  manual INTEGER NOT NULL CHECK (manual IN (0,1)),
  succeeded INTEGER NOT NULL CHECK (succeeded IN (0,1)),
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  error_message TEXT
);
CREATE INDEX idx_erp_sync_times_recent ON erp_sync_times(kind, started_at DESC);

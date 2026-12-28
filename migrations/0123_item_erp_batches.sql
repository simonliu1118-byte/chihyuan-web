-- V0.34.48 商品頁批號庫存與庫別日期（使用者 2026-12-28）。
-- 庫別：上次盤點日、最近入庫日、最近出庫日由每晚輪替與「立即更新」一併保存。
ALTER TABLE item_erp_warehouses ADD COLUMN last_count_date TEXT;
ALTER TABLE item_erp_warehouses ADD COLUMN last_in_date TEXT;
ALTER TABLE item_erp_warehouses ADD COLUMN last_out_date TEXT;
-- 批號庫存：一個商品一列，只存最近一次結果；改成非批號管理時刪除。
CREATE TABLE item_erp_batches (
  item_id INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  rows_json TEXT NOT NULL CHECK (json_valid(rows_json)),
  read_at TEXT NOT NULL
);

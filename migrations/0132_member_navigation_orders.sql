-- V0.35.13 左邊目錄「業務模組」由每個人自行排序（使用者 2026-12-30）。沒有紀錄的人用預設順序。
CREATE TABLE member_navigation_orders (
  member_id INTEGER PRIMARY KEY REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE CASCADE,
  business_keys_json TEXT NOT NULL CHECK (length(business_keys_json) <= 2000 AND json_valid(business_keys_json)),
  updated_at TEXT NOT NULL
);

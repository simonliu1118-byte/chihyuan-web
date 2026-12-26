-- V0.34.28 客戶 ERP 同步的對照補齊與代號紀錄（使用者 2026-12-27）。
-- 1. 地區另加三筆（shared/taiwan-regions.ts ERP_EXTRA_REGIONS）：ERP 通路別 CYI＝嘉義縣/市、E＝網路、INT＝國際，
--    一個代號對一個地區；原本 22 個縣市不動。網路、國際放在新的「其他」群組。
-- 2. customer_erp_sync_runs.codes_json：同步成功時，目前 ERP 客戶的業務人員／型態別／通路別各代號、客戶數、
--    對不對得到網站資料，[{"field":"業務人員","code":"…","count":n,"mapped":0|1}]。與上一次有紀錄的成功同步比，
--    多出來的代號就是新的，顯示在 客戶設定 › ERP 同步。舊紀錄為 NULL（沒有比較基準，不算新的）。
INSERT OR IGNORE INTO regions (id, code, name, group_code, sort_order, is_active) VALUES
  (23, 'CYX', '嘉義縣/市', 'SOUTH', 14, 1),
  (24, 'NET', '網路', 'OTHER', 24, 1),
  (25, 'INTL', '國際', 'OTHER', 25, 1);

ALTER TABLE customer_erp_sync_runs ADD COLUMN codes_json TEXT CHECK(codes_json IS NULL OR json_valid(codes_json));

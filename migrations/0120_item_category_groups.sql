-- 商品大類：ERP 商品分類代號的第一碼對應的名稱，商品清單的「分類」篩選依此分組（只影響畫面）。
-- ERP 出現新的開頭時畫面先顯示代號，在 商品設定 › 商品大類 補上名稱。
CREATE TABLE item_category_groups (
 prefix TEXT PRIMARY KEY CHECK(length(prefix)=1),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 10),
 updated_at TEXT NOT NULL,
 updated_by INTEGER REFERENCES app_members(id) ON DELETE SET NULL
);
INSERT INTO item_category_groups(prefix,name,updated_at,updated_by) VALUES
 ('A','醫療器材','2026-12-28T00:00:00.000Z',NULL),
 ('B','書籍','2026-12-28T00:00:00.000Z',NULL),
 ('C','保健用品','2026-12-28T00:00:00.000Z',NULL),
 ('D','模型掛圖','2026-12-28T00:00:00.000Z',NULL),
 ('E','其他','2026-12-28T00:00:00.000Z',NULL),
 ('F','零配件','2026-12-28T00:00:00.000Z',NULL),
 ('G','維修訂製','2026-12-28T00:00:00.000Z',NULL);

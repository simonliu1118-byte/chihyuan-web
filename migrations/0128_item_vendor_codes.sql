-- V0.35.7 商品 × 廠商對照表（使用者 2026-12-30）。
-- 廠商品號、廠商品名掛在商品底下，一個商品在一個叫貨來源最多一組。
CREATE TABLE item_vendor_codes (
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  source_id INTEGER NOT NULL REFERENCES ordering_sources(id) ON DELETE CASCADE,
  vendor_item_code TEXT NOT NULL DEFAULT '' CHECK (length(vendor_item_code) <= 200),
  vendor_item_name TEXT NOT NULL DEFAULT '' CHECK (length(vendor_item_name) <= 200),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (item_id, source_id),
  CHECK (vendor_item_code <> '' OR vendor_item_name <> '')
);
CREATE INDEX idx_item_vendor_codes_source ON item_vendor_codes(source_id);
-- 有品號而且找得到商品的舊記憶搬過來；沒品號的新品、還沒同步到的品號留在 ordering_vendor_items。
INSERT INTO item_vendor_codes(item_id,source_id,vendor_item_code,vendor_item_name,updated_at)
SELECT i.id,v.source_id,v.vendor_item_code,v.vendor_item_name,v.updated_at
  FROM ordering_vendor_items v JOIN items i ON i.item_no=v.item_key
 WHERE v.key_type='CODE' AND (v.vendor_item_code<>'' OR v.vendor_item_name<>'');
DELETE FROM ordering_vendor_items
 WHERE key_type='CODE' AND EXISTS(SELECT 1 FROM items i JOIN item_vendor_codes c ON c.item_id=i.id
   WHERE i.item_no=ordering_vendor_items.item_key AND c.source_id=ordering_vendor_items.source_id);

-- V0.33.39: wholesale rows get a free-text `condition` (「300個以上」) and `unit` becomes a real sale unit
-- (the item's base unit or one of its converted units). Old rows whose `unit` was really a condition
-- (not the base unit, not a from/to unit of the item's conversions) move that text to `condition`
-- and get the base unit; other rows keep their unit with an empty condition.
CREATE TABLE item_wholesale_prices_new (
 id INTEGER PRIMARY KEY,
 item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
 condition TEXT NOT NULL DEFAULT '' CHECK(length(condition)<=200),
 unit TEXT NOT NULL CHECK(length(trim(unit)) BETWEEN 1 AND 40),
 price INTEGER NOT NULL CHECK(price>=0),
 sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order>=0),
 UNIQUE(item_id,condition,unit)
);
INSERT INTO item_wholesale_prices_new(id,item_id,condition,unit,price,sort_order)
SELECT w.id,w.item_id,
 CASE WHEN w.unit=i.base_unit
   OR EXISTS(SELECT 1 FROM item_unit_conversions c WHERE c.item_id=w.item_id AND (c.from_unit=w.unit OR c.to_unit=w.unit))
  THEN '' ELSE w.unit END,
 CASE WHEN w.unit=i.base_unit
   OR EXISTS(SELECT 1 FROM item_unit_conversions c WHERE c.item_id=w.item_id AND (c.from_unit=w.unit OR c.to_unit=w.unit))
  THEN w.unit ELSE i.base_unit END,
 w.price,w.sort_order
FROM item_wholesale_prices w JOIN items i ON i.id=w.item_id;
DROP TABLE item_wholesale_prices;
ALTER TABLE item_wholesale_prices_new RENAME TO item_wholesale_prices;
CREATE INDEX idx_item_wholesale_prices_item ON item_wholesale_prices(item_id,sort_order,id);

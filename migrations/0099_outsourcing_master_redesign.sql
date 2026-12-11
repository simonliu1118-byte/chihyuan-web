-- V0.33.18 委外代工介面改版：協力廠商電話 2、代工單價歷史（依生效日）、每個成品只能有一份 BOM。

ALTER TABLE contractors ADD COLUMN phone2 TEXT;

CREATE TABLE contractor_price_history (
 id INTEGER PRIMARY KEY,
 contractor_id INTEGER NOT NULL REFERENCES contractors(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 item_id INTEGER NOT NULL REFERENCES items(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 effective_date TEXT NOT NULL,
 unit_price INTEGER NOT NULL CHECK(unit_price>=0),
 pricing_unit TEXT NOT NULL CHECK(length(trim(pricing_unit))>0),
 note TEXT,
 created_at TEXT NOT NULL,
 created_by INTEGER REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 UNIQUE(contractor_id,item_id,effective_date)
);
CREATE INDEX idx_contractor_price_history_lookup ON contractor_price_history(contractor_id,item_id,effective_date);

-- 既有現行單價各補一筆歷史（生效日 = 最後更新日）。
INSERT INTO contractor_price_history(contractor_id,item_id,effective_date,unit_price,pricing_unit,note,created_at,created_by)
SELECT contractor_id,item_id,date(updated_at),unit_price,pricing_unit,note,updated_at,updated_by FROM contractor_pricing;

-- 一個成品只有一份 BOM（recipe_ref 保留相容，之後自動等於品號）。
CREATE UNIQUE INDEX ux_bom_recipes_finished_item ON bom_recipes(finished_item_id);

-- 進貨輔助依品號＋單位分列 (V0.31.4): one 品號 may be sold in several 單位 (盒、箱), so the sales history
-- is kept per (品號, 單位). Existing rows keep their data: erp_sales_items keeps its stored unit ('' when
-- null) and each erp_sales_daily row takes the unit its 品號 has in erp_sales_items ('' when unknown).
-- erp_sales_days is per date only and is not changed.

CREATE TABLE erp_sales_items_new (
    item_code TEXT NOT NULL CHECK (length(item_code) BETWEEN 1 AND 40),
    unit TEXT NOT NULL DEFAULT '' CHECK (length(unit) <= 40),
    item_name TEXT NOT NULL DEFAULT '',
    stock REAL,
    stock_at TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (item_code, unit)
);
INSERT INTO erp_sales_items_new(item_code,unit,item_name,stock,stock_at,updated_at)
SELECT item_code,COALESCE(unit,''),item_name,stock,stock_at,updated_at FROM erp_sales_items;

CREATE TABLE erp_sales_daily_new (
    item_code TEXT NOT NULL CHECK (length(item_code) BETWEEN 1 AND 40),
    unit TEXT NOT NULL DEFAULT '' CHECK (length(unit) <= 40),
    sale_date TEXT NOT NULL CHECK (sale_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    sold REAL NOT NULL DEFAULT 0,
    returned REAL NOT NULL DEFAULT 0,
    sold_gift REAL NOT NULL DEFAULT 0,
    returned_gift REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    query_id TEXT NOT NULL,
    PRIMARY KEY (item_code, unit, sale_date)
);
INSERT INTO erp_sales_daily_new(item_code,unit,sale_date,sold,returned,sold_gift,returned_gift,updated_at,query_id)
SELECT d.item_code,COALESCE((SELECT i.unit FROM erp_sales_items i WHERE i.item_code=d.item_code),''),
       d.sale_date,d.sold,d.returned,d.sold_gift,d.returned_gift,d.updated_at,d.query_id
  FROM erp_sales_daily d;

DROP INDEX idx_erp_sales_daily_date;
DROP TABLE erp_sales_daily;
DROP TABLE erp_sales_items;
ALTER TABLE erp_sales_daily_new RENAME TO erp_sales_daily;
ALTER TABLE erp_sales_items_new RENAME TO erp_sales_items;
CREATE INDEX idx_erp_sales_daily_date ON erp_sales_daily(sale_date, item_code, unit);

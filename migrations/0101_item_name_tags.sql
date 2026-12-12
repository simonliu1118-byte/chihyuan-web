-- 商品品名標籤資料化：ERP 品名開頭的 <標籤> 由資料表決定是否顯示成彩色標籤（只影響畫面，品名本身不改）。
-- 新標籤由 ERP 同步發現後先是 pending，經確認才變成 confirmed；並新增「商品－品名標籤通知」次級權限（需先有商品）。
CREATE TABLE item_name_tags (
 tag TEXT PRIMARY KEY CHECK(length(tag) BETWEEN 1 AND 20),
 kind TEXT NOT NULL CHECK(kind IN('ended','outOfStock','lastFew','changed','special','notTag')),
 status TEXT NOT NULL CHECK(status IN('confirmed','pending')),
 suggested_kind TEXT CHECK(suggested_kind IS NULL OR suggested_kind IN('ended','outOfStock','lastFew','changed','special')),
 first_seen_at TEXT NOT NULL,
 confirmed_at TEXT,
 confirmed_by INTEGER REFERENCES app_members(id) ON DELETE SET NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX idx_item_name_tags_status ON item_name_tags(status,first_seen_at);

INSERT INTO item_name_tags(tag,kind,status,suggested_kind,first_seen_at,confirmed_at,confirmed_by,updated_at) VALUES
 ('絕版','ended','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('停售','ended','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('停產','ended','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('無生產','ended','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('無代理','ended','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('無經銷','ended','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('缺書','outOfStock','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('缺貨','outOfStock','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('無貨','outOfStock','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('再版中','outOfStock','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('未出版','outOfStock','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('最後1本','lastFew','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('最後1個','lastFew','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('最後1片','lastFew','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('最後2片','lastFew','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('最後2尊','lastFew','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('最後一批','lastFew','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('舊價最後1本','lastFew','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('最後1支/暫缺','lastFew','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('改版','changed','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('改款','changed','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('升級8冊版','changed','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('改艾功夫','changed','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('特訂','special','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('需確認','special','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z'),
 ('輔行訣五臟用藥法要','notTag','confirmed',NULL,'2026-12-12T00:00:00.000Z','2026-12-12T00:00:00.000Z',NULL,'2026-12-12T00:00:00.000Z');

ALTER TABLE app_member_module_access RENAME TO app_member_module_access_before_name_tag;
CREATE TABLE app_member_module_access (
 member_id INTEGER NOT NULL,
 module_code TEXT NOT NULL CHECK(module_code IN (
 'CUSTOMERS','ITEMS','ITEMS_COST_MARGIN','ITEMS_NAME_TAG_NOTICE','DEFECTS','ORDERS','OUTSOURCING','WORKLOGS',
 'ERP_ITEM_QUERY','ERP_CUSTOMER_QUERY','ERP_RECEIVABLE_QUERY','ERP_ITEM_COST',
 'ERP_SUPPLIER_QUERY','ERP_RESTOCK_ASSIST','ORDERING','ORDERING_CN_PURCHASE','STORE_CUSTOMER_ORDERS',
 'STORE_STOCKTAKE','STORE_MONTHLY_TODOS','STORE_REPAIRS','BOT_CENTER',
 'ANNOUNCEMENT_PUBLISH','PERSONAL_NOTICE_SEND')),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN(0,1)),
 updated_at TEXT NOT NULL,
 updated_by INTEGER,
 PRIMARY KEY(member_id,module_code),
 FOREIGN KEY(member_id) REFERENCES app_members(id) ON DELETE CASCADE,
 FOREIGN KEY(updated_by) REFERENCES app_members(id) ON DELETE RESTRICT
);
INSERT INTO app_member_module_access SELECT * FROM app_member_module_access_before_name_tag;
DROP TABLE app_member_module_access_before_name_tag;
CREATE INDEX idx_app_member_module_access_enabled ON app_member_module_access(member_id,enabled,module_code);

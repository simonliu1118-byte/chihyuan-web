-- 商品、客戶的完整清單（V0.34.41）：清單、搜尋、篩選要用的欄位先組好成幾段 JSON，畫面一次拿走，
-- 之後只補讀有變動的列。可隨時由 items／customers 重做，所以不進備份；還原後第一次打開頁面自動重做。
CREATE TABLE list_snapshots (
 kind TEXT NOT NULL CHECK(kind IN ('items','customers')),
 part INTEGER NOT NULL CHECK(part>=0),
 built_at TEXT NOT NULL,
 row_count INTEGER NOT NULL CHECK(row_count>=0),
 body TEXT NOT NULL,
 PRIMARY KEY (kind,part)
);
-- 補讀用：商品清單的內容只有 ERP 會改，看 ERP 資料變動時間；客戶網站也會新增、修改，看最後修改時間。
CREATE INDEX idx_items_erp_synced_at ON items(erp_synced_at);
CREATE INDEX idx_customers_updated_at ON customers(updated_at);

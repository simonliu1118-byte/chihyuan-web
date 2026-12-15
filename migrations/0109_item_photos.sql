-- V0.33.46: up to three product photos per item. Metadata only: the JPEG bodies (1080px long side, plus a
-- 320px thumbnail each) live in the private R2 bucket bound as ITEM_FILES under items/<itemId>/<fileId>.jpg.
-- position 1 is the cover shown in the 基本資料 grid. A save replaces the whole set in one D1 batch.
CREATE TABLE item_photos (
 item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
 position INTEGER NOT NULL CHECK(position BETWEEN 1 AND 3),
 file_id TEXT NOT NULL UNIQUE CHECK(length(file_id)=36),
 width INTEGER NOT NULL CHECK(width>0),
 height INTEGER NOT NULL CHECK(height>0),
 bytes INTEGER NOT NULL CHECK(bytes>0),
 thumb_bytes INTEGER NOT NULL CHECK(thumb_bytes>0),
 created_at TEXT NOT NULL,
 created_by INTEGER NOT NULL,
 created_by_name TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(item_id,position)
);

-- 門市訂購「加入叫貨單」 (V0.34.3). One row links one line of a 門市訂購 to the 叫貨單 line it was added to.
-- store_order_line_id is UNIQUE: a line is added once (「已加入」), and it can be added again only after
-- the 叫貨單 line is removed or the draft is deleted/voided (the link row goes with it: ON DELETE CASCADE
-- on ordering_line_id and ordering_order_id). Editing a 門市訂購 rebuilds its lines, which also drops
-- its links (ON DELETE CASCADE on store_order_line_id); quantity already added to a draft stays there.
-- quantity is the amount this link added to the 叫貨單 line (kept for the record; never used to undo).
-- store_order_id is the parent 門市訂購, kept so 叫貨單送出 can find the orders it may advance.
CREATE TABLE store_order_ordering_links (
 id INTEGER PRIMARY KEY,
 store_order_id INTEGER NOT NULL REFERENCES store_customer_orders(id) ON UPDATE RESTRICT ON DELETE CASCADE,
 store_order_line_id INTEGER NOT NULL UNIQUE REFERENCES store_customer_order_lines(id) ON UPDATE RESTRICT ON DELETE CASCADE,
 ordering_order_id INTEGER NOT NULL REFERENCES ordering_orders(id) ON UPDATE RESTRICT ON DELETE CASCADE,
 ordering_line_id INTEGER NOT NULL REFERENCES ordering_lines(id) ON UPDATE RESTRICT ON DELETE CASCADE,
 quantity REAL NOT NULL CHECK (quantity > 0),
 created_at TEXT NOT NULL,
 created_by INTEGER REFERENCES app_members(id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX idx_store_order_ordering_links_store ON store_order_ordering_links(store_order_id);
CREATE INDEX idx_store_order_ordering_links_ordering ON store_order_ordering_links(ordering_order_id);
CREATE INDEX idx_store_order_ordering_links_line ON store_order_ordering_links(ordering_line_id);

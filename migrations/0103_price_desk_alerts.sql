-- 價格觀測室通知（CY Web 連動第二階段，使用者 2026-12-13）。
-- 價格觀測室每 10 分鐘把「現在要看的商品」整份送來（PriceDeskNotifier.replaceAlerts）；這裡只記品號和一個看不出價格的
-- 版本碼（signature），不存任何市場價或售價。鈴鐺依此即時多出提醒行；點過就記在 price_desk_alert_reads，
-- 同一個版本碼不再提醒，市場最低價變了（版本碼變）才再提醒。
CREATE TABLE price_desk_alerts (
 item_no TEXT PRIMARY KEY CHECK(length(item_no) BETWEEN 1 AND 64),
 signature TEXT NOT NULL CHECK(length(signature) BETWEEN 1 AND 64),
 flagged_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE TABLE price_desk_alert_reads (
 member_id INTEGER NOT NULL,
 item_no TEXT NOT NULL,
 signature TEXT NOT NULL,
 read_at TEXT NOT NULL,
 PRIMARY KEY(member_id,item_no),
 FOREIGN KEY(member_id) REFERENCES app_members(id) ON DELETE CASCADE
);

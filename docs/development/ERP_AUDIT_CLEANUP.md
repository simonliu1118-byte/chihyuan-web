# 清除舊的 ERP 自動查詢成功紀錄（一次性，手動）

> 使用者 2026-12-27 同意刪除。這份只說明怎麼做，程式和 migration 都不會自己執行。V0.34.33 起不再產生這種紀錄。

## 什麼時候做

1. V0.34.33 已在正式環境執行。
2. **當天**的備份在 R2 已驗證（週三、週日連 GCS 也要驗證），這樣刪掉的紀錄在備份裡還找得到。
3. 不在每日備份時段（臺灣 03:30–05:55）內做，備份進行中也不做。

## 刪哪些、留哪些

只刪同時符合下面全部條件的 `audit_events`：`entity_type='erp_item_query'`、`action='erp_item_query.completed'`、`actor_employee_id IS NULL`、結果是 `DONE`、工作類型不是 `OFFICIAL_DOWNLOAD`。

保留：失敗與查無資料的自動查詢、有人送出的查詢、逾時、每日摘要、官方檔案下載（檔案來源的證明），以及其他所有動作。

## 步驟

先數一次，記下 `targets` 與 `others`：

```sql
SELECT SUM(hit) AS targets, SUM(1-hit) AS others, MAX(CASE WHEN hit THEN id END) AS last_target FROM (
  SELECT id, (entity_type='erp_item_query' AND action='erp_item_query.completed' AND actor_employee_id IS NULL
    AND status_to='DONE' AND json_extract(metadata_json,'$.outcome')='DONE'
    AND json_extract(metadata_json,'$.queryType')<>'OFFICIAL_DOWNLOAD') IS TRUE AS hit
  FROM audit_events);
```

再重複執行下面這句，直到 `changes` 為 0；`:last_target` 填上一步的數字，之後新增的紀錄不會被碰到：

```sql
DELETE FROM audit_events WHERE id IN (
  SELECT id FROM audit_events
  WHERE id<=:last_target AND entity_type='erp_item_query' AND action='erp_item_query.completed' AND actor_employee_id IS NULL
    AND status_to='DONE' AND json_extract(metadata_json,'$.outcome')='DONE'
    AND json_extract(metadata_json,'$.queryType')<>'OFFICIAL_DOWNLOAD'
  ORDER BY id LIMIT 1000);
```

最後再數一次：`targets` 要是 0，`others` 不能變少（這段時間新增的會變多）。數字不對就停下來，不要再刪。

## 額度

D1 免費版每天可寫 100,000 列。刪一筆連同三個索引約算 4 列，5,300 多筆約 21,000 列，一天內做得完。每次 1,000 筆是為了不碰到單句的時間上限。

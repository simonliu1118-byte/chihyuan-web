# CY Web V0.33.0 商品 ERP 同步交接

基準為 main V0.32.1（`5e78c6c5`）。本次範圍是高雄 ERP，交付後由 Claude 審查。實作與驗收使用隔離環境及合成資料。

- [WO-0.33.0](../development/work-orders/WO-0.33.0.md)
- [欄位歸屬與排程設計](../architecture/ITEM_ERP_SYNC_DESIGN.md)
- [ERP Agent 傳輸契約](../architecture/ERP_ITEM_QUERY_BRIDGE_CONTRACT.md)

## 實作與資料庫

| 項目 | 結果 |
| --- | --- |
| Migration 0092 | 新增商品的 ERP 正式欄位、版本化 JSON、ERP 資料最後變動時間、缺漏停用時間、唯一可空的新品號。保留原 ID、網站售價、平台品類、備註及換算。使用既有遷移模式保留佇列與索引，允許排程工作使用空的員工 ID。 |
| 庫別設定 | 以商品 ID＋庫別代碼識別。保存庫別名稱、庫性、儲位、安全存量、補貨點、經濟批量和資料變動日期。讀取時間另外記在商品的輪替狀態，這樣同樣內容再讀一次時只有輪替狀態需移動。 |
| 全量同步 | 台灣時間 02:30，既有每五分鐘排程最多補到 02:55。依 Agent V1.4.0 分頁能力接續，已寫入的頁面在後續失敗時保留。不完整的同步不處理缺漏停用。最後一頁成功後，才將已確認缺漏的舊品號停用，並保留分享相同商品 ID 的交易資料。 |
| 庫別輪替 | 台灣時間預設 03:30，每批 300 筆，可調 1–1000 筆。佇列一次只放下一個庫別工作，使用者查詢優先。按最近一次嘗試時間排序，失敗的品號也會先移到隊尾，避免反覆失敗的品號阻礙其他品號。畫面最舊日期依成功讀取時間。 |
| 單筆立即更新 | 明細上方和庫存欄旁共用同一個 `ITEM_NO`，兩個按鈕同時等待。即時一般查詢亦回寫有傳回的欄位。查無的單筆保留現有商品。單筆與輪替採不同的單頭／庫別讀取時間。 |
| 商品唯讀 | 新增、刪除、停用、改號、送 ERP 欄位的 PATCH 一律 403，含超級管理員。只接受網站欄位。網站 PATCH 仍用原版 revision 防重送與並行覆蓋。 |
| 毛利與權限 | ERP 標準進價以四位小數定點供既有毛利計算，完整原字串仍存 ERP 結構。進價及成本必須具備 `ERP_ITEM_COST`，毛利另需 `ITEMS_COST_MARGIN`。成本異動在商品與共用稽核查詢一併過濾。成本稅別可由具現行成本及毛利權限的人修改。 |
| 備份 | 更新備份結構版本與欄位對照。舊備份可還原，商品缺少輪替狀態時補空白狀態。工作佇列與分頁缺漏證據屬暫態，排程會將還原後沒有佇列的進行中批次標為失敗。 |

## API

| 方法與路徑 | 語意 |
| --- | --- |
| `GET /api/business/items`、`GET /api/business/items/:id` | 商品清單與 ERP 欄位、網站欄位、最近成功時間、庫別設定。清單保留停用篩選，另回新品號。 |
| `PATCH /api/business/items/:id` | 只接受 `expectedRevision`、成本稅別、門市及診所價格、批發價、網路價、平台品類、備註、單位換算。 |
| `GET /api/business/items/erp-sync` | 管理員的同步紀錄與輪替參數。 |
| `POST /api/business/items/erp-sync` | 管理員要求系統重跑全部品號。相同類型已有工作時回 409。 |
| `PUT /api/business/items/erp-sync` | 管理員儲存 `detailLimit` 與 `detailTime`。 |
| `POST /api/erp/item-queries` | 使用 `refreshItemMaster:true` 建立指定商品的單筆工作。由原工作查詢路徑讀取進度。 |
| `POST /api/erp-agent/item-queries/{claim, :id/progress, :id/complete}` | 沿用 Agent 憑證及工作佇列，增加 `ITEM_SYNC` 派工、回報與接續。 |

## D1 讀寫估算

同一工作以 100 個品號一次 `IN` 比對。全量分頁缺漏比對走商品的有索引品號範圍，每頁只累積缺漏的候選 ID，無每日逐筆已讀標記。庫別輪替走時間索引，單筆庫別依商品 ID/庫別鍵更新。無變動的商品與庫別都不更新。庫存變動只更新商品快照與修訂版本。其他欄位的異動用共用稽核保存，成本事件另外授權。

下表假設 3,000 品號、約 7 個全量回報、輪替 300 品號、每品號 2 個庫別。以邏輯資料列估計，含佇列、紀錄、輪替時間及每日排程，未乘上 Cloudflare 索引維護額度。確切量依 ERP 的品號範圍、變動欄與 D1 計數而定，沒有讀取正式庫存。

| 情境 | 每日讀列估計 | 每日寫列估計 | 商品資料與歷史 |
| --- | ---: | ---: | --- |
| 首次建檔 | 約 5,000–9,000 | 約 12,000–16,000 | 3,000 商品、3,000 輪替狀態，最多各一筆普通及成本歷史每品號。 |
| 平日，約 40 個品號變動 | 約 9,000–13,000 | 約 2,500–3,500 | 40 品號按差異更新，不變的 2,960 品號不寫。 |
| 1,500 品號只有庫存改變 | 約 9,000–15,000 | 約 4,000–5,000 | 多寫 1,500 筆商品快照，這些庫存變動不寫商品歷史。 |

整合測試以 `EXPLAIN QUERY PLAN` 驗證品號批次比對走唯一索引，缺漏比對走啟用商品的品號範圍索引。每頁報文與資料庫參數分開限制，符合 [Cloudflare D1 限制](https://developers.cloudflare.com/d1/platform/limits/)。

## 規格與正式環境待核對

- Agent 輸出上限依實際 V1.4.0 契約每頁 500 筆，Worker 比對每批最多 100。全量從 `0` 到 40 個 `z`，沿用工單的英數區間。正式首跑需核對高雄 ERP 品號字元範圍及 ERP 排序規則是否與 Agent 回報順序相容。不在掃描區間的既有品號不會被該次標為不存在。
- 正式 ERP 上的工作耗時及讀寫額度仍待實機量測。一次性重讀全部庫別屬切換新 ERP 前的後續作業。

## 實際畫面

隔離 Vite 驗收頁載入商品頁的正式 React 元件。用 Playwright、合成回應驗證兩個單筆按鈕共享等待、全量同步狀態、唯讀編輯與頁面無水平溢出。

| 情境 | 桌機 1440 | 手機 390 |
| --- | --- | --- |
| 商品明細 | [1440](item-erp-sync-0330/item-detail-1440.jpg) | [390](item-erp-sync-0330/item-detail-390.jpg) |
| 展開管理、採購、售價、成本及庫別 | [1440](item-erp-sync-0330/item-detail-expanded-1440.jpg) | [390](item-erp-sync-0330/item-detail-expanded-390.jpg) |
| 修改網站欄位 | [1440](item-erp-sync-0330/item-website-edit-1440.jpg) | [390](item-erp-sync-0330/item-website-edit-390.jpg) |
| 單筆同步中 | [1440](item-erp-sync-0330/item-single-running-1440.jpg) | [390](item-erp-sync-0330/item-single-running-390.jpg) |
| 設定與同步紀錄 | [1440](item-erp-sync-0330/item-sync-settings-1440.jpg) | [390](item-erp-sync-0330/item-sync-settings-390.jpg) |
| 全系統立即同步進行中 | [1440](item-erp-sync-0330/item-full-running-1440.jpg) | [390](item-erp-sync-0330/item-full-running-390.jpg) |

## 驗收

- 新增 `scripts/item-erp-sync.test.mjs`，涵蓋匯出欄名與格式、全量接續、無差異不寫、庫存不寫歷史、網站欄位保留、缺漏停用與恢復、中斷不停用、單筆與輪替、排程去重、成本過濾及超級管理員唯讀。
- 前端及 Worker TypeScript、`validate:source` 和新增的 6 項整合測試均通過。
- 隔離 D1 驗收確認 0092 已套用。Worker HTTP 以同步服務建合成商品，核對產品 ID、精確成本、表單版本、同期引用與網頁角色封鎖。套件也驗證外鍵、備份還原和 Worker+D1 的其他既有流程。
- Windows 本機最近一次全套測試 1,144／1,155。11 個未通過包含缺少外部 CYapps 原始碼的 `audit-account-portal`，以及 10 個備份 HTTP、安全入口、schema 指紋測試。GitHub PR 的 CI 結果以最新提交的 Checks 為準。

## Claude 審查

| 日期 | 審查結果 | 審查意見 |
| --- | --- | --- |
| | | |

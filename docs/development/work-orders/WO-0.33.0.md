# 工單 WO-0.33.0｜商品主檔與高雄 ERP 同步（第 1 步）

## 基準與交付
- 基準：`main`（V0.32.0 之後）。新版本號 0.33.0，可分 Build 提交，但一個 PR。
- **規格來源（必讀、以它為準）**：`docs/architecture/ITEM_ERP_SYNC_DESIGN.md`。另讀 `ITEM_MODULE_CONTRACT.md`、`ERP_ITEM_QUERY_BRIDGE_CONTRACT.md`、`UI_COMPONENT_CATALOG.md`、`CY_WEB_VISUAL_GUIDE.md`。
- 交接文件：`docs/handoff/CYWEB-ITEM-ERP-SYNC-YYYYMMDD.md`，列出改動、migration、API、測試結果、截圖路徑、與規格不同之處；「Claude 審查」一欄留空。
- 合併部署條件：CI 通過且 Claude 審查無誤。你不要自己合併或部署。

## 一、資料庫（新 migration，下一個編號）
1. 商品表補正式欄位（規格 §1.1 為唯一欄位清單；匯出檔沒有的欄位不做）（見規格 §2）、`erp_profile_json`、`erp_synced_at`、`erp_missing_since`（ERP 已無此品號時間，用於停用）、`planned_item_no`（新品號預定，唯一、可空）。
2. 商品 ERP 庫別設定子表（品號×庫別：庫別名稱、庫性、儲位、安全存量、補貨點、經濟批量、讀取時間）。
3. 同步紀錄表：開始／完成時間、觸發方式（排程／手動／單筆）、讀到、新增、更新、停用、恢復筆數、狀態、失敗原因。
4. 依專案慣例註冊 migration（`worker/backup/portable-backup.ts` 的 `CURRENT_MIGRATION`、`schema-columns.ts`、驗證腳本；比照 0089～0091 的做法）。

## 二、後端
1. 新查詢工作類型 `ITEM_SYNC`（比照 `RESTOCK` 的排隊、領取、進度、分批完成）：Agent 每批回傳約 200 筆品號完整資料；網站逐批 upsert；全部完成才做「停用」判斷（規格 §2）。中途失敗不判斷停用。
2. upsert 規則：依品號；ERP 欄位有變才寫，寫入商品修改紀錄（操作者「高雄 ERP 同步」）；CY Web 維護欄位（規格 §1.4）絕不覆蓋。
3. 單筆回寫：現有 `ITEM_NO` 查詢完成時，以結果更新該品號單頭與庫別設定（只更新查詢有回傳的欄位）。
3a. 庫別設定輪替 `ITEM_DETAIL_SYNC`：依規格 §3，每晚建立一批（預設 300 個、依庫別設定最舊排序），批次大小與時段管理員可調；排在使用者查詢之後。
4. 排程：每天台灣 02:30 建立一筆 `ITEM_SYNC`（若已有排隊或執行中則不重複建立）。手動「全系統立即同步」限管理員（按鈕文字要寫明是全部品號，不是單筆）。
5. 權限：進價、成本欄位只回傳給有 `ERP_ITEM_COST` 的人；伺服器端過濾，不靠前端隱藏。
6. Agent 回傳格式寫進 `ERP_ITEM_QUERY_BRIDGE_CONTRACT.md`（新增 ITEM_SYNC 一節），並在 `shared/` 定義型別與驗證（欄位長度、數值字串格式、選項代碼）。

## 三、畫面
1. 商品明細：庫存數量（單頭同步保存）旁「即時庫存查詢」與標題列「立即更新」兩個按鈕，行為相同：建立單筆 `ITEM_NO` 查詢並回寫該品號全部 ERP 欄位、庫存與庫別設定，查詢中轉圈不可重按。ERP 欄位唯讀，依規格 §1.1 分組（基本／分類／管理／採購／售價／進價與成本），標「高雄 ERP・同步於 YYYY/MM/DD HH:mm」；「查即時資料」照舊。成本分組依權限顯示。
2. 商品列表：可依停用篩選；顯示新品號（預定）欄（可空）。
3. 商品設定（管理員）：同步紀錄列表、全系統立即同步、最近一次結果摘要。
4. 遵守元件規範：表格式唯讀欄位、無多餘灰字、日期數字不折行、格線內距、視窗 footer 靠右。

## 四、測試與驗收
- 以樣本匯出檔欄名做解析測試（欄名前空白、選項「代碼:文字」、百分比字串）。
- 新增測試：首次全量建檔、更新只寫有變動欄位、CY Web 欄位不被覆蓋、ERP 消失→停用→再出現→恢復、中途失敗不停用、單筆回寫、成本欄位權限過濾、排程不重複建立、格式驗證。
- `scripts/*.test.mjs` 全過（`audit-account-portal` 若因缺外部檔案無法執行要註明）；兩組 TypeScript、`validate:source`、`validate:d1:local` 通過。
- 截圖（`scripts/visual/` 隔離工具＋示範資料）：商品明細各分組 1440 與 390、同步紀錄頁、立即同步進行中。

## 五、Agent 端（另案，見交辦）
- ERP Agent 需新增 `ITEM_SYNC`（單頭、每批 100 筆）與 `ITEM_DETAIL_SYNC`（逐筆含單身）。`ITEM_SYNC`：執行「品號資料建立作業」Excel 匯出（樣本 `INVI02_1.XLSX` 的格式），解析規格 §1.1 欄位，分批回傳並回報進度。
- 網站端請先依契約做好並以模擬資料測試；Agent 完成後再做實機聯測。

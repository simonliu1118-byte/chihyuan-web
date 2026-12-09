# 工單 WO-0.33.0｜商品主檔與高雄 ERP 同步（第 1 步）

## 基準與交付
- 實作基準為 main V0.32.1，待 Claude 審查。逐項處理、API、截圖、估算及驗收見 [交接文件](../../handoff/CYWEB-ITEM-ERP-SYNC-20261209.md)。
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

## 二之一、D1 讀寫量控制（必做）
- 比對以批次查詢（每批 100 筆品號一次 `IN (...)` 讀回），不要逐筆 SELECT；確認相關查詢都有走索引，不做整表掃描。
- **只寫有變動的品號**；沒變動的不更新任何欄位。
- 「同步時間」記在同步紀錄（每次一筆），商品頁顯示最近一次成功同步的時間；**不要每天把每個品號的 synced_at 都更新一次**（3,000 品號＝每天 3,000 筆無意義寫入）。品號本身只記「ERP 資料最後變動時間」。
- **庫存數量變動不寫修改紀錄**（每天大量變動、無追溯價值）；其他 ERP 欄位變動才寫修改紀錄。
- 庫別設定輪替只寫有變動的庫別列。
- 交接文件附上以示範資料估算的每日讀寫列數（首次建檔、平日、庫存大量變動日）。

## 二之二、商品唯讀（必做）
- 依規格 §0.1：所有角色（含超級管理員）不能新增、修改、刪除、停用、改號商品；畫面拿掉相關按鈕，**伺服器端 API 一律回 403**（訊息「商品請在 ERP 修改」），並補測試證明超級管理員也被擋。
- 例外：同步、單筆立即更新、全系統立即同步。
- 保留可修改的網站欄位與成本改用 ERP 標準進價，依規格 §0.1；伺服器端只允許這些欄位的修改，其餘一律 403。

## 三、畫面
1. 商品明細排版依規格 §4（A 案：不分塊、ERP 欄位無灰底無鎖、可修改欄位名稱右上角藍色小三角形）。
1a. 商品明細：庫存數量（單頭同步保存）旁「即時庫存查詢」與標題列「立即更新」兩個按鈕，行為相同：建立單筆 `ITEM_NO` 查詢並回寫該品號全部 ERP 欄位、庫存與庫別設定，查詢中轉圈不可重按。ERP 欄位唯讀，依規格 §1.1 分組（基本／分類／管理／採購／售價／進價與成本），標「高雄 ERP・同步於 YYYY/MM/DD HH:mm」；「查即時資料」照舊。成本分組依權限顯示。
2. 商品列表：可依停用篩選；顯示新品號（預定）欄（可空）。
3. 商品設定（管理員）：同步紀錄列表、全系統立即同步、最近一次結果摘要。
4. 遵守元件規範：表格式唯讀欄位、無多餘灰字、日期數字不折行、格線內距、視窗 footer 靠右。

## 四、測試與驗收
- 以樣本匯出檔欄名做解析測試（欄名前空白、選項「代碼:文字」、百分比字串）。
- 新增測試：首次全量建檔、更新只寫有變動欄位、CY Web 欄位不被覆蓋、ERP 消失→停用→再出現→恢復、中途失敗不停用、單筆回寫、成本欄位權限過濾、排程不重複建立、格式驗證。
- `scripts/*.test.mjs` 全過（`audit-account-portal` 若因缺外部檔案無法執行要註明）；兩組 TypeScript、`validate:source`、`validate:d1:local` 通過。
- 截圖（`scripts/visual/` 隔離工具＋示範資料）：商品明細各分組 1440 與 390、同步紀錄頁、立即同步進行中。

## 五、Agent 端（已完成：ERP Agent V1.4.0，CYapps PR #665；網站相容已於 V0.32.1 上線）
- 欄位白名單已在 V0.32.1 換成 Agent 回傳 name（`shared/erp-item-query.ts`：`ERP_ITEM_FIELDS` 52 個、`ERP_ITEM_COST_FIELDS` 13 個、`ERP_WAREHOUSE_FIELDS` 10 個）。規格 §1.1 的 ERP 欄名 → 回傳 name：會計→會計分類、料件分類一名稱→會計分類名稱、POS介面→POS分類、料件分類二名稱→POS分類名稱、商品→商品分類、料件分類三名稱→商品分類名稱、最近進價幣別-原幣別→最近進價幣別、最近進價-原幣單價→最近進價原幣單價、NTD→最近進價本國幣、成本欄去掉「@」，其餘同名。單身日期已是 `yyyy/MM/dd`。
- **ITEM_NO**：claim／complete 形態不變，只是欄位變多（單身多庫性、補貨點）。
- **ITEM_SYNC claim**（job 物件，二選一）：
  - A：`{"id","queryType":"ITEM_SYNC","codes":["A00001",…],"includeCost":false}`，codes 1～100 個（可列印 ASCII、不含空白與單引號、≤40 字，重複去掉）。
  - B：`{"id","queryType":"ITEM_SYNC","codeFrom":"A00001","codeTo":"A00500","includeCost":true}`，`codeFrom ≤ codeTo`（字元碼比較）。
- **ITEM_SYNC complete**：`outcome` FOUND（無品號時 NOT_FOUND）；`fields`、`warehouses` 為空陣列；原樣回傳 codes 或 codeFrom／codeTo；`items:[{fields:[{name,value}]}]` 依品號排序（不分大小寫）；`total`；`truncated` 只在範圍查詢達 ERP「總資料筆數限制」（預設 500）時為 true——網站要以最後一個品號為新的 codeFrom 續查，重複那筆略過；codes 模式一律 false。匯出出現不在要求內的品號時 Agent 回 FAILED。
- 進度：開始 `progress {"stage":"STOCK","done":0,"total":1}`，完成 done=1。
- includeCost=false 時成本 13 欄完全不出現（每筆 39 欄）。網站排程的全量同步建議 includeCost=true（同步存入，讀取時依權限過濾）。
- 全量同步：網站依品號範圍分段建立 ITEM_SYNC（B 形態），遇 truncated 續查直到結束；首次沒有品號清單時從最小範圍（例如 `codeFrom:"0"`、`codeTo:"zzzzzzzzzz"`）開始續查。
- 預估耗時（未實測）：100 筆 15～40 秒，500 筆範圍一段可能 1 分鐘以上。
- **網站要先部署 ITEM_SYNC 派工，Agent 才會收到 ITEM_SYNC**（V0.32.1 目前忽略此類型，不會派）。

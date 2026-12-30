# 客戶與供應商比照商品由高雄 ERP 同步（設計草案，2026-12-22）

> 狀態：**客戶部分已實作（V0.34.22，migration 0116；決定見 BD-061）**，供應商仍為草案。2026-12-27 使用者決定取代本文 §3.3 的「網站可修改」欄：已同步客戶由 ERP 來的欄位一律唯讀，網站另存的電話、地址、聯絡人以小藍三角標示可改。原：**設計草案，未實作**；2026-12-22 使用者已回覆 §8 待決事項（見「使用者決定」）。依使用者 2026-12-22「先開始規劃跟商品讀取一樣方式的客戶和供應商部分」。
> 依據：main（VERSION 0.34.10、migration 0113）與 CYapps `apps/CYERPAutoQuery`（VERSION 1.4.7）的原始碼與文件。未查正式 D1，也未查 ERP 資料庫。標「**待確認**」者不可當事實實作。

## 0. 結論與已定事項

| 項目 | 內容 |
|---|---|
| 客戶 | 沿用客戶模組與 `customers` 表。以 `customer_no`＝ERP 客戶代號對應，同步過的客戶其 ERP 欄位唯讀；尚無代號的潛在客戶照舊可在網站建立 |
| 供應商（**已定**，2026-12-22） | 放在**叫貨模組**內，不新增模組。「管理來源」改為「**廠商資料**」；主檔另立 `suppliers` 表（不併入 `ordering_sources`），日後需要（進貨統計、對帳、付款）可拆成獨立模組 |
| 廠商來源連結（已定） | 每個 `VENDOR` 叫貨來源連到一個 ERP 廠商代號；交易條件、付款註記、廠商品號記憶仍在網站修改 |
| 權限（已定） | 供應商沿用 `ORDERING`，不新增權限；客戶沿用 `CUSTOMERS` |
| 商品主供應商（已定） | 商品頁「主供應商」連到該廠商資料 |
| 委外協力廠商（已定） | `contractors` 維持現狀，不合併 |
| 範圍 | 只同步高雄 ERP（同商品）；台北／台中 ERP、寫回 ERP、重新編號不在本案 |

## 1. 商品現行模式摘要（範本）

| 面向 | 現行做法 | 出處 |
|---|---|---|
| 欄位歸屬 | ERP 欄位唯讀；少數網站欄位可改（畫面以藍色三角標示）；網站新增／改號／停用 API 一律 403 `ERP_ITEM_READ_ONLY` | `ITEM_ERP_SYNC_DESIGN.md` §0.1、`worker/http/business-api-routes.ts` |
| 儲存 | 搜尋用欄位做成正式欄位，其餘存 `erp_profile_json`；`erp_synced_at`、`erp_missing_since` | `migrations/0092_item_erp_sync.sql` |
| 全量同步 | 每天台灣 02:30，`ITEM_SYNC` 依品號範圍分頁（每頁 500）；只寫有變動的列；不寫修改紀錄 | `worker/item/item-erp-sync.ts` |
| 停用判斷 | 全量沒出現的品號先依代號向 ERP 再確認，仍查不到才停用；中途失敗不停用 | 同上 `verifyOrFinish` |
| 立即更新 | 明細頁按鈕送 `ITEM_NO`＋`refreshItemMaster`，完成即回寫 | `worker/http/erp-item-query-routes.ts` |
| 全系統立即同步 | 管理員於商品設定觸發；同步紀錄表 `item_erp_sync_runs` | `business-api-routes.ts` `/items/erp-sync` |
| 佇列 | 共用 `erp_item_queries`，背景工作排在使用者查詢之後 | `QUEUE_ORDER` |
| 排程 | 併在唯一的 Cron；`runErpHousekeeping` → `scheduleItemSync` | `worker/http/erp-housekeeping.ts` |
| 權限 | 看商品 `ITEMS`；成本 `ERP_ITEM_COST`；毛利另需 `ITEMS_COST_MARGIN` | `shared/modules.ts` |
| 公司電腦 | 畫面操作 INVI02：F6 進階設定貼 `INVMB.MB001` 條件 → 資料瀏覽「轉出全部」→ 讀 Excel → 回報（**不是直連 SQL Server**） | CYapps `ItemQueryService.cs`、`ItemNameSearch.cs` |

## 2. ERP 來源與欄位

公司電腦同樣走畫面匯出：客戶 `COPI01`（條件表 `COPMA`）、供應廠商 `PURI01`（`PURMA`）。`MA002`＝簡稱、`MA003`＝全名已在程式中使用（`PartyQuery.cs`）。

下列欄名是**匯出 Excel 的中文欄名**，來自 `PartyQuery.cs` 與 `tests/CYERPAutoQuery.Tests/PartyQueryTests.cs`（依使用者 2026-10-16／17 樣本欄序重建）。目前只用於單筆查詢與名稱清單。

### 2.1 客戶（COPI01）

| ERP 匯出欄 | CY Web 位置（建議） | 備註 |
|---|---|---|
| 客戶代號 | `customers.customer_no` | 對應鍵，區分大小寫 |
| 客戶簡稱／客戶全名 | `short_name`／`full_name` | ERP 唯讀 |
| 統一編號 | `tax_id` | ERP 唯讀 |
| 負責人、連絡人、TEL_NO、FAX NO、行動電話 | `erp_profile_json` | ERP 唯讀顯示 |
| 登記／發票／送貨／文件地址（各含郵遞區號） | `erp_profile_json` | 現行單筆查詢只回登記、送貨 |
| 付款條件＋名稱、發票聯數、課稅別 | `erp_profile_json` | 與網站 `payment_terms`／`invoice_type` 見 §3.3 |
| 通路別＋簡稱、型態別＋簡稱 | `erp_profile_json` | 例：地區通路、客戶型態 |
| 部門別、業務人員 | `erp_profile_json` | 代碼格式待確認 |
| 客戶描述 | `erp_profile_json` | 多行文字 |
| 版次 | 不同步 | |

### 2.2 供應商（PURI01）

| ERP 匯出欄 | `suppliers` 位置 |
|---|---|
| 廠商代號、簡稱、公司全名 | `supplier_no`、`short_name`、`full_name`（匯出的「廠商簡稱」是總公司的，不可用） |
| 統一編號、TEL | `tax_id`、`phone` |
| FAXNO、E_MAIL、負責人、聯絡人、行動電話、採購人員＋人員名稱、備註、廠商分類＋名稱、付款方式、付款條件＋名稱、發票聯數、課稅別、結帳日期、聯絡／帳單地址、廠商描述 | `erp_profile_json` |
| 匯款銀行、銀行名稱、匯款帳號 | **同步**（Q3 決定）：帳號遮罩、顯示完整帳號留稽核，不進搜尋與匯出 |

### 2.3 待到公司電腦確認

| 編號 | 待確認事項 |
|---|---|
| V1 | `COPMA.MA001`／`PURMA.MA001` 是否為代號欄（現有程式只用 MA002、MA003），能否用範圍與多筆 OR 條件查詢 |
| V2 | COPI01／PURI01「資料瀏覽 → 轉出全部」的匯出欄是否與單筆匯出相同（完整欄位）；請各提供一份多筆樣本（不進 repo） |
| V3 | 客戶、廠商總筆數（決定分頁、D1 用量、備份容量） |
| V4 | 有無「停用／結束往來」欄（現有樣本欄名中沒有看到）；ERP 實務上如何標示停用（例如簡稱加標籤） |
| V5 | 代號是否只含英數與「-」；簡稱最長幾字（網站目前限 10 字，`shared/customer.ts`） |
| V6 | 「業務人員」「部門別」是代碼、姓名或兩者；能否對上 CY Web 員工編號 |

## 3. 客戶

### 3.1 現況
- 表：`customers`＋電話／傳真、聯絡人、地址、備註、客戶描述、潛在銷售品項、拜訪、常用商品、報價（`migrations/0001`、`0046`、`0047`、`0049`）。
- `customers.id` 是所有關聯鍵；`customer_no` 可空、有值則唯一、由 ERP 擁有（BD-001），目前可由受控改號 API 修改（BD-048）。
- 網站限制：客戶編號 10 碼英數、簡稱 10 字。
- 尚無客戶同步；ERP 客戶查詢（`CUSTOMER_NO`／`CUSTOMER_NAME`）只顯示、不寫主檔。
- `TODO.md` 記錄 2026-11-03 已清除測試客戶；舊 GAS 資料不遷移（BD-047）。**實作前先唯讀清點正式庫現有客戶。**

### 3.2 對應與遷移（首次同步）

| 情況 | 處理 |
|---|---|
| 網站客戶編號＝ERP 代號 | 原列更新（`id` 不變），ERP 欄位覆蓋；網站欄位與子資料保留。覆蓋前先產出「名稱／統編不一致」清單供確認 |
| 僅大小寫或前後空白不同 | 不自動處理，列入衝突清單，人工改號後下次同步 |
| ERP 有、網站沒有 | 新增；客戶狀態預設「正常」（Q5） |
| 網站有編號、ERP 查無 | 保留且可編輯，標「ERP 查無」；**不得**因全量掃描而停用從未同步過的客戶 |
| 網站無編號（潛在客戶） | 不動 |
| 潛在客戶後來在 ERP 建檔 | 客戶頁「連結 ERP 客戶」：同步列尚無任何網站資料與單據參照時，把 ERP 資料併到潛在客戶（保留原 `id`），刪掉空的同步列；否則拒絕並提示。只提示同統編／同名候選，不自動合併 |
| ERP 改客戶代號 | 會呈現為「新客戶＋舊代號查無」，不自動判斷（列風險） |

### 3.3 唯讀與可修改

> **2026-12-27 更新（BD-061，已實作）：** 已同步客戶的客戶代號、簡稱、全名、統一編號，以及 ERP 有值的客戶分類（型態別）、地區（通路別）、負責人員（業務人員）一律唯讀，送出也維持 ERP 值；改號回 409 `CUSTOMER_NO_ERP_MANAGED`。客戶狀態、負責部門、備註、聯絡人、拜訪、常用商品、報價與網站另存的電話地址可改。ERP 沒有對應值的分類、地區、負責人員仍可在網站填。**2026-12-30 更新（V0.35.14）：** 負責部門改由 ERP 部門別帶入並唯讀，新代號自動建一筆、名稱在客戶設定維護；分類、地區的名稱直接用型態簡稱、通路簡稱，程式沒有對照表，網站沒有的地區照 ERP 建在「其他」；分類、地區、負責部門、負責業務在 ERP 空白時網站也不能填。下表為原草案，僅供參考。

| 唯讀（僅限已同步客戶） | 網站可修改 |
|---|---|
| 客戶編號、簡稱、全名、統一編號、ERP 資料區（§2.1） | 客戶分類、客戶狀態（燈號）、地區、負責部門、負責人員、備註、客戶描述條列、潛在銷售品項、拜訪、常用商品、報價 |
| | 網站電話／傳真、聯絡人、地址：保留為「補充」列，與 ERP 值分開顯示，同步永不改動 |

- 付款條件／發票開立：已同步客戶顯示 ERP 值並唯讀；潛在客戶照舊可填。
- 地區：僅在空白時由 ERP 登記地址郵遞區號帶入，之後不覆蓋（BD-009）。
- 負責人員：僅在空白且 ERP 業務人員能唯一對上員工編號時帶入（待 V6）。
- 伺服器端同時擋下：已同步客戶的 ERP 欄位修改、改號、刪除 → 403 `ERP_CUSTOMER_READ_ONLY`。
- 簡稱 10 字、編號 10 碼限制只套用在網站手填；同步值依 ERP 實際長度（待 V5，並檢查版面截斷）。
- 需新增一則 Business Decision：已同步客戶的 ERP 欄位只能在 ERP 修改（收斂 BD-048），並更新 `CUSTOMER_MODULE_CONTRACT.md`。

### 3.4 畫面、權限、影響

- 客戶主頁：ERP 欄位與一般唯讀欄位同外觀、可改欄位比照商品加藍色三角；低頻欄位收在「更多 ERP 資料」；標題列「立即更新」與同步時間。
- 客戶設定（管理員）：「ERP 同步」頁籤（最近結果、全系統立即同步、衝突清單）。
- 權限：`CUSTOMERS` 可看主檔與立即更新；全量同步與設定限管理員。`ERP_CUSTOMER_QUERY`（含銷貨單）不變。

| 模組 | 影響 |
|---|---|
| 銷售工單、瑕疵 | 客戶挑選器筆數大增；沿用伺服器端搜尋與上限，標示「ERP 查無」並排在後面。單據快照不回改 |
| 報價、拜訪、常用商品、潛在品項 | 以 `customer_id` 關聯，不受影響 |
| 門市訂購、送修、出機維護 | 目前是自由輸入的 `customer_code`，本案不改；日後可加代號帶出（另案） |
| ERP 查詢 | 保留；是否併入客戶模組另案（比照 `ERP_ITEM_QUERY_RETIRE_DESIGN.md`） |

## 4. 供應商（叫貨模組內）

### 4.1 現況

| 既有資料 | 性質 | 本案處理 |
|---|---|---|
| `ordering_sources`（`kind='VENDOR'`） | 叫貨用的手建廠商：名稱、`conditions`、`payment_terms`、`note`、排序、停用（`0022`、`0024`、`0028`） | 加上 ERP 廠商代號連結 |
| `ordering_vendor_items` | 廠商品號／品名記憶 | 不變 |
| `items.erp_supplier_code`／`erp_supplier_name` | 商品主供應商（同步字串） | 依代號連到 `suppliers` |
| `contractors` | 委外協力廠商 | 不變、不合併 |
| ERP 查詢「供應商」、進貨退貨單 | 即時查詢（`ERP_SUPPLIER_QUERY`） | 不變 |

台北、台中、洲美（`GENERAL`）與中國貨來源不是 ERP 廠商，不需連結。

### 4.2 「廠商資料」（取代「管理來源」）

| 頁籤 | 內容 | 可否修改 |
|---|---|---|
| 叫貨來源 | 現有管理功能（排序、名稱、交易條件、付款條件、註記、隱藏）；`VENDOR` 來源多一欄「ERP 廠商」，用代號／簡稱挑選 | 可（`ORDERING`） |
| ERP 廠商 | `suppliers` 清單與搜尋、明細（ERP 全欄位）、同步時間、「立即更新」、已連結的叫貨來源、可由此「加為叫貨來源」 | ERP 欄位唯讀 |

- 已連結的來源同時顯示 ERP 的電話、聯絡人、付款條件（唯讀）；網站的付款註記並列保留，不覆蓋。
- 來源名稱維持網站自訂（`UNIQUE`、40 字），不跟 ERP 簡稱改。
- 既有廠商來源首次連結：依名稱與簡稱／全名列出建議，**人工確認**才寫入；未連結仍可照常叫貨。
- 不自動把每個 ERP 廠商建成叫貨來源（避免來源標籤爆量）。
- 商品頁「主供應商」：有 `ORDERING` 者可點開該廠商明細；沒有者維持純文字。
- 全量同步與同步紀錄限管理員，放在「廠商資料」內。
- 沒有 `ORDERING` 的人看不到廠商主檔（`suppliers` API 一律掛叫貨權限檢查）。

## 5. 公司電腦端（CYERPAutoQuery）

| 工作類型 | 說明 |
|---|---|
| `CUSTOMER_SYNC`（新增） | claim 帶 `codeFrom`／`codeTo` 或 `codes`（≤100）；COPI01 F6 進階設定貼 `COPMA` 代號條件 → 資料瀏覽「轉出全部」；回 `items:[{fields}]`、`total`、`truncated` |
| `SUPPLIER_SYNC`（新增） | 同上，PURI01／`PURMA` |
| `CUSTOMER_NO`／`SUPPLIER_NO`（現有） | 「立即更新」沿用；欄位清單擴充到 §2（匯款欄位依 Q3） |

- 可重用 `ItemQueryService` 的 `ListByConditionAsync`、`SyncItemsAsync` 分頁邏輯與 `ErpParty`／`PartyExport`；單頁 500 筆（ERP 總筆數限制）。
- 欄位清單兩端各一份（`PartyQuery.cs` 與 `shared/erp-item-query.ts`），必須同步修改；網站對未知欄名會整筆拒收，**網站要先部署**。
- 網站自 V0.32.1 起會忽略 claim 中尚不認得的類型，但欄位擴充仍依上列順序。
- 更新 CYapps 的 `README.md`、`PROJECT_RULES.md`（目前只允許 `MA002`／`MA003` 名稱條件，需新增代號條件的授權文字）。

## 6. 資料、API、排程、備份

### 6.1 D1 migration 草案（下一號 0114 起，分兩支）

| 對象 | 變更 |
|---|---|
| `customers` | 加 `erp_profile_json`（`json_valid`）、`erp_synced_at`、`erp_missing_since`。`erp_synced_at` 非空＝ERP 管理 |
| `suppliers`（新） | `id`、`supplier_no` UNIQUE、`short_name`、`full_name`、`tax_id`、`phone`、`erp_profile_json`、`erp_synced_at`、`erp_missing_since`、`created_at`、`updated_at` |
| `ordering_sources` | 加 `erp_supplier_no TEXT`（可空；僅 `VENDOR` 可填，由服務層檢查） |
| `party_erp_sync_runs`、`party_erp_sync_pages`（新） | 仿 `item_erp_sync_*`，`kind`＝`CUSTOMER_SYNC`／`SUPPLIER_SYNC`／單筆 |
| `erp_item_queries` | 以 0100 版本重建：`query_type` 加兩類，加 `party_sync_run_id`；佇列優先序索引與 `QUEUE_ORDER` 需把它視為背景工作 |
| 模組權限表 | **不變** |

`items.erp_supplier_code`＝`suppliers.supplier_no` 以代號比對，不加外鍵（避免同步順序互相卡住）。

### 6.2 API

| 方法與路徑 | 用途 | 權限 |
|---|---|---|
| GET／POST `/api/business/customers/erp-sync` | 紀錄、全量同步 | 管理員 |
| POST `/api/business/customers/:id/erp-link` | 潛在客戶連結 ERP | `CUSTOMERS` |
| GET `/api/business/ordering/suppliers`、`/:id` | 清單、明細 | `ORDERING` |
| GET／POST `/api/business/ordering/suppliers/erp-sync` | 紀錄、全量同步 | 管理員且 `ORDERING` |
| PATCH `/api/business/ordering/sources/:id`（擴充） | 寫 `erpSupplierNo` | `ORDERING` |
| POST `/api/erp/item-queries`＋`refreshCustomerMaster`／`refreshSupplierMaster` | 立即更新（限已建檔代號） | `CUSTOMERS`／`ORDERING` |

### 6.3 排程

- 客戶台灣 01:30、供應商 01:45 各一次全量（早於商品 02:30；時段待 V3 與實測調整）。不需要「輪替」工作（沒有庫別類子資料）。
- 不加新 Cron，併入現有 `runErpHousekeeping`。
- 前提是公司電腦與 ERP 可用；離線時工作逾時、該次記失敗，不停用任何資料。

### 6.4 備份
- 新表與新欄納入 `schema-columns.ts`、更新 `CURRENT_MIGRATION`；分頁暫存表列入 `EPHEMERAL_TABLES`。
- 可攜備份上限 100,000 列／24 MiB（`portable-backup.ts`、`storage-guard.ts`）。客戶 `erp_profile_json` 會占容量，**取得 V3 後先估算再同步**。

## 7. 分階段實作

每階段可單獨部署。規模為相對大小（S／M／L）。

| 階段 | 內容 | 部署 | 規模 | 前置 |
|---|---|---|---|---|
| 0 | 確認 V1–V6、清點正式庫客戶與廠商來源、決定 §8 | 無 | S | 需使用者在公司電腦匯出樣本 |
| 1 | 客戶：migration、欄位清單、同步引擎（把商品分頁／停用邏輯抽成可共用）、API、測試；不開排程 | CY Web | L | 0 |
| 2 | Agent：`CUSTOMER_SYNC`＋欄位擴充 | CYapps 發版 | M | 1 已上線 |
| 3 | 客戶首次手動同步 → 核對衝突清單 → 唯讀畫面、立即更新、連結 ERP 客戶、開排程 | CY Web | M | 2 |
| 4 | 供應商：`suppliers`、同步接收、Agent `SUPPLIER_SYNC`（網站先、Agent 後） | 兩端 | M | 2 的共用框架 |
| 5 | 叫貨「廠商資料」畫面、來源連結、商品主供應商連結、開排程 | CY Web | M | 4 首次同步完成 |

首次同步前先做一次手動備份。畫面變更（階段 3、5）依慣例先給版面設計稿再實作。

## 8. 風險與待決定

### 風險

| 風險 | 對策 |
|---|---|
| 首次同步覆蓋手填的名稱／統編 | 先備份、先出差異清單 |
| ERP 改代號造成重複客戶 | 「查無」清單人工處理；不自動合併 |
| 畫面自動化占用公司電腦 ERP 時間、授權人數 | 半夜執行、使用者查詢優先 |
| ERP 匯出欄名或欄序改變 | 缺欄即整批失敗、不寫入（現行行為） |
| 名稱含特殊字元、超長簡稱撐版 | V5 後調整限制與截斷顯示 |

### 使用者決定（2026-12-22）

| # | 問題 | 決定 |
|---|---|---|
| Q1 | 網站是否仍可建立沒有客戶編號的潛在客戶？ | **可以**；之後以「連結 ERP 客戶」併入 |
| Q2 | 已同步客戶的網站電話／聯絡人／地址是否仍可增改？ | **可以，但要標示為「網站資料」**，與 ERP 唯讀欄位分開顯示 |
| Q3 | 廠商匯款銀行與帳號是否同步到網站？ | **要同步**。比照人事薪資帳戶：帳號遮罩顯示、顯示完整帳號要點按並留稽核紀錄，不進搜尋、不進匯出 |
| Q4 | ERP 有但多年未往來的客戶要全部同步嗎？ | **全部同步**，清單以狀態篩選 |
| Q5 | 新同步客戶的狀態預設？ | **空白**（由使用者自行設定） |
| Q6 | ERP 查無的客戶／廠商？ | 正式站客戶目前只有一筆試建資料，首次同步前清掉即可，不需遷移處理；之後 ERP 查無者保留並標「ERP 查無」 |
| Q7 | ERP 型態別要不要自動對應成網站「客戶分類」？ | **待使用者到公司電腦時提供對照表**（預計 2026-12-24），提供前先只顯示 ERP 值 |
| Q8 | 先做客戶還是供應商？ | **客戶先** |

### 待使用者到公司電腦提供（預計 2026-12-24）

- COPI01、PURI01「轉出全部」Excel 樣本（欄位名稱＋1～2 筆，看完即刪，不入版控）。
- 客戶、廠商總筆數；有沒有停用／暫停往來欄位；客戶與廠商代號是否為 `MA001`。
- 業務人員代號是否等於員工編號。
- ERP 型態別 → 網站客戶分類的對照表（Q7）。

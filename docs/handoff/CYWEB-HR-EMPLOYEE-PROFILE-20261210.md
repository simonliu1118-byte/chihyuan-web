# CYWEB V0.33.8 人事主檔與掃描留檔交接

日期 2026/12/10（台灣）。基準為 `main` V0.33.7（`884ff80d`）。工作分支 `cyweb/hr-employee-profile`，待 Claude 審查。正式資料庫、R2 與部署未操作。

## 修改範圍

| 檔案 | 行為 |
| --- | --- |
| `HrEmployeeSheet.tsx`、`HrOperationalPage.tsx`、`hr-operational.css` | 人員主檔共用原地檢視／新增／修改；增加相片、出生日期後的台北實歲、條件式人事欄、學經歷欄位（工作經歷表頭為「在職期間」）和專長。專長與上一張表的間距沿用學歷、工作經歷的共用區塊樣式。既有任用欄位仍需透過狀態異動。 |
| `RecordSheet.tsx`、`record-sheet.css` | 在共用元件增加可選的跨列側欄、多控制項及手機雙欄。既有呼叫預設保持原版。 |
| `HrProfileFileField.tsx`、`shared/hr-employee-profile.ts` | 共用縮圖轉 JPEG；分別處理相片和單張人事資料表；上傳與檢視人事資料表放在頁首的「修改」旁，移除表單下方的附件列。檢視使用共用 Dialog，下載在視窗底部。檢視員工時選擇掃描件可直接上傳，新增／修改時隨員工資料儲存。 |
| `0093_hr_employee_profile.sql`、`hr-employee-profile.ts`、`hr-service.ts` | 新增選填主檔欄位與學歷畢肄業。身心障礙需類別／等級，其他勾選需說明，女性的兵役資料為空（含舊資料的 F）。舊版未送畢肄業時，以同學校、科系、起訖年月的舊列保留值。稽核只記錄變動欄位名稱。 |
| `hr-employee-files.ts`、`hr-routes.ts`、`change-log-labels.ts` | 沿用 SUPER_ADMIN 與既有私有 `HR_FILES`。新增受控 JPEG 讀寫，下載回應不快取；換檔用交易核對舊檔識別碼，失敗回收本次物件，舊物件保留以供既有備份還原。 |
| `portable-backup.ts`、`schema-columns.ts` | D1 快照涵蓋欄位與附件中繼資料，舊快照可用預設空值還原。圖片內容留在私有 HR_FILES。還原至隔離環境時要另有授權的對應物件副本，D1 備份本身不包含圖檔。 |

## 驗證與審查重點

- 兩組 TypeScript、94 個 migrations 的 schema 檢查、隔離 Wrangler D1/Worker 驗收與 人事／稽核 Node 測試通過。首輪 GitHub 全套測試發現一份舊畫面 fixture 缺少新主檔欄位，已補齊，原有「任用欄位只能在建檔選擇」斷言保留。兩尺寸瀏覽器實際操作檢視、下載、掃描預覽、條件編輯、隨主檔換檔、頁首直接換檔、專長間距及頁面溢位檢查。
- 測試覆蓋生日邊界、畢肄業保存、條件驗證、資料欄位最小揭露、一般管理員不能存取、換檔衝突及隔離備份還原。
- 每筆員工最多一份目前相片與一份目前掃描件。JPEG 上限分別為 1 MiB／1,200 px、6 MiB／3,800 px。輸入接受 JPG、PNG，經瀏覽器縮放後以 JPEG 保存；掃描圖片在檢視時按「檢視人事資料表」才讀取。
- 主檔和兩類檔案分開儲存，單一附件失敗時保留失敗檔案供重試並提示主檔已儲存。換檔後舊網址失效。舊物件保留，需在未來確認備份保留期後，才能規劃儲存清理與附件獨立異地備份。
- 驗收使用合成人員、生成相片和 A4 樣張。沒有使用正式員工資料。請 Claude 確認個資權限、覆蓋行為及桌手機畫面。

## 桌機與手機實拍

| 情境 | 桌機 1440 | 手機 390 |
| --- | --- | --- |
| 檢視 | [桌機](hr-employee-profile-20261210/view-1440.jpg) | [手機](hr-employee-profile-20261210/view-390.jpg) |
| 條件式編輯 | [桌機](hr-employee-profile-20261210/edit-1440.jpg) | [手機](hr-employee-profile-20261210/edit-390.jpg) |
| 掃描預覽 | [桌機](hr-employee-profile-20261210/scan-1440.jpg) | [手機](hr-employee-profile-20261210/scan-390.jpg) |

## Claude 審查

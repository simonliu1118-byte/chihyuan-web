# V0.33.57 薪資帳戶銀行與分行選單

基準 main 6a598ee。已合併部署，交 Claude 事後審查。

## 修正與範圍

- 原先「我的資料」和人事都只能手輸代碼後查名稱。src/runtime/modules/HrBankAccountPanel.tsx 與 hr-bank-account.css 改用既有 RecordSheet、EntityPicker。兩欄各顯示代碼及名稱，可直接展開、用名稱或代碼縮小選項，台與臺等效。銀行未選時鎖定分行，換行庫清空舊分行。每次編輯只按需快取選項，清單空白時沿用人工輸入。查詢失敗不改成手填。
- shared/hr-bank.ts、worker/http/hr-routes.ts、worker/hr/hr-bank-directory.ts 保留原代碼查詢。兩條既有路由使用 options=1，銀行按代碼與名稱去重，分行按兩者過濾，避免不同農漁會共用代碼造成誤選。worker/hr/hr-bank-account.ts 在清單有資料時核對四欄組合。歷史資料不回寫，舊名稱不符時重新選擇後才能存檔。未更動遮罩、稽核、帳號重輸、權限或資料庫結構。
- docs/architecture/HR_MODULE_CONTRACT.md 同步規格，VERSION、package.json、package-lock.json 同步版本。

## 驗證

- npm run build 通過（含兩組 TypeScript）。node --test scripts/hr-bank-account.test.mjs 共 12 項通過，含同代碼不同機構、錯配拒絕、本人與人事路由。
- scripts/visual/bank-account-capture.mjs 使用本機模擬 API。1440、390 實際執行本人初設、本人修改、人事修改、代碼及台臺搜尋、切換銀行清空分行、提交欄位與水平溢位檢查。僅示範資料，無正式薪資帳戶操作。
- 重跑方式：vite --config vite.operational.config.ts --host 127.0.0.1 --port 4218，另執行 node scripts/visual/bank-account-capture.mjs <輸出資料夾>。截圖 setup-picker、me-picker、hr-picker 各有 -1440.png 及 -390.png。請覆核長機構名稱、舊資料重新選擇及無清單備援。

- 薪資帳戶標題列改用共用 Button 與 mini cy-header-action。設定、修改、取消、儲存及本人變更確認共用間距。移除負邊距後，1440 與 390 初設及編輯均實測距下方框線 8px，見 setup-view 與 setup-picker。兩組型別檢查與 12 項測試重跑通過。

## 部署紀錄

- [PR #655](https://github.com/simonliu1118-byte/chihyuan-web/pull/655) 六項 CI 通過，依使用者授權 squash 合併至 main，提交 a707f98984606cba550da0a1fa86c5fb63e34113。
- [部署 50509948707](https://github.com/simonliu1118-byte/chihyuan-web/actions/runs/50509948707) 於台灣時間 2026/12/20 00:18:40 成功完成。主網域與 workers.dev 的 V0.33.57、來源提交及 D1 健康檢查通過。HTTPS、靜態資源與登入入口檢查通過。
- 本版無新增 migration。銀行選取與儲存以隔離資料驗證，未用正式員工帳戶試存。

## Claude 審查

- 2026/12/21 Claude 事後審查：通過，無需修改。
- 伺服器端：官方清單有資料時，存檔核對銀行與分行代碼、名稱四欄組合；清單空白時沿用人工輸入，與前端備援一致。`options=1` 的銀行清單依代碼與名稱去重、分行依兩者過濾，能處理農漁會共用代碼。本人路由也看得到的是公開的金融機構清單，不含員工資料，權限沒問題。遮罩、帳號重輸、稽核與權限都沒有動到。
- 已知影響：歷史資料的名稱若與官方清單不同（例如台與臺），下次修改時須重新選擇才能存檔；不影響薪資匯款資料顯示。

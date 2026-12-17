# CYWEB V0.33.56｜排程備份分段驗證與中斷接續

2026-12-18（台灣）｜基準 main c9dcb40（V0.33.55）｜交 Claude 審查，未合併、未部署。

## 事件與已執行的正式補驗

12/13、12/14、12/16、12/17 的排程日誌均為 exceededCpu。R2 已有兩個物件，目錄仍為 creating / pending，租約過期。12/15 同時段正常。先前流程匯出、重複解析驗證、上傳與回讀都在同次執行，排序也在比較時重複序列化。無法從日誌定位被中止的確切指令。

依使用者授權，已在受控本機記憶體用 V0.33.55 的 verifyPortableBackup 重讀四組 R2 原檔，重算 SHA-256，核對工作區、編號、時間、格式、版本、表與逐列檢查、總筆數及位元組長度，再次讀取驗證通過後才條件更新目錄。四組各更新一筆 R2、一筆主目錄、新增一筆 backup.copy.verified。回查四組皆 verified，每組補驗稽核各一筆。未寫入業務表、替換物件、還原或存放正式資料至 Git。

| 台灣日期 | R2 補驗 | GCS 回查 |
|---|---|---|
| 12/13 | 通過 | pending |
| 12/14 | 通過 | 未排定 |
| 12/16 | 通過 | pending |
| 12/17 | 通過 | 未排定 |

GCS 兩筆仍須核對。現行排程也可能先行補做，請依目錄與原始備份日期確認。禁止用今日資料補成過去快照。這次正式補驗沒有執行正式資料還原演練。

## 修改與審查重點

- `shared/cyweb-cron.ts`、`worker/backup/backup-service.ts` 沿用五分鐘排程，03:30–04:25 跳過 04:00。正常分成 R2 上傳、R2 回讀、週三日 GCS 複製、GCS 回讀。先處理今日 R2，再接續未完工作。舊 GCS 補傳從原已驗證 R2 取檔。若 R2 寫入直接失敗且當日需雙份，仍以同一匯出嘗試 GCS。手動及還原前安全備份保留同步驗證。
- 同一台灣日期沿用唯一鍵。無副本且逾十分鐘的空目錄轉失敗。已上傳未回寫時等租約到期讀原檔，連續中斷有失敗出口。整份失敗當日最多重建一次。跨雲失敗至少間隔十分鐘重試，可跨日接續。保留原條件寫入、回讀、跨工作區防護與保留期限。
- `worker/backup/portable-backup.ts` 預先計算每列排序鍵，保留 JSON 字典序。新排程將 manifest 摘要記於稽核。每批上限五萬列，每次仍讀取整檔、核對 SHA-256、結構與筆數。進度依備份、供應商和 manifest 摘要綁定，全部批次完成才寫 verified。舊包無新增摘要，沿用原有格式與目錄驗證。既有 24 MiB、十萬列限制未放寬。單次匯出、完整解碼仍受 Worker 資源限制。
- `shared/backup-quarterly.ts`、`src/App.tsx` 沿用超管提醒。04:30 後下次登入或既有每日重查，檢視最近一週最後有紀錄的日備與跨雲日，重建成功不報警。站內顯示，不寄信，不偵測排程完全未啟動。新增稽核名稱在 `src/runtime/modules/change-log-labels.ts`。
- `scripts/backup-stages.test.mjs` 涵蓋正常、租約、摘要篡改、檔案損壞、空目錄、雙次中斷、分批和兩份歷史補傳。`scripts/backup-schedule.test.mjs`、`scripts/erp-housekeeping.test.mjs`、`worker/acceptance/tiered-backup-acceptance.ts` 同步時段與待驗證狀態。`scripts/backup-rehearsal-http.test.mjs` 支援 Windows 路徑分隔，未放寬驗收。
- `docs/architecture/README.md`、`docs/architecture/BACKUP_ARCHITECTURE.md` 同步政策。VERSION、package.json、package-lock.json 同步版號。無 migration、無新憑證、無新排程觸發器。

## 驗證

- npm run build（含兩組 TypeScript）成功。Vite 有大型 bundle 提醒。
- node --test scripts/backup*.test.mjs scripts/erp-housekeeping.test.mjs scripts/store-backup-upgrade.test.mjs scripts/provision-backup-recovery.test.mjs scripts/check-roster-migration-backup.test.mjs 共 106/106。另 change-log-labels 3/3。歷史 schema 指紋使用 Git 原始 LF 換行重跑，未更改 migration 或預期雜湊。
- 合成 25,099 筆、14,615,446 bytes，Node SQLite 與記憶體供應商四次執行 CPU 約 218、125、63、47 ms。僅供本機參考。超過五萬列另測雙份均分兩次驗證。
- scripts/validate_d1_local.py 通過。Wrangler 隔離 D1 migrations、Worker + D1 共 20 項，含 tieredBackup、portableBackupRecovery、isolatedRecovery。未連正式庫進行還原。
- 部署須另行授權。部署後核對實際排程 CPU、兩筆 GCS 補傳、跨雲日、04:30 後超管提醒與歷史清理。CI 以 PR 最新 SHA 為準。

## Claude 審查

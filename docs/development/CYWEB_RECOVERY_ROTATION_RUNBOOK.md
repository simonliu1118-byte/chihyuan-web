# CYWEB 固定隔離還原 D1 輪替操作手冊（V0.9.48）

> 這是一次受保護的還原目標生命週期操作手冊，**不是 Cloudflare 操作授權，也不是永久規則來源**。完整審查證據與未解項目見 [`docs/handoff/CYWEB-V0.9.48-REHEARSAL-CLAUDE-REVIEW.md`](https://github.com/simonliu1118-byte/chihyuan-web/blob/4cbc554a08c7fdf47a4140c7b9d912f61ce42c10/docs/handoff/CYWEB-V0.9.48-REHEARSAL-CLAUDE-REVIEW.md)。適用於已使用的歷史隔離副本不得清空／覆寫的情境。

## 1. 分階段與預設狀態

- **階段 A（程式）**：錯誤碼、失敗階段、requestId、演練 Audit 及後台「更新紀錄」。它不會修復既有歷史隔離副本。
- **階段 B（受控目標輪替）**：新增受保護的 `rotate-recovery` 手動 dispatch 選項，使用新版不可重用的目標名稱，**只建立新的 D1，絕不刪除或修改原先已使用的隔離 D1**。建立後透過正式 Migration 套用 Schema，和正式主 D1 的 `sqlite_master` 進行精確 DDL 比對，再確認所有非 Migration 種子表沒有資料。全通過後才在同一受保護部署工作中將 `RECOVERY_DB` 指向新 D1。
- **平常部署**：既有 `deploy-development` 或部署分支的流程維持原樣；**真正已有業務資料／被修改的 HR 種子的復原 D1** 只保留、不補 Migration、不自動輪替；**只有與 canonical Migration 種子逐列相符、沒有其他資料**的空白目標，後續正常部署才會補 forward Migration，避免下次版本升級又落後。曾經輪替過的 `-recovery-v<generation>` 名稱會依**既有 Worker 實際綁定的 D1 UUID**反查與驗證，不會用碰巧相同的資源名稱接管。
- **自動備份排程**：仍停用；此版不會為了輪替打開。
- **演練**：輪替完成不代表已還原。後台必須由 Super Admin 另行核對來源、提供原有雙重確認，且先建立驗證 R2 與 GCS `pre_restore` 安全備份，才允許對**新空白 D1**執行一次還原。舊歷史副本不再操作。

## 2. 條件與程序：禁止未授權執行

1. Claude 先審查 [功能 PR #300](https://github.com/simonliu1118-byte/chihyuan-web/pull/300) 及 [治理／部署入口 PR #301](https://github.com/simonliu1118-byte/chihyuan-web/pull/301) 的所有程式／測試，將結果填回兩份 handoff；不得跳過。
2. 使用者單獨同意合併後，**先合併功能 #300，再合併治理／部署入口 #301**；後者的 `rotate-recovery` 入口有原始碼標記守門，若 main 尚未包含新版輪替引擎會在遠端操作前停止。
3. 使用者另行同意部署 V0.9.48，先走既有 `deploy-development` 手動發布；確認正式主 D1 已套用截至當前 main 的 migration。普通部署不得切換既有已使用副本。
4. **只有取得另一次明確核准的「建立新 D1 並改綁復原副本」授權後**，由受保護 `development` Environment 的核准操作者在 main dispatch `CY Web Deploy`：`operation=rotate-recovery`；`recovery_generation` 使用唯一的 `YYYYMMDD` 加 1–6 個小寫英數字，例如合成值 `20261028a`；`recovery_confirmation` 必須完整輸入 `ROTATE_ISOLATED_RECOVERY_TARGET`。
5. 既有固定 `cyweb-production` 鎖串行發布；原 `verify-deployment-source.mjs` 需先確認同一 main HEAD，來源提交不能被新提交超越。輪替入口需 `workflow_dispatch`、main、顯式操作類型、確認短語與 GITHUB_ENV；任何一項不符，**在 Cloudflare 讀寫前拒絕**。
6. 先 GET 既有 Worker `DB`／`RECOVERY_DB` 綁定、D1 資源清單及既有副本使用狀態。若綁定不明、主／隔離 ID 相同、既有副本只有標準 Migration 種子而尚未使用、輪替名稱已存在，**拒絕輪替，不建立新目標**。接著在新 D1 建立前讀取正式主 D1 的 `d1_migrations`，必須與已審核 repo `migrations/*.sql` **檔名及數量完全一致**，否則以 `RECOVERY_ROTATION_PRIMARY_MIGRATIONS_OUTDATED` 拒絕並停止，**零個新 D1、零筆雲端寫入**。正常發布應先套用主庫 Migration，才可由人工另外核准輪替。
7. 通過上述檢查後才建立全新 D1；若新資源裡已有業務資料表，停止而不跑 Migration。遷移至 main 的完整 forward schema；比對主／新 D1 的 DDL **完全一致**；確認新 D1 除 4 類固定 HR Migration 種子列外，沒有其他業務資料。任何一項不符：**停止並保留新建立但尚未綁定的目標，絕不自動清空、覆寫、刪除或改綁**。重試同一 generation 一律因名稱碰撞被拒絕，需要另行調查。
8. 全部通過才將本次新 D1 UUID／名稱注入該次 CI 的受保護 `GITHUB_ENV`，由原本的正式 Worker deploy 換綁**僅 `RECOVERY_DB`**；原主業務 `DB`、CYID、其他綁定與資料不能切換。原歷史隔離副本仍完整存在 Cloudflare 帳號，需由操作方獨立封存其名稱、ID 與舊演練 Audit（**不要上傳 Public Git**）。
9. 受保護部署與健康檢查成功後，使用 Cloudflare MCP 執行**唯讀**確認：主 D1 ID 不變、`RECOVERY_DB` 與主 D1 不同且指向本次新目標、其 Migration/Schema 最新、僅 Migration 種子列、原歷史隔離副本仍存在。核對正式 Worker/source SHA、健康檢查與當日用量。
10. 只有使用者另行核准，才可按原後台流程做**一次**手動 GCS 隔離演練。成功後該目標即成為不可覆寫的歷史副本；下一次演練須由相同受控流程建立**另一**唯一代次的新 D1，不復用。

## 3. 失敗／回復與安全停止條件

- 任何 GET、DDL、Migration、seed count 或 Cloudflare 額度錯誤，停止本次輪替。**不要用 force、清空、手工修改 Migration 或重試相同目標名稱來繞過**。
- 在 Worker 部署前失敗：原 Worker 的 `RECOVERY_DB` 仍是舊綁定，新候選 D1 若已建立則視為待查孤兒資產並保留；不可擅自刪除。
- Worker 部署後健康檢查失敗：先以**唯讀**方式核對 Worker 綁定及原主 D1 狀態；不自動再次部署或覆寫。由 Claude／操作者根據證據規劃原受控發布來源的回復，另獲核准。
- 雖有相同 Schema，若新目標包含非預期列，仍拒絕啟用；**Schema 相容與空目標是兩道獨立守門**。
- 因主 D1 Migration 版本落後、超前或與 repo 不一致，**在新 D1 建立之前**拒絕本次輪替並回報安全錯誤碼；不在輪替中同步改主 D1，應先以一般受控部署使其與已審核來源一致，再另行核准輪替。若對應 Schema DDL 仍不相同，停止且保留已建立之候選、不可重用其 generation。
- PR CI 上的 `deploy-development` 必須 skipped，絕不因檢查通過自動建立／輪替任何雲端資源。

## 4. 額度與成本預估、核對義務

輪替是有計費影響的雲端作業。操作前，須由有 Cloudflare MCP 的本地 Work 先**唯讀**核對帳號實際配額、既有 D1/R2/GCS 使用量與可接受成本；未知時不能推定有足夠餘額。

**D1 數量與歷史副本保留（2026-10-28 使用者新決定）：**每次演練可有新 D1，但**長期只保留最近一個已使用的隔離還原副本**。實際 Cloudflare 帳號的 D1 資源數量上限依當時方案、已佔用配額與官方限制，不在程式或本文件臆測固定數字；操作前需唯讀確認「目前資源數量／適用上限／剩餘可建立數」，無法核實則停止。上一個已使用副本在新副本成功驗證、其 Audit／備份安全證據完成核對後，列入**受控清理候選**；如新驗證失敗或結果未確認，上一個已使用副本繼續保留。清理需要另行核准、事前唯讀確認識別碼／是否為正式主 D1／是否仍被綁定，且只能刪除指定的舊已使用副本。不能以「只留一個」當作自動刪庫授權。建議由負責人另訂最短保留年限、封存位置、容量預算及定期人工盤點，先在受保護私人資產清冊登記目標代次、產生時間、來源、演練狀態、保留原因和關聯 Audit。超過配額或需清理時，先經使用者**逐一書面批准**、審核 Audit／法遵保留要求及可用性；不得以輪替失敗、額度告警或 CI 通過為理由自動刪庫。刪除或封存執行須獨立授權與驗證，**不包含在本次 PR**。

代碼所設定的讀取上限與正常估算：
- 讀取 Worker settings 1 次；D1 清單最多 100 頁、每頁 100 筆（正常遠少於此數；若帳號異常龐大，停止）；舊目標資料表最多 1,024 個名稱（V0.34.32 起；原本 128，正式庫已有兩百多張表，輪替會被擋下），加一次 `EXISTS`；新目標建後表格查核兩次；主／新 D1 各 1 次 `sqlite_master` 結構查詢（至多 4,096 物件），另一次 seed-only 空白檢查。**預估每次常規候選為個位數到十多次 Cloudflare API 讀取，主／新 D1 schema 各約數百物件；實際 rows read 不從預估轉成已測值。**
- 寫入：**最多 1 個新 D1 資源**，以既有 29 份（及未來經版本核准的）forward Migration 建 schema、固定 HR 種子列；若最後核准部署，新增 1 次對原 Worker 的受控發版／復原綁定更改。絕不寫既有歷史隔離 D1 或覆寫主 D1 的業務資料。
- 新 D1 的建立、migration 及 Worker deploy 可能產生費用；**實際費率、migration rows-written 和配額剩餘都必須由操作者查證**。如遇額度／成本告警、限流或不明高費用立即停止，不得更換路徑反覆嘗試。
- 完成報告逐步列出 D1 rows read／written、Cloudflare API calls、是否產生一個新 D1、是否發布、備份開關狀態及所驗證的 SHA。敏感識別碼只放受保護執行環境，不入 Public handoff。

## 4.1 每季由超管執行一次驗證（V0.9.49）

- 週期以**台灣時間曆季**為單位（Q1：1–3 月、Q2：4–6 月、Q3：7–9 月、Q4：10–12 月），不是單純每 90 天。
- CYWEB 在任何模組中登入的 `SUPER_ADMIN`，透過唯讀、workspace-scoped、輕量的 `/api/admin/backups/quarterly-reminder` 查看本季度成功演練 Audit。**尚無成功演練時主動顯示頁首提醒**、可直接進入「備份管理」。切回頁籤與每小時會低頻重新確認，手動成功後立即刷新；本次關閉提醒後重新登入仍會顯示。ADMIN／USER 不可存取此 API，也不顯示提醒。
- **站內提醒不是 Email、SMS、Push 或無人登入時的外部通知。** 如需離線主動通知，須另行指定接收對象、聯絡管道、頻率、費用與 CYID／郵件服務授權；本版不建立平行通知 authority 或開啟 Cloudflare Cron。
- 每季演練均須由超管核對備份、人工批准新空白隔離目標並完成原有雙重確認。**提醒不執行演練、不替任何人核准新 D1／改綁／刪除。**
- 演練完成後的 Audit 顯示「完成」並以顯眼狀態保存成功結果；已使用、不可確認或無綁定的隔離目標，在管理 UI 和 Worker server-side 皆禁止直接重送。原真實業務 D1 不得作為隔離目標。

## 4.2 演練後自動斷開（V0.9.50）

- 斷開由**受保護部署流程**完成，Worker 不持有 Cloudflare 管理權限：每次部署時 `provision-backup-recovery.mjs` 檢查綁定中的隔離庫，若已使用（有非標準種子資料），就輸出 `CF_RECOVERY_DETACHED=true`，`render-deploy-config.mjs` 不再綁定 `RECOVERY_DB`。隔離庫內容不讀業務資料、不修改、不刪除。V0.34.32 起，還原分步進行、可能跨兩天；只要那次驗證還沒完成或失敗，期間的部署會保留綁定，不會斷開。
- 斷開後備份管理停用演練並說明原因；使用者確認 Worker 已無 `RECOVERY_DB` 綁定後，可在 Cloudflare 刪除該庫。
- 一般部署**不會**自動建立隔離 D1。下次演練前，依 §2 以 `rotate-recovery` 建立並綁定新目標；無綁定時也可輪替，綁定中但尚未使用的目標則拒絕輪替。
- 每季流程：輪替 → 備份管理演練 → 任一次後續部署自動斷開 → 刪除該庫。

## 5. 使用者與 Claude 審查的剩餘關卡

此版只完成**受控輪替程式與測試**，未代表使用者授權 Cloudflare 建庫或改綁。Claude 應確認：對歷史資產「保留」優先於便利重試、人工核准和雙重確認不可繞過、正常部署不能默默切換、候選資源異常時一律停止、GITHUB_ENV 只使用可信執行環境、受保護部署 Worker 不變主 DB。任何實際輪替都必須是另案明確批准的正式作業。

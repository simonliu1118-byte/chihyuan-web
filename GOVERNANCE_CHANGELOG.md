# CY Web Governance Changelog

## 1.1.42 — 2026/12/30

- 同步 CYID 契約鏡像 `docs/contracts/cyid/`（CYapps #753：CYID 0.8.0，左邊目錄分組可選擇開放自行排序，consumer 契約 1.8.0 §23，向下相容）。
- `CYID_CONSUMER_VERSION` 1.7.0 → 1.8.0：CY Web V0.35.13 起「業務模組」使用。

## 1.1.41 — 2026/12/29

- `PROJECT_RULES.md` §4：全站表格只有一種外觀，顏色與框線集中在共用樣式一處（使用者指示）；列出既有例外，新增例外須先取得使用者同意。

## 1.1.40 — 2026/12/28

- 同步 CYID 契約鏡像 `docs/contracts/cyid/`（CYapps #749：CYID 0.7.0，唯讀帳號紀錄 `account-log`，consumer 契約 1.7.0 §17.3，向下相容）。
- `CYID_CONSUMER_VERSION` 1.6.0 → 1.7.0：CY Web V0.34.47 起異動紀錄的「帳號紀錄」頁籤使用此接口。

## 1.1.39 — 2026/12/27

- 同步 CYID 契約鏡像 `docs/contracts/cyid/`（CYapps #731：CYID 0.6.0，共用左邊目錄 `<cy-side-nav>` 與深淺色切換 `<cy-theme-switch>`，consumer 契約 1.6.0，向下相容）。
- `CYID_CONSUMER_VERSION` 1.5.0 → 1.6.0：CY Web V0.34.27 起左邊目錄與深淺色切換改用 CYID 共用元件，並提供同源轉送。

## 1.1.38 — 2026/12/27

- `PROJECT_RULES.md` §4：清單一律優先使用共用元件（使用者指示）；缺排法先擴充共用元件，不適用才另做並寫明原因。「兩行清單」改為共用清單列，原則一行。

## 1.1.37 — 2026/12/24

- `PROJECT_RULES.md` §4：手機禁止一筆一張大卡片（使用者指示），改列四種可用版面；操作固定在列上；排序一律項次＋拖曳手把。移除原本「Mobile 可使用卡片」的敘述。
- 視覺指南、元件目錄、工作單說明同步更正；新增 `scripts/phone-no-cards.test.mjs` 自動擋下新的卡片表格。

## 1.1.36 — 2026/12/21

- 同步 CYID 契約鏡像 `docs/contracts/cyid/`（CYID 0.5.0：共用帳號選單 `<cy-account-menu>`，consumer 契約 1.5.0 §22，向下相容）。
- `CYID_CONSUMER_VERSION` 1.4.0 → 1.5.0：CY Web V0.34.7 起右上角帳號選單改用 CYID 共用元件，並提供同源轉送 `/_cyid/ui/account-menu/v1.js`。

## 1.1.35 — 2026/11/25

- 同步 CYID 契約鏡像 `docs/contracts/cyid/`（CYapps #646：CYID 0.4.3，`session/resolve` 對 core portal 提供選填已驗證 `email`，consumer 契約 1.4.0，向下相容）。
- `CYID_CONSUMER_VERSION` 1.3.0 → 1.4.0：CY Web V0.29.2 起「我的資料」顯示帳號綁定的 Email。

## 1.1.34 — 2026/11/23

- 同步 CYID 契約鏡像 `docs/contracts/cyid/`（CYapps #644：CYID 0.4.2，App 中文名稱與入口可用系統清單，consumer 契約 1.3.0，向下相容）。
- `CYID_CONSUMER_VERSION` 1.2.0 → 1.3.0：CY Web V0.25.0 使用中文名稱與 `sso/applications`。

## 1.1.33 — 2026/11/23

- 同步 CYID 契約鏡像 `docs/contracts/cyid/`（CYapps #640：CYID 0.4.1 新增入口唯讀預覽 `handoff/preview`，consumer 契約 1.2.0，向下相容）。
- `CYID_CONSUMER_VERSION` 1.0.5 → 1.2.0：CY Web V0.24.0 擔任登入入口（契約 1.1.0 §21）並使用預覽（1.2.0）。

## 1.1.32 — 2026/11/19

- 同步 CYID 契約鏡像 `docs/contracts/cyid/`（CYapps #636：CYID 0.4.0 單一登入第 1 階段，consumer 契約 1.1.0，向下相容）。CY Web 仍為 consumer 1.0.5；`/sso` 入口於單一登入第 2 階段實作。

## 1.1.31 — 2026/11/18

- 同步 CYID 契約鏡像 `docs/contracts/cyid/ARCHITECTURE.md`（CYapps #632 補寫 CYID 正式 Worker 部署查詢變數說明後，鏡像不一致使所有 PR 的 Governance Check 失敗）。之後由 CYapps `cyweb-consumer-check.yml` 在這些檔案變更時提醒同步（CYapps governance 2.3.65）。
- TODO：CYInvoice 已確認改接正式 CYID。

## 1.1.30 — 2026/11/18

- 部署維運規則（使用者 2026-11-18：「之後不想再碰到這類問題」）。`REPO_POLICY.md` §6 新增：部署識別碼不得經由 GitHub variables（V0.21.4 已實作）、不得以命名慣例推導資源（V0.21.5 已移除 `-prod`→`-dev`）、刪除 Cloudflare 資源須同輪清掉引用、跨 repo 依賴 CYapps CYID 核對程式的檢查方式、部署流程變更須實際部署並比對 log。與 CYapps governance 2.3.64 同步。

## 1.1.29 — 2026/11/08

- 使用者同意恢復 ChatGPT／Claude 可用的受控發布分支 `deploy/cyweb-development`。`development-deploy.yml` 允許僅此分支的 `push` 啟動既有正式部署，保留 `main` 的 `workflow_dispatch` 手動入口；不因一般 PR 合併或 main push 自動發布。
- `verify-deployment-source.mjs` 只接受 main dispatch 或發布分支 push，而且兩者都要事件／checkout／最新 main 的完整 SHA 一致；既有 `cyweb-production` 鎖、正式環境、D1 與健康驗證不變。輪替與唯讀稽核仍由 main 手動 dispatch，不隨發布分支執行。
- 本次只恢復部署入口，不增加 Worker、D1 或 Secret、不改動業務功能與產品 VERSION／BUILD。以 GitHub Connector `update_ref(force=false)` 發布，失敗仍須檢查 Action 結果及正式 `/api/health`；Worker 程式退版使用新 main Revert commit，D1 只向前遷移。

## 1.1.28 — 2026/11/03

- `PROJECT_RULES.md` §5 新增「主檔頁採表格式單據」（使用者 2026-11-03）：主檔的新增、修改與主頁面逐模組改用共用 `RecordSheet`，欄名在上、內容在下，修改原地切換；重複資料用有項次的子表，到上限不顯示 ＋。格內仍用 `Field`，原有必填、一次提醒與 Enter 規則不變；小視窗維持直排。

## 1.1.27 — 2026/11/03

- 使用者已在 GitHub 開啟「Automatically delete head branches」，PR 合併後由 GitHub 刪除來源分支。1.1.26 的 `cleanup-merged-branches.yml` 與此重複，而且一次性的分支清理已完成（遠端只剩 `main`），因此移除，維持單一做法。

## 1.1.26 — 2026/11/03

- 新增 `.github/workflows/cleanup-merged-branches.yml`（比照 CYapps，使用者 2026-11-03 同意）：PR 合併後由 GitHub 刪除其來源分支；手動執行時刪除 `.github/branch-cleanup.txt` 列出的分支，`main` 與有開啟 PR 的分支一律保留。
- `.github/branch-cleanup.txt` 列出 2026-11-03 盤點的 381 個已無用的遠端分支（已合併、PR 已關閉且內容已由其他 PR 帶入、9 月初的早期分支、使用者決定不採用的 `docs/hr-leave-run-approval`），每行附刪除前的 SHA，可據以找回。本 PR 分支合併後自動刪除。
- 不變更產品 VERSION／BUILD，未部署。

## 1.1.25 — 2026/11/03

- 使用者同意退役舊發布分支 `deploy/cyweb-development`：該分支停在 10/30 的舊版本，任何人推送都會把舊程式部署到正式站。`PROJECT_RULES.md` §3.1 改為正式更新只從 `main` dispatch `deploy-development`；來源檢查改為事件 SHA、checkout 與當前 main 必須是同一個 commit。
- `development-deploy.yml` 移除 `deploy/cyweb-development`、`audit/cyweb-identity` 的 push 觸發；`audit-identity` 同樣只從 `main` dispatch。`scripts/verify-deployment-source.mjs` 與測試同步。
- `docs/development/IDENTITY_DEPLOYMENT.md` 的發布步驟改為只用 main dispatch。
- 本治理 PR 不變更產品 VERSION／BUILD，未部署。遠端舊分支由使用者在 GitHub 刪除。

## 1.1.24 — 2026/10/28

- 依使用者明確指示，CYWEB 每項由 GPT／ChatGPT 執行的程式、測試、文件、版本及部署流程修正均須在工作分支 `docs/handoff/` 留下逐檔修正、驗證與風險證據，最後交由 Claude 親自審查；未審查通過前不得將工作視為完成或合併，部署仍須另獲使用者授權。
- 在 `PROJECT_RULES.md` §9.1 增列 CYWEB 專用交接／審查要求，**不改變 AITeam 共通 §11.4 對 Claude 先開工作單的限定適用情境**；handoff 仍為交接紀錄，非第四層永久規則來源。
- 受控部署 Workflow 加入手動 `rotate-recovery` 入口（僅 `main` 的 workflow_dispatch，與原有正式部署共用 `cyweb-production` 鎖）；需人工輸入唯一 generation 及完整確認短語，先檢查 main 已含已審核輪替引擎，未通過就在任何遠端更動前停止。舊 `deploy-development`／部署分支不會自動輪替。
- `scripts/deployment-source.test.mjs` 增補手動輪替入口、前置 guard 順序與 main 限制的測試；實際輪替引擎／演練安全測試在功能 PR #300。
- 本治理 PR 不變更產品 VERSION／BUILD、正式 D1/R2/GCS、既有還原資料；**未執行**任何 Cloudflare 部署、建庫或改綁。

## 1.1.23 — 2026/10/21

- `PROJECT_RULES.md` §5 新增「表單欄位一律用共用欄位元件」：必填欄位顯示紅色＊、擇一必填與至少一列的標示、依內容長短的三種欄寬（12 格格線、表單最寬 960px）、送出時所有缺漏一次提醒。使用者 2026-10-21 要求。由 WO-0.9.27 新增的 `scripts/form-fields.test.mjs` 自動檢查；其餘表單於該工作單改版。

## 1.1.22 — 2026/10/21

- 同步共通規則 2.10.0：工作單交接抽出為 `REPOSITORY_RULES.md` §11.4，並註明只有在使用者指示 Claude 開立工作單轉交 GPT 製作時才適用（使用者 2026-10-21）。`PROJECT_RULES.md` §9 改為指向共通規則，只保留本 repo 的工作單位置；工作單 README 同步說明。

## 1.1.21 — 2026/10/20

- `PROJECT_RULES.md` §5 新增表單鍵盤規則：所有資料輸入表單按 Enter 跳到下一欄，查詢表單（`role="search"`）按 Enter 查詢；日期欄位限制四碼年份。由新增的 `scripts/form-keyboard.test.mjs` 納入 `validate:source` 自動檢查。使用者要求寫成必要功能，避免新功能漏做。
- 人事頁（WO-0.9.24 進行中）暫列例外，於該單審查時補齊並移除例外。工作單範本加入固定驗收項目。

## 1.1.20 — 2026/10/18

- 使用者決定採工作單交接：Claude 與使用者討論定案後撰寫 `docs/development/work-orders/WO-<版本>.md`，使用者轉交 GPT 依工作單實作並填完成報告，Claude 對照工作單審查後才合併部署（`PROJECT_RULES.md` §9）。
- 工作單格式見 `docs/development/work-orders/README.md`；工作單是需求與狀態文件，不是規則來源。產品 VERSION／BUILD、業務規則、權限與部署配置不變。

## 1.1.19 — 2026/10/17

- 整理既有正式網站的發布入口：保留受控發布分支，手動 deploy 限 main；validate、deploy、read-only audit 分鎖，正式 deploy 使用固定鎖且不取消進行中的執行。
- 遠端 migration 前驗證事件／checkout SHA、當前 main ancestry 與相同 tracked tree，保留歷史發布 merge；補齊操作與成功判定。未搬移 Environment／metadata、變更業務／Identity／備份配置或發布產品；VERSION／BUILD 不變。

## 1.1.18 — 2026/10/16

- Synchronize the complete canonical CYID consumer 1.0.6 manifest package after CYapps #459. Minimum compatible remains 1.0.0; Web continues to declare consumer 1.0.5 inside the support window.
- The provider's private Super Admin backup exception notification capability does not require a Web runtime or authority change. No application version, deployment, resource provisioning or notification send is part of this governance synchronization.

## 1.1.17 — 2026/10/15

- Adopt CYID backward-compatible consumer contract 1.0.5 and exact canonical mirrors after CYapps #458; minimum remains 1.0.0. Shared technical authority remains in CYID.
- The user-approved testing exception permits core Super Admin verified-account deletion and pauses only create/delete lifecycle audit. Restoration before the first business release is tracked in CYID/Web TODO, not promoted into permanent project rules. The separate Web feature PR owns UI and deployment.

## 1.1.16 — 2026/10/12

- Adopt CYID optional application-registration contract 1.0.4 and synchronize the complete canonical manifest package after Provider main acceptance. Minimum compatible remains 1.0.0.
- CY Web 0.7.23 provides the core-account Super Admin registration UI through the existing Session proxy; canonical Workspace/App Access authority remains CYID, with no business Workspace merge or production rollout.

## 1.1.15 — 2026/10/11

- Synchronize manifest-listed CYID Consumer Contract 1.0.3 read-only mirrors from CYapps main after PR #380. Existing exact-sync and compatibility checks are unchanged.
- CY Web remains consumer 1.0.2 within minimum 1.0.0/current 1.0.3; the optional private invalidation entrypoint does not require Web runtime adoption. No product version, authority, deployment or Release change.

## 1.1.14 — 2026/10/02

- Development health acceptance records allowlisted status/version/consumer/source-commit and failure categories for canonical and workers.dev independently. A bounded observation window performs GET reads only; it never redeploys or prints response bodies, credentials or resolved infrastructure config.
- Rendered deployment requires source commit provenance, exposed by the health response in application 0.7.9. Required deployment contract tests cover delayed old-release responses, permanent mismatch, D1/HTTP/network/JSON failures and safe output projection.
- Investigates recurrent first-attempt health mismatch with evidence instead of blind redeployment; no production rollout or backup activation.

## 1.1.13 — 2026/10/02

- Isolated D1 runner waits for Wrangler on a non-mutating route, then invokes the fixture-writing acceptance suite exactly once with a bounded 60-second timeout. Execution timeout, malformed JSON and HTTP failures are terminal, never fixture-writing retries.
- Correct the former two-second read-timeout loop that replayed a successfully running suite and obscured its result with duplicate fixture primary keys. No application release, authority, deployment or production resource change.

## 1.1.12 — 2026/10/02

- Existing Runtime Check and local source validation now require Customer persistence/related schema semantics, including contact retention, snapshots and independent Quote history.
- Correct the validator’s combined BD-021/022 reference; classify retained preview-asset checks/documentation as historical without restoring their retired application route.
- No runtime release/version, deployment, credentials, cloud resources or production-data change.

## 1.1.11 — 2026/10/01

- Development deployment forwards protected R2/GCS settings and uploads validated GCS credentials with the Worker deployment; temporary credential files are private and removed on completion.
- Backup manual activation and scheduled execution require separate opt-ins. Explicit empty cron configuration removes prior schedules when disabled; runtime also rejects scheduled events without the schedule flag.
- Deployment contract checks cover missing/invalid storage configuration, manual-first activation, schedule gating and credential isolation. No storage provisioning or production rollout.

## 1.1.10 — 2026/10/01

- Runtime Check adds backup UI projection tests and a third ephemeral D1 recovery-rehearsal binding.
- Required isolated recovery acceptance checks GCS fallback, both-provider pre-restore safety verification, authority/confirmation denial, nonempty-target rejection, byte reconciliation and structured audit. No remote restore route or deployment configuration is enabled.

## 1.1.9 — 2026/10/01

- Runtime Check requires tiered backup catalog/retention acceptance against actual ephemeral Worker R2 and isolated D1, plus GCS HTTP/JWT regression tests.
- Deployment rendering supports explicit backup opt-in; no default cron, production storage resource or credential is introduced.

## 1.1.8 — 2026/10/01

- Existing Runtime Check now requires portable backup integrity/replication and fresh-database recovery against a separate ephemeral local D1 binding.
- Restore acceptance applies canonical migrations to its isolated target; no new remote resources, live restore endpoint or production rollout.

## 1.1.7 — 2026/10/01

- Complete WorkLog/Settings/Audit protected D1 runtime and remove browser-local authority and obsolete static deployment workflow.
- Add deployed source/consumer declaration and real D1 health verification; invalid Session probes reach the bound provider using valid opaque syntax.
- Preserve exact CYID 1.0.2 mirror and latest common rules 2.7.0.

## 1.1.6 — 2026/10/01

- CY Web 完成 CYID Consumer Contract 1.0.2 adoption marker：`CYID_CONSUMER_VERSION` 由 1.0.1 升至 1.0.2，對齊已完成的 direct-role／Identity Admin／retired Group routes runtime cleanup。
- `docs/contracts/cyid/` 依 canonical `CONSUMER_SYNC_MANIFEST.json` 全量 byte-sync 至 CYID main 1.0.2；mirror 仍為 read-only contract copy，不成為第二套 authority。
- 此治理同步不改 CY Web business/module authorization；只正式宣告與驗證目前 runtime 已採用 provider 1.0.2 consumer contract。

## 1.1.5 — 2026/10/01

- Runtime Check now executes Identity adapter regression tests for direct-role principals, retained authority validation and retired Group routes.

## 1.1.4 — 2026/09/30

- CY Web 作為跨 repository CYID consumer，新增 `docs/contracts/cyid/` read-only contract mirror；內容依 CYID `CONSUMER_SYNC_MANIFEST.json` 同步 current/minimum versions、Consumer Standard、Consumer Changelog、Auth、Role/Access 與 Architecture。
- 新增 `scripts/sync-cyid-consumer-contract.sh` 與 `scripts/validate-cyid-consumer-sync.sh`；sync 依 remote manifest 更新並清除 stale mirror files，validation 對 manifest 與每個 artifact 逐檔 byte-compare CYID `main`。
- Governance Check 與 development deploy 改為同時檢查 contract version support window + exact document mirror；任何 remote contract 文件變更未同步、本地直接修改 mirror 或殘留已移除檔案都會阻止部署。
- `CYID_CONSUMER_VERSION` 升至 `1.0.1`；CYID Minimum Compatible 維持 `1.0.0`。Shared contract mirror 與 CY Web-specific `IDENTITY_ADAPTER.md` 的責任正式分離。
- 修正 current status/document index：CY Web source 0.5.x 已完成 Customer／Item／Defect protected Worker API Phase 1；下一步 protected routes 為 Order／Outsourcing／WorkLog。
## 1.1.3 — 2026/09/30

- CY Web 正式採用 CYCloud Identity shared `CONSUMER_INTEGRATION_STANDARD.md`，不得在本 repo 分叉 shared Role／Identity Admin／Application Access／Session／Email verification／Recovery 語意。
- 新增根 `CYID_CONSUMER_VERSION`，以 machine-readable revision 宣告 CY Web 已採用的 CYID consumer contract；目前 baseline 為 `1.0.0`。
- Governance Check 與 development deploy 都必須從 CYapps `main` 讀取 CYID `CONSUMER_MIN_COMPATIBLE_VERSION..CONSUMER_CONTRACT_VERSION`，確認 CY Web revision 位於 provider 支援窗內；落後最低相容版時 deployment 必須被阻止。
- CYID consumer contract 更新時，CY Web 依 provider consumer changelog／impact classification 進行 migration；不得以 app-local workaround 固定舊 shared Identity semantics。
- App-specific browser cookie presentation 仍可依 CY Web 實機需求調整，但不得削弱 raw token protection 或 provider Session authority。

## 1.1.2 — 2026/09/30

- 依使用者最終確認，CY Web 新 Employee 首次使用流程對外統一稱 **Email 驗證**；登入頁只保留單一一般登入入口，不再維護獨立「啟用帳號」入口。
- Email 驗證信改以具 expiry 的一次性首次登入密碼進入 CY Web；該 temporary credential 只能換取短效 first-login ticket，不得建立一般 Identity Session，也不得登入其他 CY App。
- 使用者完成正式密碼設定後，CYID 只完成 Email 驗證、正式 credential 建立與 temporary credential/ticket 作廢；CY Web 必須回到一般登入頁，要求使用者以新正式密碼重新登入。
- 首次登入密碼逾期、管理員重寄驗證 Email 或 pending Email 被修改時，舊 temporary credential 必須立即失效並重新計算有效期限；對外名稱維持「重寄驗證 Email」。
- CY Web Identity 文件收斂為 `PROJECT_RULES.md` 永久規則、`docs/architecture/IDENTITY_ADAPTER.md` 單一 consumer contract、根 `TODO.md` 單一 current status tracker；dated Identity handoff 不再留在 active tree。

## 1.1.1 — 2026/09/29

- 依使用者最終確認，CY Web Shared Identity 永久規則改採 CYCloud Identity 三層 Workspace Role：`SUPER_ADMIN / ADMIN / USER`；`Identity Admin` 是 ADMIN 上的特殊 capability，不是第四個 Role。
- CY Web 正式定義為所有有效 Employee 都必須可進入的核心帳號管理 App，entry access 固定 TRUE／不可取消；即使沒有任何業務 Module Access，也必須能進入自助帳號設定。
- CY Web 的 Customer／Order／Item／Outsourcing／WorkLog 等 Module Access 由 CY Web 自己保存與 server-side enforcement；Super Admin 全模組自動允許，Identity Admin／Super Admin 可設定 eligible Employee Module Access，一般 ADMIN 完全沒有 Access 設定能力。
- ADMIN 只要有某一 Module Access，即在該 Module 內具有完整管理權；Role 升降不自動改 Module Access。Identity Admin 不得修改自己的 Module Access，也不得修改 Super Admin protected state。
- CY Web 不再把 Identity Group／Group-derived `USER_ADMIN` compatibility role 當作未來權限模型；現有 `0.1.51`／provider `0.1.14` 的 Group-based UI/runtime 只保留為 migration compatibility，後續開發須改接 direct role + Identity Admin capability。
- Employee activation UX 目標同步固定：建立後由 CYID 自動寄第一封啟用信，信內連結直接開啟 CY Web 啟用流程；pending UI 提供編輯／重寄／刪除，寄信失敗不得回滾 Employee。
- Identity Admin／Super Admin 可執行已啟用 Employee 的強制 Email recovery；帳號仍為 activated、密碼保留、新 Email 待驗證並撤銷現有 Session。

## 1.1.0 — 2026/09/26

- 依使用者最新確認，修正永久 Legacy 邊界：舊 GAS／Google Sheets 尚未投入正式使用，現有測試／開發資料不作 production D1 migration source。
- `PROJECT_RULES.md` 改為 fresh-start production D1；保留 forward schema migration、server validation、audit、backup/recovery 與未來 ERP integration 要求。
- `REPO_POLICY.md` 明確把 Legacy 定位為 Private behavior/reference source，Public repo 不建立未使用測試資料的 migration compatibility layer。
- 新增 architecture document map、Business Decision index 與 archive 邊界，避免舊 draft／audit 的 `OPEN`／migration 假設凌駕後續已確認決策。
- 新增 BD-047（Legacy test data 不搬入 production）與 BD-048（SMART ERP 客戶編號可受控更正／變更，Customer internal ID 不變）。
- 新增 BD-049／BD-050 與 `docs/architecture/BACKUP_ARCHITECTURE.md`：D1 維持 live database，R2 定位為每日 operational backup，GCS 定位為較低頻率 cross-cloud DR；同一 logical backup 僅 export 一次並以相同 portable bytes 複寫。
- CY Web／CYAccountingWeb 共用 portable package、SHA-256/read-back verification 與 `BackupStorageProvider` contract；未來收斂為 app-scoped dataset/credential 隔離的 `CY Backup Service / Worker`。
- 新增 `docs/handoffs/CYACCOUNTINGWEB_TIERED_BACKUP_HANDOFF.md`，要求 Accounting 採 additive migration，V0.17 已驗收 GCS production path 在平行驗證通過前不得破壞。

## 1.0.0 — 2026/09/24

- 建立新的 Public `simonliu1118-byte/chihyuan-web`，正式產品名稱為 Chihyuan Enterprise Management System，簡稱 CY Web。
- 採用 AITeam Governance 2.0 三層規則架構與 Common Rules 2.6.0；正式基準 branch 直接使用 `main`。
- 建立 AITeam 共通規則直接同步、下游 sync workflow 與 Governance Check。
- 明確定義 Public-safe 邊界；舊完整 GAS prototype／Git 歷史保留在 Private `chihyuan-legacy-private`，不 mirror 進 Public repo。
- 宣告 AITeam `shared/cy-visual/` 為 CY family visual canonical source；CY Web 不自動套用 Windows Desktop Visual Guide／Windows icon-production 規則，維持獨立 Web Design System。
- 現階段帳號先重用 CYInvoice Cloud 既有相容能力，中期抽離為 CYCloud Identity。

# Chihyuan Enterprise Management System Project Rules

本文件只記錄 **Chihyuan Enterprise Management System（CY Web）** 的永久產品規則。共通規則依根 `REPOSITORY_RULES.md`；repo-specific 規則依根 `REPO_POLICY.md`。

## 1. 產品定位

- 本專案是純 Web 企業管理系統，主要使用情境為 Desktop／Tablet／Mobile browser。
- 不建立 Windows 桌面版、EXE、桌面殼或以桌面 UI 為主體的第二產品線，除非使用者未來另行明確決定。
- 舊 Google Apps Script／Google Sheets 系統只作功能、資料語意與操作行為參考；新正式系統的架構與 UI 不需維持 GAS 技術限制。
- 舊 GAS／Google Sheets 尚未投入正式使用；其現有測試／開發資料不屬於 CY Web 正式上線必須搬移的 production data。新 CY Web production database 以乾淨 canonical schema 起始。
- 主要業務範圍包含 Customer、Order、Item、Outsourcing、WorkLog／Scoring、Settings／Admin，未來可依相同架構擴充企業管理模組。

## 2. Legacy 基準

- 舊完整 GAS source 保留於 Private `chihyuan-legacy-private`，本 Public repo 不保存完整 mirror。
- Legacy 是 behavior/reference baseline，不再作新功能主線；除非使用者明確要求緊急維護舊系統，不在 Legacy 繼續擴充正常新功能。
- 最新使用者明確決策與已確認 CY Web Business Decisions 優先於 Legacy 行為；Legacy Desktop + shared backend 是舊行為主要參考，未完成的 Legacy Mobile 僅作補充證據。
- 不為目前 Legacy 測試資料建立 production Google Sheets → D1 importer、`legacy_id_map`、資料 cutover reconciliation 或其他僅為搬移未投入使用測試資料而存在的 production 相容層，除非使用者未來另行明確決定。
- 從 Legacy 抽取進本 repo 的文件／fixture 必須先做 Public-safe 資料最小化，不得帶入正式識別資訊、真實個資、機密設定或不必要營運資料。
- Legacy 歷史 audit／draft 可保留作追溯，但不得凌駕較新的 Business Decision／current architecture document。

## 3. Cloud 與資料層方向

- 目標平台為 Cloudflare；新 backend 不延續 GAS 作正式主後端。
- 正式資料與 API 必須有 server-side validation、permission boundary、schema/forward-migration source of truth 與 auditability；不得只依賴前端驗證。
- Production D1 以新 canonical model／Final Data Dictionary 建立乾淨初始資料庫；後續 schema 變更必須走可追蹤的 forward migrations，不得只在 Dashboard 手工修改後失去 source of truth。
- SMART ERP 與 CY Web 的資料權威邊界依已確認 Business Decisions 設計；未來 ERP 讀取／同步使用 adapter/service boundary，不把 ERP physical schema 耦合進各業務模組。
- 具體 frontend framework、database service 組合或其他 Cloudflare service 組合在使用者正式定案前屬工程規劃；可記錄於 README／TODO／設計文件，不得因技術推薦就默默升格為永久規則。

### 3.1 Public Source 與正式 Cloud Infrastructure 分離

- Public source 只保存可重用的 binding／service contract、template、placeholder、schema migration、deployment logic 與 API contract；志遠 production infrastructure metadata、正式資料與 credentials 不直接 commit 到 Public Git。
- 正式部署所需的 infrastructure metadata 與 deployment/runtime secrets 由核准的部署環境或平台 secret store 注入；程式只依賴抽象 binding／environment contract。
- 正式部署可在受控 runner/workspace 動態產生 deployment-only config，但不得把該 production-resolved config 回寫 Public repo。
- PR／一般 CI 不得取得 production deployment secrets，也不得部署 production；production deploy 只由核准 branch/environment 執行。
- CY Web 合併 `main` 不自動發布；一般正式更新有兩個經使用者授權的入口：從 `main` dispatch `development-deploy.yml` 的 `deploy-development` operation，或將 `deploy/cyweb-development` 分支以非強制快轉方式更新到最新 `main` 的完整 SHA，以專用 `push` 觸發相同的部署工作。兩種入口都必須驗證事件 SHA／checkout 與當前 main 完全一致，PR 或其他 push 不得部署。使用者於 2026-11-08 同意恢復發布分支供 ChatGPT／Claude 操作；不得將一般合併視為部署授權。既有 job、Worker、D1 與 Environment 的 development／dev 名稱是歷史標籤，不另建測試 Worker／D1。唯讀 `audit-identity`、`audit-backup` 及 `rotate-recovery` 仍只從 `main` dispatch；發布分支 push 不得啟動這些特殊操作。
- 同一正式目標的發布共用固定 concurrency group，進行中的 deploy 不因新 run 取消；驗證及唯讀 audit 使用獨立鎖。遠端 migration 前核對事件 SHA、checkout 與當前遠端 main 為同一個 commit；main 已前進時停止，改以新的 main 重新 dispatch。
- 同一份 Public source 應可由其他 deployer 接到自己的 Cloudflare、D1、Identity、Storage、第三方 API 與 secret configuration，不預設共享志遠正式資源。
- 後續新增任何外部服務前，必須先設計 Public-safe binding 與部署注入邊界，不得先把 production identifier 寫進 Public source 再事後清除。
- 詳細實作參考 `docs/architecture/CLOUDFLARE_PUBLIC_DEPLOYMENT_PRINCIPLES.md`；若與本文件衝突，以本文件為準。

## 4. RWD + Adaptive UI

- 前端只維護單一網站、單一主要前端 codebase，不建立獨立 Desktop 與 Mobile 兩套長期 source。
- RWD 是共同 layout 基礎；Mobile 不得只把 Desktop 等比例縮小或單純換行，必須依使用情境做 Adaptive UI。
- 不同裝置可採不同 presentation，但資料語意、權限、validation、API contract 與操作結果必須一致。
- Desktop 以高資訊密度、快速查詢、多欄位同時可見與鍵盤效率為優先。
- Mobile 以查詢、確認、快速輸入、簡單修改與觸控操作為優先；可使用 Drawer、單欄表單、較大 touch target、Bottom Sheet／全螢幕流程等。
- **Mobile 禁止「一筆資料一張大卡片」**（使用者 2026-12-23、2026-12-24 指示）。多筆資料必須依內容選用下列其中一種版面：
  1. 多筆、欄位相同、需要上下對照：緊密表格（欄名只在最上面一次、一筆一列、完整格線、欄位對齊）。
  2. 整列點進去看明細的清單：共用清單列（原則一行，內容真的需要才兩行）。
  3. 一筆有多個輸入欄：有格線的輸入區塊。
  4. 只有一筆資料：「名稱／數值」兩欄表格。
- Mobile 的操作固定放在列上直接點，不得只在展開後才出現；Desktop 用圖示的操作，Mobile 用同一組圖示；不得讓單一圖示或按鈕獨佔一整列。
- 可排序的清單一律用「項次＋拖曳手把」，不得使用數字排序欄或上移／下移按鈕。
- **任何地方要用到清單，一律優先使用共用元件**（使用者 2026-12-27 指示），Desktop 與 Mobile 都適用；模組不得自己另排清單列，也不得覆寫共用元件的字級、顏色、列高與欄寬。共用元件缺少需要的排法時，先擴充共用元件；確實不適用才可另做，並須在程式碼註解與元件目錄寫明原因。
- **全站表格只有一種外觀**（使用者 2026-12-29 指示）：外框、格線、標題、斑馬紋、滑過與選取的顏色集中在共用樣式一處，模組只能設定欄寬、對齊、換行與字級。新表格直接用共用表格元件，不得另寫一套；要改外觀就改共用樣式，全站一起變。設定表、輸入表、班表、大陸採購與毛利表的底色為既有例外，新增例外須先取得使用者同意。
- 上述版面的共用元件與用法見 `docs/architecture/UI_COMPONENT_CATALOG.md`「手機版面選擇」；例外須先取得使用者同意並寫入本節。
- Tablet 依實際畫面介於 Desktop 與 Mobile 間調整；Breakpoint 是實作工具而非固定產品規則。

## 5. Web Design System

- CY Web 不以 WinForms／Win32 外觀作 Web UI 標準，也不要求與 CY Desktop Visual Guide 視覺相同。
- 可建立適合企業 Web App 的獨立 Web Design System，包括 color tokens、spacing、typography、form、table/list、dialog/sheet、navigation、responsive pattern、interaction states 與 accessibility。
- Desktop 與 Mobile 應屬同一產品視覺語言；Mobile 專用元件變體與 layout 不視為第二套網站。
- AITeam `shared/cy-visual/` 是 family-wide visual canonical source；未來若建立正式 Web canonical package，本專案依治理鏈採用並保留必要 project-specific 例外。
- **表單鍵盤操作是每個功能的必要條件**（使用者 2026-10-20）：
  - 所有資料輸入表單，按 Enter 要跳到下一個欄位，不可直接存檔：
    - 紀錄表單用 `enterAdvancesFields`，最後停在儲存按鈕；
    - 簡短視窗（原因、密碼、驗證碼）用 `enterAdvancesThenSubmits`；
    - Ctrl／⌘＋Enter 直接儲存。
  - 只有查詢表單（標示 `role="search"`）可以按 Enter 直接查詢。
  - 日期欄位一律限制為四碼年份。
  - 這兩項由 `scripts/form-keyboard.test.mjs` 自動檢查（`npm run validate:source`）。新功能未通過時，不得以加入例外清單代替實作。
- **表單欄位一律用共用欄位元件**（使用者 2026-10-21）：
  - 資料輸入表單的欄位用 `src/ui/forms/Field.tsx` 的 `Field`、`CheckField`、`FormSection`、`RequiredRows`，不再手寫 `<label>文字<input/></label>`。
  - **必填欄位顯示紅色＊**：在 `Field` 標 `required`，元件同時設定控制項的 `required`，記號與瀏覽器檢查不會不一致。「擇一必填」用 `oneOf`、`reportAs`；「至少一列」用 `RequiredRows`。
  - **欄位寬度依內容長短**（12 格格線）：短 `s`（日期、下拉選單、電話、數字、短代號，一列 4 個）；中 `m`（姓名、名稱、Email、搜尋選擇，一列 2 個）；長 `l`（地址、備註、說明，整列）。表單最寬 960px；窄的區域自動收成兩欄或一欄。
  - 欄位多的表單用 `FormSection` 分區並加小標題。
  - **送出時所有缺漏一次提醒**：由瀏覽器檢查與 `FeedbackProvider` 統一處理，列出全部缺漏並標紅框；頁面不再自行逐欄跳提醒。
  - 由 `scripts/form-fields.test.mjs` 自動檢查（`npm run validate:source`）。
- **主檔頁採表格式單據**（使用者 2026-11-03）：
  - 客戶、商品、瑕疵、銷售工單、代工、工作日誌、人事等主檔的新增、修改與主頁面，逐模組改用共用表格元件 `src/ui/forms/RecordSheet.tsx`：欄名在上、內容在下，主頁面與修改同一版面，按「修改」原地切換。
  - 每一列依內容長短設定欄寬；格內仍用 `Field`（`presentation="cell"`），必填、一次提醒、Enter 跳欄規則不變。
  - 重複資料用子表：有項次，最右「操作」欄是 ＋（在下方插入）與刪除；到筆數上限時不顯示 ＋。
  - 填原因、密碼等一兩欄的小視窗維持直排表單。尚未改版的模組維持上面的 12 格格線，改版時一併移除舊排版。

## 6. 共用模板與一致性

- 重複性高的 Web 基礎能力優先抽成共用 component／template／service，例如 App Shell、navigation、auth client、permission guard、API client、error/loading state、form controls、table/list、search、dialog/sheet、audit UI、responsive patterns。
- Customer、Order、Item、Outsourcing、WorkLog 等模組優先延伸既有 shared component／service／schema，不建立功能等價但互不相容的第二套實作。
- 共用模板不得把單一模組特殊業務硬塞成全域規則；真正特殊需求維持最小 scope。

## 7. 帳號、Workspace Role 與 CYCloud Identity

- CYCloud Identity 是 CY Web 的 Shared Identity authority，負責 Workspace、Employee、Credential、Workspace Role、Identity Admin capability、Application Access、Session、Email verification／OTP／Recovery。CY Web 不得複製一套 credential/session/OTP authority。
- CYID Workspace Role 固定為 `SUPER_ADMIN / ADMIN / USER` 三層；CY Web 直接採用相同角色，不另行重新投影另一套 Super Admin／Admin／User。
- `Identity Admin` 是 CYID 中附掛於 ADMIN 的特殊 Identity-management capability，不是第四種 CY Web Role。
- CY Web 是 **核心帳號管理 App**：所有有效 Employee 的 CY Web entry access 固定為 `TRUE`／不可取消。即使沒有任何業務 Module Access，Employee 仍必須能登入 CY Web 使用自己的帳號／密碼／Email 等 self-service。
- 新 Employee 的首次使用流程對外一律稱 **Email 驗證**。CY Web 登入頁只維護單一一般登入入口，不另外提供「啟用帳號」入口。
- CYID 寄出的 Email 驗證信可提供一次性首次登入密碼；CY Web 只把它送交 CYID 驗證，不自行判斷或保存 initial credential。
- 首次登入密碼只能進入 CY Web 核心帳號流程，必須有 expiry，且不得建立一般 Identity Session。有效首次登入密碼只可換得短效 first-login ticket，用來強制設定正式密碼。
- 使用者設定完正式密碼後，CY Web **不得直接把使用者視為已登入**；CYID 完成 Email 驗證與正式 credential 建立後，CY Web 必須回到一般登入頁，要求使用者用新正式密碼重新登入。
- 首次登入密碼逾期、管理員重寄驗證 Email 或 pending Email 被修改時，舊 initial credential 必須立即失效；對外操作名稱維持「重寄驗證 Email」。
- Super Admin 對 CY Web 所有業務 Module 自動具有 Access，且不可取消。
- CY Web 的 Customer／Order／Item／Outsourcing／WorkLog 等 Module Access 屬 CY Web-local authorization，不存入 CYID 作 universal permission catalog；CYID 只提供身分、Role、Identity Admin capability 與 App-level entry authority。
- 一般 ADMIN 不得設定任何人的 App Access 或 CY Web Module Access。
- Identity Admin／Super Admin 可以設定 eligible USER、ADMIN 與其他 Identity Admin 的 CY Web Module Access；Identity Admin 不得修改自己的 Module Access，也不得修改 Super Admin 的 Module Access。
- ADMIN 只要具備某一 CY Web Module Access，即在該 Module 內具有完整管理權；現階段不再把 ADMIN 拆成更細的 module permission。USER 的細部業務權限若未來需要，仍由 CY Web 自己管理。
- Role 升降不自動新增或刪除 Module Access；Role 與 Module Access 是不同維度。
- CY Web Module Access 的前端顯示不是授權來源；受保護 Worker/API 必須 server-side enforcement，Access 異動須在後續 request 即時生效。
- Identity Admin 能力本身的授予／撤銷仍由 Super Admin 管理；CY Web 不得用本地資料把自己或其他 Employee 升成 Identity Admin／Super Admin。
- Legacy `groupKeys`／Group-derived fields 若因相容性暫時存在，只能作 descriptive compatibility；不得作 forward authorization 或新的產品模型。
- CY Web 作為 CYID consumer，必須遵守 CYapps `main:/apps/CYCloudIdentity/docs/CONSUMER_INTEGRATION_STANDARD.md` 與其 canonical contracts，不得在本 repo 建立另一套 shared Identity 規格。
- CY Web 以根 `CYID_CONSUMER_VERSION` 宣告已採用的 CYID consumer contract revision。Development／production deploy 前必須確認該 revision 位於 CYID `CONSUMER_MIN_COMPATIBLE_VERSION..CONSUMER_CONTRACT_VERSION` 支援窗內。
- 若 CYID consumer contract 更新，CY Web 必須依 consumer changelog 判斷 `BACKWARD_COMPATIBLE` 或 `CONSUMER_UPDATE_REQUIRED`；需要更新時在 provider 移除舊 compatibility path 前完成 migration。不得以 app-local workaround 固定舊 Role／Session／App Access／Recovery 語意。
- App-specific browser/session presentation（例如 SameSite policy）可依 CY Web 實機需求調整，但不得削弱 CYID token 保護、Session authority 或 shared contract。
- 因 CY Web 與 CYID 位於不同 repository，必須依 CYID `CONSUMER_SYNC_MANIFEST.json` 維護 `docs/contracts/cyid/` read-only mirror；mirror 內 manifest-listed artifacts 必須與 CYID `main` canonical bytes 完全一致，不得直接手改形成平行規格。
- CYID contract mirror 的唯一更新方式是執行 `bash scripts/sync-cyid-consumer-contract.sh`（或等價受治理 automation）；Governance Check 與 development/production deploy 前必須執行 exact-sync validation，mirror 漂移時不得部署。

## 8. 上線與驗收

- CY Web 採新系統分階段驗證方式，不以目前 Legacy 測試資料的 migration 成功作為上線前提。
- 正式 production D1 使用乾淨 canonical schema；不得因方便而把未投入使用的 Legacy Sheet 測試資料搬入後視為正式基準。
- 各階段仍需驗證 Business Decisions、主要 CRUD、重要計算／狀態、權限、server validation、audit、Desktop／Tablet／Mobile 操作與必要 recovery 策略。
- 正式上線前至少完成 Identity/permission、高風險操作、主要業務 workflow、RWD/Adaptive UI 與 backup/restore 災難復原驗收。
- 使用者確認 CY Web 穩定後，才停止／刪除舊 GAS deployment 與 Sheet；在此前不得因 Public repo 新系統開發而擅自破壞舊測試／參考環境。
- 若未來另有真實 production 資料來源需要 import/sync，必須先明確定義資料權威、映射、核對與 rollback 策略；不得把已取消的 Legacy 測試資料 migration 假設自動復活。

## 9. AI 分工：工作單交接

### 9.1 CYWEB 修正交接與 Claude 最終審查（使用者 2026-10-28 指示）

- 由 GPT／ChatGPT 執行的每一項 **CYWEB 修正**（程式、測試、文件、版本、部署相關流程）均須在 **同一工作分支** 的 `docs/handoff/` 建立或更新該版 handoff，逐一記錄修改檔案、原因、行為、風險、驗證證據及仍待完成事項；不得僅在聊天或 PR 留下口頭說明。
- 每輪返修或新增提交，均同步更新該版 handoff 與 PR 的審查資訊，讓審查者可從 Git 追溯完整變更。handoff 是執行交接及審查紀錄，**不是**平行業務規則或新契約來源。
- **Claude 為最終審查者**：提交完成後先交由 Claude 對照 handoff、正式規格、PR 差異與 CI 驗證；Claude 的「通過／需修正」與意見寫回同一份 handoff，不能由執行者代填通過。
- Claude 審查未通過時，執行者修正並更新 handoff，再交 Claude 複審；審查通過後，合併與正式部署仍依使用者當次授權及既有受控流程執行，**審查通過不等於部署授權**。
- 本節為 CYWEB 專屬的「GPT 直接承接修正」額外要求，**不擴大**共通規則 §11.4 限定的「Claude 先開工作單給 GPT」適用條件；若當次工作已有依 §11.4 建立的正式工作單，原 §8／§9 仍需遵守，可在 handoff 連結該工作單，避免重複建規格。

- 依 `REPOSITORY_RULES.md` §11.4（使用者 2026-10-21 抽出為共通規則；**只有在使用者指示 Claude 開立工作單轉交 GPT 製作時才適用**，使用者直接交辦 Claude 實作的工作照一般流程）。
- 本 repo 的工作單放 `docs/development/work-orders/WO-<版本>.md`，格式與固定驗收項目依同目錄 `README.md`；通過審查後依本檔 §8 與部署文件合併、部署。

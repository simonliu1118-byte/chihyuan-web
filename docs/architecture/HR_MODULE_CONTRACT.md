# CY Web 人事模組第一期資料與 API 合約（WO-0.9.20）

> 本檔依版本由新到舊累積。路徑除非另註皆在 `/api/business/hr` 之下、僅 CYID `SUPER_ADMIN`；薪資、獎金與官方表另見 [HR_PAYROLL_CONTRACT.md](HR_PAYROLL_CONTRACT.md)。較舊段落與較新段落不同時以較新者為準。

## V0.33.15–V0.33.17 彈性班別、支援門市、月結與列印

- **彈性班別**（migration 0097）：`hr_shift_types.is_flexible`＝1 的班別（預設代號「彈」、名稱「彈性」）給沒有固定上下班時間的人（店長、業務）。排到彈性班別的日子算一個 8 小時（`normal_minutes` 480）的正常工作日：`evaluateAttendance` 不依打卡判斷遲到、早退、曠職、缺卡，工時固定為正常工時，只扣已核准的請假（整天請假為 8 小時，部分請假仍須填起訖時間）；`shared/hr-overtime.ts` 不從打卡推算建議加班（「彈性班別不依打卡建議加班」）。例假、休息日與連續上班天數檢查把它當一般上班日。班別設定 `POST／PATCH /settings/shift-types` 可帶 `isFlexible`；彈性班別不需填上班、下班與休息時間（存名義值 09:00–18:00、休息 12:00–13:00，程式不使用），清單顯示「不固定」。
- **支援門市**（`hr_schedule_days.store_support`）：每日門市人力（`staffing`）只計職稱為「店長」「門市」的人；其他職稱的人在班別日勾選「支援門市」，該日才計入該班別人數，格子與列印以「門」標示。`PUT /rosters/:storeId/:month` 的變動格可帶 `storeSupport`；店長、門市帶 `true` 回 422（欄位 `storeSupport`）。換成其他班別、休假、請假或時數時自動取消；同一班別重新儲存保留原值。
- **排班格視窗**：標題同一行顯示姓名與「‹ 12/07（一） ›」換日；內容分為上班、休假、請假、備註四區，按鈕統一格狀排列（手機 3 欄），「其他假別」為格內按鈕。排班格寫入規則不變。
- **人事月結**（migration 0098，`worker/hr/hr-month-close.ts`、`hr-month-lock.ts`）：
  - `GET /rosters/:storeId/:month/close` 讀狀態（`closed`、`closedAt`、`closedBy`、`revision`）與阻擋項目；`POST .../close` 月結；`POST .../reopen` 解除，`reason` 必填（≤1000 字），稽核 `hr_month_close.closed`／`hr_month_close.reopened`。每間門市每個月結一次。
  - 阻擋項目（有任一項即 409 `HR_MONTH_CLOSE_BLOCKED`，`items` 列出）：排班日未打卡又沒請假的曠職（已在薪資「特殊出勤確認」確認為曠班者視為已處理）、缺卡、尚未核准的連六／兼職超過八小時。遲到、早退是已計算的扣款事實，沒有待確認狀態，**不阻擋**。
  - 月結後，該門市員工當月的班表、打卡與加班、請假與銷假、補休結清一律拒絕（409，「YYYY/MM 已月結，請先解除月結」）；寫入的 `db.batch` 內含月份未結檢查，月結與寫入同時發生時以交易為準。排班表、出勤、請假頁面唯讀並顯示「已月結」。
  - 確認薪資前，該月必須已月結（「請先完成 YYYY/MM 月結」）；薪資草稿試算不受影響。
  - 列印目前顯示：標題「班表」，還沒確認時為「班表（預覽）」；列印版保留每人備註欄（含兼職合計時數），並在已月結時下方最底有橫排的「員工簽名」列（每位員工姓名與簽名線），畫面上不顯示。不足一頁時以空白格線補滿（供手寫），每日門市人力列在其上。

## V0.33.11–V0.33.12 人事介面與薪資紀錄

- **綁定使用者**：`GET /members` 每筆多 `boundEmployee`（`{id,employee_no,name}` 或 null）；`POST／PATCH /employees` 綁定已被其他人事資料綁定的帳號回 409「此帳號已綁定 XXXX 姓名」。綁定帳號的已驗證 Email 自動帶入電子信箱並鎖定；未綁定或帳號 Email 未驗證時可手動輸入。
- **員工清單**：`GET /employees?status=` 可用逗號帶多個狀態；畫面預設只列試用與在職，「顯示全部」含留職停薪與離職。
- **薪資紀錄**：`PATCH／DELETE /employees/:id/salary-records/:salaryId` 修改或刪除未被鎖定的紀錄（見 HR_PAYROLL_CONTRACT「V0.33.11 薪資紀錄」）；原「薪資異動只能新增」放寬為：已用於已確認／已發薪薪資的紀錄鎖定，其餘可修改／刪除，並寫稽核。薪資紀錄可勾「約定實領」（`net_guaranteed`，僅月薪）與設定全勤獎金（`attendance_amount`）。員工明細每筆薪資含 `locked`、`lockedMonth`；薪資、獎金、狀態異動、年資不計期間卡片最多顯示 5 列。
- **薪資項目**（`/settings/salary-item-types`，migration 0096）：`kind` 為津貼（`allowance`，每月固定，於薪資異動設定）或獎金（`bonus`，不固定，於每月薪資「本月加給」填寫）。薪資異動只列津貼、本月加給只列獎金，放錯性質伺服器回 400。已被薪資異動或薪資單使用的項目不可改名稱／性質或刪除（409），只能停用／啟用；GET 每筆回 `used`。畫面預設隱藏已停用項目（可按「顯示已停用」）；排序為啟用在前、津貼在前、名稱依數字、英文、中文筆畫，下拉選單同序且只列啟用項目（已在紀錄上的停用項目仍顯示名稱）。新增、修改、刪除皆寫稽核。
- **登入逾時**：登入逾時自動登出時對話框標題為「請重新登入」；各頁的工作階段失效錯誤統一為「登入已逾時，請重新登入。」


## V0.33.8 人事主檔與附件

- 人員詳情回傳 `profileDetails` 與兩類附件的中繼資料 `files`。新增／修改可傳 `profileDetails`，缺省沿用舊附加欄位，所有新欄位選填。女性兵役欄鎖定並保存為空；身心障礙需類別與等級；任一複選的「其他」需說明。學歷列的 `graduation` 可為畢業／肄業或空值，學歷期間顯示「在校期間」、工作經歷期間顯示「在職期間」。實歲以台北當日和出生日期計算。
- 私有附件使用 `POST /employees/:id/files/:kind`，附件類型為 `portrait` 或 `personnel-form`，每類一個有效檔案。請求使用 JPEG、編碼檔名及上一版 ID；換檔衝突回 409。讀取 `GET /employees/:id/files/:kind/:fileId` 只允許超級管理員取得該員工該類的目前檔案。
- Migration 0093 新增可空的 `hr_employees.profile_details`、`hr_education.graduation` 及 `hr_employee_files`。D1 備份保留附件中繼資料；不可變 JPEG 存於既有私有 HR_FILES。

## V0.29.1 人事介面修正（使用者 2026-11-24）

- **學歷備註**：`hr_education.note TEXT`（migration 0084，可為空，無 CHECK）。`POST／PATCH /employees` 的 `education[]` 接受 `note`（選填、最多 200 字，超過回 422，錯誤欄位 `educationNote`）；`GET /employees/:id` 與 `GET /me` 的學歷列含 `note`。備份欄位 `hr_education.note`，`CURRENT_MIGRATION = 0084_hr_education_note`；沒有該欄的舊備份還原後為 NULL。
- **建檔紀錄標記**：`GET /employees/:id` 的 `statusChanges[]`、`assignmentChanges[]` 每列新增 `is_creation`：原因為「建檔」且（任用紀錄沒有舊值、狀態紀錄前後狀態相同）。建檔紀錄仍保留在資料庫與回應中，舊值推算（`previous_*`）照舊以它為前一筆；畫面的狀態異動卡、完整清單與筆數不列 `is_creation` 的列。`GET /me` 的 `statusChanges` 在後端就排除建檔。
- **畫面**：員工資料單為六欄格，第四列為 緊急聯絡人姓名｜關係｜緊急聯絡人電話｜人事狀態｜備註（佔 2 欄，單行）；學歷與工作經歷共用同一組欄寬（學校＝公司、科系＝職稱＋起迄年月、就讀年月＝薪資待遇、備註＝離職原因）。

## V0.29.0 人事目前值（使用者 2026-11-24）

- **as-of 投影共用（V0.29.4）**：`asOfProjection(alias, bound)` 匯出自 `hr-current-values.ts`，以任意日期運算式求同一投影（欄位 `p_status`、`p_store_id`、`p_job_title_id`、`p_employment_type`、`p_schedule_mode`）；每日推進、薪資來源與月份清單共用。薪資待補事項「到出勤補正」帶日期，出勤頁（`HrAttendancePanel` 的 `initialDate`）捲動並短暫標示該列。
- **一個欄位只有一個目前值**：`hr_employees` 的 `status`、`store_id`、`job_title_id`、`employment_type`、`schedule_mode` 永遠存「台北今日」的值，`termination_date`／`termination_reason` 與今日狀態一致。直接讀主檔欄位不會再讀到過期值；`hr_employee_current` 仍保留，其值與主檔欄位相同（測試斷言）。
- **建檔值也是紀錄**：建立員工時，人事狀態與四個任用欄位各寫一筆「建檔」紀錄（原因「建檔」、生效日＝到職日、`previous_value` 為 NULL）。歷史完整，不再靠主檔欄位當「建檔基準」。狀態異動卡與完整清單因此多出建檔列；建檔列沒有舊值，顯示為單純的值（不顯示箭頭）。員工是否可刪除只看建檔以外的紀錄。
- **寫入時**：`POST /employees` 與 `POST /employees/:id/status-changes` 在寫入紀錄的同一個 `db.batch`、同一個 revision 守門下，把受影響欄位設成台北今日投影（含冗餘紀錄刪除路徑）；較舊日期的紀錄不會覆蓋較新的值；稽核列不變。離職日期與原因只由決定今日狀態的紀錄或未來離職紀錄設定；今日狀態不是離職且沒有尚未生效的離職紀錄時清空。
- **每日推進**：未來生效的紀錄到日由排程任務 `hrCurrentValues` 推進主檔。不新增 cron trigger：沿用唯一的 `*/5 * * * *`，台灣 00:00（UTC 16:00）執行，00:30（UTC 16:30）再執行一次補漏，與其他每日任務各自獨立、失敗照常回報。只處理主檔欄位與投影不同的員工，每批最多 100 人，以 revision 守門（同時被人編輯則略過，下一次補上）；`revision + 1`、`updated_at` 為排程時間、`updated_by` 為 NULL（系統）；每位有變動的員工一筆稽核 `hr_employee.current_values_rolled`（`before`／`after` 只含變動欄位，`after` 另帶 `asOf` 日期）。重跑不產生任何變更。
- **投影規則**（view、排程、migration 同一套）：生效日 ≤ 日期者取 `effective_date DESC, id DESC` 最新；沒有則取該欄位最早一筆紀錄的起始值（`previous_value`，建檔紀錄為自己的值）；再沒有才用主檔欄位。
- **Migration 0083**：補建檔紀錄（四個任用欄位在到職日當天或之前沒有任何紀錄者；到職日為空用建檔時間的台北日期；主檔欄位為 NULL 的門市／職稱不補）、補建檔狀態紀錄（完全沒有狀態紀錄者）、主檔欄位校正為台北今日投影、依規則清除過期離職資料、重建 view（最早紀錄起始值作為備援）。不刪除、不修改既有異動紀錄；不改 `revision`。
- **備份**：欄位不變，`CURRENT_MIGRATION = 0083_hr_current_values`。還原 0082 或更舊的備份時，同一套規則套在備份資料上（補建檔紀錄、主檔欄位校正為還原當天的投影）。

## V0.28.0 薪資流程重整

- 薪資頁籤：薪資設定｜每月薪資｜獎金發放｜公司補充保費。離開薪資頁（例如到出勤補正）再回來時還原子頁、月份與選取的員工。
- 薪資設定：員工、門市・職稱、計薪、月薪合計（本薪＋津貼；時薪為「$N /時」）、生效日；展開列為薪資紀錄與目前生效的計薪／投保設定摘要（沿用 `GET /payroll/profiles/:id`，展開時才讀）。計薪／投保設定視窗（`POST /payroll/profiles/:id`，驗證不變）改由此頁與每月薪資詳情開啟。
- 每月薪資是「一個月份一張工作清單」：
  - 新增唯讀 `GET /payroll/month?month=YYYY-MM`（僅 SUPER_ADMIN，與其他薪資路由相同）：一次回傳 `{month,rows[]}`。列為該月應發薪員工——到職日不晚於月底且（無離職日或離職日不早於月初），或該月已有非撤回薪資紀錄者；每列有 `employeeId, employeeNo, name, storeId, storeName, hasSalary, voidCount` 與 `run`（`id, status, revision, payDate, gross, deductions, net, issues[], paidDays, reason`；沒有紀錄為 `null`）。全部參數化、單一查詢（只取 `result_json`／`input_json` 的 `json_extract` 摘要，不回逐日明細）、上限 500 人，超過回 422 要求縮小範圍。`hasSalary` 為月底前是否有任何薪資主檔紀錄；沒有薪資且沒有紀錄者在畫面顯示待補「尚未設定薪資」，不必先計算。
  - `GET /payroll/runs?month=&employeeId=` 新增選填 `employeeId`，並回傳 `reason`；詳情的「歷史快照」展開時才以它讀撤回的快照。
  - 狀態分類（畫面）：無紀錄且有薪資→未計算；無紀錄且無薪資→待補；草稿有待補事項→有待補、無待補事項→待確認；已確認；已發薪。狀態卡可點選篩選。實領欄在有待補時顯示「待確認」，合計列的實領不含有待補者，避免把未定案金額當成實發。
  - 待補事項的動作由 `hr-payroll-flow.ts` 的 `classifyIssue` 依後端訊息對應：出勤補正、請假補單（切到出勤／請假頁並定位員工與月份）；確認曠班、例假緊急出勤、國定假日調移（既有 `POST /payroll/reviews/:employeeId`，必填核對原因，存檔後重算）；設定薪資（既有薪資異動視窗）；計薪／投保設定（既有視窗）；調整計薪天數（既有 `paidDays`，必填原因）。沒有對應的只顯示文字。缺卡沒有可確認的對應，只提供到出勤補正。
  - 計算全部：對無紀錄（有薪資、未撤回過）與草稿的員工，逐一呼叫 `POST /payroll/calculate`（同時最多 2 筆），草稿沿用原本的 `paidDays` 與原因；單筆失敗不中斷；已確認／已發薪永不處理；撤回過尚未重算者須個別填原因，批次略過並提示。確認全部無待補：只處理沒有待補事項的草稿，逐筆 `POST /payroll/runs/:id`（`confirm`），來源資料已異動的 409（訊息含「重算」）標為「需重新計算」。批次不改變任何伺服器端守門：確認仍在交易內重跑來源比對。
- **原因規則（使用者 2026-11-24）**：首次計算、計算全部、重算草稿、確認、確認全部、標記已發薪不需原因，後端存預設 `YYYY/MM 月薪`（`defaultReason`）。必填原因（422）的是：`reopen` 撤回確認；該員工該月已有撤回快照後的任何重新計算；指定 `paidDays`；既有的核對原因（`reviews`）。每次動作仍寫稽核，`reason` 欄位與 `input_json.reason` 保存實際或預設原因。
- 測試：`scripts/hr-payroll-flow.test.mjs`、`scripts/hr-payroll-flow-ui.test.mjs`。無 migration；計算公式、法定表、快照不可變、樂觀鎖與授權不變。

## V0.27.0 人員清單與人事設定介面

- `GET /employees` 新增選填 `storeId`（正整數）與 `employmentType`（`full`／`half`／`casual`），V0.34.37 起兩者都可用逗號帶多個、任一符合即列出，無效值回 422；與 `q`、`status`、`cursor`、`limit` 並用，皆比對 `hr_employee_current` 的今日有效值（門市與僱用型態依各自紀錄投影，未來生效的調任尚不計）。每列另回傳 `store_name`（左連 `hr_stores`，沒有門市則為 null）。排序仍為 `e.id`，不變。
- 介面：清單列單行「編號 姓名 門市 狀態」（共用 `ResultRow`），門市為灰字；三個篩選為人事狀態、門市（啟用中門市）、僱用型態。
- 人事設定視窗為左側分類＋右側單表；新增與修改各開獨立視窗。僅介面重排，設定 API 與驗證不變。

## V0.25.1 任用異動與主檔顯示

- 主檔新增可設定人事狀態、門市、職稱、僱用型態與排班方式。建檔後上述五欄持續顯示，但一般主檔 PATCH 不可變更後四個任用欄位，人事狀態本來就不在 PATCH 內；五欄只能透過 `POST /employees/:id/status-changes`（狀態異動）變更。
- **一筆異動紀錄只異動一個欄位**：欄位、生效日期、新值。生效日當天只改該欄位，不牽動其他欄位。同一視窗改兩個欄位就是兩筆同生效日期的紀錄。每筆另有**異動日期**（紀錄寫入當天，台北日期，由 `created_at` 推得，非使用者輸入）；畫面同時顯示生效日期與異動日期。
- 儲存：人事狀態仍存 `hr_status_changes`（維持純狀態，不加欄位）；門市、職稱、僱用型態、排班方式存新表 `hr_assignment_changes(employee_id, field, effective_date, previous_value, next_value, reason, handled_by, created_at)`，一欄一筆。`hr_employees` 的狀態與四個任用欄位永遠存台北今日的值（V0.29.0，見上方章節）；建檔值本身也是一筆紀錄。
- 每個欄位的當前值 = 該欄位自己的紀錄中、生效日 ≤ 台北今日者，以 `effective_date DESC, id DESC` 取最新；沒有則用該欄位最早一筆紀錄的起始值（V0.29.0 起每位員工每欄都有建檔紀錄）。未來生效日的紀錄保持待生效；到日由每日排程把值推進主檔（V0.29.0），view `hr_employee_current` 仍依紀錄投影，GET 不寫入。五欄（含人事狀態）各自獨立投影；狀態判定的排序規則沿用原本的生效日與 id，不改。
- status-changes 請求：`effectiveDate`、`reason` 與任意子集的 `nextStatus`、`storeId`、`jobTitleId`、`employmentType`、`scheduleMode`、選填 `expectedRevision`。請求只含使用者勾選的欄位。送出的欄位其值若等於「該欄位在生效日當天的值」，整筆回 422 並指名該欄位（例如「門市」在 2026-12-01 已經是「高雄」），不再默默略過，也不寫入任何紀錄；一個欄位都沒送同樣回 422。舊只送狀態的呼叫仍相容。
- 較晚紀錄變成沒有變化：存某欄位 F 的新值 V 於 D 後，F 在 D 之後（生效日 > D）、且因此新值與其前一個值相同的既有紀錄稱為「沒有變化」。原本就沒有變化的紀錄不計。若有，且請求的 `deleteRedundantIds` 未恰好涵蓋這些紀錄、也未帶 `keepRedundant:true`，回 409，錯誤碼 `HR_REDUNDANT_LATER_CHANGES`，`error.details.items` 列出 `id`（`s<id>` 為狀態、`a<id>` 為任用）、`field`、`fieldLabel`、`effectiveDate`、`previous`、`next` 與顯示用 `previousLabel`、`nextLabel`，不寫入。帶 `deleteRedundantIds` 時，刪除與新增在同一個 `db.batch`、同一組 revision 條件，每筆刪除各有稽核（`hr_employee.status_change_deleted`、`hr_employee.assignment_change_deleted`，`before` 為被刪除的整列）；帶 `keepRedundant:true` 則保留。兩者同送回 422。狀態紀錄同一規則，建檔那筆（最早一筆狀態）不會被判定為沒有變化。
- 驗證：門市／職稱須啟用；狀態改離職須帶 `terminationDate`、`terminationReason`；僱用型態與排班方式須相容（正職只能班別、半職不可不排班），且生效日當天與其後每個已排定的僱用型態或排班方式紀錄日都要相容，否則整筆拒絕並說明日期。
- `hr_employees.status`、`termination_date`、`termination_reason` 是台北今日狀態的快取，寫入時依投影結果更新：較舊生效日的補登紀錄不會覆蓋較新的狀態，也不會清除離職日與原因；只有決定今日狀態的紀錄（或未來生效的離職）會寫離職資料。未來生效的復職到日後，快取的離職日不會自動清除（已知限制，讀取以投影狀態為準）。
- 寫入以員工 revision 條件更新，兩張異動表與每筆稽核（`hr_employee.status_changed`、`hr_employee.assignment_changed`）同在一個 `db.batch` 並依同一成功條件寫入；過期視窗回 409。既有權限與資料隔離不變。薪資計算的留停期間仍只讀 `hr_status_changes`，任用異動不影響。
- 人事詳情／清單、薪資總覽、排班、出勤、請假、薪資計算的員工來源及個人任用資料共用 view；不自動重算已確認或已發薪快照，也不新增歷史月份分段計薪規則。員工若有建檔以外的任用異動紀錄即視為已有作業紀錄，不能刪除（建檔紀錄不計）。
- 介面保留原狀態異動卡片與入口；視窗五個欄位各有勾選框：沒勾的欄位鎖住並顯示目前值，勾了才可選新值並只送勾選的欄位，至少勾一個才能存；頁尾顯示「會存成 N 筆異動（…）」。收到 409 `HR_REDUNDANT_LATER_CHANGES` 時視窗顯示黃色提示與「一併刪除該筆」（預設勾選），再按儲存時依勾選送 `deleteRedundantIds` 或 `keepRedundant`。**舊值於顯示時計算**：詳情回傳的 `previous_status`／`previous_value` 取同欄位前一筆紀錄的新值（沒有則建檔基準），因此補登較舊日期後，後面紀錄的舊值會跟著更正；寫入當時存的值另以 `stored_previous_status`／`stored_previous_value` 回傳（稽核用，不刪）；`no_effect` 為真的紀錄顯示「（無變化）」。卡片合併兩張表依生效日由新到舊列出最近三筆：生效日期（含待生效標記）、異動日期、「欄位：舊值 → 新值」、原因；超過三筆提供查看全部。兩種新增視窗統一 `新增…異動｜員工編號 姓名`。

## 權限與隱私

V0.26.0 員工紀錄卡新增獎金，狀態異動移到年資不計左方、寬度兩格；發放流程及資料保存依 [薪資與獎金契約](HR_PAYROLL_CONTRACT.md#v0260-獨立獎金發放)。有獎金紀錄的員工視為已有業務活動，不可刪除主檔。
- `/api/business/hr/*` API 由 CYID Session 驗證，薪資及完整人事**僅 SUPER_ADMIN**。V0.21.0僅對兩條`attendance-corrections`路徑新增「ADMIN且具名門市授權」例外，詳見[每月薪資契約](HR_PAYROLL_CONTRACT.md)；不放行原月出勤／加班或薪資API。
- 此模組不列入 `CYWEB_MODULES`、模組授權或權限群組。三期完成前不得開放一般使用者。
- `national_id` 儲存在人事主檔，**一般 GET 一律移除原文並提供 `nationalIdMasked`**。明確 `POST /employees/:id/national-id/reveal` 才提供原文，並寫稽核；稽核不含原文身分證／統一證號。前端以共用 `NationalIdReveal` 就地顯示，10 秒、按隱藏、離開頁面或換員工即清除原文。員工本人只能經 `POST /me/national-id/reveal` 看自己的完整號碼（以登入帳號綁定的人事列取得，不留存取稽核）。我的資料不顯示、自助 API 不回傳學歷、工作經歷、綁定使用者與備註。
- 所有人事稽核 `hr_*` 對非 SUPER_ADMIN 在 Worker 稽核查詢層排除，不可用篩選繞過。
- 測試僅使用「測試員工甲」等虛構資料及公開範例身分證號碼。

## D1 schema
`migrations/0017_hr_phase1.sql`：`hr_employees` 主檔，`hr_emergency_contacts` 緊急聯絡人，`hr_education` 學歷，`hr_work_history` 工作經歷，`hr_status_changes` 狀態紀錄，`hr_seniority_exclusions` 年資不計期間，`hr_salary_records` 薪資紀錄，`hr_salary_allowances` 津貼明細，`hr_salary_item_types` 津貼項目設定，`hr_minimum_wages` 最低工資。主檔不提供 DELETE；狀態與薪資紀錄皆只新增。主檔 `revision` 供樂觀鎖；員工編號、使用者綁定均有唯一限制。

## API
所有路徑以 `/api/business/hr` 為根，回應使用既有 `{ok,data,requestId}` envelope，失敗使用既有 error envelope。

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| GET / POST | `/employees` | 搜尋（`q,status,cursor,limit`）／新增員工含子表 |
| GET / PATCH | `/employees/:id` | 明細（含子表與歷史）／主檔整批更新（`revision`） |
| GET | `/members` | 本地可綁定的啟用使用者清單 |
| POST | `/employees/:id/status-changes` | 僅新增狀態異動；離職必填日期及原因 |
| POST | `/employees/:id/seniority-exclusions` | 新增年資不計期間 |
| DELETE | `/employees/:id/seniority-exclusions/:exclusionId` | 刪除年資不計期間並稽核 |
| POST | `/employees/:id/salary-records` | 新增薪資紀錄及津貼，檢查最低工資 |
| GET | `/employees/:id/annual-leave` | 週年制特休，支援 `asOf` |
| POST | `/employees/:id/national-id/reveal` | 取得完整證號並稽核 |
| POST | `/me/national-id/reveal` | 我的資料：已登入帳號只取自己綁定那一列的完整證號；不接受員工參數、不寫存取稽核；未綁定 404 |
| GET / PUT | `/employees/:id/bank-account` | 薪資帳戶（V0.33.31）：GET 只回遮罩 `****1234`；PUT 人事修改（整組必填，稽核 `hr_bank_account.updated`，前後都是遮罩） |
| POST | `/employees/:id/bank-account/reveal` | 取得完整帳號並稽核 `hr_bank_account.viewed`（同身分證字號的權限：超級管理員） |
| POST | `/employees/:id/bank-account/acknowledge` | 人事確認本人自行變更（清除鈴鐺提醒） |
| GET / PUT | `/me/bank-account` | 我的資料：只取／改自己綁定那一列；修改立即生效，稽核 `hr_bank_account.self_updated`，並讓人事鈴鐺多一行 |
| POST | `/me/bank-account/reveal` | 本人取得自己的完整帳號，稽核 `hr_bank_account.self_viewed` |
| GET | `/bank-directory`、`/me/bank-directory` | 保留原代碼查詢。`options=1` 列銀行，帶 `bank` 和 `name` 列該機構分行，均回傳 `{code,name}` 陣列 |
| GET / POST | `/settings/bank-directory` | 銀行清單狀態（筆數、來源、最近成功）／管理員「立即更新」 |
| GET / POST / PATCH | `/settings/salary-item-types` | 津貼類型管理 |
| GET / POST | `/settings/minimum-wages` | 不可覆寫的最低工資生效日清單 |

### 狀態、年資與薪資
- 人事狀態：`probation` 試用、`active` 在職、`leave` 留職停薪、`terminated` 離職。以不晚於目前日期的最後一筆狀態異動為準。
- `annualLeaveSchedule(seniorityStart, exclusions, asOf)` 只計應給天數及年度起訖，不做請假扣抵；未計年資期間使週年日順延。
- 薪資金額均為整數元，本薪＋經常性津貼必須達生效日適用最低工資；最低工資由超級管理員手動新增，沒有設定時可新增但必須提示。
- 日顯示 YYYY/MM/DD，年月顯示 YYYY/MM，金額顯示千分位整數元。

## 後續
請假、假勤、薪資計算、勞健保、扣繳、員工自助查詢及資料匯入都不屬第一期。

## WO-0.9.24 第二期 2a — 月排班、出勤及門市設定

### D1 / 權限
前向 migration `0018_hr_phase2a.sql` 新增 `hr_stores`、`hr_job_titles`、`hr_shift_types`、`hr_leave_types`、`hr_holidays`、`hr_schedule_days`、`hr_schedule_months`、`hr_roster_approvals`、`hr_attendance_days`，並在 `hr_employees` 加入門市、職稱、班表排序、`full/half/casual` 僱用型態、`skip_roster_checks`、`shift/hours/none` 排班方式。所有 API 沿用 CYID SUPER_ADMIN gate；不得由模組授權繞過，稽核 `hr_*` 只對超管顯示。

### API（根路徑 `/api/business/hr`）
| 方法 | 路徑 | 用途 |
| --- | --- | --- |
| GET／POST／PATCH／PUT | `/settings/stores` | 門市設定：名稱、排序、啟用、起算週一與注意事項範本 |
| GET／POST／PATCH／PUT | `/settings/job-titles` | 職稱設定：名稱、排序、停用不刪除 |
| GET／POST／PATCH／PUT | `/settings/shift-types` | 班別設定：開始／結束／休息時間驗證及正常工時 |
| GET／POST／DELETE | `/settings/holidays?year=2026` | 人工維護國定假日：日期、名稱、可選備註（500 字），依日期排序，新增／修改／刪除稽核 |
| GET | `/rosters/:storeId/:month` | 單月及前後補齊雙週（日期由門市起算週一），員工、格子、標籤、核准、國定假日、每日人力、備註 |
| PUT | `/rosters/:storeId/:month` | 只傳變動格及備註，`db.batch` + 一筆稽核。未確認的月份一律可存，要先處理的事項由 GET／PUT 回傳的 `open{violations[],approvals[]}` 列出，核准帶 `approve[]`（可不帶變動格）；已確認月份的異動若新增違規 409 `HR_ROSTER_VIOLATION`，新增連六或兼職超 8 小時 409 `HR_ROSTER_CONSECUTIVE`，附 `items[]` |
| POST | `/rosters/:storeId/:month/confirm` | 班表確認（V0.33.24）：寫入確認列（門市、月份、時間、確認人）與確認當下該月每一格的快照（同一個 `db.batch` 由 `hr_schedule_days` 複製），稽核 `hr_roster.confirmed`；沒有取消確認；已確認 409、已月結 409；未來日期還有違規或未核准事項 409（同上兩個代碼，附 `items[]`） |
| GET | `/leave-requests/:batchId/cancel-plan?dates=` | 銷假前預覽：每個整天假日期銷假後預設的內容（`restores`、`defaultLabel`）與可改選的班別 |
| PATCH | `/rosters/:storeId/:month/staff` | 本門市員工 `rosterSort` 與 `skipRosterChecks`，保留其他個資與子表 |
| GET／PUT | `/employees/:id/attendance?month=YYYY-MM` | 一次讀／寫整月打卡（上、下各兩組）、revision 樂觀鎖、不可刪除及稽核 |
| GET | `/attendance/anomalies?storeId=1&month=YYYY-MM` | 門市按月批次計算缺卡、遲到、早退、曠職及例休日打卡 |

### 班表確認與班表異動（V0.33.24）
- `GET /rosters/...` 多回 `confirmation{confirmed,confirmedAt,confirmedBy}` 與 `snapshot[]`（已確認才有；欄位同格子，不含備註與例／休標籤）。
- 已確認的月份，`PUT /rosters/:storeId/:month` 必須帶 `amend:{reason}`（異動原因，必填、500 字內），否則 409 且不寫入（含備註）；有原因時照一般規則檢查、核准，稽核動作為 `hr_roster.amended`（`before` 為異動格原值，`after` 含 `reason`）。未確認的月份維持自動儲存；V0.35.12 起不記異動，只有主管同意連續上班時記一筆 `hr_roster.updated`。寫入 batch 另帶「尚未確認」守門，避免與確認同時穿過。
- 比對與紅字：目前格子與快照逐格比較（類型、班別、假別、休假記號、時數／時段、居／擺攤註記、支援門市；格子備註、例／休標籤不算），不同、確認後新增或被刪除的格子一律紅字；共用函式為 `shared/hr-roster-confirm.ts`。未確認前沒有紅字。已刪除的格子顯示紅色「－」，格子視窗顯示「原排：X」。
- 前端：確認前標題列有「班表確認」；確認後格子鎖定（點擊、鍵盤都不作用，備註唯讀），按鈕變「班表異動」，進入編輯後不自動儲存，按「儲存異動」填異動原因，「取消異動」放棄全部。已有整天假單的格子（`HR_LEAVE_FORM_EXISTS`）在任何模式都不能改，格子視窗只顯示說明與「查看／補填假單」。
- 假單：不受確認限制，確認前後都能送。確認後請假，格子寫入假別並因與快照不同而紅字；確認後銷假，格子還原成快照內容（確認時是假或沒有格子則空白，同樣紅字）；確認前銷假照舊清成空白。
- 銷假可同時指定該日改成的班別或休息：`POST /leave-requests/:batchId/cancel` 接受 `replacements[{date,kind:"shift"|"off"|null,shiftTypeId?,offMark?}]` 與 `approve[]`，與銷假同一個 `db.batch`，用 `HrRosterService.planEdit` 做與排班相同的規則檢查（違規 409 `HR_ROSTER_VIOLATION`、連六／兼職超時 409 `HR_ROSTER_CONSECUTIVE`，不銷假），稽核 `hr_leave.cancelled.after.replacements`。
- 月結優先：已月結不能確認、異動、請假或銷假。
- 月結鎖定（原「月結」）：只有該月最後一天（臺灣時間）已過才能執行，伺服器拒絕 409「這個月還沒結束，不能月結鎖定」；按鈕在該月結束前整個隱藏，解除月結只要已月結就顯示。
- 我的資料：`GET /api/business/hr/me/roster?month=YYYY-MM`（本人所屬門市整張班表，只有該門市該月已確認才回 `confirmed:true` 與資料，否則 `confirmed:false`；只回顯示欄位、`changed[]` 紅字格，不含員工備註與時數明細）。

`month` 儲存 `YYYY-MM`，日期 `YYYY-MM-DD`，時間 `HH:mm`；顯示日 `YYYY/MM/DD`。備註與規則為純文字。只有排班格可刪除，打卡紀錄無 DELETE。國定假日只供顯示，不自動排假或產生換休；請假及扣抵屬 2b。

### 計算與交易
雙週以固定週一為起點，跨月補齊週次；對正職與半職，空白週不做例休或雙週檢查。完整週每週至少一例假、完整雙週至少四例休日；正常工時單日 10h、單週 48h、雙週 80h；連七禁止、連六須核准。兼職不檢查例休，但連續上班 7 日禁止及單日超 8h 需核准；不排班兼職只可註 X，實際工時由打卡唯讀顯示。公司標記在 `hr_roster_approvals`，同區段不重複核准。系統不自動調整排班內容。

居家工作依排定班別出勤、擺攤不算遲到早退、颱風假不算曠職。異常整月依門市、員工與日期範圍批次讀取，避免 N+1。備份還原只能接受符合 migration 預設資料的全新 D1 作為目標，且於單一 transaction 刪除預設資料後還原；任何非預設資料仍禁止覆蓋。

## WO-0.9.25 人事第二期 2b（請假、特休、加班、補休）
- 新表：hr_leave_records、hr_leave_attachments、hr_annual_leave_years、hr_overtime_days、hr_comp_time_grants、hr_comp_time_settlements；hr_leave_types 擴充額度期間、併入假別與附檔需求。
- Worker 路由經原 CYID SUPER_ADMIN gate；管理員可以新增／銷假、查員工請假總表與明細、確認出勤加班、給予補休換休、延長有效期限、到期轉加班費。有效假單不得 DELETE；取消記 cancelled_at/by/reason。
- POST /api/business/hr/leave-requests 建立 batch_id，一天一列，整天與對應排班格同一 db.batch；補休不足 409 HR_COMP_INSUFFICIENT；假額上限 409 HR_LEAVE_QUOTA。
- POST /api/business/hr/leave-requests/:batchId/cancel 取消所選日期，整天假清空格子並附稽核；GET /api/business/hr/rosters/:storeId/:month 返回 leaveForms。
- GET /api/business/hr/leave/summary?year=&storeId=／GET /api/business/hr/employees/:id/leave?year= 批次查詢。
- GET/PATCH/POST/PUT /api/business/hr/settings/leave-types 法定額度不可修改，公司假別可新增修改；PUT 只調整順序。
- R2 選擇性綁定 HR_FILES（環境變數 CF_HR_FILES_R2_BUCKET），JPEG 1.5MB、2000px、每單 3 張，上傳寫稽核，查看不寫。
- 特休依服務年度先扣上年度遞延，未休可遞延一年度；未休工資金額留待第三期。加班費與換休金額不計算。
- 審查修正（BD-060 第 26～29 點）：補休只有一種，「換」停用、既有排班格改為「補」；補休請假可帶 `advanceHolidayDate` 預支某個國定假日（存 `advance_holiday_date`／`advance_holiday_name`），預支不扣現有餘額，只有該國定假日的補休（`hr_comp_time_grants.kind='holiday'`、`holiday_date` 相同）給予時才抵銷。國定假日補休自該日起可用，於該月的次月底到期。
- 半職、兼職特休依基準期間打卡工時占全時每週 40 小時的比例計算（`entitled_minutes`、`basis`），特休年度開始後固定；`PATCH /api/business/hr/annual-leave-years/:id/entitlement`（`minutes` 或 `null`）由超管調整，稽核 `hr_annual_leave.adjusted`。


 
## WO-0.17.0 — 薪資總覽唯讀 API
- `GET /api/business/hr/salary-overview`：只讀；使用既有 CYID／SUPER_ADMIN 權限、同一成功 envelope，並不加入獨立授權。
- 一次批次查詢所有員工當前有效狀態、門市與職稱，及薪資／津貼／登記人；伺服器分組，不因人數產生每人多次 API 讀取。
- 每人回傳 `id, employeeNo, name, storeId, storeName, jobTitle, status, salaryRecords[]`。薪資紀錄各筆有 `id, effective_date, payment_type, base_amount, reason, created_by_name, allowances[]`（各津貼包含 `item_name, amount, is_regular`）。紀錄依生效日與 ID 由新到舊。
- 前端以台北當日生效記錄顯示月薪／時薪、津貼、月合計與在職月薪摘要；不回傳身分證字號、不改薪資異動 POST 或最低工資檢查，不產生任何薪資計算結果。

## V0.20.2 第一批假勤正確性與操作保護（已併入主線並部署）

出勤明細及門市異常清單各增加一次有界有效假單讀取，只取未銷假紀錄，使用同一`evaluateAttendance`。正式起訖假單與休息時間取聯集後，自應出勤區間排除，防止重複扣除；剩餘未覆蓋時間才計遲到／早退。有效整天假或完整覆蓋排班工作區間的時段假不列曠職；部分假未覆蓋的應出勤仍判斷。缺卡保留、已銷假不排除；實際打卡工時不因請假而增加。居家無打卡的既有自動工時，在有時段假時排除覆蓋區間；沒有可定位班別的純分鐘假不猜應出勤起訖。沒有新增薪資或請假扣薪計算。

打卡工時畫面改精確「N小時M分鐘」；加班及請假仍沿用半小時單位。出勤員工選單支援既有cursor載入更多，不再僅讀前100人。出勤PUT直接採用同次回應的attendance並清除草稿，不額外GET或因重讀失敗重送已成功寫入。

人事、排班、出勤及請假主要查詢使用共用請求序號／查詢身分防護，舊成功／錯誤／finally及卸載回應不能覆寫新畫面。人事本地頁籤使用同一NavigationGuard，桌機／手機一致，未儲存確認、處理中禁止切換；保留原模組導航預設文案。補休與特休調整失敗保持視窗與輸入、錯誤在視窗內顯示，送出鎖防重複。假單寫入及附件期間不可關閉／改正式內容；假單已成立後只重試附件，不重新建立假單。

權限仍僅SUPER_ADMIN；Schema、Audit／版本規則、費率及毛利功能不變。本批從PR #515最新毛利／品類分支另開子分支，不合併或部署。詳見[交接](../handoff/CYWEB-HR-FIRST-BATCH-20261114.md)。

## V0.20.3 第二批共用表格式介面（已併入主線並部署）

維持人員、排班、出勤、請假、薪資五頁籤及既有單一資料owner。主檔沿用RecordSheet／RecordRows；排班、出勤、請假與薪資統一DataViewToolbar。出勤、假單、特休、補休、預支、異常及歷史改共用cy-op-table／cy-rt，手機只沿共用820px改排，不另設讀寫或計算流程。排班月矩陣維持同格編輯、鍵盤與列印，使用共用矩陣捲動樣式；員工搜尋只改顯示列，每日人力仍全門市，列印按目前顯示。

視窗使用EntryFields columns（EntryTable表頭在上／格內輸入），舊呼叫不傳columns仍相容。門市、職稱、班別、假別設定在原表格同一列切換檢視／編輯，新增空白列；津貼、國定假日及最低工資新增亦在表內。法定假別原不可改欄位不開放，公司假別新增能實際展開空白列；失敗保留輸入。設定仍由既有API及SUPER_ADMIN權限驗證。

調薪視窗顯示目標員工，以已生效薪資帶入計薪方式、本薪及津貼id／金額／經常性，不把未來調薪當目前設定；快照讀取失敗時禁止提交並提供重讀。薪資總覽分開經常性／非經常性津貼，標示月薪設定合計及非當月實發；現有合計口徑不改。歷次使用共用ExpandToggle，歷史異動與請假銷假仍走原API。

本批無新Schema、權限、Worker薪資公式或每月薪資計算。保留V0.20.2有效假單整合、精確分鐘、請求序號、頁籤guard、防重複寫入與儲存失敗保護。[交接](../handoff/CYWEB-HR-TABLE-UI-20261115.md)。

## V0.21.0 第三批每月薪資（已審查並部署；流程於 V0.28.0 重整）

新增每月薪資清冊、計算及版本快照、官方級距匯入（現行排程為每年 6/20、12/20 04:00 與手動「立即更新」，見 V0.30.7；一般健保見 V0.33.20）、單次5／6分鐘及全勤規則、結清防重與具名管理員更正能力。Schema0073新增七表及假單法定保護欄；Build2的0074～0076另增法定案件、補充保費版本及差額／唯一套用四表，補月中投保分段、連續產假／公傷與給付日獎金／兼職稅務、公司補充保費及前期差額，沿用主檔與Audit，詳見[正式分支契約](HR_PAYROLL_CONTRACT.md)及[交接](../handoff/CYWEB-HR-PAYROLL-20261115.md)。特殊案例及1440／390目視仍列待補，不能當作全情境薪資驗收或部署授權。

### V0.30.6 設定排序與國定假日備註
門市、職稱、班別 PUT `{ids:number[]}` 接收全清單唯一 ID 排列（含停用），依序寫入 sort_order 1..N，整批與稽核同一 D1 batch；不改其他設定欄位。假別（V0.34.14）：PUT `/settings/leave-types` `{ids}` 同樣接收全清單（含停用與法定），寫入 sort_order 10、20、30…，清單不符回 409，稽核鍵 `leave-types:order`；POST／PATCH 省略 `sortOrder` 時新增排最後、修改保留原順序，畫面不再有數字排序欄。國定假日新增 note（0086，既有資料預設空字串）。班表設定捷徑直接開該年國定假日頁；設定事件刷新假日，不清空排班草稿。

### 排班預設文字與月表文字（0087）
`GET/POST/PATCH/DELETE /settings/roster-text`：kind note/rule、text、storeIds（非空且唯一）；每門市最多六項 note。月表 GET 提供 noteItems（prefix 固定或 null、text 可填）、rules 唯讀、employeeNotes、legacyNotes；PUT noteItems 驗證固定前綴與六項上限，employeeNotes 僅接受本門市成員的變更，禁止直接修改 rules 或舊 notes。第一次月表儲存建立範本快照；既有月表歷史內容保留。原門市 rules_template 遷移為 rule，舊備份同步升級。

### V0.30.7 官方人事資料更新
SUPER_ADMIN：GET/POST `/settings/holiday-updates`、`/settings/legal-updates`；既有 `/settings/payroll-rules` 不變。GET 為唯讀狀態（每筆多 `waiting`，1 表示公司電腦下載尚未回傳）；POST 立即更新。V0.33.33：法規首次修正日期為基準、不待核對，之後變動才「待核對」；`laws.mol.gov.tw` 兩項因拒絕雲端 IP，由公司電腦 ERP Agent 以 `OFFICIAL_DOWNLOAD`（`HR_LAW_REVISION`）代下載後解析修正日期（使用者 2026-12-14 同意此主機），網站不直連；人事鈴鐺「人事法規有修正 N 項」。共用 cron 每年 6/20、12/20 04:00 Asia/Taipei，三類獨立，年度/來源有持久排程 claim 與短 lease。國定假日政府 CSV 本年及次年完整驗證，16 日現行通用假日，週末補假不直接匯入，人工項目及刪除排除優先；歷史官方項目不自動刪除或改名。人事法規僅官方修正日期監測，不能取代人工審查與程式修改。勞動部行政規則（僱用部分時間工作勞工應行注意事項、天然災害發生事業單位勞工出勤管理及工資給付要點）只在 laws.mol.gov.tw，該站拒絕雲端連線、全國法規資料庫未收錄，V0.33.32 起標為 `manual`（V0.33.33 改由公司電腦代下載，manual 移除），不自動下載，畫面顯示「需手動檢查」。官方來源連線錯誤以中文記錄（逾時、無法連線）。

## 薪資匯款帳戶（V0.33.31）

- 我的資料與人事共用可搜尋的銀行、分行選單。更換銀行即清空分行，同代碼機構依名稱區分。有清單時儲存須符合官方四欄組合，舊資料不批次修改。僅清單為空才手填。
- 每位員工一組：銀行代碼（3 碼數字）、銀行名稱、分行代碼（4 碼數字）、分行名稱、帳號（1–16 位數字，輸入可含連字號或空白，儲存時去除）、戶名；全部必填，伺服器驗證，資料表也有 CHECK。
- 可見度同身分證字號：只有人事（超級管理員）能看他人的帳戶；本人在「我的資料」只看／改自己綁定的那一列。帳號平常一律遮罩（`****1234`，四碼以內全遮），完整帳號只經 reveal 呼叫並寫稽核；稽核的前後值只存遮罩帳號。
- 本人修改立即生效、不需人事核准。每次變更寫一列 `hr_bank_account_changes`（誰、何時、經本人或人事），人事修改不響鈴。本人變更後，超級管理員的鈴鐺多一行「薪資帳戶已變更 N 人」（列姓名），人事在員工資料按「已確認本人變更」（`acknowledged_at`）後消失。
- 修改時帳號須重新輸入完整號碼（畫面不回填完整帳號）。刪除員工時一併刪除帳戶與變更紀錄。
- **銀行清單來源**：財金公司「總分支機構位置」開放資料（<https://data.gov.tw/dataset/24323>），下載網址只定義在 `shared/hr-bank.ts` 的 `BANK_DIRECTORY_URL`（現為 `https://www.fisc.com.tw/TC/OPENDATA/R2_Location.csv`，單一主機 `www.fisc.com.tw`）。**不內建任何清單**：由既有人事官方資料排程（`hrOfficialUpdates`，每年 6／12 月 20 日）與設定「銀行清單」的「立即更新」下載，嚴格驗證欄位與筆數後以單一 batch 整份取代 `hr_bank_directory`；失敗時保留原清單並記錄錯誤。清單為空時名稱手動輸入。

## 法規修改提案（V0.33.34）

- 資料表 `hr_legal_change_proposals`（migration 0106，進可攜備份）；AI 直接 INSERT（範本見 `HR_LEGAL_WATCH.md`），CY Web 只確認或退回。
- API（不屬於「HR 全是 SUPER_ADMIN」那道閘門，在它之前判斷）：SUPER_ADMIN 或 `HR_LEGAL_CONFIRM` 持有人（ADMIN／USER 皆可）：`GET /api/business/hr/settings/legal-proposals`、`POST …/{id}/confirm`、`POST …/{id}/reject`（body `{note}` 必填）；以及唯讀 `GET /settings/legal-updates`。持有人沒有任何其他人事權限（`POST/PATCH legal-updates`、假別、員工等仍 403）。
- 白名單、值驗證、樂觀檢查（`from` 須等於目前值，否則 409「目前設定已變更，請重新提案」）、一批次套用、逐項稽核（`hr_setting`／`leave-types`，含法源與提案編號）、確認後把 `law_key` 標為已核對；退回寫 `hr_legal_proposal.rejected`。已處理的提案再按回 409「此提案已處理」。`decided_by` 為 `app_members.id`。
- 假別（法定）額度在畫面仍唯讀；假別表新增「法定依據」欄顯示 `legal_basis`。

## V0.33.44 補充：官方資料「立即更新」背景執行

- 四個 POST（`/settings/payroll-rules`、`/settings/holiday-updates`、`/settings/legal-updates`、`/settings/bank-directory`）不再等更新做完：以 `ctx.waitUntil`（`handleHrRoute(request, env, requestId, ctx)` 逐層帶入 `ExecutionContext`）在背景執行並立即回 `{started,running:true,message,startedAt}`（「已開始更新」；已有更新進行中則 `started:false`、「更新進行中，請稍候」，不另開第二個背景工作）。沒有 `ExecutionContext` 時（測試、非 Worker 呼叫）退回等待完成。
- 沿用既有租約：每個來源的 `claim()`（`hr_official_update_state.lease_until`，15 分鐘）與薪資級距的 `hr_payroll_sync_state.lease_until`（5 分鐘）。結果、稽核與錯誤文字不變。
- GET 狀態：`holiday-updates`／`legal-updates` 每列多 `running`（租約有效 = 1）；`payroll-rules` 的 `states[]` 每列多 `running`；`bank-directory` 多頂層 `running` 與 `state.running`。最近成功時間仍是各列 `success_at`。
- 前端（`useOfficialUpdateRun`）：執行中按鈕顯示轉圈與「更新中…」（`SettingsPane` 的 `running`／`busyLabel`），每 4 秒（`OFFICIAL_UPDATE_POLL_MS`）重讀狀態，結束後重新整理並顯示結果；離開再回到該頁，只要租約還在就再顯示「更新中…」。離開頁面只停止輪詢，不會取消更新。
- 標頭（V0.33.45 起兩行）：標題下第一行「每年 6 月 20 日、12 月 20 日 04:00（臺灣時間）自動更新」、第二行「最後更新：YYYY/MM/DD HH:mm」，一般文字色。
- 中斷偵測（V0.33.45）：開始更新不寫入任何狀態；所有成功／失敗路徑都清 `lease_until`。讀取狀態時租約已設定但過期 = 被中斷，`error` 回報「更新未完成（可能逾時中斷），請按立即更新重試」（讀取時計算；四種更新與排程共用）。窗格結束後有任一列錯誤顯示「更新失敗，請重試」。
- 公司電腦下載進度（V0.33.45）：`legal-updates` 每列與 `payroll-rules` 的 health 列多 `download:{status,createdAt,startedAt,completedAt}|null`（最新一筆 OFFICIAL_DOWNLOAD，單一查詢）；`waiting` = QUEUED／RUNNING。排隊或執行中前端每 4 秒輪詢，最長 5 分鐘。
- Cloudflare 限制：`waitUntil` 在回應送出後約有 30 秒。每個官方來源最長 20 秒逾時（銀行清單 25 秒）；正常情況數秒內完成，勞動部來源只排入公司電腦佇列。最壞情況（多個來源同時逾時）可能超過 30 秒而被中止，租約過期（15／5 分鐘）後可重按或等排程重跑。

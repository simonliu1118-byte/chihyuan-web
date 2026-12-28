# CYWEB 工作中心首頁、公告與通知、個人待辦（V0.13.0）

2026-11-08 使用者確認。單一 React/CYWEB Worker/D1，依既有 CYID Session 與 CYWEB Module Access 授權，不創立第二套帳號或通知實作。

## 首頁與路由

- 登入後沒有指定 Hash 時導向 #home；點左上 CY 回首頁：桌機在側邊欄，手機在 ☰ 選單最上方（手機頁首不放 CY 圖示，V0.17.3）。
- 既有深層連結可以直達原模組，切換走原有 guarded hash navigation；ERP 與 Ordering kept-mounted 查詢不能被首頁卸載。
- 首頁包含歡迎與日期、逾期及今日待辦數、未讀個人通知與公司公告數、個人待辦預覽、授權模組捷徑、兩張**分開**的公司公告與個人通知卡片。
- 點首頁「新增待辦」導向 #my-todos?new=1；查看全部到 #my-todos；點項目到 #my-todos?id=N。首頁不出現新增或編輯快速視窗。
- 待審跨模組 KPI 尚無共同摘要契約，先不讀取 ERP/BOT 大量歷史以拼湊數字，留待後續各模組自有輕量統計契約。

## 公告與通知

- 左側選單不放「首頁」（按最上方 CY 那列回首頁，V0.15.5）；只有一個「公告與通知」入口，與 ERP 查詢、BOT 管理中心同一區。前台是「公司公告」與「個人通知」兩個獨立頁籤；編輯表單固定類型，沒有同頁切換通知發送範圍的控制。
- 後端共用 hub_notices、hub_notice_recipients、hub_notice_reads：公司公告對所有 CYWEB 有效登入者可見，不須逐人寫入收件匣；個人通知僅指定收件人能閱讀；發送者可以從自己的發送紀錄查看與撤回。
- 兩項獨立授權 ANNOUNCEMENT_PUBLISH（公司公告發布）及 PERSONAL_NOTICE_SEND（個人通知發送）；透過既有員工／群組 Module Access 勾選。SUPER_ADMIN 隱含全部權限；其他角色沒有授權只能閱讀，Worker 每次重驗，不能只靠按鈕隱藏。
- 個人通知最多指定 50 位有效收件人，發送 D1.batch 同時寫入通知、收件者與審計事件；已發送內容不可修改，可撤回後重發。個人通知沒有回覆／聊天室功能。
- 目前可選收件人限有效 CYWEB app_members projection。尚未登入或未建立本地 projection 的 CYID 員工不一定在清單中；未來若需涵蓋全部員工，必須有獨立最小權限的 CYID 名錄契約，不能把 CYID 管理員 API 提供給一般發送者。
- 點開通知才寫 hub_notice_reads，鈴鐺打開不會標記已讀；撤回後收件人看不到原通知。個人發送紀錄及收件已讀資訊只向原發送者或 SUPER_ADMIN（且具有相應授權）開放；SUPER_ADMIN 也可查看別人發送的已讀名單並撤回（2026-11-09 修正）。
- **新進員工只算到職日之後的公告**（使用者 2026-11-09）：到職日取人事資料 `hr_employees.hire_date`（以台灣時間 00:00 計），未綁定人事資料時取加入 CYWEB 的時間。到職日之前的公司公告視為已讀，不計入鈴鐺與首頁未讀數，清單仍可查閱。

## 個人待辦

- 所有登入 CYWEB 的使用者都可用，無需額外模組權限；帳號選單內有「我的待辦事項」，左側不另新增目錄。
- 在正式待辦頁進行新增、編輯、完成、復原、刪除與歷史查詢；可記錄標題、選填詳情、日期、時間及優先程度。編輯用表格式 `EntryTable`；時間用共用 `TimeInput`（24 小時 HH:MM）。公告／通知的撰寫同樣用 `EntryTable`。
- Worker 中每一個 Todo CRUD 均依目前 principal 對應的 member_id 查詢／更新；即使知道其他人的數字 ID 也不得讀取。其他人（包括一般管理員）不能管理他人的私人待辦。
- 無期限待辦只在首頁／正式頁預覽，不列入鈴鐺；只有今日到期或逾期且未完成的事項才計入提醒數。

## 鈴鐺

- 站內浮動提醒清單預設讀五筆，還有更多則每次讀十筆；有最大高度與垂直捲動。未處理總數直接依 DB 取得，與目前載入幾筆無關，圖示數字超過九筆顯示 9+。
- 排序依序：逾期未完成待辦、未讀個人通知、未讀公司公告、今日到期待辦。同類別再依時間倒序與唯一 ID 游標，讀取採有限量 UNION SQL 而非把所有歷史下載至前端。
- 點擊提醒只到所屬正式頁，不能在鈴鐺裡完成／編輯／發送／回覆／整批設已讀。
- 前景每 60 秒更新，取得焦點或站內相關操作成功時也更新；不要求手機通知權限、不使用背景 Web Push。

## 資料、備份與限制

- D1 0059_home_hub.sql 擴充 app_member_module_access 的 CHECK 清單，保留原有 grants，新增 personal_todos、hub_notices、hub_notice_recipients、hub_notice_reads 四表及索引。
- 這四表屬持久正式業務資料，納入 CYWEB 可攜備份 schema-columns；最新 migration marker 同步。備份中含私人內容，沿用既有備份保密與還原保護，不能將真實資料放入公開 Git 或測試附件。
- 所有 API 位於 /api/hub/，先通過 CYID Identity 與 active app member，限制 JSON 大小、本文長度、收件人上限及列表頁數；不改既有 BOT、ERP、Identity、Webhook secret、Worker 與 D1 名稱。
- 2026-11-09：Claude 依審查紀錄修正後，以最新 main 重整為 V0.13.0，經使用者授權合併部署並套用 0059。

## V0.33.22 品名標籤待確認（鈴鐺的即時提醒行）

商品 ERP 同步發現新的品名標籤後不發推播通知（不寫 `hub_notices`）。`/api/hub/reminders` 與 `/api/hub/summary` 對 `checkModuleAccess(ITEMS_NAME_TAG_NOTICE)` 通過的人（SUPER_ADMIN 隱含、需先有 ITEMS）查 `item_name_tags` 的 `pending` 列：`counts.nameTags` 為待確認個數並計入 `counts.total`；第一頁最前面多一個 `kind:"nameTag"` 項目「品名標籤待確認 N 個」，副標題為前 3 個標籤（`<缺書特價>、<新品>`，超過 3 個加「等」）。確認後該行自己消失；點一下切到商品頁並直接打開「商品設定」的「品名標籤」頁籤（V0.33.28；前端以 `requestModuleSettings("items","item_name_tag")` 通知商品頁的設定齒輪，15 秒內未被商品頁取用即作廢）。與 BOT 待審稿件同為即時計算的提醒行。

## V0.33.29 價格觀測室要看的商品（鈴鐺的即時提醒行）

- 價格觀測室每 10 分鐘（排程查價後）經 Service Binding 呼叫具名 entrypoint `PriceDeskNotifier.replaceAlerts([{itemNo,signature}])`（`worker/index.ts`，實作 `worker/item/item-price-desk-alerts.ts`），整份取代 `price_desk_alerts`：雜湊沒變的保留原本 `flagged_at`；新的或雜湊變了的更新 `flagged_at`；不在清單的刪除（連同看過紀錄）。任一筆格式不對整批拒絕。不寫 `hub_notices`、不推播。
- `signature` 是價格觀測室算的雜湊（紅色平台＋市場中位數，價格觀測室 V1.11.0 起），CY Web 只比對「變了沒」，看不出價格。CY Web 不存、不顯示任何市場價格。
- `/api/hub/reminders` 與 `/api/hub/summary` 對 Workspace 角色 ADMIN／SUPER_ADMIN 且 `checkModuleAccess(ITEMS)` 通過的人，查 `price_desk_alerts` join `items`（依品號），排除自己 `price_desk_alert_reads` 裡同一雜湊的：`counts.priceDesk` 計入 `counts.total`；第一頁最前面每件一行 `kind:"priceDesk"`（標題＝CY Web 品名，副標題「售價高於市場中位數（品號）」，鈴鐺畫面前面再加分類「價格觀測室 ·」，`itemNos:[品號]`），最多 5 行，其餘合成一行「價格觀測室還有 N 個商品要看」（`itemNos` 為其餘品號）。
- 點一行：新分頁開價格觀測室 `/?cyweb=<品號>`（合成行開列表），並 `POST /api/hub/price-desk/seen {itemNos}` 記錄看過（最多 100 個；資格不符 403；品號格式不對 400 `HUB_INVALID`）。前端沒有價格觀測室 App 權限（`/api/sso/applications`）時不顯示、不計數；沒有程式目錄網址時改開商品頁。
- 兩張表每 10 分鐘重送、看過紀錄只是方便，列在 `portable-backup.ts` 的 `EPHEMERAL_TABLES`，不進可攜備份。

## 人事法規有修正提醒（V0.33.33）

- V0.34.2 起：`counts.legalWatch`（SUPER_ADMIN）改為 `LEGAL_SCHEDULES` 中尚未生效的項數（`hr_legal_schedules.effective_date` 為空，或只提醒的 `waiting` 項如就業保險法；已填施行日期不算）；第一頁一行「法規修正待施行 N 項」，副標列前 3 個項目標題、超過加「等」。不再依 `hr_official_update_state.review_required`。點了開人事設定的「人事法規」頁。（V0.33.33 原為「人事法規有更新，待核對 N 項」，人事法規頁已拿掉「已核對」按鈕。）

## 薪資帳戶變更提醒（V0.33.31）

- `/api/hub/reminders` 與 `/api/hub/summary` 對 SUPER_ADMIN（人事權限）：查 `hr_bank_account_changes` 中 `via='self' AND acknowledged_at IS NULL` 的員工，`counts.bankAccounts` 為人數（一人多次只算一人），並加入 `total`；第一頁最前面多一行 `kind:"bankAccount"`「薪資帳戶已變更 N 人」，副標題列前 3 位姓名。
- 人事修改不響鈴。點一行前往人事；在員工資料按「已確認本人變更」（`POST /employees/:id/bank-account/acknowledge`）後消失，本人再次變更會再提醒。拉取式，不新增推播或排程。

## 人事法規更新提案提醒（V0.33.34）

- 先前 V0.33.33 的 `legalWatch` 那一行（超級管理員）標題曾改為「人事法規有更新，待核對 N 項」，V0.34.2 再改為「法規修正待施行 N 項」（見上）。
- 新增 `counts.legalProposals`（加入 `total`）：`hr_legal_change_proposals.status='pending'` 的筆數；對 `checkModuleAccess(HR_LEGAL_CONFIRM)` 通過的人（含 SUPER_ADMIN，可為 ADMIN／USER）；第一頁一行 `kind:"legalProposal"`「人事法規更新提案，待確認 N 項」，副標列前 3 筆提案標題、超過加「等」。拉取式，不寫 `hub_notices`。
- 點擊：超級管理員開人事設定「人事法規」頁（同 legalWatch）；其他持有人沒有人事頁，改開獨立的「人事法規更新確認」視窗（同一個「修改提案」元件）。

## V0.35.0 財務提醒

- `counts.finance`（加入 `total`）：有對帳權限的人看待對帳、業務已回覆、到期票據（明天以前）、跳票；有收款通知權限的人看會計的提醒與跳票，點開該筆後消失。一種狀況一行（`kind:"finance"`），點了開財務的收款通知。

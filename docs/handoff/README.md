# 新工作交接入口

本目錄只放**仍在進行或等待 Claude 審查**的交接（`PROJECT_RULES.md` §9.1）。審查通過、正式規格與 TODO／CHANGELOG 都同步後，交接就在文件整理 PR 移出主線；原文由 Git 固定快照保留，不改寫歷史。

現行規格與狀態請看：

- 當前狀態與未完成事項：[根 TODO](../../TODO.md)
- 已完成版本與驗證：[根 CHANGELOG](../../CHANGELOG.md)
- 架構與各模組契約：[architecture README](../architecture/README.md)
- 工作單流程與模板：[工作單 README](../development/work-orders/README.md)

## 目前仍開放

- [V0.33.36 出貨方式毛利區間](CYWEB-ITEM-MARGIN-DELIVERY-RANGE-20261214.md)：平台規則新增選填「出貨方式」（momo 店+ 超取／宅配免運），毛利顯示最差～最好、可展開；無 migration；待審查、未合併部署。
- [V0.33.35 品類活動時費率](CYWEB-ITEM-MARGIN-CATEGORY-ACTIVITY-FEE-20261214.md)：品類費率新增選填「活動時費率」（momo 檔期）；無 migration；待審查、未合併部署。

> 2026-12-12 整理：下列「索引補列」是目錄內已存在、先前未列入本索引的交接，審查狀態以各檔「Claude 審查」欄為準，此處不代填。V0.33.11–V0.33.21 沒有另建 handoff（完成內容見 CHANGELOG）。

- [V0.33.10 健保更新拆分](CYWEB-HR-HEALTH-SYNC-20261211.md)（索引補列）：一般健保與補充保費分開保存狀態（migration 0094）；檔內寫「等待 Claude 審查」。
- [V0.33.8 人事主檔與掃描留檔](CYWEB-HR-EMPLOYEE-PROFILE-20261210.md)：「Claude 審查」欄尚無內容。
- [V0.33.0 商品 ERP 同步](CYWEB-ITEM-ERP-SYNC-20261209.md)（索引補列）：Claude 2026-12-09 審查通過（附一項小修），可於下次文件整理移出主線。
- 排班／官方人事資料（索引補列，檔內「Claude 審查」均待填）：[V0.30.1](CYWEB-ROSTER-DIALOGS-0301-20261127.md)、[V0.30.2](CYWEB-ROSTER-QUICK-PICKER-0302-20261127.md)、[V0.30.3](CYWEB-ROSTER-STAFF-ORDER-0303-20261127.md)、[V0.30.4](CYWEB-ROSTER-QUICK-ENTRY-0304-20261127.md)、[V0.30.6](CYWEB-HR-SETTINGS-ROSTER-0306-20261128.md)、[V0.30.7 官方人事資料半年更新](CYWEB-HR-OFFICIAL-UPDATES-0307-20261128.md)（使用者授權先合併部署，補審待補）、[V0.30.8 班表列印與備註版面](CYWEB-HR-ROSTER-PRINT-0308-20261129.md)。

- [V0.31.0 全系統介面盤點](CYWEB-UI-AUDIT-0310-20261130.md)：首批完成指定寬版視窗與結構設定表，附雙尺寸截圖與待複核清單。

- [V0.30.0 BOT 巡視場次狀態與補送](CYWEB-BOT-PATROL-STATUS-20261125.md)：場次狀態改由則數驅動、補送較早場次、90 天保存、送出內容原文並排（migration 0085）。**狀態更新：檔內 Claude 審查結論為通過（2026-11-25）。**
- [V0.29.4 薪資月份任用值](CYWEB-PAYROLL-MONTH-ASSIGNMENTS-20261125.md)：薪資讀月底任用值、月中異動出待補、薪資到出勤定位日期。
- [V0.29.3 視窗寬度全面盤點](CYWEB-DIALOG-WIDTH-AUDIT-20261125.md)：93 個視窗依 400／560／860 規則盤點，移除 8 個專屬寬度、改 6 個尺寸，保留 5 個寬表並寫明理由。
- [V0.29.2 身分證就地顯示與我的資料重排](CYWEB-PROFILE-ID-REVEAL-20261125.md)：共用身分證就地顯示、本人取號端點（無稽核）、我的資料重排、獎金單人視窗、關閉確認文案修正；基於 V0.29.1，未合併、未部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**
- [V0.29.1 人事介面修正與全面巡檢](CYWEB-HR-UI-FIXES-20261124.md)：資料單備註、學歷／經歷對齊與學歷備註（migration 0084）、狀態異動欄位拆分不列建檔、排班表與聚焦外框、年份選擇共用、全模組介面巡檢；未合併、未部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**
- [V0.29.0 人事目前值](CYWEB-HR-CURRENT-VALUES-20261124.md)：主檔五欄永遠存今日值、建檔值改為紀錄、每日 `hrCurrentValues` 推進、migration 0083；未合併、未部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**
- [V0.28.0 薪資流程重整](CYWEB-PAYROLL-FLOW-20261124.md)：薪資四個子頁、薪資設定一覽、每月薪資工作清單（計算全部、確認全部、詳情待補動作）、原因規則調整；新增唯讀月份清單 API，無 migration；待 Claude 審查，未合併、未部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**

- [V0.27.0 殼層與介面整理](CYWEB-UI-SHELL-20261124.md)：設定齒輪、手機頂端列與模組面板、共用月份選擇、彈窗寬度規則、人事設定重做、人員清單單行與篩選；依賴 PR546／547，無 migration，待 Claude 審查，未開 PR。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**

- [V0.26.0 獨立獎金與每月薪資重複區塊修正](CYWEB-HR-BONUS-20261124.md)：依賴 PR546；獎金拆出月薪、共用整批／單人發放、卡片調整及重複 key 修正，含 0082，待 Claude 審查，未合併部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**

- [V0.25.1 人事主檔鎖定與任用異動](CYWEB-HR-PERSONNEL-20261124.md)：保留狀態異動卡片、任用欄位一欄一筆改走歷程、視窗標題一致、Build 3 勾選才異動與冗餘紀錄處理；含 0081，待 Claude 審查，未合併部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**

- [V0.22.2 叫貨明細部分到貨結案](CYWEB-ORDERING-PARTIAL-CLOSURE-20261123.md)：已到量綠字、原數量刪線、零到貨保留整列刪線，備註分行；待 Claude 審查，未合併／部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**

- [V0.21.0 Build2 人事第三批每月薪資](CYWEB-HR-PAYROLL-20261115.md)：PR #518；續補月中投保、產假／公傷法定事實、補充保費及已發薪後月差額，901項Node及本地D1真流程通過；1440／390待目視、Claude待審，不合併／部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**

- [人事第三批薪資規則確認](CYWEB-HR-PAYROLL-REQUIREMENTS-20261115.md)：從第二批另開；保存發薪、30天、津貼／全勤、遲到／早退及人工更正規則與法源，規劃當時未實作；已由上方工程交接接續，待Claude審查，不合併／部署。

- [V0.20.3 人事第二批共用表格式介面](CYWEB-HR-TABLE-UI-20261115.md)：從第一批分支另開；表頭／格內輸入、結果／歷史表、設定原位修改，待Claude與目視，不合併／部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**

- [V0.20.2 人事第一批正確性／操作保護](CYWEB-HR-FIRST-BATCH-20261114.md)：從毛利／品類分支另開；請假與出勤、過期回應／頁籤／表單保護、工時及員工分頁。待Claude審查，未合併／部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**

- [V0.20.1 蝦皮／Mo+獨立品類費率](CYWEB-ITEM-MARGIN-CATEGORIES-20261114.md)：商品選填下拉、先設定才可選、所選品類加入基本費率；未選只隱藏對應平台毛利，待Claude審查，未合併／部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**

- [V0.20.0 商品網路毛利](CYWEB-ITEM-MARGIN-ONLINE-20261114.md)：兩費率並排、滿件×全券區間、簡化平台設定與商品詳情同頁；不做AI接口。自動驗證通過，待Claude審查及目視，未合併／部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**

- [V0.19.0 商品毛利第一階段](CYWEB-ITEM-MARGIN-PHASE1-20261114.md)：工程完成、自動驗證通過，待 Claude 審查；目視驗收尚待完成，未合併／未部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**

- [商品毛利分析兩階段規劃](CYWEB-ITEM-MARGIN-PLAN-20261114.md)：僅規劃文件，待 Claude 審查；第一階段非網路、第二階段全部網路範圍，階段實作狀態以各階段handoff為準；不得自行合併／部署。

- [V0.18.13 BOT 巡視摘要／發布點閱](CYWEB-BOT-PATROL-01813-20261113.md)：已發布並補齊證據，待Claude事後審查。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**

- [V0.18.12 BOT 改稿與工作卡片](CYWEB-BOT-REVISIONS-01812-20261112.md)：待 Claude 審查，未合併／未部署。 **狀態更新 2026-11-25：已審查並合併部署（見 CHANGELOG）。**

- [Claude 審查紀錄 2026-11-09](CYWEB-CLAUDE-REVIEW-20261109.md)：V0.9.87–V0.12.9 事後複審全部通過；#457 已依 §2 修正為 V0.13.0 合併部署，#458 已關閉，推播 outbox 已核對。下次文件整理移出主線。
- [V0.13.0 首頁、公告與通知、個人待辦](CYWEB-HOME-HUB-0127-20261108.md)：原 #457 交接，已結案，下次整理移出主線。
- [V0.12.4 Build 1 BOT 審核推播](CYWEB-BOT-REVIEW-PUSH-0124-20261108.md)：已結案（程式審查通過、Grok 兩路驗收、正式 outbox 核對 2026-11-09 完成），下次整理移出主線。

- WO-0.14.1 六批交接（CYWEB-WO-0141-*.md）：Claude 2026-11-09 審查通過並合併部署（V0.14.7），結論見工單 §9；下次整理移出主線。

## 已結案交接的原文

| 整理日期 | 範圍 | 固定快照 |
| --- | --- | --- |
| 2026-11-09 | V0.9.87–V0.12.9 的交接（BOT 管理中心／推播／Grok 工具、出機與定期維護、盤點紀錄、ERP 未收款與 Session、手機版、進貨輔助、售後維修清單、WO-0.10.24、文件同步、發布分支恢復），均經 Claude 2026-11-09 事後複審通過；結論見 [審查紀錄](CYWEB-CLAUDE-REVIEW-20261109.md) | [固定快照 ff3562c](https://github.com/simonliu1118-byte/chihyuan-web/tree/ff3562c6bfcddb67ff19ded15fa485fd527c7c4a/docs/handoff) |
| 2026-11-07 | WO-0.9.94 兩段均已由 Claude 審查通過並完成合併；第二段正式版本 V0.10.12。當前結論見 [工單 §9](https://github.com/simonliu1118-byte/chihyuan-web/blob/ff3562c6bfcddb67ff19ded15fa485fd527c7c4a/docs/development/work-orders/WO-0.9.94.md#9-審查紀錄審查者填)；[第一段原交接](https://github.com/simonliu1118-byte/chihyuan-web/blob/c870278f36ad847a44c3d839bf822e47fbe30dd1/docs/handoff/CYWEB-WO-0.9.94-GPT-20261103.md)、[第二段原交接](https://github.com/simonliu1118-byte/chihyuan-web/blob/c870278f36ad847a44c3d839bf822e47fbe30dd1/docs/handoff/CYWEB-WO-0.9.94-PHASE2-01011-20261104.md) | [固定快照 c870278](https://github.com/simonliu1118-byte/chihyuan-web/tree/c870278f36ad847a44c3d839bf822e47fbe30dd1/docs/handoff) |
| 2026-11-03 | V0.9.48–V0.9.85 的交接（盤點、門市訂購／黑名單／月度待辦、備份、ERP 清理、治理 1.1.24、WO-0.9.68～0.9.76 執行交接） | [handoff @ 4cbc554](https://github.com/simonliu1118-byte/chihyuan-web/tree/4cbc554a08c7fdf47a4140c7b9d912f61ce42c10/docs/handoff) |
| 2026-10-28 | 更早的 GPT／Claude／ERP 交接與舊版截圖 | [handoff @ b2d53cd](https://github.com/simonliu1118-byte/chihyuan-web/tree/b2d53cdd71c5bf9126f2976607257e892b911df5/docs/handoff) |

這些原文只作追溯，不作現行規格依據。V0.9.56 Build 1～V0.9.64 的 Claude 事後審查結論在 2026-11-03 快照的 `CYWEB-CLAUDE-REVIEW-0956-0964-20261102.md`。

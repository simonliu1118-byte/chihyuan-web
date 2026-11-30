# WO-0.31.0｜CY Web 全系統視窗寬度、操作欄與表格格線

- 狀態：執行中。首批待審，後續畫面仍待驗收。
- 版本：V0.31.0，可分 Build。分支：`cyweb/ui-audit-0310`。[Draft PR #572](https://github.com/simonliu1118-byte/chihyuan-web/pull/572)。
- 基準：`main` V0.30.10，PR #570 合併後的 `b3258dc2`。首批提交已整合 main V0.30.11（PR #571）。
- 規範：[UI 元件目錄](../../architecture/UI_COMPONENT_CATALOG.md) §2「操作欄規範」及「彈窗、抽屜、回饋」。

## 1. 視窗

- 盤點全系統的 Dialog／Drawer／Sheet，逐項列檔案、標題、size、寬度覆寫、內容類型與處理結果。
- 視內容選 400px、560px 或 860px。兩欄表格、短表單及確認視窗不用 large。表格避免水平卷軸，視窗寬度配合內容。
- 逐一清理登記到貨 1120px、過去盤點紀錄 1700px、維修單 1080px、出機單 1160px。必要的自訂寬度須附理由及截圖。
- 儲存、取消放在 Dialog footer。表格上方靠右放「＋ 新增xx」。

## 2. 表格操作欄

- 使用 `RowActions`、`RowActionSlot`、`rowActionsWidth(n)`、`EXPAND_COLUMN_WIDTH`。
- `ExpandToggle` 放第一獨立欄，在項次左邊。空表頭加 `aria-label`。
- 操作欄使用 `IconButton variant="table"`。依查看／前往關聯、修改、其他動作、操作紀錄、刪除排序。刪除用 `tone="danger"`。
- 缺少動作時保留佔位。留一個可伸縮的資料欄。
- 啟用／停用用 `StatusToggle` 並設獨立且置中的狀態欄，包含 LookupSettingsTable 及各設定表。

## 3. 格線與內距

各類文字與控制項距離格線至少 6px。整格輸入 `cy-f-cell` 可貼齊。逐一檢查零內距規則。

## 4. 範圍

只改介面。API、資料表及商業邏輯沿用現況。

## 5. 驗收方式

- 跑相關 `scripts/*.test.mjs`，既有斷言若依賴舊排版就更新。
- `tsconfig.json` 與 `tsconfig.worker.json` 都須通過。
- CI 通過後由 Claude 審查。審查無誤才合併部署。

## 6. 驗收清單

- [ ] 每個視窗確認大小與 footer。
- [ ] 每個有操作欄的表格確認共用元件、順序、對齊與欄寬。
- [ ] 逐一確認各表格格線內距。
- [ ] 工單全範圍完成實際截圖與審查。

## 7. 截圖

每個改動畫面以 `scripts/visual/` 與示範資料擷取桌機 1440px 實際截圖。有手機版的另附 390px 截圖。

## 8. 完成報告

首批完成四個指定寬版視窗，以及結構設定表的操作與狀態欄。門市訂購、黑名單、維修清單與叫貨到貨紀錄已使用共用操作欄。補填財產編號使用固定 footer，出機清單手機版完整顯示保固日期及維護月份。實際截圖、視窗總表、測試結果與待驗收項目見 [handoff](../../handoff/CYWEB-UI-AUDIT-0310-20261130.md)。

第二批完成門市訂購／黑名單與維修操作視窗、叫貨來源與未到貨表、盤點管理及 BOT 單篇審稿和設定。新增 76 張雙尺寸實際截圖，總表已標出處理結果。其餘入口仍待逐項驗收。

## 9. Claude 審查

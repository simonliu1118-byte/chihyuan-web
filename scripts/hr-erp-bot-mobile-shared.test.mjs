import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync as read} from "node:fs";
const hr=read("src/runtime/modules/HrOperationalPage.tsx","utf8");
const erp=read("src/runtime/modules/ErpItemQueryPage.tsx","utf8");
const restock=read("src/runtime/modules/RestockAssist.tsx","utf8");
const receivable=read("src/runtime/modules/finance/ReceivablesTab.tsx","utf8");
const bot=read("src/runtime/modules/BotCenterPage.tsx","utf8");
const mobile=read("src/ui/mobile/mobile.css","utf8");
const css=read("src/runtime/modules/hr-operational.css","utf8");
test("HR phone nav, list and employee editor use shared owners",()=>{
 assert.match(hr,/<ModuleSections label="人事頁籤"/);
 // V0.34.37：人員清單改用電腦、手機同一套的 ListTools；沒勾狀態時只列試用、在職。
 assert.match(hr,/<ListTools create=\{\{label:"＋ 新增員工"/);assert.match(hr,/EMPLOYED: readonly HrStatus\[\] = \["probation", "active"\]/);assert.match(hr,/picked\("s:"\) \|\| \(scope === "employed" \? EMPLOYED\.join\(\) : ""\)/);
 // 使用者 2026-12-28：雙相按鈕，預設僅顯示在職。
 assert.match(hr,/useState<"employed" \| "all">\("employed"\)/);assert.match(hr,/label: "僅顯示在職" \}, \{ value: "all", label: "顯示全部"/);
 assert.match(hr,/<ResultRow key=\{row\.id\}/);
 assert.match(hr,/<ActionBar>/);
 assert.match(hr,/<OverflowMenu items=/);
 assert.match(hr,/onSubmit=\{saveEmployee\}/);
 assert.match(hr,/const compact = useCompactLayout\(\)/);
 assert.doesNotMatch(css,/@media \(max-width: 720px\)/);
 assert.doesNotMatch(mobile,/\.cy-hr-edit-row/,"人事子表改用共用 RecordRows，舊的手機列樣式已移除");
 assert.match(read("src/runtime/modules/HrEmployeeSheet.tsx","utf8"),/cell\("緊急聯絡人姓名"[\s\S]*<RecordRows title="學歷"/);
});
test("ERP keeps its category jobs mounted while changing only mobile navigation",()=>{
 assert.match(erp,/<ModuleSections label="ERP 查詢類別"/);
 assert.match(erp,/categories\.map\(c => panel\(c\.key,/);
 assert.match(erp,/ErpPageVisibleContext\.Provider/);
 assert.match(erp,/running\.has\(c\.key\)\?1/);
 assert.match(erp,/<div className="cy-op-tabs" role="tablist"/);
 assert.match(receivable,/<ListTable label="未收款客戶清單"[^>]*className="cy-erp-receivable-table"/);
 assert.match(restock,/const compact=useCompactLayout\(\)/);
 assert.match(restock,/<DataViewToolbar searchValue=\{filter\}/);
 assert.match(restock,/\{compact \? <CompactTable label="進貨輔助結果"/);
 assert.match(restock,/onClick=\{\(\)=>setAddRow\(row\)\}/);
});
test("BOT phone actions and review/credentials stay on original handlers",()=>{
 assert.match(bot,/const compact=useCompactLayout\(\)/);
 // V0.34.16（使用者 2026-12-23）：重新整理／回報紀錄／設定在手機也直接顯示，不收進 ⋯。
 assert.doesNotMatch(bot,/OverflowMenu/);
 for(const label of ["重新整理","回報紀錄","設定"])assert.equal(bot.match(new RegExp('className="cy-op-button compact"[^\\n]*>'+label+"</button>","g"))?.length,1,label);
 assert.match(bot,/cy-op-table cy-rt cy-mobile-wrap-table cy-bot-review-table/);
 assert.match(bot,/cy-op-table cy-rt cy-mobile-wrap-table cy-bot-credential-table/);
 assert.match(bot,/data-label="事項" data-priority="title"/);
 assert.match(bot,/data-label="操作" data-priority="wide"/);
 assert.match(bot,/setReviewing\(\{ids:contentIds,id:draft\.id\}\)/);assert.match(bot,/contentIds=state\.drafts\.filter\(row=>!row\.decision\)\.map\(row=>row\.id\)/);
 assert.match(bot,/<BotReviewDialog /);
 assert.match(bot,/retryPush\(draft.id\)/);
});

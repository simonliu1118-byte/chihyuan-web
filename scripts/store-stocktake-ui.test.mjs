import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";

const stocktake=readFileSync(new URL("../src/runtime/modules/StoreStocktake.tsx",import.meta.url),"utf8");
const app=readFileSync(new URL("../src/App.tsx",import.meta.url),"utf8");
const erp=readFileSync(new URL("../src/runtime/modules/useErpJob.ts",import.meta.url),"utf8");
const css=readFileSync(new URL("../src/runtime/modules/store.css",import.meta.url),"utf8");
const grouped=readFileSync(new URL("../src/runtime/modules/StocktakeGroupedDetail.tsx",import.meta.url),"utf8");

test("stocktake sync uses the existing global ERP toast only after an observed job completes",()=>{
 assert.match(erp,/if \(!sawRunning\.current\) return;/);
 assert.match(erp,/queryType: job\.queryType/);
 assert.match(app,/const isStocktakeSync = detail\.queryType === "STOCKTAKE_SYNC"/);
 assert.match(app,/if \(detail\.visible && !isStocktakeSync\) return;/);
 assert.match(app,/ERP盤點單同步/);
 assert.match(app,/<ToastRegion toasts=\{toasts\}/);
 assert.doesNotMatch(stocktake,/if\(job\.result\.queryType==="STOCKTAKE_SYNC"\)notify/);
 assert.doesNotMatch(stocktake,/盤點單更新已排入 ERP 佇列/);
});

test("stocktake picker follows ordering list with date between sheet number and status Pill",()=>{
 assert.match(stocktake,/<ResultRow key=\{s\.sheetNo\} lead=\{s\.sheetDate\?formatDate\(s\.sheetDate\):"尚無日期"\} name=\{s\.sheetNo\}/);
 // 62px 標籤：這兩個狀態去空格、11px 一行；明細標題仍用 STOCKTAKE_LABELS 完整文字。
 assert.match(stocktake,/WRITING:"寫回ERP中",ERP_CONFIRMED:"ERP已確認"/);
 assert.match(stocktake,/STOCKTAKE_LABELS\[currentSheet\.status\]/);
 assert.match(stocktake,/formatDate\(s\.sheetDate\)\+"盤點"/);
 assert.doesNotMatch(stocktake,/cy-stocktake-sheet"/);
 assert.doesNotMatch(stocktake,/列已填寫<\/small>/);
 assert.match(stocktake,/cy-md cy-stocktake-md/);
 assert.match(stocktake,/cy-op-panel cy-md-list cy-stocktake-sheets/);
 assert.match(stocktake,/cy-md-toolbar[\s\S]*?共 \{shownSheets\.length\} 筆/);
 assert.match(stocktake,/搜尋單號、日期/);
 assert.doesNotMatch(stocktake,/cy-stocktake-actionbar/,"buttons live in the list toolbar, not a row above the layout");
 // User 2026-12-16: search on its own row, then the three text buttons in one row, then 共 N 筆.
 assert.match(stocktake,/className="cy-op-button compact primary"[^\n]*>同步ERP盤點單</);
 assert.match(stocktake,/className="cy-op-button compact"[^\n]*>設定忽略底稿</);
 assert.match(stocktake,/className="cy-op-button compact"[^\n]*>盤點紀錄</);
 assert.match(stocktake,/<div className="cy-md-toolbar">\s*<input className="cy-op-input" type="search"[^\n]*\n\s*\{listActions\}\n\s*<div className="cy-md-count">/);
 assert.doesNotMatch(stocktake,/cy-md-toolbar-lead/);
});

test("ignore setup dialog is compact, has inline add and uses ordering table styles",()=>{
 assert.match(stocktake,/>設定忽略底稿<\/button>/);
 assert.match(stocktake,/className="cy-stocktake-ignore-dialog"/);
 assert.match(stocktake,/className="cy-stocktake-ignore-input"/);
 assert.match(stocktake,/>新增<\/button>/);
 assert.match(stocktake,/cy-op-table cy-stocktake-ignored-table/);
 assert.match(stocktake,/setIgnoreForm\(""\);await loadSheets\(\)/);
 assert.doesNotMatch(stocktake,/新增忽略<\/button>/);
 assert.doesNotMatch(css,/cy-stocktake-ignore-dialog > \.cy-dialog-surface\{width/);
 assert.match(stocktake,/size="medium" open title="忽略底稿管理"|size="medium"[^>]*忽略底稿管理/);
});

test("stocktake detail uses shared ordering record header and toolbar",()=>{
 assert.match(stocktake,/<header className="cy-record-header">/);
 assert.match(stocktake,/<div className="cy-ordering-title">[\s\S]*?<StatusChip[\s\S]*?formatDate\(currentSheet\.sheetDate\)\+"盤點"/);
 assert.match(stocktake,/商品 \{filledCount\}\/\{totalCount\} 已填/);
 assert.match(stocktake,/<div className="cy-record-actions">/);
 assert.match(stocktake,/>初盤確認<\/button>/);
 assert.match(stocktake,/>複盤確認<\/button>/);
 assert.match(stocktake,/<DataViewToolbar searchValue=\{search\} onSearchChange=\{setSearch\}/);
 assert.match(stocktake,/filters=\{<select className="cy-op-input"/);
 assert.doesNotMatch(stocktake,/盲盤中：帳面數量在第一次主管確認前/);
});

test("stocktake grouped inventory uses location cells for save, history and desktop ordering styles",()=>{
 assert.match(stocktake,/<StocktakeGroupedDetail detail=\{detail!\}/);
 assert.match(stocktake,/locationCountId:cell\.id/);
 assert.match(stocktake,/expectedVersion:cell\.version/);
 assert.match(stocktake,/const resolved=stocktakeAggregateLines\(lines,cells\)/);
 assert.match(grouped,/cy-ordering-grid cy-stocktake-grouped-table cy-stocktake-list-table/);
 assert.match(grouped,/onBlur=\{\(\)=>onSave\(r\.cell\)\}/);
 assert.match(grouped,/data-stocktake-qty type="text"/);
});

test("one item mobile card contains a location selector and batch count rows without redundant headers",()=>{
 assert.match(grouped,/className="cy-stocktake-item-card"/);
 assert.match(grouped,/data-progress=\{locked\?"done":state\}/);
 assert.match(grouped,/className="cy-stocktake-location-heading"/);
 assert.match(grouped,/>選擇儲位<\/strong>/);
 assert.match(grouped,/setRenaming\(locationKey\(group\.code,selected\)\)/);
 assert.match(grouped,/className="cy-stocktake-location-switch"/);
 assert.match(grouped,/className="cy-stocktake-batch-rows"/);
 assert.match(grouped,/批號 \{r\.line\.batch\|\|"無"\}/);
 assert.match(grouped,/onAddBatch\(group\.code,selected\.warehouse,selected\.location\)/);
 assert.doesNotMatch(grouped,/批號\s*\/\s*初盤數量/);
 assert.doesNotMatch(grouped,/儲位 1324\/修改儲位/);
 assert.match(css,/\.cy-stocktake-item-card\[data-progress="partial"\]\{border-color:var\(--cy-warning\)\}/);
 assert.match(css,/\.cy-stocktake-item-card\[data-progress="done"\]\{border-color:var\(--cy-success\)\}/);
 assert.match(css,/height:48px;min-height:48px;font-size:16px/);
});

test("stocktake adds and edits selected WEB locations while preserving ERP manual follow-up",()=>{
 assert.doesNotMatch(stocktake,/renameForm|title="修改 WEB 儲位"/);
 assert.match(stocktake,/onRename=\{renameLocation\}/);
 assert.match(grouped,/function InlineLocation/);
 assert.match(grouped,/e.key==="Enter"/);
 assert.match(grouped,/e.key==="Escape"/);
 assert.match(grouped,/input.reportValidity\(\)/);
 assert.match(grouped,/if\(await onSave\(value\)\)onCancel\(\)/);
 assert.match(stocktake,/itemCode,warehouseName,fromLocation,toLocation,expectedVersion:currentSheet.version/);
 assert.match(stocktake,/\/manual-locations/);
 assert.match(stocktake,/ERP 儲位待手動修改/);
 assert.match(grouped,/只修改 WEB|僅修改 WEB/);
 assert.match(grouped,/className="cy-stocktake-cell-editor"/);
 assert.match(grouped,/r\.cell\[phase\]/);
 assert.match(grouped,/qtySum\(selected\.rows,locked\?"firstQty":phase\)/);
 assert.match(grouped,/progress\.done===progress\.total\?"done":"partial"/);
});

test("old global location dropdown remains absent; search and ALL filter stay inline",()=>{
 assert.doesNotMatch(stocktake,/cy-stocktake-location-filter|setLocation\(/);
 assert.doesNotMatch(css,/cy-stocktake-location-filter/);
 assert.match(stocktake,/searchLabel="搜尋儲位、品號、品名、批號"/);
 assert.match(css,/\.cy-stocktake-main \.cy-data-toolbar-primary\{display:flex;flex-direction:row;align-items:center/);
 assert.match(css,/\.cy-stocktake-main \.cy-data-filters\{display:flex;flex:0 0 106px;flex-direction:row/);
});

test("new stocktake batch deletion uses an aligned desktop icon and stays beside its batch on phone",()=>{
 assert.match(grouped,/const deleteBatchButton=\(r:Row\)=>r\.line\.isAdded&&editable&&!r\.line\.locked\?/);
 assert.match(grouped,/<IconButton variant="table" tone="danger" icon=\{Icons\.remove\}/);
 assert.match(grouped,/label=\{"刪除批號 "\+\(r\.line\.batch\|\|"無"\)\} onClick=\{\(\)=>onDeleteBatch\(r\.line\)\}/);
 assert.match(grouped,/<RowActions><IconButton[^>]*icon=\{Icons\.history\}[^\r\n]*\{deleteBatchButton\(r\)\?\?<RowActionSlot\/>\}<\/RowActions>/);
 assert.match(grouped,/className="cy-stocktake-batch-name cy-stocktake-batch-inline"/);
 assert.match(grouped,/<summary>修改紀錄<\/summary>/);
 assert.doesNotMatch(grouped,/<button className="cy-op-button compact danger" type="button" onClick=\{\(\)=>onDeleteBatch\(r\.line\)\}>刪除批號<\/button>/);
 assert.match(css,/\.cy-stocktake-batch-inline\{display:flex;align-items:center;gap:4px;min-width:0;white-space:nowrap\}/);
 assert.match(css,/\.cy-stocktake-batch-inline>span\{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap\}/);
});

test("ERP book quantities appear in desktop and mobile only after first-count release",()=>{
 assert.match(grouped,/const showBookQty=detail\.sheet\.status!=="COUNTING"&&detail\.sheet\.status!=="IGNORED"/);
 assert.match(grouped,/showBookQty\?<th scope="col"[^>]*>ERP 帳面數量<\/th>:null/);
 assert.match(grouped,/showBookQty\?<td className="cy-stocktake-list-book-qty"[^>]*>\{bookQty\(r\)\}<\/td>:null/);
 assert.match(grouped,/bookOwner\.set\(row\.line\.lineKey,row\)/,"one location owns each batch total");
 assert.match(grouped,/owner\.cell\.id===r\.cell\.id\?\(r\.line\.bookQty\?\?"—"\)/,"other locations point to the owner instead of repeating the number");
 assert.match(grouped,/showBookQty\?<small className="cy-stocktake-book-mobile">ERP 帳面數量（批號合計）：<strong>\{bookQty\(r\)\}<\/strong><\/small>:null/);
 assert.match(grouped,/<colgroup><col style=\{\{width:"8%"\}\}\/><col\/>\{\(showBookQty\?/);
 assert.match(grouped,/<col style=\{\{width:rowActionsWidth\(2\)\}\}\/><\/colgroup>/);
 assert.match(css,/\.cy-ordering-grid\.cy-stocktake-list-table\.cy-stocktake-show-book\{min-width:1120px\}/);
 assert.match(css,/\.cy-stocktake-batch-inline\{display:flex;align-items:center;gap:4px;min-width:0;white-space:nowrap\}/);
});

test("V0.33.55: one-line sheet rows at every width, buttons fill the search width",()=>{
 assert.doesNotMatch(stocktake,/<ListRow/,"narrow screens use the same one-line row as 叫貨 desktop");
 const css=readFileSync(new URL("../src/runtime/modules/store.css",import.meta.url),"utf8");
 assert.match(css,/\.cy-stocktake-list-buttons \.cy-op-button\{flex:1 1 auto/);
});

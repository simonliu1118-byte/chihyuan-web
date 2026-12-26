import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync as read} from "node:fs";
const app=read("src/App.tsx","utf8"),theme=read("src/ui/foundation/ThemeToggle.tsx","utf8"),
 status=read("src/runtime/modules/ErpAgentCredentialControl.tsx","utf8"),
 erp=read("src/runtime/modules/ErpItemQueryPage.tsx","utf8"),
 ordering=read("src/runtime/modules/OrderingPage.tsx","utf8"),
 grid=read("src/ui/OrderingGrid.tsx","utf8"),
 css=read("src/runtime/modules/erp-item-query.css","utf8"),
 overlay=read("src/ui/overlays/overlay.css","utf8"),shellCss=read("src/app.css","utf8");

test("appearance: the shared <cy-theme-switch> in the account menu (user 2026-12-27); no local copy; login keeps its cycle button",()=>{
 const wrapper=read("src/ui/shell/ThemeSwitch.tsx","utf8");
 assert.match(wrapper,/THEME_SWITCH_MODULE = "\/_cyid\/ui\/theme-switch\/v1\.js"/);
 assert.doesNotMatch(app,/Theme(Switch|Toggle)/);
 assert.match(theme,/addEventListener\("cy-theme-change"/);
 assert.doesNotMatch(theme,/SegmentedControl|iconOnly/);
 assert.doesNotMatch(shellCss,/cy-account-appearance-slot/);
});
test("generic Drawer keeps its own width; the phone navigation drawer is gone",()=>{
 assert.doesNotMatch(overlay,/cy-shell-navigation-drawer/);
 assert.match(overlay,/\.cy-dialog-drawer \.cy-dialog-surface \{\s*width: min\(560px, 92vw\)/);
});
test("ERP phone state is a pill and its existing control Dialog remains",()=>{
 assert.match(status,/compact \? compactLabel : connected/);
 assert.match(status,/cy-erp-agent-trigger/);
 assert.match(status,/onClick=\{\(\) => setOpen\(true\)\}/);
 assert.match(css,/\.cy-erp-agent-trigger\.cy-op-button\.compact\{/);
});
test("ERP category tabs are shared with desktop and preserve mounted panels",()=>{
 assert.equal((erp.match(/role="tablist"/g)||[]).length,1);
 assert.match(erp,/role="tabpanel"/);
 assert.match(erp,/hidden=\{category !== key\}/);
 assert.match(erp,/ERP_OPEN_CATEGORY_EVENT/);
 assert.doesNotMatch(erp,/<select className="cy-op-input cy-erp-category"/);
 assert.match(css,/overflow-x:auto;overscroll-behavior-x:contain;touch-action:pan-x/);
});
test("phone ordering uses shared bottom sections, pending first, and the original source owners",()=>{
 assert.match(ordering,/useEffect\(\(\)=>\{if\(compact\)void showPending\(\)\}/);
 assert.match(ordering,/listQuery=useRef\("history=1"\)/);
 assert.match(ordering,/<ModuleSections label="手機叫貨功能"/);
 assert.match(ordering,/\{key:"pending",label:"未到貨"/);
 assert.match(ordering,/\{key:"drafts",label:"草稿"/);
 assert.match(ordering,/\{key:"history",label:"叫貨單"/);
 assert.match(ordering,/mobileGeneralSources=active\.filter/);
 assert.match(ordering,/mobileVendors=orderedVendors\.filter/);
 assert.match(ordering,/onClick=\{\(\)=>void selectSource\(item\)\}/);
 assert.match(ordering,/onClick=\{\(\)=>void chooseVendor\(item\.id\)\}/);
 assert.doesNotMatch(ordering,/\/orders\?status=DRAFT/);
 assert.match(ordering,/!compact\?<div className="cy-ordering-tabbar">/);
});

test("phone filters are shared DataViewToolbar controls, desktop remains unchanged",()=>{
 assert.match(ordering,/<DataViewToolbar searchValue=\{search\}/);
 assert.match(ordering,/filters=\{historyFilterControls\}/);
 assert.match(ordering,/activeFilterCount=\{\[!openOnly,status,sourceFilter,from,to\]/);
 assert.match(ordering,/<StatusFilter label="叫貨狀態"/);
 assert.match(ordering,/<OrderingSourcePicker sources=\{sources\}/);
 assert.match(ordering,/aria-label="起日"/);
 assert.match(ordering,/aria-label="迄日"/);
 assert.match(ordering,/className="cy-ordering-history-advanced"\>\{historyFilterControls\}/);
});

test("all mobile destinations retain original page authority and unsaved guard",()=>{
 assert.match(ordering,/async function showMobileList\(mode:"drafts"\|"history"\)\{\s*if\(!await prepareSwitch\(\)\)return/);
 assert.match(ordering,/async function backToMobileList\(\)\{\s*if\(!await prepareSwitch\(\)\)return/);
 assert.match(ordering,/async function openDraft\(sourceId:number\)\{\s*if\(!await prepareSwitch\(\)\)return/);
 assert.match(ordering,/async function showPending\(\)\{if\(!await prepareSwitch\(\)\)return/);
 assert.match(ordering,/pendingBySource\(pending\)\.map/);
 assert.match(ordering,/useUnsavedChangesGuard/);
 assert.match(ordering,/<OrderingGrid kind=\{current.sourceKind\}/);
});
test("one OrderingGrid owner renders phone ListRow editor sheet and desktop table",()=>{
 assert.match(grid,/const compact=useCompactLayout\(\)/);
 assert.match(grid,/editor\.current\.openNew=/);
 assert.match(grid,/<ListRow key=\{mobileKey\(row\)\}/);
 assert.match(grid,/<BottomSheet open title=/);
 assert.match(grid,/void editor\.current\.flush\(\)/);
 assert.match(grid,/data-label=\{title\} data-col=\{field\}/);
 assert.match(grid,/data-label="項次" data-col="index"/);
 assert.match(ordering,/<table className="cy-op-table cy-rt cy-rt-list cy-ordering-pending-table"/);
 assert.match(ordering,/compact\?<CompactTable label="到貨紀錄"[\s\S]*<table className="cy-ordering-grid cy-ordering-receipts" data-readonly>/);
 // V0.34.18：手機到貨紀錄是緊密表格，完整進貨單號自成一欄，操作固定在列上。
 assert.match(ordering,/no:x\.erpPurchaseNo,items:receiptBrief\(x,current\)\}/);
 assert.equal(ordering.split("receiptActions(x,current)").length-1,2);
 // 一筆很多品項時清單只放摘要，完整品項在「顯示詳細」。
 assert.match(ordering,/receiptItemBrief\(x\.lines/);
 assert.match(ordering,/label="顯示詳細"[^\n]*setReceiptDetail\(x\.id\)/);
 assert.match(ordering,/shownReceipt\.lines\.map/);
});

test("phone top bar: ≡ and the left drawer come from the shared <cy-side-nav> (user 2026-12-27); BOT keeps a dedicated icon",()=>{
 const shell=read("src/ui/shell/AppShell.tsx","utf8"),nav=read("src/ui/shell/SideNav.tsx","utf8");
 assert.match(shell,/<header className="cy-shell-topbar">\s*<SideNavToggle \/>/);
 assert.match(nav,/<cy-nav-toggle for=\{NAV_ID\} \/>/);
 assert.match(shell,/<h1 className="cy-shell-topbar-title">\{pageTitle\}<\/h1>/);
 assert.doesNotMatch(shell,/BottomSheet|cy-shell-title-caret|cy-shell-mark/);
 assert.match(shell,/compact \? \[\{ key: "home", items: \[\{ key: "home", label: "首頁", href: "#home" \}\] \}/);
 assert.match(read("src/ui/shell/navigation-icons.ts","utf8"),/"bot-center": \[/);
});
test("ordering toolbar routes history filtering through DataViewToolbar and keeps the same filter state",()=>{
 assert.match(ordering,/searchValue=\{search\} onSearchChange=\{setSearch\}/);
 assert.match(ordering,/beforeSearch=\{<OpenOnlyToggle value=\{openOnly\}/);
 assert.match(ordering,/activeFilterCount=\{\[!openOnly,status,sourceFilter,from,to\]/);
 assert.match(ordering,/\{compact\?<DataViewToolbar/);
 assert.match(ordering,/<div className="cy-md-toolbar-lead">/);
});

test("pending rows use the shared cy-rt-list presentation, one 登記到貨 per source and per-line 指定結案",()=>{
 assert.match(ordering,/cy-rt cy-rt-list cy-ordering-pending-table/);
 assert.match(ordering,/data-label="品名" data-priority="title"/);
 assert.match(ordering,/<th>廠商品號<\/th><th>廠商品名<\/th>/);
 assert.match(ordering,/onClick=\{\(\)=>setBatch\(group\)\}>登記到貨/);
 assert.doesNotMatch(ordering,/setReceipt\(\{id:l\.orderId/,"no per-line 登記到貨");
 assert.match(ordering,/onClick=\{\(\)=>void reloadOrder\(order\.orderId\)\}>開啟叫貨單/);
 assert.match(read("src/ui/mobile/mobile.css","utf8"),/\.cy-rt\.cy-rt-list tbody>tr\{grid-template-columns/);
 assert.match(ordering,/setClosing\(\{id:l\.lineId/);
 assert.doesNotMatch(css,/cy-ordering-pending-table tr\{display:grid/);
});

test("phone drafts use shared ListRow, retaining the ordered source and vendor lists",()=>{
 assert.match(ordering,/mobileGeneralSources=active\.filter/);
 assert.match(ordering,/mobileVendors=orderedVendors\.filter/);
 assert.match(ordering,/mobileGeneralSources\.map\(item=><ListRow/);
 assert.match(ordering,/mobileVendors\.map\(item=><ListRow/);
 assert.match(ordering,/VendorDots status=\{vendorStatus\.get\(item\.id\)\}/);
 assert.doesNotMatch(css,/cy-ordering-mobile-draft-row\{/);
});

import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync as read} from "node:fs";
const app=read("src/App.tsx","utf8"),theme=read("src/ui/foundation/ThemeToggle.tsx","utf8"),
 status=read("src/runtime/modules/ErpConnectionPanel.tsx","utf8"),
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
test("帳號與系統 › ERP 連線 holds the state, pause, close, credential and queue; ERP 查詢 is hidden from the menu (user 2026-12-29)",()=>{
 const identity=read("src/identity/SharedIdentityPage.tsx","utf8");
 assert.match(identity,/\{ key: "erp", label: "ERP 連線" \}/);
 assert.match(status,/minutes: 15[\s\S]*minutes: 30[\s\S]*minutes: 60[\s\S]*action: "FORCE_CLOSE"/);
 assert.match(status,/isSuperAdmin \? <CredentialCard/);
 assert.match(status,/<ErpQueuePanel \/>/);
 assert.doesNotMatch(app,/key: "erp-item-query", label/);
 assert.match(app,/<ErpFailedPrompt \/>/);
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

test("phone and desktop share ListTools with one 篩選 menu and the 未結案／全部 button",()=>{
 assert.match(ordering,/<ListTools search=\{\{value:search,onChange:setSearch/);
 assert.match(ordering,/<FilterMenu value=[\s\S]*?period=\{\{value:period,onChange:setPeriod\}\}[\s\S]*?<CycleButton label="叫貨單範圍"/);
 assert.doesNotMatch(ordering,/DataViewToolbar|OpenOnlyToggle|StatusFilter|cy-md-toolbar/);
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
test("ordering 篩選 keeps status, source and period together",()=>{
 assert.match(ordering,/statusSection\(\(\["SENT","PARTIAL","CLOSED","VOID"\]/);
 assert.match(ordering,/label:"來源",groups:\[\{key:"own",options:sourceOptions\(false\)\},\{key:"vendor",options:sourceOptions\(true\)\}\]/);
 assert.match(ordering,/for\(const id of sourceFilter\)query\.append\("sourceId",id\)/);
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

import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {renderToStaticMarkup} from "react-dom/server";
import {createElement as h} from "react";
import {build} from "esbuild";
const out=await build({entryPoints:["src/ui/actions/RecordActions.tsx"],bundle:true,write:false,platform:"node",format:"cjs",jsx:"automatic",external:["react","react/jsx-runtime","react-dom"]});
const {createRequire}=await import("node:module");const mod={exports:{}};
new Function("require","module","exports",out.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);
const {RecordActions,ErpMenu}=mod.exports;
const M="src/runtime/modules/",read=f=>readFileSync(M+f,"utf8");

test("groups always come out ERP → 查看 → 刪除 → 修改, and empty groups stay empty for the divider rule",()=>{
 const html=renderToStaticMarkup(h(RecordActions,{erp:h("i",null,"erp"),view:h("i",null,"view"),danger:h("i",null,"del")},h("i",null,"edit")));
 assert.deepEqual([...html.matchAll(/<i>(\w+)<\/i>/g)].map(m=>m[1]),["erp","view","del","edit"]);
 assert.match(renderToStaticMarkup(h(RecordActions,{},h("i",null,"edit"))),/<div class="cy-record-group"><\/div><div class="cy-record-group"><\/div><div class="cy-record-group"><i>/);
 assert.match(readFileSync("src/app.css","utf8"),/\.cy-record-group:empty \{ display: none; \}/);
});
test("ERP操作 only opens a menu; while syncing it is disabled and says so",()=>{
 let ran=0;const items=[{label:"立即同步",onClick:()=>ran++}];
 const idle=renderToStaticMarkup(h(ErpMenu,{items}));
 assert.match(idle,/ERP操作/);assert.doesNotMatch(idle,/立即同步/);assert.equal(ran,0);
 const busy=renderToStaticMarkup(h(ErpMenu,{items,busy:true}));
 assert.match(busy,/同步中…/);assert.match(busy,/aria-busy="true"/);assert.match(busy,/disabled=""/);
});
test("detail pages use the shared row; ERP calls are named 立即同步／查… and live in the menu",()=>{
 for(const f of ["ItemOperationalPage.tsx","CustomerOperationalPage.tsx","supplier/SupplierPage.tsx","SalesOrderOperationalPage.tsx","OrderingPage.tsx","DefectOperationalPage.tsx","OutsourcingMasterData.tsx","OutsourcingFlowView.tsx","OutsourcingOperationalPage.tsx","HrOperationalPage.tsx","WorkLogOperationalPage.tsx","StoreStocktake.tsx"])
  assert.match(read(f),/<RecordActions/,f);
 for(const [f,...labels] of [["ItemOperationalPage.tsx","立即同步","查歷史異動"],["CustomerOperationalPage.tsx","立即同步","查銷貨銷退單","查未收款"],["supplier/SupplierPage.tsx","立即同步","查進貨退貨單"]]){
  const menu=/<ErpMenu[\s\S]*?\/>/.exec(read(f))[0];
  for(const label of labels)assert.ok(menu.includes(`"${label}"`),f+label);
  assert.doesNotMatch(read(f),/"立即更新"/,f);
 }
 // 修改紀錄最少用：在最下方，不在上方按鈕列。
 for(const f of ["ItemOperationalPage.tsx","CustomerOperationalPage.tsx"])assert.match(read(f),/<RecordMeta onHistory=/,f);
 assert.match(read("finance/ReceivablesTab.tsx"),/<ErpMenu busy=\{updating\}/);
 // 同仁常用，刻意留在庫存數量旁（使用者 2026-12-30）。
 assert.match(read("item/ItemSheet.tsx"),/即時庫存查詢/);
});

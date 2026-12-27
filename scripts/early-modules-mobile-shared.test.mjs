import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync as read} from "node:fs";
const modules=[
 ["DefectOperationalPage.tsx","瑕疵"],
 ["SalesOrderOperationalPage.tsx","工單"],
 ["OutsourcingOperationalPage.tsx","代工單"],
 ["WorkLogOperationalPage.tsx","工作日誌"],
].map(([name,label])=>({code:read("src/runtime/modules/"+name,"utf8"),label}));
test("early modules retain shared phone list, filter, action and desktop list",()=>{
 for(const {code,label} of modules){
  assert.match(code,/const compact\s*=\s*useCompactLayout\(\)/,label);
  // V0.33.18: 代工單／協力廠商／BOM share ListToolbar (outsourcing-parts.tsx), which renders DataViewToolbar on phones.
  assert.match(code,/<DataViewToolbar searchValue=\{|<ListToolbar compact=\{compact\}|<ListTools create=\{/,label);
  assert.match(code,/<OverflowMenu items=/,label);
  if(label==="代工單"){
   assert.match(code,/<ResultRow key=\{row\.id\}/,label);
   assert.match(code,/<ActionBar>/,label);
   assert.match(code,/<MasterDetailBack/,label);
   assert.match(code,/cy-md-list/,label);
   assert.match(code,/cy-md-detail/,label);
   assert.match(code,/cy-md-toolbar/,label);
   assert.match(code,/data-pane=\{orderPane\.pane\}/,label);
   assert.match(code,/data-pane=\{statementPane\.pane\}/,label);
  }else{
   assert.match(code,/<ResultRow key=\{row\.id\}/,label);
   assert.match(code,/<ActionBar/,label);
   // V0.34.36：銷售工單的工具區改用 ListTools，電腦與手機同一套。
   assert.match(code,/cy-md-toolbar|<ListTools create=\{/,label);
  }
 }
});
test("Outsourcing ModuleSections guards unsaved order, Contractor and BOM edits on phone and desktop",()=>{
 const code=modules[2].code;
 assert.match(code,/<ModuleSections label="委外代工功能"/);
 assert.match(code,/async function switchTab\(value:Tab\)/);
 assert.match(code,/if\(draft && !\(await confirm\(/);
 assert.match(code,/if\(masterEditing && !\(await confirm\(/);
 assert.match(code,/onEditingChange=\{setMasterEditing\}/);
 assert.match(code,/onChange=\{value=>void switchTab\(value\)\}/);
 assert.match(code,/orderPane\.close\(\);statementPane\.close\(\)/);
});
test("responsive data tables and shared narrow-row styles do not replace original handlers",()=>{
 assert.match(modules[1].code,/cy-op-table cy-rt/);
 assert.match(modules[2].code,/cy-op-table cy-rt/);
 assert.match(modules[3].code,/track\("submit",submit\(\)\)/);
 const shared=read("src/ui/mobile/mobile.css","utf8");
 assert.match(shared,/\.cy-mobile-form-two-col\{/);
 assert.match(shared,/\.cy-mobile-form-stack\{/);
 for(const file of ["sales-order-operational.css","outsourcing-operational.css","worklog-operational.css"]){
  const code=read("src/runtime/modules/"+file,"utf8");
  assert.doesNotMatch(code,/@media \(max-width: (560|720)px\)/);
 }
});

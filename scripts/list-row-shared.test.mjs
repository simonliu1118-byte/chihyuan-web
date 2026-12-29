// 使用者 2026-12-26：各模組左側清單外觀一致。只能用共用 ResultRow，模組不得自己排清單列、也不得覆寫它的字級、列高、欄寬。
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
const files=(dir,ext)=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name),ext):e.name.endsWith(ext)?[join(dir,e.name)]:[]);
const read=path=>readFileSync(path,"utf8");
const tsx=files("src",".tsx"),css=files("src",".css");
const OWNER=join("src","ui","data","result-row.css"),shared=read(OWNER);
/** 有 cy-md-list 但內容是多欄表格，不是清單。 */
const TABLES=new Set(["HrLeavePanel.tsx","SharedIdentityPage.tsx"]);
const LISTS={"ReceivablesTab.tsx":1,"PayablesTab.tsx":1,"CustomerOperationalPage.tsx":1,"ItemOperationalPage.tsx":1,"SalesOrderOperationalPage.tsx":1,"DefectOperationalPage.tsx":1,"WorkLogOperationalPage.tsx":1,"OrderingPage.tsx":1,"StoreStocktake.tsx":1,
 "OutsourcingOperationalPage.tsx":2,"OutsourcingMasterData.tsx":2,"HrOperationalPage.tsx":1,"SupplierPage.tsx":1};
const base=path=>path.split(/[\\/]/).at(-1);

test("every left-side list renders the shared ResultRow, on desktop and phone alike",()=>{
 for(const path of tsx.filter(p=>/cy-md-list/.test(read(p)))){
  if(TABLES.has(base(path)))continue;
  assert.ok(base(path) in LISTS,base(path)+"：新的左側清單請用 ResultRow，並加進這份名單");
 }
 for(const path of tsx.filter(p=>base(p) in LISTS)){
  const code=read(path);
  assert.equal(code.match(/<ResultRow\b/g)?.length,LISTS[base(path)],base(path));
  assert.doesNotMatch(code,/compact\s*\?\s*<ResultRow|:\s*<ResultRow/,base(path)+"：手機與電腦共用同一列，不分開寫");
 }
});
test("no module hand-builds a list row or restyles the shared one",()=>{
 for(const path of tsx)if(base(path)!=="ListRow.tsx"&&base(path)!=="ResultRow.tsx")assert.doesNotMatch(read(path),/cy-op-list-row|cy-result-/,path);
 for(const path of css)if(path!==OWNER)assert.doesNotMatch(read(path),/cy-result-(row|body|lead|name|extra|side|category|sub|chevron)/,path);
});
test("row height, columns and text sizes are fixed in one place",()=>{
 assert.match(shared,/\.cy-result-row \{[^}]*height: 36px;[^}]*font-size: var\(--cy-fs-xs\)/s);
 assert.match(shared,/\.cy-result-row\.has-sub \{ height: 52px; \}/);
 assert.match(shared,/max-width: 820px\) \{\s*\.cy-result-row \{ height: 44px; \}\s*\.cy-result-row\.has-sub \{ height: 56px; \}/);
 assert.match(shared,/\.cy-result-name \{[^}]*font-size: var\(--cy-fs-md\); font-weight: 600/);
 assert.match(shared,/\.cy-result-side \{ flex: none; width: 62px;/);
 const tokens=files("src",".css").map(read).join("\n");
 assert.match(tokens,/--cy-fs-xs:\s*12px/);assert.match(tokens,/--cy-fs-md:\s*14px/);
});
test("name tags keep their own column and two-line categories are top-heavy",async()=>{
 const row=read(join("src","ui","data","ResultRow.tsx"));
 assert.match(row,/<span className="cy-result-tag">\{nameTag\}<\/span>/);
 assert.doesNotMatch(row,/>\{nameTag\}\{keepTail/);
 const {categoryLines}=await import("../src/ui/data/category-lines.ts");
 for(const [text,lines] of [["書籍",["書籍"]],["針灸耗材類",["針灸耗材類"]],["電極線/貼片",["電極線/","貼片"]],["中醫診所用品",["中醫診","所用品"]],["復健運動器材類",["復健運動","器材類"]],["針灸/拔罐用品",["針灸/拔","罐用品"]]])
  assert.deepEqual([...categoryLines(text)],lines,text);
});

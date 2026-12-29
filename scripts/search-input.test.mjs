import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("every search box is the shared SearchInput, so each one can be cleared",()=>{
 const raw=readdirSync(new URL("../src",import.meta.url),{recursive:true}).filter(f=>f.endsWith(".tsx")&&/type="search"/.test(read("src/"+f))).map(f=>f.replaceAll("\\","/")).sort();
 assert.deepEqual(raw,["ui/OrderingSourcePicker.tsx","ui/forms/SearchInput.tsx"]);
});

test("the clear button shows only with text, empties the box and keeps focus; the browser's own X is hidden",()=>{
 const source=read("src/ui/forms/SearchInput.tsx");
 assert.match(source,/\{shown && !input\.disabled \? <button type="button" className="cy-search-clear" aria-label="清空搜尋"/);
 assert.match(source,/setTyped\(""\); send\(""\); box\.current\?\.focus\(\)/);
 assert.match(read("src/ui/forms/search-input.css"),/::-webkit-search-cancel-button \{ display: none; \}/);
});

test("打字停頓：電腦 0.5 秒、手機 1 秒，組注音時 2 秒；已確定的ㄇ與 Android 的英文組字不多等",async()=>{
 const {build}=await import("esbuild"),out=await build({entryPoints:["src/ui/forms/search-wait.ts"],bundle:true,write:false,format:"esm"});
 const {searchWait,LIST_GATHER_MS}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
 const total=(text,phone)=>searchWait(text,phone)+LIST_GATHER_MS;
 for(const [text,phone,want] of [["",false,500],["",true,1000],["ㄇ",false,2000],["ㄓㄣˇ",true,2000],["枕ㄊ",true,2000],["abc",true,1000],["示範",false,500]])assert.equal(total(text,phone),want,text+phone);
});

test("要查資料庫的清單都會等；只在畫面上篩選的不等",()=>{
 const page=name=>read("src/runtime/modules/"+name+".tsx"),lists=source=>[...source.matchAll(/search=\{\{.*?\}\}/gs)].map(m=>m[0]);
 for(const name of ["SalesOrderOperationalPage","WorkLogOperationalPage","DefectOperationalPage","HrOperationalPage","OrderingPage","StoreRepairs","StoreEquipment","StoreMaintenanceMatrix"])assert.match(lists(page(name))[0],/wait: ?true/,name);
 for(const name of ["ItemOperationalPage","CustomerOperationalPage"])assert.match(lists(page(name))[0],/wait: fallback/,name);
 const [orders,black]=lists(page("StoreCustomerOrders"));assert.match(orders,/wait:true/);assert.doesNotMatch(black,/wait/);
 for(const name of ["OutsourcingOperationalPage","OutsourcingMasterData","supplier/SupplierPage","StoreStocktake"])for(const found of lists(page(name)))assert.doesNotMatch(found,/wait/,name);
 assert.match(lists(page("AuditOperationalPage"))[0],/wait: true/);assert.match(page("ItemOperationalPage"),/onChange=\{setDefectQuery\} wait/);
});

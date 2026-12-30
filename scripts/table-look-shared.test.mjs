import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
const read=path=>readFileSync(path,"utf8"),files=readdirSync("src",{recursive:true}).map(p=>"src/"+p.replaceAll("\\","/"));
const app=read("src/app.css"),css=files.filter(p=>p.endsWith(".css")&&!/\/print[^/]*$/.test(p)),tsx=files.filter(p=>p.endsWith(".tsx"));
/** 全站表格同一種外觀（使用者 2026-12-29）；不屬於清單的特殊表格列在這裡，新增前先確認共用樣式真的不能用。 */
const SHARED=/cy-(op-table|ordering-grid|sheet-table|customer-card-table|restock-table|data-table|ct)\b/;
const SPECIAL=/hr-roster-table|cy-item-[wp]table|cy-margin-(grid|detail-table)|cy-ct-sub|cy-order-phone-lines/;
test("every table uses a shared look; a new one needs no style of its own",()=>{
 for(const path of tsx)for(const [,attrs] of read(path).matchAll(/<table\b([^>]*)>/g))
  assert.ok(SHARED.test(attrs)||SPECIAL.test(attrs)||!attrs.trim(),path+"：表格請用 ListTable、CompactTable 或 cy-op-table："+attrs);
});
test("row stripes, hover and selection colours are decided only in app.css",()=>{
 for(const token of ["--cy-row-stripe:","--cy-row-hover:"])assert.equal(app.split(token).length,2,token);
 for(const path of css)if(path!=="src/app.css")for(const rule of read(path).matchAll(/([^{}]*)\{([^{}]*)\}/g)){
  const [,selector,body]=rule;
  if(!/background(-color)?:/.test(body)||/background(-color)?:\s*(none|transparent)/.test(body))continue;
  assert.doesNotMatch(selector,/(tr|tbody)(\.[\w-]+)?:(hover|nth-child\((even|odd)\)|nth-of-type\((even|odd)\))/,path+"："+selector.trim());
 }
});
test("a record that spans several rows is striped as one group",()=>{
 for(const name of ["StoreCustomerOrders","StoreRepairs","StoreEquipment","StoreMaintenanceMatrix","StoreMonthlyTodos","StocktakeGroupedDetail","HrSalaryOverview"])
  assert.match(read(`src/runtime/modules/${name}.tsx`),/<table className="[^"]*cy-group-table|className=\{"[^"]*cy-group-table/,name);
 assert.match(app,/:where\(\.cy-op-table, /,"範圍要寫在 :where，否則一筆多列的斑馬紋會被蓋掉");
 assert.match(app,/table\.cy-group-table > tbody:nth-of-type\(even\) > tr/);
});

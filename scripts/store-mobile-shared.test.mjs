import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const order=readFileSync("src/runtime/modules/StoreCustomerOrders.tsx","utf8");
const repairs=readFileSync("src/runtime/modules/StoreRepairs.tsx","utf8");
const equipment=readFileSync("src/runtime/modules/StoreEquipment.tsx","utf8");
const inventory=readFileSync("src/runtime/modules/StoreStocktake.tsx","utf8");
const css=readFileSync("src/runtime/modules/store.css","utf8");

const records=readFileSync("src/runtime/modules/StocktakeRecordsDialog.tsx","utf8");
const compactTable=readFileSync("src/ui/data/CompactTable.tsx","utf8");
test("store lists use the shared CompactTable on phones and never the one-card-per-record layout",()=>{
 for(const [name,source,count] of [["order",order,2],["repairs",repairs,1],["equipment",equipment,1],["records",records,2],["stocktake",inventory,2]]){
  assert.equal(source.match(/<CompactTable /g)?.length,count,name);assert.doesNotMatch(source,/cy-rt[ "]/,name);assert.match(source,/useCompactLayout\(\)/,name);
 }
 assert.match(order,/cy-ordering-grid cy-group-table cy-store-workflow-table/);
 assert.match(order,/cy-ordering-grid cy-group-table cy-store-blacklist-table/);
 assert.match(repairs,/cy-ordering-grid cy-group-table cy-store-workflow-table cy-repair-list/);
 assert.match(equipment,/cy-ordering-grid cy-group-table cy-store-workflow-table cy-equipment-list/);
 assert.match(order,/data-label="客戶姓名" data-priority="title"/);
 assert.match(repairs,/data-label="客戶編號\/姓名" data-priority="title"/);
 assert.match(order,/data-label="處理狀態" data-priority="title"/);
 assert.match(repairs,/data-label="處理狀態" data-priority="title"/);
});
test("phone actions are always on the row, shared with the desktop cell, never only inside the expansion",()=>{
 for(const [source,name] of [[order,"orderActions(o)"],[order,"blackActions(b)"],[repairs,"repairActions(r)"],[equipment,"equipmentActions(r)"],[records,"recordActions(r)"],[inventory,"ignoredActions(sh)"],[inventory,"manualActions(row)"]])
  assert.equal(source.split(name).length-1,2,name+" 桌機與手機各用一次");
 assert.match(order,/actions:<>\{steps\.filter\(m=>!m\.na&&m\.content&&\(m\.next\|\|m\.active\)\)/);
 assert.match(repairs,/actions:<>\{steps\.filter\(m=>m\.content&&m\.next\)/);
 assert.match(compactTable,/closest\("button,a,input,select,\.cy-ct-toggle"\)\)r\.onSelect!\(\)/);
 assert.match(compactTable,/\{r\.actions\?<tr className="cy-ct-actions">/);
 assert.doesNotMatch(order+repairs+equipment,/<OverflowMenu/);
});
test("stocktake administrative tables use CompactTable without changing count mutations",()=>{
 assert.match(inventory,/cy-op-table cy-stocktake-ignored-table/);
 assert.match(inventory,/cy-op-table cy-stocktake-manual-table/);
 assert.match(inventory,/data-label="狀態" className="cy-stocktake-table-center"/);
 assert.match(inventory,/=><RowActions><IconButton variant="table"/);
 assert.match(inventory,/verifyManual\(row,!row.verifiedAt\)/);
});
test("only replaced mobile card styles are gone, desktop table budget remains",()=>{
 assert.doesNotMatch(css,/\.cy-store-cards tbody/);
 assert.doesNotMatch(css,/\.cy-store-workflow-table tbody>tr\{display:grid/);
 assert.match(css,/\.cy-ordering-grid\.cy-store-workflow-table\{min-width:1340px/);
 assert.match(css,/\.cy-store-date-popover\{position:relative/);
});

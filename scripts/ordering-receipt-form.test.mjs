import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const bundle=await build({entryPoints:["shared/ordering-receipt-form.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {batchFormRows,buildReceiptLines,fillRow,splitRowTotal,rowTotalText,rowRemaining,rowOrdered}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));

const line=(orderId,lineId,remaining,quantity=remaining,received=quantity-remaining)=>({orderId,lineId,itemCode:"A",itemName:"品A",unit:"包",remaining,quantity,received,vendorItemCode:"V1",vendorItemName:"廠A",sourceId:1,sourceName:"台中",orderDate:"2026-11-01",orderVersion:1,sentAt:null});
const orders=[{orderId:2,version:1,sentAt:"2026-11-23T01:00:00Z",lines:[line(2,20,50)]},{orderId:1,version:1,sentAt:"2026-11-03T01:00:00Z",lines:[line(1,10,6,10,4),line(1,11,3)]}];

test("batch rows merge the same item, oldest order first, with sums and the order label",()=>{
 const rows=batchFormRows(orders),a=rows.find(r=>r.itemCode==="A");
 assert.deepEqual(a.lines.map(l=>[l.lineId,l.label,l.remaining]),[[10,"11/03",6],[11,"11/03",3],[20,"11/23",50]]);
 assert.equal(rowRemaining(a),59);assert.equal(rowOrdered(a),10+3+50);
 assert.equal(a.vendorItemCode,"V1");
});
test("ticking fills the remaining (merged: each order's), unticking clears; nothing is filled before",()=>{
 const [row]=batchFormRows([orders[0],orders[1]].map(o=>({...o,lines:o.lines.filter(l=>l.lineId!==11)})));
 assert.deepEqual(fillRow(row,true),{10:"6",20:"50"});assert.deepEqual(fillRow(row,false),{10:"",20:""});
 assert.equal(rowTotalText(row,{}),"");assert.equal(rowTotalText(row,fillRow(row,true)),"56");
});
test("a merged total is split oldest order first; the excess stays visible to validation",()=>{
 const [row]=batchFormRows([orders[0],orders[1]].map(o=>({...o,lines:o.lines.filter(l=>l.lineId!==11)})));
 assert.deepEqual(splitRowTotal(row,"10"),{10:"6",20:"4"});assert.deepEqual(splitRowTotal(row,""),{10:"",20:""});
 const over=splitRowTotal(row,"99");assert.equal(over[20],"93");
 assert.match(buildReceiptLines([row],new Set([row.key]),over).error,/不可超過/);
});
test("validation: at least one ticked row, quantities above 0 and within the remaining",()=>{
 const [row]=batchFormRows([orders[0],orders[1]].map(o=>({...o,lines:o.lines.filter(l=>l.lineId!==11)})));
 assert.equal(buildReceiptLines([row],new Set(),{}).error,"請至少勾選一項");
 assert.match(buildReceiptLines([row],new Set([row.key]),{10:"",20:""}).error,/大於 0/);
 assert.match(buildReceiptLines([row],new Set([row.key]),{10:"-1",20:"3"}).error,/不正確/);
 assert.deepEqual(buildReceiptLines([row],new Set([row.key]),{10:"0",20:"3"}),{lines:[{orderId:2,lineId:20,quantity:3}]});
 assert.deepEqual(buildReceiptLines([row],new Set([row.key]),splitRowTotal(row,"8")),{lines:[{orderId:1,lineId:10,quantity:6},{orderId:2,lineId:20,quantity:2}]});
});
test("one shared dialog serves the single order, the batch and the edit; the old batch-only dialog is gone",()=>{
 const page=readFileSync("src/runtime/modules/OrderingPage.tsx","utf8"),dialog=readFileSync("src/runtime/modules/OrderingReceiptDialog.tsx","utf8");
 assert.equal((page.match(/<OrderingReceiptDialog/g)??[]).length,2,"single/edit and batch");
 assert.throws(()=>readFileSync("src/runtime/modules/OrderingBatchReceipt.tsx"));
 assert.match(dialog,/<EntryTable label="到貨資料"/);assert.match(dialog,/341A-<\/span>/);
 assert.match(dialog,/data-enter-skip="true"/,"checkboxes are skipped by Enter navigation");
 assert.doesNotMatch(dialog,/同一品項在多張叫貨單時合併/);
});

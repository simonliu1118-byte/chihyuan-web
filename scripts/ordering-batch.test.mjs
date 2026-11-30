import test from "node:test";
import assert from "node:assert/strict";
import {allocateOldestFirst,mergeBatchRows} from "../shared/ordering-batch.ts";
const line=(orderId,lineId,itemCode,remaining,unit="包")=>({orderId,lineId,itemCode,itemName:"品"+itemCode,unit,remaining,quantity:remaining,received:0,sourceId:1,sourceName:"台中",orderDate:"2026-11-01",orderVersion:1,sentAt:null});
test("same item in several orders merges into one row, oldest order first",()=>{
 const rows=mergeBatchRows([{orderId:2,version:1,sentAt:"2026-11-23T01:00:00Z",lines:[line(2,20,"A",50),line(2,21,"B",3)]},{orderId:1,version:1,sentAt:"2026-11-16T01:00:00Z",lines:[line(1,10,"A",6)]}]);
 const a=rows.find(r=>r.itemCode==="A");assert.equal(a.remaining,56);assert.deepEqual(a.lines.map(l=>l.lineId),[10,20]);
 assert.equal(rows.find(r=>r.itemCode==="B").lines.length,1);
 // A different unit is a different row.
 assert.equal(mergeBatchRows([{orderId:1,version:1,sentAt:"x",lines:[line(1,1,"A",1,"包"),line(1,2,"A",1,"箱")]}]).length,2);
});
test("先叫先到: totals fill the oldest order first and never exceed each remaining",()=>{
 const lines=[{lineId:10,remaining:6},{lineId:20,remaining:50}];
 assert.deepEqual(allocateOldestFirst(56,lines),{10:6,20:50});
 assert.deepEqual(allocateOldestFirst(10,lines),{10:6,20:4});
 assert.deepEqual(allocateOldestFirst(3,lines),{10:3,20:0});
 assert.deepEqual(allocateOldestFirst(99,lines),{10:6,20:50});
 assert.deepEqual(allocateOldestFirst(-1,lines),{10:0,20:0});
});

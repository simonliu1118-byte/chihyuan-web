import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync as read,readdirSync} from "node:fs";
const sheet=read("src/runtime/modules/item/ItemSheet.tsx","utf8");
const main=read("src/runtime/modules/ItemOperationalPage.tsx","utf8");
const worker=read("worker/item/item-persistence.ts","utf8");
const route=read("src/App.tsx","utf8");
const backup=read("worker/backup/portable-backup.ts","utf8");
test("website editing and ERP detail share one ItemSheet owner",()=>{
 assert.match(main,/<ItemSheet editing item=/);
 assert.match(main,/<ItemSheet editing=\{false\}/);
 assert.match(sheet,/<Cell label="品號"/);
 assert.doesNotMatch(sheet+main,/plannedItemNo|歷史品號|舊品號/);
 assert.doesNotMatch(sheet,/onPatch\(\{itemNo:|onPatch\(\{cost:|storePrice/);
 assert.match(sheet, /cy-item-wcond/);assert.match(sheet, /<th scope="col">批發條件<\/th>/);assert.match(sheet, /＋ 批發價/);
 assert.match(sheet, /<div className="cy-item-card-head cy-item-card-head-row"><span>網路價<\/span>/);
 assert.match(sheet, /<ItemConversionDialog/);
 assert.doesNotMatch(main,/storePrice/);
});
test("item price writes stay in revision guarded mutation batches and audit each field",()=>{
 assert.match(worker,/updatePriceStatements\(this.db,itemId,input\)/);
 assert.match(worker,/action:"item.price.changed"/);
 assert.match(worker,/revision = \?/);
 assert.match(worker,/wholesalePrices/);
 assert.match(worker,/onlinePrices/);
});
test("defect grants and old deep links survive item sidebar consolidation",()=>{
 assert.doesNotMatch(route, /key: "defects", label: "瑕疵", href: "#defects"/);
 assert.match(route,/route === "items" \|\| route === "defects"/);
 const latest=readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort().at(-1).replace(/\.sql$/,'');
 assert.ok(backup.includes('CURRENT_MIGRATION = "'+latest+'"'));
});

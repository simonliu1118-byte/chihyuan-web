import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const customer=readFileSync("src/runtime/modules/CustomerOperationalPage.tsx","utf8");
const item=readFileSync("src/runtime/modules/ItemOperationalPage.tsx","utf8");
const customerCss=readFileSync("src/runtime/modules/customer-operational.css","utf8");
const itemCss=readFileSync("src/runtime/modules/item-operational.css","utf8");
const sheet=readFileSync("src/runtime/modules/item/ItemConversionDialog.tsx","utf8");
const sheetCss=readFileSync("src/runtime/modules/item/item-sheet.css","utf8");
const mobileCss=readFileSync("src/ui/mobile/mobile.css","utf8");
test("customer phone list shares DataViewToolbar filters and ResultRow, desktop toolbar remains",()=>{
 assert.match(customer,/const compact = useCompactLayout\(\)/);
 assert.match(customer,/const customerFilters = <div className="cy-md-toolbar-row"/);
 assert.match(customer,/\{compact\?<DataViewToolbar searchValue=\{query\}/);
 // V0.34.29：分類、地區、狀態、負責人員合成一個 CheckFilter，另有 顯示全部／有客戶代號／無客戶代號。
 assert.match(customer,/activeFilterCount=\{\(filterValue\.length\?1:0\)\+\(codeFilter==='all'\?0:1\)\}/);
 assert.match(customer,/rows\.map\(customer => <ResultRow key=\{customer\.id\}/);
 assert.match(customer,/:<div className="cy-md-toolbar">/);
 assert.equal(customer.match(/<CheckFilter /g).length,1);
 assert.match(customer,/<CheckFilter label="篩選客戶" allLabel="全部客戶"/);
 assert.match(customer,/label: "有客戶代號"/);
 assert.doesNotMatch(customerCss,/cy-customer-result-row \{ padding: 10px 12px;/);
});
test("item phone list and actions share owners without changing desktop behavior",()=>{
 assert.match(item,/const compact = useCompactLayout\(\)/);
 assert.match(item,/\{compact\?<DataViewToolbar searchValue=\{query\}/);
 assert.match(item,/activeFilterCount=\{\[categoryFilter,tagFilter\.length\].filter\(Boolean\).length\}/);
 assert.match(item,/<ResultRow key=\{row\.id\}/);
 assert.match(item,/\{compact\?<OverflowMenu items=/);
 assert.match(item,/修改網站欄位/);
 assert.match(item,/立即更新/);
 assert.doesNotMatch(item,/toggleActive|changeItemNumberRequest|新增商品/);
 assert.match(item,/<ActionBar><button type="button" className="cy-op-button primary"/);
 assert.match(item,/:<div className="cy-md-toolbar">/);
});
test("conversion row uses one shared breakpoint, not the old 560px item stylesheet",()=>{
 assert.match(sheet,/cy-item-conversion-mini-row/);
 assert.match(sheet,/update\(index, "quantity"/);
 assert.match(sheetCss,/\.cy-item-conversion-mini-row\{display:grid/);
 assert.match(mobileCss,/\.cy-mobile-unit-conversion-row\{grid-template-columns:16px/);
 assert.doesNotMatch(itemCss,/@media \(max-width: 560px\)/);
});

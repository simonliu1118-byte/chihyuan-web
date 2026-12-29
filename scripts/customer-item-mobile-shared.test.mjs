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
test("customer list uses the shared two-row tools on desktop and phone alike",()=>{
 assert.match(customer,/<ListTools create=\{\{ label: "＋ 新增客戶"/);
 assert.doesNotMatch(customer,/DataViewToolbar|cy-md-toolbar|<CheckFilter/);
 // 分類、地區、狀態、負責人員合成一個篩選；客戶代號是按一下換下一個的三相按鈕（使用者 2026-12-27）。
 assert.equal(customer.match(/<FilterMenu /g).length,1);
 for(const label of ["分類","地區","狀態","負責人員"])assert.match(customer,new RegExp(`label: "${label}", groups:`));
 assert.match(customer,/<CycleButton/);
 for(const label of ["全部客戶","有客戶代號","無客戶代號"])assert.match(customer,new RegExp(`label: "${label}"`));
 assert.match(customer,/<ResultRow key=\{customer\.id\}/);
 assert.match(customer,/light=\{status \?/);assert.match(customer,/attention=\{customerNeedsFix\(customer\)\}/);
 assert.doesNotMatch(customer,/>待補</);
 assert.doesNotMatch(customerCss,/cy-customer-result-row \{ padding: 10px 12px;/);
});
test("list tools keep one fixed layout: three equal cells, equal heights",()=>{
 const css=readFileSync("src/ui/data/list-tools.css","utf8");
 assert.match(css,/\.cy-list-tools \{ display: grid; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
 assert.match(css,/\.cy-list-tools > :is\(\.cy-op-button, \.cy-op-input\), \.cy-list-tools > \.cy-overflow > \.cy-op-button, \.cy-list-search > input \{ height: 40px; min-height: 40px; \}/);
});
test("item phone list and actions share owners without changing desktop behavior",()=>{
 assert.match(item,/const compact = useCompactLayout\(\)/);
 // V0.34.35：商品清單也用共用兩列工具區；商品由 ERP 建立，沒有新增按鈕。
 assert.match(item,/<ListTools search=/);assert.doesNotMatch(item,/DataViewToolbar|cy-md-toolbar|CheckFilter/);
 assert.match(item,/<FilterMenu label="分類"/);assert.match(item,/<FilterMenu label="標籤"/);
 assert.match(item,/<ResultRow key=\{row\.id\}/);
 assert.match(item,/<RecordActions\s+erp=\{compact \? null : erpMenu\}/);assert.doesNotMatch(item,/OverflowMenu/);
 assert.match(item,/修改網站欄位/);
 assert.match(item,/立即同步/);
 assert.doesNotMatch(item,/toggleActive|changeItemNumberRequest|新增商品/);
 assert.match(item,/<ActionBar><button type="button" className="cy-op-button primary"/);
});
test("conversion row uses one shared breakpoint, not the old 560px item stylesheet",()=>{
 assert.match(sheet,/cy-item-conversion-mini-row/);
 assert.match(sheet,/update\(index, "quantity"/);
 assert.match(sheetCss,/\.cy-item-conversion-mini-row\{display:grid/);
 assert.match(mobileCss,/\.cy-mobile-unit-conversion-row\{grid-template-columns:16px/);
 assert.doesNotMatch(itemCss,/@media \(max-width: 560px\)/);
});

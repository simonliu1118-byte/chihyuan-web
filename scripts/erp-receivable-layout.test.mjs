import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const r=["ReceivablesTab","ReceivableBills"].map(name=>readFileSync(`src/runtime/modules/finance/${name}.tsx`,"utf8")).join("\n");
const q=readFileSync("src/runtime/modules/ErpQueryRows.tsx","utf8");
const f=readFileSync("src/runtime/modules/finance/finance.css","utf8");
test("receivable shows customers on the left and the bills of one customer on the right",()=>{
 assert.match(r,/className="cy-md" data-pane=\{pane\.pane\}/);
 assert.match(r,/<ResultRow key=\{row\.code\} lead=\{row\.code\} leadKind="customer"/);
 assert.match(r,/<ReceivableBills key=\{selected\.code\}/);
 assert.match(r,/<ListTable label=\{code \+ " 結帳單"\}/);
 assert.match(r,/tableMode="shared"/);
 for(const name of ["結帳單號","日期","業務員","發票號碼","應收帳款","應收稅額","未收帳款","憑證"])assert.ok(r.includes(`"${name}"`),name);
});
test("shared ERP rows retain pagination, vouchers and original adaptive default",()=>{
 assert.match(q,/tableMode="adaptive"/);
 assert.match(q,/\{compact \? <CompactTable label=\{label\}/);
 assert.match(r,/compact \? <ErpQueryRows label=\{code \+ " 結帳單"\}/);
 assert.match(q,/const size=25/);
 assert.match(r,/parseErpOrderNo\(no\)/);
 assert.match(r,/setOpenOrder\(orderNo\)/);
});
test("receivable amounts stay on one line",()=>{
 assert.match(f,/\.cy-finance-bills td\{white-space:nowrap\}/);
 assert.match(r,/className=\{money\(index\) \? "cy-num"/);
});

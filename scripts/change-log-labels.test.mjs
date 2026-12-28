import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
const root=new URL("../",import.meta.url);
const source=readFileSync(new URL("../src/runtime/modules/change-log-labels.ts",import.meta.url),"utf8");
// Several labels share a line in the map, so match every quoted key, not only the first per line.
const vocabulary=new Set([...source.matchAll(/"([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)"\s*:/g)].map(m=>m[1]));
const actions=new Set();
function walk(relative){
 for(const item of readdirSync(new URL(relative,root),{withFileTypes:true})){
  const path=join(relative,item.name);
  if(item.isDirectory()){if(!path.includes("acceptance"))walk(path);continue;}
  if(!item.name.endsWith(".ts"))continue;
  const text=readFileSync(new URL(path.replaceAll("\\","/"),root),"utf8");
  for(const m of text.matchAll(/\baction\s*:\s*["']([a-z][a-z0-9_]+(?:\.[a-z0-9_]+)+)["']/g))actions.add(m[1]);
 }
}
walk("worker");
const variableActions=[
 "sales_work_order.erp.filled","sales_work_order.erp.corrected",
 "sales_work_order.waiting_stock","sales_work_order.picked","sales_work_order.shipped",
 "sales_work_order.voided","work_log.review.submitted","work_log.review.withdrawn",
 // Written once by hand in production (switching an old log to unscored), not by the worker.
 "work_log.scoring.changed",
 "defect.reopened","defect.resolved",
];
test("all worker audit action literals and dynamic action choices have Chinese labels",()=>{
 const missing=[...new Set([...actions,...variableActions])].filter(code=>!vocabulary.has(code));
 assert.deepEqual(missing,[], "未翻譯 Audit 動作："+missing.join(", "));
});
test("admin/customer shared list is human readable, not raw audit columns",()=>{
 const text=readFileSync(new URL("../src/runtime/modules/AuditOperationalPage.tsx",import.meta.url),"utf8");
 assert.match(text,/auditSentence\(item,\s*lookups\)/);
 assert.match(text,/role==="SUPER_ADMIN"/);
 assert.match(text,/<ChangeLogList role=\{role\}/);
});

test("ERP query display is server-gated and every Audit row is a single-line sentence",()=>{
 const query=readFileSync(new URL("../worker/audit/audit-service.ts",import.meta.url),"utf8");
 const route=readFileSync(new URL("../worker/http/settings-audit-routes.ts",import.meta.url),"utf8");
 const page=readFileSync(new URL("../src/runtime/modules/AuditOperationalPage.tsx",import.meta.url),"utf8");
 const styles=readFileSync(new URL("../src/app.css",import.meta.url),"utf8");
 assert.match(query,/ae\.entity_type <> 'erp_item_query'/);
 assert.match(query,/ae\.action <> 'erp_item_query\.created'/);
 assert.match(route,/role === "SUPER_ADMIN" && query\.includeErpQueries/);
 // V0.10.10: ERP rows are a module choice only Super Admin gets; one table line per change, oldest first.
 assert.match(page,/role==="SUPER_ADMIN"\?moduleOptions:moduleOptions\.filter/);
 assert.match(page,/includeErpQueries:value===ERP_MODULES/);
 assert.match(page,/formatDateTimeSeconds\(item\.occurredAt\)/);
 assert.match(page,/const rows=events;/);
 assert.match(page,/period:"today"/);
 assert.match(page,/item\.actor\?formatPerson\(item\.actor\):"系統"/);
 assert.match(page,/<ExpandToggle /);
 assert.match(styles,/\.cy-change-log-sub \.cy-sheet-value\{padding:1px 8px;font-size:var\(--cy-fs-xs\)/);
 assert.doesNotMatch(source,/entityLabel\(event\.entityType\) \+ " #"/);
});

test("the scoring change on a work log reads in Chinese, action and field",()=>{
 assert.match(source,/"work_log\.scoring\.changed":"計分設定變更"/);
 assert.match(source,/scoringEnabled:"計分"/);
});
test("the daily summary of automatic ERP queries reads as one sentence with a count per query type",async()=>{
 const output=await build({entryPoints:["src/runtime/modules/change-log-labels.ts"],bundle:true,write:false,platform:"node",format:"esm"});
 const {auditSentence}=await import("data:text/javascript;base64,"+Buffer.from(output.outputFiles[0].text).toString("base64"));
 const event={id:1,action:"erp_item_query.daily_summary",entityType:"erp_item_query",entityKey:"2026-12-28",actor:null,occurredAt:"2026-12-28T15:59:59.000Z",
  before:null,after:null,statusFrom:null,statusTo:null,metadata:{date:"2026-12-28",total:308,counts:{ITEM_NO:300,ITEM_SYNC:8}}};
 assert.equal(auditSentence(event,{}),"ERP 自動同步成功 308 次：商品 300、ERP 商品全量同步 8");
});

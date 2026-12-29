// V0.34.3 門市訂購 → 加入叫貨單: add/merge/reject, permission, send auto-advance, link removal, migration + backup wiring.
import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {build} from "esbuild";
const load=async f=>import("data:text/javascript;base64,"+Buffer.from((await build({entryPoints:[f],bundle:true,write:false,platform:"node",format:"esm"})).outputFiles[0].text).toString("base64"));
const {handleStoreRoute}=await load("worker/http/store-routes.ts");
const {handleOrderingRoute}=await load("worker/http/ordering-routes.ts");
const read=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
function fixture(role="SUPER_ADMIN",grants=[]){
 const sql=new DatabaseSync(":memory:");
 sql.exec("PRAGMA foreign_keys=ON");
 for(const file of readdirSync(new URL("../migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort())sql.exec(read("migrations/"+file));
 const t="2026-10-21T00:00:00Z";
 sql.prepare("INSERT INTO app_members(identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("test-link","9999","測試員工甲",1,t,t);
 for(const g of grants)sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at) VALUES(1,?,1,?)").run(g,t);
 const db={
  prepare(query){let bind=[];const s=sql.prepare(query);const exec=()=>({results:s.all(...bind),meta:{changes:sql.prepare("SELECT changes() n").get().n,last_row_id:sql.prepare("SELECT last_insert_rowid() n").get().n}});
   return {bind(...params){bind=params;return this},async first(){return exec().results[0]??null},async all(){return exec()},async run(){return exec()},execute:exec}
  },
  async batch(stmts){sql.exec("BEGIN");try{const out=stmts.map(s=>s.execute());sql.exec("COMMIT");return out}catch(e){sql.exec("ROLLBACK");throw e}}
 };
 const principal={workspaceId:"workspace-test",employeeId:"test-link",employeeNo:"9999",displayName:"測試員工甲",workspaceRole:role,isIdentityAdmin:false,emailVerified:true,isWorkspaceSuperAdmin:role==="SUPER_ADMIN",credentialVersion:1,employeeRevision:1};
 const env={DB:db,IDENTITY_APPLICATION_ID:"APP_TEST",IDENTITY_WORKSPACE_ID:"workspace-test",IDENTITY:{async fetch(){return Response.json({principal,session:{expiresAt:"2999-01-01T00:00:00Z"}})}}};
 const mk=(base,handler)=>async(path,method="GET",json)=>{const req=new Request("https://acceptance.test/api/business/"+base+path,{method,headers:{cookie:"cyweb_identity_session=cyid_"+"a".repeat(64),"content-type":"application/json"},body:json===undefined?undefined:JSON.stringify(json)});const res=await handler(req,env,"link-test");return {status:res.status,body:await res.json()}};
 return {sql,store:mk("store",handleStoreRoute),ordering:mk("ordering",handleOrderingRoute)};
}
const key=()=>crypto.randomUUID();
const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.body));return r.body.data};
const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const create=async(f,over={})=>ok(await f.store("/orders","POST",{requestKey:key(),orderDate:today(),customerName:"王",honorific:"MS",phone:"0912345678",mobile:"",lineName:"",deposit:0,note:"",
 lines:[{itemCode:"T001",itemName:"測試品名甲",quantity:2,unitPrice:100},{itemCode:"",itemName:"無品號品",quantity:3,unitPrice:50},{itemCode:"T003",itemName:"測試品名丙",quantity:1,unitPrice:10}],...over}));
const source=async(f,name)=>(ok(await f.ordering("/sources"))).find(s=>s.name===name).id;
const add=(f,o,sourceId,lineIds,over={})=>f.store("/orders/"+o.id+"/ordering","POST",{requestKey:key(),sourceId,lineIds,expectedVersion:o.version,...over});
const draftOf=(f,sid)=>f.sql.prepare("SELECT * FROM ordering_orders WHERE source_id=? AND status='DRAFT'").get(sid);
const linesOf=(f,orderId)=>f.sql.prepare("SELECT * FROM ordering_lines WHERE order_id=? ORDER BY sort_order,id").all(orderId);
const send=async(f,orderId)=>{const o=ok(await f.ordering("/orders/"+orderId));return f.ordering("/orders/"+orderId+"/send","POST",{expectedVersion:o.version})};
const storeOrder=(f,id)=>ok(f.store("/orders/"+id));

test("adding creates the draft and new lines with the 客人 數量 note and records links and history",async()=>{
 const f=fixture();try{
  const o=await create(f),sid=await source(f,"台北");
  const updated=ok(await add(f,o,sid,[o.lines[0].id,o.lines[1].id]));
  assert.equal(updated.version,o.version,"adding is not a content change of the 門市訂購");assert.equal(updated.status,"REGISTERED");
  const draft=draftOf(f,sid),lines=linesOf(f,draft.id);
  assert.equal(lines.length,2);
  assert.deepEqual(lines.map(l=>[l.item_code,l.item_name,l.quantity_text,l.quantity,l.note]),[["T001","測試品名甲","2",2,"王'sm 2".replace("'sm","'s")],["","無品號品","3",3,"王's 3"]]);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM store_order_ordering_links WHERE store_order_id=?").get(o.id).n,2);
  const state=ok(await f.store("/orders/"+o.id+"/ordering-links")).lines;
  assert.deepEqual(state.map(l=>[l.linked,l.sourceName]),[[true,"台北"],[true,"台北"],[false,""]]);
  const hist=ok(await f.store("/orders/"+o.id+"/history")).rows;
  assert(hist.some(h=>h.kind==="加入叫貨單"&&h.reason==="加入叫貨單（台北）"));
  assert.equal(f.sql.prepare("SELECT source_id FROM ordering_item_last_source WHERE item_code='T001'").get().source_id,sid);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_events WHERE action IN ('ordering.store_order_added','store_order.ordering_linked')").get().n,2);
 }finally{f.sql.close()}
});
test("same item merges quantity and appends the note with 、; an unrelated line is inserted",async()=>{
 const f=fixture();try{
  const sid=await source(f,"台北");
  const a=await create(f),b=await create(f,{customerName:"李",honorific:"",lines:[{itemCode:"T001",itemName:"測試品名甲",quantity:5,unitPrice:100},{itemCode:"",itemName:"無品號品",quantity:1,unitPrice:50}]});
  ok(await add(f,a,sid,[a.lines[0].id,a.lines[1].id]));
  ok(await add(f,b,sid,b.lines.map(l=>l.id)));
  const lines=linesOf(f,draftOf(f,sid).id);
  assert.equal(lines.length,2,"merged into the two existing lines");
  assert.deepEqual(lines.map(l=>[l.quantity,l.quantity_text,l.note]),[[7,"7","王's 2、李 5"],[4,"4","王's 3、李 1"]]);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM ordering_orders WHERE source_id=?").get(sid).n,1);
  assert.equal(f.sql.prepare("SELECT version FROM ordering_orders WHERE source_id=?").get(sid).version,2,"creating the draft is version 1, each later add bumps it once");
  // A closed line is never merged into.
  const c=await create(f,{customerName:"張",lines:[{itemCode:"T001",itemName:"測試品名甲",quantity:1,unitPrice:1}]});
  f.sql.prepare("UPDATE ordering_lines SET closed_as='CANCELLED' WHERE item_code='T001'").run();
  ok(await add(f,c,sid,[c.lines[0].id]));assert.equal(linesOf(f,draftOf(f,sid).id).filter(l=>l.item_code==="T001").length,2);
 }finally{f.sql.close()}
});
test("two selected lines of the same item merge into one new line",async()=>{
 const f=fixture();try{
  const sid=await source(f,"台北"),o=await create(f,{lines:[{itemCode:"T001",itemName:"甲",quantity:1,unitPrice:1},{itemCode:"T001",itemName:"甲",quantity:2,unitPrice:1}]});
  ok(await add(f,o,sid,o.lines.map(l=>l.id)));
  const lines=linesOf(f,draftOf(f,sid).id);assert.equal(lines.length,1);assert.deepEqual([lines[0].quantity,lines[0].note],[3,"王's 1、王's 2"]);
 }finally{f.sql.close()}
});
test("a merged note over 300 characters is rejected and nothing is written",async()=>{
 const f=fixture();try{
  const sid=await source(f,"台北"),a=await create(f,{customerName:"甲".repeat(40)});
  ok(await add(f,a,sid,[a.lines[0].id]));
  const draft=draftOf(f,sid);f.sql.prepare("UPDATE ordering_lines SET note=? WHERE order_id=?").run("字".repeat(295),draft.id);
  const b=await create(f,{customerName:"乙"});
  const r=await add(f,b,sid,[b.lines[0].id]);
  assert.equal(r.status,422);assert.match(r.body.error.message,/超過 300 字/);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM store_order_ordering_links WHERE store_order_id=?").get(b.id).n,0);
  assert.equal(f.sql.prepare("SELECT quantity FROM ordering_lines WHERE order_id=?").get(draft.id).quantity,2);
 }finally{f.sql.close()}
});
test("duplicates, stale version, closed or past-ordered orders and unknown input are rejected",async()=>{
 const f=fixture();try{
  const sid=await source(f,"台北"),o=await create(f);
  ok(await add(f,o,sid,[o.lines[0].id]));
  assert.equal((await add(f,o,sid,[o.lines[0].id])).status,409,"already added");
  assert.equal((await add(f,o,sid,[o.lines[1].id],{expectedVersion:o.version+5})).status,409);
  assert.equal((await add(f,o,sid,[])).status,422);assert.equal((await add(f,o,sid,[999999])).status,422);assert.equal((await add(f,o,999999,[o.lines[1].id])).status,422);
  const hidden=await source(f,"永全");f.sql.prepare("UPDATE ordering_sources SET is_active=0 WHERE id=?").run(hidden);assert.equal((await add(f,o,hidden,[o.lines[1].id])).status,422);
  const retry=(await add(f,o,sid,[o.lines[2].id],{requestKey:"retry-key-0001"}));assert.equal(retry.status,200);
  const lines=linesOf(f,draftOf(f,sid).id).length;
  assert.equal((await add(f,o,sid,[o.lines[2].id],{requestKey:"retry-key-0001"})).status,200,"same request key is idempotent");assert.equal(linesOf(f,draftOf(f,sid).id).length,lines);
  const p=await create(f);ok(await f.store("/orders/"+p.id+"/status","POST",{action:"advance",callResult:"ORDERED",milestoneDate:today(),expectedVersion:p.version,requestKey:key()}));
  assert.equal((await add(f,{...p,version:p.version+1},sid,[p.lines[0].id])).status,409,"past 訂購");
  const c=await create(f);ok(await f.store("/orders/"+c.id+"/status","POST",{action:"cancel",reasonKind:"顧客取消",expectedVersion:c.version,requestKey:key()}));
  assert.equal((await add(f,{...c,version:c.version+1},sid,[c.lines[0].id])).status,409,"cancelled");
 }finally{f.sql.close()}
});
test("the 叫貨 grant is required on top of 門市訂購",async()=>{
 const f=fixture("USER",["STORE_CUSTOMER_ORDERS"]);try{
  const o=await create(f);
  assert.equal((await f.store("/orders/"+o.id+"/ordering-links")).status,403);
  assert.equal((await f.store("/orders/"+o.id+"/ordering","POST",{requestKey:key(),sourceId:1,lineIds:[o.lines[0].id],expectedVersion:o.version})).status,403);
  f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at) VALUES(1,'ORDERING',1,'2026-10-21T00:00:00Z')").run();
  assert.equal((await f.store("/orders/"+o.id+"/ordering-links")).status,200);
 }finally{f.sql.close()}
});
test("sending auto-registers 已叫貨 only when every line is on a sent 叫貨單 (single source)",async()=>{
 const f=fixture();try{
  const sid=await source(f,"台北"),o=await create(f);
  ok(await add(f,o,sid,o.lines.map(l=>l.id)));
  const draft=draftOf(f,sid);
  ok(await send(f,draft.id));
  const sent=f.sql.prepare("SELECT sent_at FROM ordering_orders WHERE id=?").get(draft.id).sent_at;
  const after=ok(await f.store("/orders/"+o.id));
  assert.equal(after.status,"ORDERED");assert.equal(after.callResult,"ORDERED");assert.equal(after.dates.ORDERED,new Date(Date.parse(sent)+8*3600000).toISOString().slice(0,10));
  assert.equal(after.version,o.version+1);
  const hist=ok(await f.store("/orders/"+o.id+"/history")).rows;
  assert(hist.some(h=>h.kind==="自動登記叫貨"&&h.reason==="叫貨單送出，自動登記已叫貨"));
  assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_events WHERE action='store_order.auto_ordered'").get().n,1);
 }finally{f.sql.close()}
});
test("two sources need both sent; partial linkage never auto-registers",async()=>{
 const f=fixture();try{
  const a=await source(f,"台北"),b=await source(f,"台中"),o=await create(f),p=await create(f);
  ok(await add(f,o,a,[o.lines[0].id,o.lines[1].id]));ok(await add(f,o,b,[o.lines[2].id]));
  ok(await send(f,draftOf(f,a).id));
  assert.equal(ok(await f.store("/orders/"+o.id)).status,"REGISTERED","台中 draft still unsent");
  ok(await send(f,draftOf(f,b).id));
  const after=ok(await f.store("/orders/"+o.id));assert.equal(after.status,"ORDERED");
  const latest=f.sql.prepare("SELECT max(date(sent_at,'+8 hours')) d FROM ordering_orders WHERE status='SENT'").get().d;assert.equal(after.dates.ORDERED,latest);
  // p: only 2 of 3 lines ever added -> sending never advances it.
  const c=await source(f,"洲美");ok(await add(f,p,c,[p.lines[0].id,p.lines[1].id]));ok(await send(f,draftOf(f,c).id));
  assert.equal(ok(await f.store("/orders/"+p.id)).status,"REGISTERED");
  assert.equal(f.sql.prepare("SELECT count(*) n FROM store_order_events WHERE order_id=? AND kind='自動登記叫貨'").get(p.id).n,0);
 }finally{f.sql.close()}
});
test("an order already 已叫貨 by hand, or cancelled, is left untouched by sending",async()=>{
 const f=fixture();try{
  const sid=await source(f,"台北"),m=await create(f),x=await create(f);
  ok(await add(f,m,sid,m.lines.map(l=>l.id)));ok(await add(f,x,sid,x.lines.map(l=>l.id)));
  const manual=ok(await f.store("/orders/"+m.id+"/status","POST",{action:"advance",callResult:"ORDERED",milestoneDate:today(),expectedVersion:m.version,requestKey:key()}));
  const cancelled=ok(await f.store("/orders/"+x.id+"/status","POST",{action:"cancel",reasonKind:"顧客取消",expectedVersion:x.version,requestKey:key()}));
  ok(await send(f,draftOf(f,sid).id));
  const m2=ok(await f.store("/orders/"+m.id));assert.equal(m2.version,manual.version);assert.equal(m2.dates.ORDERED,today());
  const x2=ok(await f.store("/orders/"+x.id));assert.equal(x2.status,"CANCELLED");assert.equal(x2.version,cancelled.version);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM store_order_events WHERE kind='自動登記叫貨'").get().n,0);
 }finally{f.sql.close()}
});
test("removing a draft line, deleting or voiding the draft drops the link so the line can be added again",async()=>{
 const f=fixture();try{
  const sid=await source(f,"台北"),o=await create(f);
  ok(await add(f,o,sid,[o.lines[0].id,o.lines[1].id]));
  let draft=draftOf(f,sid);const first=linesOf(f,draft.id)[0];
  ok(await f.ordering("/orders/"+draft.id+"/lines","POST",{expectedVersion:draft.version,operation:"delete",lineId:first.id}));
  assert.deepEqual(ok(await f.store("/orders/"+o.id+"/ordering-links")).lines.map(l=>l.linked),[false,true,false]);
  ok(await add(f,o,sid,[o.lines[0].id]));
  draft=draftOf(f,sid);ok(await f.ordering("/orders/"+draft.id+"/void","POST",{expectedVersion:draft.version}));
  assert.equal(f.sql.prepare("SELECT count(*) n FROM store_order_ordering_links").get().n,0);
  ok(await add(f,o,sid,o.lines.map(l=>l.id)));
  draft=draftOf(f,sid);const deleted=await f.ordering("/orders/"+draft.id,"DELETE",{expectedVersion:draft.version});assert.equal(deleted.status,200);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM store_order_ordering_links").get().n,0);
  // Editing the 門市訂購 rebuilds its lines: links go with them, the quantity already in a draft stays.
  ok(await add(f,o,sid,[o.lines[0].id]));
  const fresh=ok(await f.store("/orders/"+o.id));
  ok(await f.store("/orders/"+o.id,"PATCH",{requestKey:key(),expectedVersion:fresh.version,orderDate:fresh.orderDate,customerName:"王",honorific:"MS",phone:"0912345678",mobile:"",lineName:"",deposit:0,note:"改",lines:fresh.lines.map(l=>({...l}))}));
  assert.equal(f.sql.prepare("SELECT count(*) n FROM store_order_ordering_links").get().n,0);assert.equal(linesOf(f,draftOf(f,sid).id).length,1);
 }finally{f.sql.close()}
});
const remove=(f,o,lineId,over={})=>f.store("/orders/"+o.id+"/ordering/"+lineId,"DELETE",{requestKey:key(),expectedVersion:o.version,...over});
test("removing from a merged draft line subtracts the quantity, drops only that customer's note segment and allows re-adding",async()=>{
 const f=fixture();try{
  const sid=await source(f,"台北");
  const a=await create(f),b=await create(f,{customerName:"李",honorific:"",lines:[{itemCode:"T001",itemName:"測試品名甲",quantity:5,unitPrice:100}]});
  ok(await add(f,a,sid,[a.lines[0].id]));ok(await add(f,b,sid,[b.lines[0].id]));
  const draft=draftOf(f,sid);assert.equal(draft.version,2);
  ok(await remove(f,a,a.lines[0].id));
  let line=linesOf(f,draft.id);assert.equal(line.length,1);assert.deepEqual([line[0].quantity,line[0].quantity_text,line[0].note],[5,"5","李 5"]);
  assert.equal(draftOf(f,sid).version,3);
  assert.equal(ok(await f.store("/orders/"+a.id+"/ordering-links")).lines[0].linked,false);
  assert(ok(await f.store("/orders/"+a.id+"/history")).rows.some(h=>h.kind==="移除叫貨單"&&h.reason==="移除叫貨單（台北）"));
  assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_events WHERE action IN ('ordering.store_order_removed','store_order.ordering_unlinked')").get().n,2);
  ok(await add(f,a,sid,[a.lines[0].id]));line=linesOf(f,draft.id);assert.deepEqual([line[0].quantity,line[0].note],[7,"李 5、王's 2"]);
  // Removing the middle segment keeps the separators clean.
  const c=await create(f,{customerName:"張",lines:[{itemCode:"T001",itemName:"測試品名甲",quantity:1,unitPrice:1}]});
  ok(await add(f,c,sid,[c.lines[0].id]));ok(await remove(f,a,a.lines[0].id));
  line=linesOf(f,draft.id);assert.deepEqual([line[0].quantity,line[0].note],[6,"李 5、張's 1"]);
  // A second remove of the same line is rejected (nothing linked any more).
  assert.equal((await remove(f,a,a.lines[0].id)).status,409);
 }finally{f.sql.close()}
});
test("removing the only contribution deletes the 叫貨 line; a sent 叫貨單 cannot be removed from; stale version and permission are enforced",async()=>{
 const f=fixture();try{
  const sid=await source(f,"台北"),o=await create(f);
  ok(await add(f,o,sid,o.lines.map(l=>l.id)));
  const draft=draftOf(f,sid);
  ok(await remove(f,o,o.lines[0].id));assert.equal(linesOf(f,draft.id).length,2);
  assert.equal((await remove(f,o,o.lines[1].id,{expectedVersion:o.version+3})).status,409);
  ok(await send(f,draft.id));
  const r=await remove(f,o,o.lines[1].id);assert.equal(r.status,409);assert.match(r.body.error.message,/已送出/);
  assert.equal(linesOf(f,draft.id).length,2);
 }finally{f.sql.close()}
 const g=fixture("USER",["STORE_CUSTOMER_ORDERS"]);try{
  const o=await create(g);assert.equal((await remove(g,o,o.lines[0].id)).status,403);
 }finally{g.sql.close()}
});
test("0113 migration, backup columns, validators and docs agree",()=>{
 const migrations=readdirSync(new URL("../migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort();
 assert.equal(migrations.at(-1),"0126_erp_missing_reviews_finance_settings.sql");
 assert.match(read("worker/backup/portable-backup.ts"),/CURRENT_MIGRATION = "0126_erp_missing_reviews_finance_settings"/);
 assert.match(read("worker/backup/schema-columns.ts"),/"store_order_ordering_links":/);
 assert.match(read("scripts/validate_d1_local.py"),/0113_store_order_ordering_links\.sql/);
 assert.match(read("scripts/validate_schema.py"),/store_order_ordering_links/);
 for(const doc of ["BACKUP_ARCHITECTURE","CANONICAL_DATA_MODEL","FINAL_DATA_DICTIONARY","API_CONTRACT","STORE_CUSTOMER_ORDERS","ORDERING_MODULE"])assert.match(read("docs/architecture/"+doc+".md"),/store_order_ordering_links|加入叫貨單/);
 assert.match(read("CHANGELOG.md"),/## CY Web V0\.34\.3 /);
 assert.match(read("CHANGELOG.md"),/## CY Web V0\.34\.3 /,"0113 shipped in V0.34.3");
});
test("UI: the 操作 column offers 加入叫貨單 only with the 叫貨 grant, and the dialog follows the dialog rules",()=>{
 const page=read("src/runtime/modules/StorePage.tsx"),orders=read("src/runtime/modules/StoreCustomerOrders.tsx"),dialog=read("src/runtime/modules/StoreOrderingLinkDialog.tsx");
 assert.match(page,/canOrdering=\{allowedModules\.has\("ORDERING"\)\}/);
 assert.match(orders,/canOrdering\?<IconButton variant="table" icon=\{Icons\.add\} label="加入叫貨單"/);
 assert.match(orders,/rowActionsWidth\(canOrdering\?5:4\)/);
 assert.match(dialog,/size="medium" showCloseButton=\{false\}/);
 assert.match(dialog,/>取消<\/button>[\s\S]*?>加入<\/button>/);
 assert.match(dialog,/icon=\{Icons\.remove\} tone="danger"/);assert.match(dialog,/useConfirmation/);
});
test("UI: the dialog's table keeps its own row padding and centring whichever stylesheet loads last",()=>{
 // .cy-ordering-grid td (padding:0, vertical-align:top) lives in another lazily loaded file, so these rules need two classes.
 const css=read("src/runtime/modules/store.css");
 assert.match(css,/\.cy-ordering-grid\.cy-store-ordering-link-table td\{padding:4px 8px;[^}]*vertical-align:middle\}/);
 assert.match(css,/\.cy-store-ordering-link-table \.cy-f-check\{[^}]*min-height:32px/);
 assert.doesNotMatch(css,/^\s*\.cy-store-ordering-link-table (?:td|th)\{/m);
});

// One protected Store route regression suite owns these adjacent business-module checks.
// Keep the stocktake tests in the existing Runtime Check list without changing governance workflows.
import "./store-stocktake.test.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {build} from "esbuild";
const compiled=await build({entryPoints:["worker/http/ordering-routes.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {handleOrderingRoute}=await import("data:text/javascript;base64,"+Buffer.from(compiled.outputFiles[0].text).toString("base64"));
function fixture(role="SUPER_ADMIN"){
 const sql=new DatabaseSync(":memory:");
 const queries=[];
 sql.exec("PRAGMA foreign_keys=ON");
 for(const file of readdirSync(new URL("../migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort())sql.exec(readFileSync(new URL("../migrations/"+file,import.meta.url),"utf8"));
 const t="2026-10-21T00:00:00Z";
 sql.prepare("INSERT INTO app_members(identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("test-ordering","9999","測試員工甲",1,t,t);
 const db={
  prepare(query){queries.push(query);let bind=[];const s=sql.prepare(query);const exec=()=>({results:s.all(...bind),meta:{changes:sql.prepare("SELECT changes() n").get().n,last_row_id:sql.prepare("SELECT last_insert_rowid() n").get().n}});
   return {bind(...params){bind=params;return this},async first(){return exec().results[0]??null},async all(){return exec()},async run(){return exec()},execute:exec}
  },
  async batch(stmts){sql.exec("BEGIN");try{const out=stmts.map(s=>s.execute());sql.exec("COMMIT");return out}catch(e){sql.exec("ROLLBACK");throw e}}
 };
 const principal={workspaceId:"workspace-test",employeeId:"test-ordering",employeeNo:"9999",displayName:"測試員工甲",workspaceRole:role,
 isIdentityAdmin:false,emailVerified:true,isWorkspaceSuperAdmin:role==="SUPER_ADMIN",credentialVersion:1,employeeRevision:1};
 const env={DB:db,IDENTITY_APPLICATION_ID:"APP_TEST",IDENTITY_WORKSPACE_ID:"workspace-test",IDENTITY:{async fetch(){return Response.json({principal,session:{expiresAt:"2999-01-01T00:00:00Z"}})}}};
 const call=async(path,method="GET",json)=>{const req=new Request("https://acceptance.test/api/business/ordering"+path,{method,headers:{cookie:"cyweb_identity_session=cyid_"+"a".repeat(64),"content-type":"application/json"},body:json===undefined?undefined:JSON.stringify(json)});const res=await handleOrderingRoute(req,env,"ordering-test");return {status:res.status,body:await res.json()}};
 return {sql,call,queries,db};
}
test("permission gate and idempotent source seed",async()=>{
 const denied=fixture("USER");try{assert.equal((await denied.call("/sources")).status,403)}finally{denied.sql.close()}
 const {sql,call}=fixture();try{
  const first=await call("/sources");assert.equal(first.status,200,JSON.stringify(first.body));assert.equal(first.body.data.length,21);assert.ok(!first.body.data.some(x=>x.name==="其他"));
  assert.equal((await call("/sources")).body.data.length,21);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM ordering_sources").get().n,21);
  assert.equal(first.body.data.find(x=>x.name==="東昇").conditions,"滿$5000免運費");
 }finally{sql.close()}
});
test("draft saves one row, conflicts on stale version, and send locks header and all line mutations",async()=>{
 const {sql,call}=fixture();try{
  const sources=(await call("/sources")).body.data;
  const source=sources.find(x=>x.name==="台中");
  let o=(await call("/orders","POST",{sourceId:source.id,plannedSendDate:"2026-10-22"})).body.data;
  assert.equal(o.status,"DRAFT");assert.equal(o.version,1);
  let save=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:1,operation:"save",line:{itemCode:"T001",itemName:"測試品名甲",quantityText:"2箱",vendorItemCode:"A1"}});
  assert.equal(save.status,200,JSON.stringify(save.body));o=save.body.data;assert.equal(o.lines[0].quantity,2);assert.equal(o.lines[0].unit,"箱");
  assert.equal(o.lines[0].vendorItemName,"測試品名甲");
  const stale=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:1,operation:"save",lineId:o.lines[0].id,line:{quantityText:"3"}});
  assert.equal(stale.status,409);assert.equal(stale.body.error.code,"ORDERING_VERSION_CONFLICT");
  let sent=await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version});assert.equal(sent.status,200,JSON.stringify(sent.body));
  assert.equal(sent.body.data.revision,1);o=sent.body.data;
  const auditBefore=sql.prepare("SELECT COUNT(*) n FROM audit_events").get().n;
  for(const input of [
   {operation:"save",lineId:o.lines[0].id,line:{quantityText:"3"}},
   {operation:"save",line:{itemName:"不應新增",quantityText:"1"}},
   {operation:"delete",lineId:o.lines[0].id},
   {operation:"save",lineId:o.lines[0].id,line:{sortOrder:999}},
  ]){
   const blocked=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,...input});
   assert.equal(blocked.status,409);assert.match(blocked.body.error.message,/唯讀/);
  }
  const blockedHeader=await call("/orders/"+o.id,"PATCH",{expectedVersion:o.version,note:"不應變更",plannedSendDate:"2026-10-23"});
  assert.equal(blockedHeader.status,409);
  const persisted=(await call("/orders/"+o.id)).body.data;
  assert.equal(persisted.lines.length,1);assert.equal(persisted.lines[0].quantity,2);
  assert.equal(persisted.version,o.version);assert.equal(persisted.revision,1);assert.equal(persisted.note,"");
  assert.equal(persisted.plannedSendDate,"2026-10-22");
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM audit_events").get().n,auditBefore);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM ordering_revisions").get().n,0);
  const unchanged=await call("/orders/"+o.id,"PATCH",{expectedVersion:o.version,note:o.note,plannedSendDate:o.plannedSendDate});
  assert.equal(unchanged.status,409,"sent orders reject even a stale editor's no-op PATCH");
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM ordering_revisions").get().n,0);
 }finally{sql.close()}
});
test("manual vendor memory is reused, ERP sales item fills blanks and source disable preserves history",async()=>{
 const {sql,call}=fixture();try{
  const sources=(await call("/sources")).body.data;
  const vendor=sources.find(x=>x.name==="永全"),sourceId=vendor.id;
  sql.prepare("INSERT INTO erp_sales_items(item_code,item_name,unit,updated_at) VALUES(?,?,?,?)").run("CODE01","測試品名甲","箱","2026-10-21T00:00:00Z");
  let o=(await call("/orders","POST",{sourceId})).body.data;
  const first=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemCode:"CODE01",itemName:"測試品名甲",quantityText:"1",vendorItemCode:"V01",vendorItemName:"測試廠商品名甲"},final:true});
  assert.equal(first.status,200,JSON.stringify(first.body));
  o=first.body.data;assert.equal(o.lines[0].vendorItemName,"測試廠商品名甲");
  assert.equal((await call("/vendor-memory?sourceId="+sourceId+"&itemCode=CODE01")).body.data.vendor_item_name,"測試廠商品名甲");
  let other=(await call("/orders","POST",{sourceId})).body.data;
  other=(await call("/orders/"+other.id+"/lines","POST",{expectedVersion:other.version,line:{itemCode:"CODE01",itemName:"",vendorItemCode:"",vendorItemName:"",quantityText:"2"},final:true})).body.data;
  assert.equal(other.lines[0].itemName,"測試品名甲");assert.equal(other.lines[0].unit,"箱");
  assert.equal(other.lines[0].vendorItemCode,"V01");assert.equal(other.lines[0].vendorItemName,"測試廠商品名甲");
  assert.equal((await call("/sources/"+sourceId,"PATCH",{isActive:false})).status,422,"populated drafts cannot be stranded by hiding");
  const sentFirst=await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version});
  const sentSecond=await call("/orders/"+other.id+"/send","POST",{expectedVersion:other.version});
  assert.equal(sentFirst.status,200,JSON.stringify(sentFirst.body));
  assert.equal(sentSecond.status,200,JSON.stringify(sentSecond.body));
  assert.equal((await call("/sources/"+sourceId,"PATCH",{isActive:false})).status,200);
  assert.equal((await call("/orders/"+o.id)).status,200,"inactive source must retain history");
 }finally{sql.close()}
});
test("autosave while typing neither fills nor remembers; a changed key drops the values it brought",async()=>{
 const {sql,call}=fixture();try{
  const vendor=(await call("/sources")).body.data.find(x=>x.name==="永全");
  sql.prepare("INSERT INTO erp_sales_items(item_code,item_name,unit,updated_at) VALUES(?,?,?,?)").run("CODE01","測試品名甲","箱","2026-10-21T00:00:00Z");
  sql.prepare("INSERT INTO ordering_vendor_items(source_id,key_type,item_key,vendor_item_code,vendor_item_name,updated_at) VALUES(?,?,?,?,?,?)").run(vendor.id,"CODE","CODE01","V01","測試廠商品名甲","2026-10-21T00:00:00Z");
  let o=(await call("/orders","POST",{sourceId:vendor.id})).body.data;
  // Half-typed code: nothing is pulled in.
  let r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemCode:"CODE0",quantityText:"1"}});
  assert.equal(r.status,200,JSON.stringify(r.body));o=r.body.data;const id=r.body.data.savedLineId;
  assert.equal(o.lines[0].vendorItemCode,"");assert.equal(o.lines[0].itemName,"");
  // Committed: ERP and vendor memory fill the blanks.
  r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,lineId:id,line:{itemCode:"CODE01"},final:true});o=r.body.data;
  assert.equal(o.lines[0].itemName,"測試品名甲");assert.equal(o.lines[0].unit,"箱");
  assert.equal(o.lines[0].vendorItemCode,"V01");assert.equal(o.lines[0].vendorItemName,"測試廠商品名甲");
  // The code is changed again: what CODE01 brought goes with it.
  r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,lineId:id,line:{itemCode:"CODE02"}});o=r.body.data;
  assert.equal(o.lines[0].itemName,"");assert.equal(o.lines[0].vendorItemCode,"");assert.equal(o.lines[0].vendorItemName,"");assert.equal(o.lines[0].vendorNameFollows,true);
  // Typing a vendor code without committing is not remembered; committing it is.
  r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,lineId:id,line:{itemName:"測試品名乙",vendorItemCode:"V0"}});o=r.body.data;
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM ordering_vendor_items WHERE item_key='CODE02'").get().n,0);
  r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,lineId:id,line:{vendorItemCode:"V02"},final:true});o=r.body.data;
  assert.equal(sql.prepare("SELECT vendor_item_code c FROM ordering_vendor_items WHERE item_key='CODE02'").get().c,"V02");
  // Clearing a vendor code on a saved line clears it rather than restoring it.
  r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,lineId:id,line:{vendorItemCode:""},final:true});o=r.body.data;
  assert.equal(o.lines[0].vendorItemCode,"");
  // A cleared 單位 stays cleared: later saves of other fields never pull the ERP unit back.
  r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemCode:"CODE01",quantityText:"100"},final:true});o=r.body.data;
  const filled=o.lines.find(l=>l.id===r.body.data.savedLineId);assert.equal(filled.unit,"箱");
  r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,lineId:filled.id,line:{unit:""},final:true});o=r.body.data;
  assert.equal(o.lines.find(l=>l.id===filled.id).unit,"");
  r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,lineId:filled.id,line:{note:"測試"},final:true});o=r.body.data;
  assert.equal(o.lines.find(l=>l.id===filled.id).unit,"");
 }finally{sql.close()}
});
test("send drops emptied rows, names incomplete rows, and hiding needs a boolean",async()=>{
 const {sql,call}=fixture();try{
  const sources=(await call("/sources")).body.data;
  const regular=sources.find(x=>x.kind==="CN_REGULAR"),taichung=sources.find(x=>x.name==="台中");
  let o=(await call("/orders","POST",{sourceId:regular.id})).body.data;
  assert.equal((await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{section:"",itemName:"測試品名甲",quantityText:"1"}})).status,422,"定期中國貨 needs a block");
  // Explicit sortOrder: rows saved in the same millisecond would otherwise tie and fall back to random ids.
  for(const line of [{section:"SINGLE",sortOrder:1,itemName:"測試品名甲",quantityText:"1"},{section:"SINGLE",sortOrder:2,itemName:"測試品名乙"},{section:"BAG",sortOrder:3,itemName:"測試品名丙",quantityText:"2"}]){
   const r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line});assert.equal(r.status,200,JSON.stringify(r.body));o=r.body.data;
  }
  const bad=await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version});
  assert.equal(bad.status,422);assert.match(bad.body.error.message,/針灸針－單支 第 2 列/);
  const second=o.lines.find(l=>l.itemName==="測試品名乙");
  o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,lineId:second.id,line:{itemName:""}})).body.data;
  const sent=await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version});
  assert.equal(sent.status,200,JSON.stringify(sent.body));assert.equal(sent.body.data.lines.length,2);
  assert.equal((await call("/sources/"+taichung.id,"PATCH",{isActive:"false"})).status,422);
  assert.equal(sql.prepare("SELECT is_active FROM ordering_sources WHERE id=?").get(taichung.id).is_active,1);
 }finally{sql.close()}
});
test("combined vendor overview groups draft lines without sending vendors",async()=>{
 const {sql,call}=fixture();try{
  const sources=(await call("/sources")).body.data;
  const a=sources.find(x=>x.name==="永全"),b=sources.find(x=>x.name==="東昇");
  for(const source of [a,b]){
   let draft=(await call("/orders","POST",{sourceId:source.id})).body.data;
   const added=await call("/orders/"+draft.id+"/lines","POST",{expectedVersion:draft.version,line:{itemCode:"SKU"+source.id,itemName:"測試品名甲",quantityText:"1箱"}});
   assert.equal(added.status,200,JSON.stringify(added.body));
  }
  const overview=await call("/vendors/overview");assert.equal(overview.status,200,JSON.stringify(overview.body));
  const first=overview.body.data.find(x=>x.sourceId===a.id);
  const second=overview.body.data.find(x=>x.sourceId===b.id);
  assert.equal(first.lines.length,1);assert.equal(first.lines[0].itemName,"測試品名甲");
  assert.equal(second.lines.length,1);
  assert.ok(first.orderId>0&&first.orderVersion>1);assert.equal(second.conditions,"滿$5000免運費");
  const changed=await call("/orders/"+first.orderId+"/lines","POST",{expectedVersion:first.orderVersion,operation:"save",lineId:first.lines[0].id,line:{quantityText:"2箱"}});
  assert.equal(changed.status,200,JSON.stringify(changed.body));
  const updated=(await call("/vendors/overview")).body.data.find(x=>x.sourceId===a.id);
  assert.equal(updated.lines[0].quantity,2);
  assert.equal((await call("/orders/"+first.orderId)).body.data.status,"DRAFT");
 }finally{sql.close()}
});
test("multiple receipts per order, repeated ERP number allowed, pending search and final status",async()=>{
 const {sql,call}=fixture();try{
  const sourceId=(await call("/sources")).body.data.find(s=>s.name==="台中").id;
  let order=(await call("/orders","POST",{sourceId})).body.data;
  order=(await call("/orders/"+order.id+"/lines","POST",{expectedVersion:order.version,line:{itemCode:"SKU001",itemName:"測試品名甲",quantityText:"3箱"}})).body.data;
  order=(await call("/orders/"+order.id+"/send","POST",{expectedVersion:order.version})).body.data;
  assert.equal((await call("/pending")).body.data.find(l=>l.orderId===order.id).remaining,3);
  for(const amount of [1,2]){
   const reply=await call("/orders/"+order.id+"/receipts","POST",{expectedVersion:order.version,erpPurchaseNo:"20261021001",receivedDate:"2026-10-21",lines:[{lineId:order.lines[0].id,quantity:amount}]});
   assert.equal(reply.status,200,JSON.stringify(reply.body));order=reply.body.data;
  }
  assert.equal(order.status,"CLOSED");assert.equal(order.lines[0].received,3);
  assert.equal(order.receipts.length,2);
  assert.ok(order.receipts.every(r=>r.erpPurchaseNo==="341A-20261021001"));
  assert.equal(order.receipts.reduce((n,r)=>n+r.lines[0].quantity,0),3);
  assert.equal((await call("/pending")).body.data.some(l=>l.orderId===order.id),false);
  const filtered=await call("/orders?q=20261021001&status=CLOSED&sourceId="+sourceId);
  assert.equal(filtered.status,200,JSON.stringify(filtered.body));assert.equal(filtered.body.data[0].id,order.id);
 }finally{sql.close()}
});
test("receipt performs multi-line update and settles shortages with correct status",async()=>{
 const {sql,call}=fixture();try{
  const id=(await call("/sources")).body.data.find(x=>x.name==="台北").id;
  let o=(await call("/orders","POST",{sourceId:id})).body.data;
  for(const itemName of ["測試品名甲","測試品名乙"]){
   o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemName,quantityText:"3",itemCode:itemName}})).body.data;
  }
  o=(await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version})).body.data;
  const r=await call("/orders/"+o.id+"/receipts","POST",{expectedVersion:o.version,erpPurchaseNo:"20261021001",receivedDate:"2026-10-21",lines:[{lineId:o.lines[0].id,quantity:2},{lineId:o.lines[1].id,quantity:3}]});
  assert.equal(r.status,200,JSON.stringify(r.body));o=r.body.data;assert.equal(o.status,"PARTIAL");
  assert.equal(o.lines[0].received,2);assert.equal(o.lines[1].received,3);
  o=(await call("/orders/"+o.id+"/close","POST",{expectedVersion:o.version,lineId:o.lines[0].id,closedAs:"SHORTAGE",reason:"測試缺貨"})).body.data;
  assert.equal(o.status,"CLOSED");
  assert.equal((await call("/pending")).body.data.length,0);
  assert.equal((await call("/orders/"+o.id+"/receipts","POST",{expectedVersion:o.version,erpPurchaseNo:"20260229001",receivedDate:"2026-10-21",lines:[{lineId:o.lines[0].id,quantity:1}]})).status,422);
 }finally{sql.close()}
});

test("batch receipt saves one ERP 進貨單 across orders of one source atomically",async()=>{
 const {sql,call}=fixture();try{
  const sources=(await call("/sources")).body.data,taipei=sources.find(x=>x.name==="台北").id,other=sources.find(x=>x.name!=="台北"&&x.isActive!==false).id;
  const make=async(sourceId,qty)=>{let o=(await call("/orders","POST",{sourceId})).body.data;
   o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemName:"批次品",quantityText:String(qty),itemCode:"BATCH1"}})).body.data;
   return (await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version})).body.data;};
  const a=await make(taipei,6),b=await make(taipei,50),c=await make(other,5);
  const pending=(await call("/pending")).body.data;assert.ok(pending.every(x=>x.sourceId&&x.orderVersion));
  // Too much for b: nothing is saved for a either.
  let r=await call("/receipts/batch","POST",{erpPurchaseNo:"20261130005",receivedDate:"2026-11-30",orders:[{orderId:a.id,expectedVersion:a.version,lines:[{lineId:a.lines[0].id,quantity:6}]},{orderId:b.id,expectedVersion:b.version,lines:[{lineId:b.lines[0].id,quantity:51}]}]});
  assert.equal(r.status,422);assert.equal((await call("/orders/"+a.id)).body.data.lines[0].received,0);
  // Different sources are refused.
  r=await call("/receipts/batch","POST",{erpPurchaseNo:"20261130005",receivedDate:"2026-11-30",orders:[{orderId:a.id,expectedVersion:a.version,lines:[{lineId:a.lines[0].id,quantity:1}]},{orderId:c.id,expectedVersion:c.version,lines:[{lineId:c.lines[0].id,quantity:1}]}]});
  assert.equal(r.status,422);
  r=await call("/receipts/batch","POST",{erpPurchaseNo:"20261130005",receivedDate:"2026-11-30",orders:[{orderId:a.id,expectedVersion:a.version,lines:[{lineId:a.lines[0].id,quantity:6}]},{orderId:b.id,expectedVersion:b.version,lines:[{lineId:b.lines[0].id,quantity:50}]}]});
  assert.equal(r.status,200,JSON.stringify(r.body));
  const [ra,rb]=r.body.data.orders;assert.equal(ra.status,"CLOSED");assert.equal(rb.status,"CLOSED");
  assert.equal(ra.receipts[0].erpPurchaseNo,rb.receipts[0].erpPurchaseNo);assert.equal(ra.version,a.version+1);
  // A stale version on any order rejects the whole batch.
  r=await call("/receipts/batch","POST",{erpPurchaseNo:"20261130006",receivedDate:"2026-11-30",orders:[{orderId:c.id,expectedVersion:c.version+5,lines:[{lineId:c.lines[0].id,quantity:1}]}]});
  assert.equal(r.status,409);
 }finally{sql.close()}
});

for(const kind of ["GENERAL","VENDOR"])test(`${kind}: vendor-only draft persists on reopen and can send without copying our item fields`,async()=>{
 const {sql,call,queries}=fixture();try{
  const source=(await call("/sources")).body.data.find(x=>x.kind===kind);
  let o=(await call("/orders","POST",{sourceId:source.id})).body.data;
  const saved=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{vendorItemCode:"TEST-V01",vendorItemName:"測試廠商品名",quantityText:"7",unit:"箱",note:"測試備註"}});
  assert.equal(saved.status,200,JSON.stringify(saved.body));o=saved.body.data;
  const id=o.savedLineId;assert.ok(Number.isSafeInteger(id)&&id>0);assert.equal(o.lines[0].id,id);
  assert.equal((await call("/orders?status=DRAFT&sourceId="+source.id)).body.data[0].id,o.id);
  queries.length=0;
  const reopened=(await call("/orders/"+o.id)).body.data;
  assert.equal(queries.filter(q=>q==="SELECT * FROM ordering_orders WHERE id=?").length,1);
  assert.equal(queries.some(q=>/ordering_receipt|ordering_revisions/.test(q)),false,"draft detail skips receipt/revision reads");
  assert.equal(reopened.lines.length,1);const line=reopened.lines[0];
  assert.equal(line.itemCode,"");assert.equal(line.itemName,"");assert.equal(line.vendorItemCode,"TEST-V01");
  assert.equal(line.vendorItemName,"測試廠商品名");assert.equal(line.quantity,7);assert.equal(line.unit,"箱");assert.equal(line.note,"測試備註");
  const updated=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,lineId:id,line:{note:"後續補的備註"}});
  assert.equal(updated.status,200);o=updated.body.data;assert.equal(o.savedLineId,id);assert.equal(o.lines.length,1);
  const sent=await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version});
  assert.equal(sent.status,200,JSON.stringify(sent.body));assert.equal(sent.body.data.status,"SENT");
  assert.equal(sent.body.data.lines[0].itemName,"");
  const pending=(await call("/pending")).body.data.find(l=>l.lineId===id);
  assert.equal(pending.vendorItemName,"測試廠商品名");assert.equal(pending.itemName,"");
  assert.equal((await call("/orders?history=1&q="+encodeURIComponent("測試廠商品名"))).body.data[0].id,o.id);
  assert.equal((await call("/orders?history=1&q=TEST-V01")).body.data[0].id,o.id);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM ordering_vendor_items").get().n,0,"no vendor memory is keyed by a fabricated own-item identity");
 }finally{sql.close()}
});

test("incomplete draft rows persist across reopen but incomplete orders cannot be sent",async()=>{
 const {sql,call}=fixture();try{
  const sources=(await call("/sources")).body.data;
  for(const kind of ["GENERAL","VENDOR","CN_REGULAR","CN_CUSTOM"]){
   const source=sources.find(s=>s.kind===kind);
   let o=(await call("/orders","POST",{sourceId:source.id})).body.data;
   const partial=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemCode:"A00302",quantityText:""}});
   assert.equal(partial.status,200,JSON.stringify(partial.body));o=partial.body.data;
   assert.equal(o.lines[0].itemCode,"A00302");
   assert.equal(o.lines[0].quantityText,"");
   assert.equal((await call("/orders/"+o.id)).body.data.lines[0].itemCode,"A00302");
   const noSend=await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version});
   assert.equal(noSend.status,422,"incomplete draft must not be sent");
   const blank=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{}});
   assert.equal(blank.status,422,"wholly empty rows are not stored");
   const changed=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,lineId:o.lines[0].id,line:{itemName:"測試品名",quantityText:"2"}});
   assert.equal(changed.status,200,JSON.stringify(changed.body));o=changed.body.data;
   assert.equal((await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version})).status,200);
  }
  const source=sources.find(s=>s.kind==="GENERAL");let o=(await call("/orders","POST",{sourceId:source.id})).body.data;
  o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemName:"測試品名",quantityText:"2"}})).body.data;
  const blank=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,lineId:o.lines[0].id,line:{itemName:""}});
  assert.equal(blank.status,200,"clearing a name is allowed while drafting");
  o=blank.body.data;
  assert.equal((await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version})).status,422,"cannot send without name");
 }finally{sql.close()}
});

test("receipt readback failure preserves committed data and returns reconciliation code",async()=>{
 const {sql,call,db}=fixture();
 const originalPrepare=db.prepare;
 const originalError=console.error;
 const logs=[];
 try{
  const source=(await call("/sources")).body.data.find(x=>x.name==="台中");
  let o=(await call("/orders","POST",{sourceId:source.id})).body.data;
  o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemName:"測試品名甲",quantityText:"5"}})).body.data;
  o=(await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version})).body.data;
  let receiptLineReads=0;
  db.prepare=function(query){
   if(query.startsWith("SELECT l.*,") && query.includes("ordering_receipt_lines") && ++receiptLineReads===2){
    throw new Error("synthetic readback failure");
   }
   return originalPrepare.call(this,query);
  };
  console.error=(...args)=>logs.push(args);
  const reply=await call("/orders/"+o.id+"/receipts","POST",{
   expectedVersion:o.version,erpPurchaseNo:"20261022003",receivedDate:"2026-10-22",
   lines:[{lineId:o.lines[0].id,quantity:4}],
  });
  assert.equal(reply.status,503);
  assert.equal(reply.body.error.code,"ORDERING_RECEIPT_CONFIRMATION_REQUIRED");
  assert.match(reply.body.error.message,/請重新載入/);
  assert.equal(reply.body.requestId,"ordering-test");
  assert.equal(logs[0][0],"[ordering_receipt_failure]");
  assert.equal(logs[0][1].phase,"readback");
  assert.equal(logs[0][1].requestId,"ordering-test");
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM ordering_receipts").get().n,1);
  assert.equal(sql.prepare("SELECT quantity FROM ordering_receipt_lines").get().quantity,4);
  const reloaded=await call("/orders/"+o.id);
  assert.equal(reloaded.status,200);
  assert.equal(reloaded.body.data.lines[0].received,4);
 }finally{db.prepare=originalPrepare;console.error=originalError;sql.close()}
});

test("receipt preflight rejection is preserved and does not create a receipt",async()=>{
 const {sql,call}=fixture();
 try{
  const source=(await call("/sources")).body.data.find(x=>x.name==="台中");
  let o=(await call("/orders","POST",{sourceId:source.id})).body.data;
  o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemName:"測試品名甲",quantityText:"5"}})).body.data;
  o=(await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version})).body.data;
  const response=await call("/orders/"+o.id+"/receipts","POST",{expectedVersion:o.version,
   erpPurchaseNo:"20260229001",receivedDate:"2026-10-22",lines:[{lineId:o.lines[0].id,quantity:4}]});
  assert.equal(response.status,422);
  assert.equal(response.body.error.code,"ORDERING_INVALID");
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM ordering_receipts").get().n,0);
 }finally{sql.close()}
});


test("source payment terms, soft-hide, atomic shared sort and personal vendor order survive reloads",async()=>{
 const {sql,call}=fixture();try{
  const sources=(await call("/sources")).body.data;
  const vendor=sources.find(x=>x.name==="永全"),internal=sources.find(x=>x.name==="台北");
  assert.equal(vendor.paymentTerms,"");
  const paid=await call("/sources/"+vendor.id,"PATCH",{paymentTerms:"月結30天"});
  assert.equal(paid.status,200,JSON.stringify(paid.body));
  assert.equal((await call("/sources")).body.data.find(x=>x.id===vendor.id).paymentTerms,"月結30天");
  const invalid=await call("/sources/"+vendor.id,"PATCH",{paymentTerms:"X".repeat(201)});
  assert.equal(invalid.status,422);
  // 註記 (V0.9.43): up to 300 characters, line breaks kept.
  const noted=await call("/sources/"+vendor.id,"PATCH",{note:"週一、四出貨\n電話先聯絡"});
  assert.equal(noted.status,200,JSON.stringify(noted.body));
  assert.equal((await call("/sources")).body.data.find(x=>x.id===vendor.id).note,"週一、四出貨\n電話先聯絡");
  assert.equal((await call("/sources/"+vendor.id,"PATCH",{note:"註".repeat(301)})).status,422);
  const orderIds=sources.filter(x=>x.kind==="VENDOR"&&x.name!=="其他").slice(0,3).map(x=>x.id).reverse();
  const saved=await call("/preferences/vendors","PUT",{sourceIds:orderIds});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  assert.deepEqual((await call("/preferences/vendors")).body.data,orderIds);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM ordering_user_preferences").get().n,1);
  assert.equal((await call("/preferences/vendors","PUT",{sourceIds:[vendor.id,vendor.id]})).status,422);
  assert.equal((await call("/preferences/vendors","PUT",{sourceIds:[internal.id]})).status,422);
  // 使用者 2026-12-28：共用排序只管公司內部來源；廠商的順序是每個人自己的。
  const all=sources.filter(x=>x.kind!=="VENDOR").map(x=>x.id).reverse();
  assert.equal((await call("/sources/reorder","POST",{sourceIds:sources.map(x=>x.id)})).status,409);
  assert.equal((await call("/sources","POST",{name:"手動廠商",kind:"VENDOR"})).status,422,"vendors come only from suppliers");
  const sorted=await call("/sources/reorder","POST",{sourceIds:all});
  assert.equal(sorted.status,200,JSON.stringify(sorted.body));
  assert.deepEqual((await call("/sources")).body.data.filter(x=>x.kind!=="VENDOR").map(x=>x.id),all);
  assert.deepEqual((await call("/preferences/vendors")).body.data,orderIds,"shared sort does not overwrite personal preferences");
  let existing=(await call("/orders","POST",{sourceId:vendor.id})).body.data;
  existing=(await call("/orders/"+existing.id+"/lines","POST",{expectedVersion:existing.version,line:{vendorItemName:"測試廠商品名",quantityText:"1"}})).body.data;
  const blocked=await call("/sources/"+vendor.id,"PATCH",{isActive:false});
  assert.equal(blocked.status,422,"a hidden tab must not strand meaningful unsent drafts");
  assert.match(blocked.body.error.message,/草稿/);
  existing=(await call("/orders/"+existing.id+"/send","POST",{expectedVersion:existing.version})).body.data;
  assert.equal((await call("/sources/"+vendor.id,"PATCH",{isActive:false})).status,200);
  assert.equal((await call("/orders/"+existing.id)).status,200,"hiding source retains historical orders");
  assert.equal((await call("/orders","POST",{sourceId:vendor.id})).status,422,"hidden source cannot create fresh drafts");
  assert.equal((await call("/sources/"+vendor.id,"PATCH",{isActive:true})).status,200);
  assert.equal((await call("/orders","POST",{sourceId:vendor.id})).status,200,"restored source can create drafts again");
 }finally{sql.close()}
});
test("an unsent draft can be deleted; a sent order cannot and is voided instead",async()=>{
 const {sql,call}=fixture();try{
  const source=(await call("/sources")).body.data.find(x=>x.name==="台中");
  let o=(await call("/orders","POST",{sourceId:source.id})).body.data;
  o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemName:"測試品名甲",quantityText:"2"}})).body.data;
  assert.equal((await call("/orders/"+o.id,"DELETE",{expectedVersion:o.version-1})).status,409,"stale version is refused");
  const removed=await call("/orders/"+o.id,"DELETE",{expectedVersion:o.version});assert.equal(removed.status,200,JSON.stringify(removed.body));
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM ordering_orders WHERE id=?").get(o.id).n,0);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM ordering_lines WHERE order_id=?").get(o.id).n,0);
  let s=(await call("/orders","POST",{sourceId:source.id})).body.data;
  s=(await call("/orders/"+s.id+"/lines","POST",{expectedVersion:s.version,line:{itemName:"測試品名乙",quantityText:"1"}})).body.data;
  s=(await call("/orders/"+s.id+"/send","POST",{expectedVersion:s.version})).body.data;
  assert.equal((await call("/orders/"+s.id,"DELETE",{expectedVersion:s.version})).status,409);
 }finally{sql.close()}
});
test("a sent order is revised in one explicit save that becomes one new version",async()=>{
 const {sql,call}=fixture();try{
  const source=(await call("/sources")).body.data.find(x=>x.name==="台中");
  let o=(await call("/orders","POST",{sourceId:source.id})).body.data;
  for(const [name,q] of [["測試品名甲","10"],["測試品名乙","5"]])o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemName:name,quantityText:q}})).body.data;
  o=(await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version})).body.data;
  const [a,b]=["測試品名甲","測試品名乙"].map(name=>o.lines.find(l=>l.itemName===name));
  // Names and quantities stay required.
  assert.equal((await call("/orders/"+o.id+"/revise","POST",{expectedVersion:o.version,lines:[{itemName:"測試品名丙"}]})).status,422);
  const r=await call("/orders/"+o.id+"/revise","POST",{expectedVersion:o.version,note:"測試備註",deleted:[b.id],
   lines:[{lineId:a.id,quantityText:"12"},{itemName:"測試品名丙",quantityText:"3箱"}]});
  assert.equal(r.status,200,JSON.stringify(r.body));const after=r.body.data;
  assert.equal(after.revision,o.revision+1);assert.equal(after.note,"測試備註");
  assert.deepEqual(after.lines.map(l=>[l.itemName,l.quantity,l.unit]),[["測試品名甲",12,""],["測試品名丙",3,"箱"]]);
  assert.equal(after.revisions.length,o.revisions.length+1,"one save is one version");
  assert.match(after.revisions[0].summary,/數量 10 → 12/);assert.match(after.revisions[0].summary,/刪除 測試品名乙/);assert.match(after.revisions[0].summary,/新增 測試品名丙/);
  // An unchanged resend changes nothing.
  const same=await call("/orders/"+o.id+"/revise","POST",{expectedVersion:after.version,lines:[{lineId:a.id,quantityText:"12"}]});
  assert.equal(same.body.data.revision,after.revision);
  // After a partial receipt only 廠商品號／廠商品名 can change (user 2026-11-09); everything else is locked.
  let got=(await call("/orders/"+o.id+"/receipts","POST",{expectedVersion:same.body.data.version,erpPurchaseNo:"20261021001",receivedDate:"2026-10-21",lines:[{lineId:a.id,quantity:4}]})).body.data;
  assert.equal(got.status,"PARTIAL");
  const c=got.lines.find(l=>l.itemName==="測試品名丙");
  for(const body of [{lines:[{lineId:a.id,quantityText:"20"}]},{lines:[{lineId:c.id,quantityText:"9"}]},{lines:[{lineId:a.id,itemName:"改名"}]},{lines:[{lineId:a.id,note:"x"}]},
   {lines:[{itemName:"新品",quantityText:"1"}]},{deleted:[c.id]},{note:"改備註"},{lines:[{lineId:c.id,sortOrder:999}]}]){
   const r=await call("/orders/"+o.id+"/revise","POST",{expectedVersion:got.version,...body});
   assert.equal(r.status,422,JSON.stringify(body));assert.match(r.body.error.message,/只能修改廠商品號、廠商品名/);
  }
  const vendor=await call("/orders/"+o.id+"/revise","POST",{expectedVersion:got.version,lines:[{lineId:a.id,vendorItemCode:"K0543056",vendorItemName:"廠商名甲"},{lineId:c.id,vendorItemCode:"K0543057"}]});
  assert.equal(vendor.status,200,JSON.stringify(vendor.body));got=vendor.body.data;
  assert.deepEqual(got.lines.map(l=>[l.vendorItemCode,l.quantity]),[["K0543056",12],["K0543057",3]]);
  assert.match(got.revisions[0].summary,/廠商品號 空白 → K0543056/);
  // 指定結案: readable summary; vendor codes still editable afterwards.
  got=(await call("/orders/"+o.id+"/close","POST",{expectedVersion:got.version,lineId:a.id,closedAs:"OTHER",reason:"自行向廠商訂購"})).body.data;
  assert.equal(got.revisions[0].summary,"測試品名甲 指定結案：其他（自行向廠商訂購）");
  const afterClose=await call("/orders/"+o.id+"/revise","POST",{expectedVersion:got.version,lines:[{lineId:a.id,vendorItemCode:"K0543056-2"}]});
  assert.equal(afterClose.status,200,JSON.stringify(afterClose.body));got=afterClose.body.data;
  // Every line settled → 結案 → no more revisions.
  got=(await call("/orders/"+o.id+"/close","POST",{expectedVersion:got.version,lineId:c.id,closedAs:"SHORTAGE",reason:""})).body.data;
  assert.equal(got.status,"CLOSED");
  assert.equal((await call("/orders/"+o.id+"/revise","POST",{expectedVersion:got.version,lines:[{lineId:a.id,vendorItemCode:"X"}]})).status,409);
  // Drafts keep their autosave path.
  let d=(await call("/orders","POST",{sourceId:source.id})).body.data;
  assert.equal((await call("/orders/"+d.id+"/revise","POST",{expectedVersion:d.version,lines:[]})).status,409);
 }finally{sql.close()}
});
test("dragging rows renumbers one block in one write; revise can move sent rows too",async()=>{
 const {sql,call}=fixture();try{
  const source=(await call("/sources")).body.data.find(x=>x.name==="台中");
  let o=(await call("/orders","POST",{sourceId:source.id})).body.data;
  for(const name of ["測試甲","測試乙","測試丙"])o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemName:name,quantityText:"1"}})).body.data;
  // Rows saved in the same millisecond share a sort order, so look them up by name.
  const [a,b,c]=["測試甲","測試乙","測試丙"].map(name=>o.lines.find(l=>l.itemName===name).id);
  assert.equal((await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,operation:"reorder",lineIds:[c,c]})).status,422);
  o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,operation:"reorder",lineIds:[c,a,b]})).body.data;
  assert.deepEqual(o.lines.map(l=>l.itemName),["測試丙","測試甲","測試乙"]);
  o=(await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version})).body.data;
  const r=await call("/orders/"+o.id+"/revise","POST",{expectedVersion:o.version,lines:[{lineId:b,sortOrder:5}]});
  assert.equal(r.status,200,JSON.stringify(r.body));
  assert.deepEqual(r.body.data.lines.map(l=>l.itemName),["測試乙","測試丙","測試甲"]);
  assert.match(r.body.data.revisions[0].summary,/調整明細順序/);
 }finally{sql.close()}
});
test("vendor status marks drafts with content, waiting and partly received orders, and nothing once all arrived",async()=>{
 const {sql,call}=fixture();try{
  const vendor=(await call("/sources")).body.data.find(x=>x.name==="永全");
  const status=async()=>(await call("/vendors/status")).body.data.find(x=>x.sourceId===vendor.id)??null;
  let o=(await call("/orders","POST",{sourceId:vendor.id})).body.data;
  assert.equal(await status(),null,"an empty draft is not marked");
  o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemName:"測試品名甲",quantityText:"4"}})).body.data;
  assert.deepEqual(await status(),{sourceId:vendor.id,draft:true,sent:false,partial:false});
  o=(await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version})).body.data;
  assert.deepEqual(await status(),{sourceId:vendor.id,draft:false,sent:true,partial:false});
  const line=o.lines[0].id;
  o=(await call("/orders/"+o.id+"/receipts","POST",{expectedVersion:o.version,erpPurchaseNo:"20261021001",receivedDate:"2026-10-21",lines:[{lineId:line,quantity:1}]})).body.data;
  assert.deepEqual(await status(),{sourceId:vendor.id,draft:false,sent:false,partial:true});
  o=(await call("/orders/"+o.id+"/receipts","POST",{expectedVersion:o.version,erpPurchaseNo:"20261021002",receivedDate:"2026-10-21",lines:[{lineId:line,quantity:3}]})).body.data;
  assert.equal(await status(),null,"fully received: no mark");
 }finally{sql.close()}
});

test('ordering history sorts by actual send time, with unsent voids last, while draft order stays by creation time',async()=>{
 const {sql,call}=fixture();try{
 const sources=(await call('/sources')).body.data,source=sources.find(s=>s.kind==='VENDOR');assert(source);
 const make=async()=>{const r=await call('/orders','POST',{sourceId:source.id});assert.equal(r.status,200,JSON.stringify(r.body));return r.body.data};
 const a=await make(),b=await make(),c=await make(),v=await make(),draft=await make();
 const update=sql.prepare("UPDATE ordering_orders SET status=?,sent_at=?,created_at=? WHERE id=?");
 update.run('SENT','2026-10-29T01:00:00Z','2026-10-20T01:00:00Z',a.id);
 update.run('SENT','2026-10-28T01:00:00Z','2026-10-29T01:00:00Z',b.id);
 update.run('SENT','2026-10-29T02:00:00Z','2026-10-19T01:00:00Z',c.id);
 update.run('VOID',null,'2026-10-30T01:00:00Z',v.id);
 const history=await call('/orders?history=1&sourceId='+source.id);assert.equal(history.status,200);assert.deepEqual(history.body.data.map(x=>x.id),[c.id,a.id,b.id,v.id]);
 assert.deepEqual((await call('/orders?history=1&sourceId=999999&sourceId='+source.id)).body.data.map(x=>x.id),[c.id,a.id,b.id,v.id],'可複選來源');
 const drafts=await call('/orders?status=DRAFT&sourceId='+source.id);assert.deepEqual(drafts.body.data.map(x=>x.id),[draft.id]);
 }finally{sql.close()}
});

test('draft-items returns draft slips and sent orders still waiting, never closed rows',async()=>{
 const f=fixture();try{
  const sources=(await f.call('/sources')).body.data;
  const first=sources.find(x=>x.name==='台北'),second=sources.find(x=>x.name==='台中'),at='2026-11-02T00:00:00Z';
  const insertOrder=f.sql.prepare("INSERT INTO ordering_orders(source_id,status,planned_send_date,sent_at,created_at,updated_at) VALUES(?,?,?,?,?,?)");
  const insertLine=f.sql.prepare("INSERT INTO ordering_lines(order_id,sort_order,item_code,item_name,quantity_text,unit,closed_as) VALUES(?,?,?,?,?,?,?)");
  insertOrder.run(first.id,'DRAFT','2026-11-05',null,at,at);const a=f.sql.prepare('SELECT last_insert_rowid() id').get().id;
  insertLine.run(a,1,'P001','測試商品','3','盒',null);
  insertOrder.run(second.id,'DRAFT',null,null,at,at);const b=f.sql.prepare('SELECT last_insert_rowid() id').get().id;
  insertLine.run(b,1,'P001','測試商品','8','盒',null);
  insertOrder.run(first.id,'SENT','2026-11-05',at,at,at);const sent=f.sql.prepare('SELECT last_insert_rowid() id').get().id;
  f.sql.prepare("INSERT INTO ordering_lines(order_id,sort_order,item_code,item_name,quantity_text,quantity,unit) VALUES(?,?,?,?,?,?,?)").run(sent,1,'P001','測試商品','100',100,'盒');
  insertLine.run(a,2,'P001','測試商品','4','盒','CANCELLED');
  const unauthorized=fixture("USER");try{assert.equal((await unauthorized.call('/draft-items?itemCodes=P001')).status,403)}finally{unauthorized.sql.close()}
  const found=await f.call('/draft-items?itemCodes=P001,P002');
  assert.equal(found.status,200,JSON.stringify(found.body));
  // Drafts, plus the sent order still waiting for the item (user 2026-11-03: avoid ordering twice).
  assert.deepEqual(found.body.data.map(x=>x.orderId).sort((x,y)=>x-y),[a,b,sent].sort((x,y)=>x-y));
  assert.equal(found.body.data.find(x=>x.orderId===sent).remaining,100);
  // Once it has all arrived, the sent order drops out.
  const lineId=f.sql.prepare('SELECT id FROM ordering_lines WHERE order_id=?').get(sent).id;
  f.sql.prepare("INSERT INTO ordering_receipts(id,order_id,erp_purchase_no,received_date,created_at,created_by) VALUES(9,?,'341A-20261102001','2026-11-02',?,NULL)").run(sent,at);
  f.sql.prepare('INSERT INTO ordering_receipt_lines(receipt_id,line_id,quantity) VALUES(9,?,100)').run(lineId);
  assert.equal((await f.call('/draft-items?itemCodes=P001')).body.data.some(x=>x.orderId===sent),false);
  assert.equal(found.body.data.find(x=>x.orderId===a).quantityText,'3');
  assert.equal(found.body.data.find(x=>x.orderId===b).plannedSendDate,null);
  assert.equal((await f.call('/draft-items?itemCodes='+Array.from({length:501},(_,i)=>'X'+i).join(','))).status,422);
  assert(f.queries.some(q=>q.includes('json_each(?)')&&q.includes('ordering_lines')));
  assert(f.sql.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_ordering_lines_item_code'").get());
 }finally{f.sql.close()}
});

test("receipt update respects other receipts, version lock and audit; deleting the last restores SENT",async()=>{
 const {sql,call}=fixture();try{
  const src=(await call("/sources")).body.data.find(x=>x.name==="台北");
  let o=(await call("/orders","POST",{sourceId:src.id})).body.data;
  for(const name of ["測試膠帶","測試標籤"])
   o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemName:name,quantityText:"10",unit:"捲"}})).body.data;
  o=(await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version})).body.data;
  const path="/orders/"+o.id+"/receipts";
  let reply=await call(path,"POST",{expectedVersion:o.version,erpPurchaseNo:"20261023001",receivedDate:"2026-10-23",lines:[{lineId:o.lines[0].id,quantity:4}]});
  assert.equal(reply.status,200,JSON.stringify(reply.body));o=reply.body.data;
  assert.equal(o.receipts[0].createdBy,"測試員工甲");
  const receiptId=o.receipts[0].id,edit=path+"/"+receiptId,firstVersion=o.version;
  reply=await call(edit,"PUT",{expectedVersion:o.version,erpPurchaseNo:"20261023002",receivedDate:"2026-10-24",lines:[{lineId:o.lines[0].id,quantity:3},{lineId:o.lines[1].id,quantity:2}]});
  assert.equal(reply.status,200,JSON.stringify(reply.body));o=reply.body.data;
  assert.equal(o.version,firstVersion+1);
  assert.equal(o.lines[0].received,3);assert.equal(o.lines[1].received,2);
  assert.match(o.revisions[0].summary,/修改到貨/);assert.match(o.revisions[0].summary,/日期 10\/23 → 10\/24/);
  assert.equal((await call(edit,"PUT",{expectedVersion:firstVersion,erpPurchaseNo:"20261023003",receivedDate:"2026-10-24",lines:[{lineId:o.lines[0].id,quantity:1}]})).status,409);
  assert.equal((await call(edit,"PUT",{expectedVersion:o.version,erpPurchaseNo:"20261023002",receivedDate:"2026-10-24",lines:[{lineId:o.lines[0].id,quantity:11}]})).status,422);
  assert.equal((await call(edit,"PUT",{expectedVersion:o.version,erpPurchaseNo:"20261023002",receivedDate:"2026-10-24",lines:[{lineId:o.lines[0].id,quantity:0},{lineId:o.lines[1].id,quantity:0}]})).status,422);
  reply=await call(edit,"DELETE",{expectedVersion:o.version});
  assert.equal(reply.status,200,JSON.stringify(reply.body));o=reply.body.data;
  assert.equal(o.status,"SENT");assert.deepEqual(o.lines.map(l=>l.received),[0,0]);assert.equal(o.receipts.length,0);
  assert.match(o.revisions[0].summary,/刪除到貨/);
  assert.deepEqual(sql.prepare("PRAGMA foreign_key_check").all(),[]);
 }finally{sql.close()}
});
test("receipt note: stored on create, edit (diff in 修改紀錄), batch, limited to 200 characters",async()=>{
 const {sql,call}=fixture();try{
  const src=(await call("/sources")).body.data.find(x=>x.name==="台北");
  const make=async(code,qty)=>{let o=(await call("/orders","POST",{sourceId:src.id})).body.data;
   o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemName:"備註品",quantityText:String(qty),itemCode:code}})).body.data;
   return (await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version})).body.data};
  let o=await make("NOTE1",10);
  const path="/orders/"+o.id+"/receipts",line=o.lines[0].id;
  // Too long (201) is refused; a non-string too.
  assert.equal((await call(path,"POST",{expectedVersion:o.version,erpPurchaseNo:"20261023001",receivedDate:"2026-10-23",note:"字".repeat(201),lines:[{lineId:line,quantity:1}]})).status,422);
  assert.equal((await call(path,"POST",{expectedVersion:o.version,erpPurchaseNo:"20261023001",receivedDate:"2026-10-23",note:5,lines:[{lineId:line,quantity:1}]})).status,422);
  // No note → empty; with a note → trimmed and returned.
  let r=await call(path,"POST",{expectedVersion:o.version,erpPurchaseNo:"20261023001",receivedDate:"2026-10-23",lines:[{lineId:line,quantity:1}]});
  assert.equal(r.status,200,JSON.stringify(r.body));o=r.body.data;assert.equal(o.receipts[0].note,"");
  r=await call(path,"POST",{expectedVersion:o.version,erpPurchaseNo:"20261023002",receivedDate:"2026-10-23",note:"  外箱破損  ",lines:[{lineId:line,quantity:2}]});
  assert.equal(r.status,200,JSON.stringify(r.body));o=r.body.data;
  const noted=o.receipts.find(x=>x.erpPurchaseNo==="341A-20261023002");assert.equal(noted.note,"外箱破損");
  const edit=path+"/"+noted.id;
  // Edit: a changed note is recorded; an absent note keeps the stored one; 200 characters pass.
  r=await call(edit,"PUT",{expectedVersion:o.version,erpPurchaseNo:"20261023002",receivedDate:"2026-10-23",note:"已補貨",lines:[{lineId:line,quantity:2}]});
  assert.equal(r.status,200,JSON.stringify(r.body));o=r.body.data;
  assert.equal(o.receipts.find(x=>x.id===noted.id).note,"已補貨");assert.match(o.revisions[0].summary,/備註 外箱破損 → 已補貨/);
  r=await call(edit,"PUT",{expectedVersion:o.version,erpPurchaseNo:"20261023002",receivedDate:"2026-10-23",lines:[{lineId:line,quantity:2}]});
  assert.equal(r.status,200,JSON.stringify(r.body));o=r.body.data;assert.equal(o.receipts.find(x=>x.id===noted.id).note,"已補貨");
  assert.equal((await call(edit,"PUT",{expectedVersion:o.version,erpPurchaseNo:"20261023002",receivedDate:"2026-10-23",note:"字".repeat(201),lines:[{lineId:line,quantity:2}]})).status,422);
  r=await call(edit,"PUT",{expectedVersion:o.version,erpPurchaseNo:"20261023002",receivedDate:"2026-10-23",note:"字".repeat(200),lines:[{lineId:line,quantity:2}]});
  assert.equal(r.status,200,JSON.stringify(r.body));
  // Batch: the same note on every receipt it creates.
  const a=await make("NOTE2",3),b=await make("NOTE2",4);
  r=await call("/receipts/batch","POST",{erpPurchaseNo:"20261130009",receivedDate:"2026-11-30",note:"一起到",orders:[{orderId:a.id,expectedVersion:a.version,lines:[{lineId:a.lines[0].id,quantity:3}]},{orderId:b.id,expectedVersion:b.version,lines:[{lineId:b.lines[0].id,quantity:4}]}]});
  assert.equal(r.status,200,JSON.stringify(r.body));assert.deepEqual(r.body.data.orders.map(x=>x.receipts[0].note),["一起到","一起到"]);
  const c=await make("NOTE3",1);
  assert.equal((await call("/receipts/batch","POST",{erpPurchaseNo:"20261130010",receivedDate:"2026-11-30",note:"字".repeat(201),orders:[{orderId:c.id,expectedVersion:c.version,lines:[{lineId:c.lines[0].id,quantity:1}]}]})).status,422);
  assert.equal((await call("/orders/"+c.id)).body.data.lines[0].received,0);
 }finally{sql.close()}
});
test("receipt changes exclude other receipts and cannot increase a closed line or mutate a voided order",async()=>{
 const {sql,call}=fixture();try{
  const source=(await call("/sources")).body.data[0];
  let o=(await call("/orders","POST",{sourceId:source.id})).body.data;
  o=(await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{itemName:"測試商品",quantityText:"5"}})).body.data;
  o=(await call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version})).body.data;
  const path="/orders/"+o.id+"/receipts",lineId=o.lines[0].id;
  for(const qty of [2,2]){
   const r=await call(path,"POST",{expectedVersion:o.version,erpPurchaseNo:"20261023001",receivedDate:"2026-10-23",lines:[{lineId,quantity:qty}]});
   assert.equal(r.status,200,JSON.stringify(r.body));o=r.body.data;
  }
  const first=o.receipts[0],edit=path+"/"+first.id;
  assert.equal((await call(edit,"PUT",{expectedVersion:o.version,erpPurchaseNo:"20261023001",receivedDate:"2026-10-23",lines:[{lineId,quantity:4}]})).status,422,"cannot exceed own 2 + remaining 1");
  o=(await call("/orders/"+o.id+"/close","POST",{expectedVersion:o.version,lineId,closedAs:"SHORTAGE",reason:""})).body.data;
  assert.equal((await call(edit,"PUT",{expectedVersion:o.version,erpPurchaseNo:"20261023001",receivedDate:"2026-10-23",lines:[{lineId,quantity:3}]})).status,422);
  const revised=await call(edit,"PUT",{expectedVersion:o.version,erpPurchaseNo:"20261023001",receivedDate:"2026-10-23",lines:[{lineId,quantity:1}]});
  assert.equal(revised.status,200,JSON.stringify(revised.body));o=revised.body.data;assert.equal(o.lines[0].received,3);
  o=(await call("/orders/"+o.id+"/void","POST",{expectedVersion:o.version})).body.data;
  assert.equal((await call(edit,"DELETE",{expectedVersion:o.version})).status,409);
  assert.equal((await call(edit,"PUT",{expectedVersion:o.version,erpPurchaseNo:"20261023001",receivedDate:"2026-10-23",lines:[{lineId,quantity:1}]})).status,409);
 }finally{sql.close()}
});

test("a typed 廠商品號 sent along with a later 品號 stays on the line and is remembered under the 品號",async()=>{
 const {sql,call}=fixture();try{
  const source=(await call("/sources")).body.data.find(x=>x.name==="台中");
  let o=(await call("/orders","POST",{sourceId:source.id})).body.data;
  const save=async(line,lineId)=>{const r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,operation:"save",lineId,line,final:true});assert.equal(r.status,200,JSON.stringify(r.body));o=r.body.data;return o.lines.find(x=>x.id===(lineId??r.body.data.savedLineId))};
  let l=await save({itemName:"測試梳"});
  l=await save({vendorItemCode:"A43"},l.id);assert.equal(l.vendorItemCode,"A43");
  // The grid carries the value the member typed (user 2026-11-03: it vanished when the 品號 came after).
  l=await save({vendorItemCode:"A43",itemCode:"C00275"},l.id);assert.equal(l.vendorItemCode,"A43");
  const next=await save({itemCode:"C00275"});assert.equal(next.vendorItemCode,"A43","remembered under the new 品號");
 }finally{sql.close()}
});

test("drafts/open returns a source's drafts and the draft to show in one request",async()=>{
 const {sql,call}=fixture();try{
  const sources=(await call("/sources")).body.data,taipei=sources.find(x=>x.name==="台北"),taichung=sources.find(x=>x.name==="台中");
  const a=(await call("/orders","POST",{sourceId:taipei.id})).body.data;
  const empty=await call("/drafts/open?sourceId="+taichung.id);
  assert.equal(empty.status,200);assert.deepEqual(empty.body.data,{drafts:[],order:null});
  const open=await call("/drafts/open?sourceId="+taipei.id);
  assert.equal(open.status,200,JSON.stringify(open.body));
  assert.deepEqual(open.body.data.drafts.map(d=>d.id),[a.id]);assert.equal(open.body.data.order.id,a.id);
  assert.deepEqual(open.body.data.order.lines,[]);
 }finally{sql.close()}
});

test("品號以商品資料為準；商品沒有的才用銷貨資料；沒建檔的品名照自己填的存",async()=>{
 const {sql,call}=fixture();try{
  const at="2026-12-29T00:00:00Z";
  sql.prepare("INSERT INTO items(item_no,name,base_unit,created_at,updated_at) VALUES('CODE01','商品品名','盒',?,?)").run(at,at);
  for(const [code,name] of [["CODE01","銷貨舊品名"],["CODE02","只有銷貨資料"]])sql.prepare("INSERT INTO erp_sales_items(item_code,item_name,unit,updated_at) VALUES(?,?,'箱',?)").run(code,name,at);
  const sourceId=(await call("/sources")).body.data.find(x=>x.name==="永全").id;
  let o=(await call("/orders","POST",{sourceId})).body.data;
  const add=async line=>{const r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{quantityText:"1",...line},final:true});assert.equal(r.status,200,JSON.stringify(r.body));o=r.body.data;return o.lines.find(l=>l.id===r.body.data.savedLineId)};
  let line=await add({itemCode:"CODE01"});assert.deepEqual([line.itemName,line.unit],["商品品名","盒"]);
  line=await add({itemCode:"CODE02"});assert.deepEqual([line.itemName,line.unit],["只有銷貨資料","箱"]);
  line=await add({itemName:"還沒建檔的新品"});assert.deepEqual([line.itemCode,line.itemName],["","還沒建檔的新品"]);
  assert.deepEqual((await call("/item?itemCode=CODE01")).body.data,{item_name:"商品品名",unit:"盒"});
  const id=sql.prepare("SELECT id FROM items WHERE item_no='CODE01'").get().id;
  for(const [n,from,quantity,to] of [[0,"箱",200000,"盒"],[1,"大箱",100000,"箱"]])sql.prepare("INSERT INTO item_unit_conversions(item_id,from_unit,quantity,to_unit,sort_order) VALUES(?,?,?,?,?)").run(id,from,quantity,to,n);
  assert.deepEqual((await call("/item-units?itemCode=CODE01")).body.data.map(u=>u.text),["盒","箱（20盒）","大箱（200盒）"]);
  assert.deepEqual((await call("/item-units?itemCode=NONE")).body.data,[]);
  line=await add({itemCode:"CODE01",quantityText:""});assert.equal(line.unit,"盒");
  let r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,lineId:line.id,line:{quantityText:"3箱"},final:true});o=r.body.data;
  const typed=o.lines.find(l=>l.id===line.id);assert.deepEqual([typed.quantityText,typed.quantity,typed.unit],["3",3,"箱"]);
  assert.equal(sql.prepare("SELECT base_unit u FROM items WHERE id=?").get(id).u,"盒","叫貨的單位不會改到商品");
 }finally{sql.close()}
});

const vendorRow=(sql,no,source)=>{const row=sql.prepare("SELECT vendor_item_code code,vendor_item_name name FROM item_vendor_codes c JOIN items i ON i.id=c.item_id WHERE i.item_no=? AND c.source_id=?").get(no,source);return row&&{...row}};
const memoryRow=(sql,type,key,source)=>{const row=sql.prepare("SELECT vendor_item_code code,vendor_item_name name FROM ordering_vendor_items WHERE key_type=? AND item_key=? AND source_id=?").get(type,key,source);return row&&{...row}};
const insertItem=(sql,no,name)=>{sql.prepare("INSERT INTO items(id,item_no,name,base_unit,created_at,updated_at) VALUES((SELECT COALESCE(MAX(id),0)+1 FROM items),?,?,?,?,?)").run(no,name,"個","2026-12-30T00:00:00Z","2026-12-30T00:00:00Z");return sql.prepare("SELECT id FROM items WHERE item_no=?").get(no).id};
test("0128 moves remembered vendor codes onto known items and leaves the rest where they were",()=>{
 const sql=new DatabaseSync(":memory:");sql.exec("PRAGMA foreign_keys=ON");
 const files=readdirSync(new URL("../migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort(),run=f=>sql.exec(readFileSync(new URL("../migrations/"+f,import.meta.url),"utf8"));
 try{
  for(const f of files)if(f<"0128")run(f);
  sql.prepare("INSERT INTO ordering_sources(id,name,kind,conditions,sort_order,created_at,updated_at) VALUES(1,'示範廠商','VENDOR','',0,'t','t')").run();
  insertItem(sql,"T001","示範商品");
  const add=sql.prepare("INSERT INTO ordering_vendor_items(source_id,key_type,item_key,vendor_item_code,vendor_item_name,updated_at) VALUES(1,?,?,?,?,'t')");
  add.run("CODE","T001","C001","廠商品名甲");add.run("CODE","T999","C999","");add.run("NAME","示範商品","N001","");
  for(const f of files)if(f>="0128")run(f);
  assert.deepEqual(vendorRow(sql,"T001",1),{code:"C001",name:"廠商品名甲"});
  assert.equal(memoryRow(sql,"CODE","T001",1),undefined);
  assert.deepEqual(memoryRow(sql,"CODE","T999",1),{code:"C999",name:""},"not in items yet");
  assert.deepEqual(memoryRow(sql,"NAME","示範商品",1),{code:"N001",name:""},"same name is never merged by itself");
 }finally{sql.close()}
});
test("vendor codes typed while ordering are kept on the item, and an uncatalogued item brings its own when it gets a 品號",async()=>{
 const {sql,call}=fixture();try{
  const vendor=(await call("/sources")).body.data.find(x=>x.name==="永全").id;
  insertItem(sql,"T001","示範商品甲");insertItem(sql,"T002","示範商品乙");
  let o=(await call("/orders","POST",{sourceId:vendor})).body.data;
  const save=async(line,lineId,final=true)=>{const r=await call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line,lineId,final});assert.equal(r.status,200,JSON.stringify(r.body));o=r.body.data;return o.lines.find(l=>l.id===o.savedLineId)};
  const first=await save({itemCode:"T001",vendorItemCode:"C001",quantityText:"1"});
  assert.deepEqual(vendorRow(sql,"T001",vendor),{code:"C001",name:""});assert.equal(memoryRow(sql,"CODE","T001",vendor),undefined);
  await save({vendorItemName:"廠商叫法"},first.id);
  assert.deepEqual(vendorRow(sql,"T001",vendor),{code:"C001",name:"廠商叫法"},"filling one field keeps the other");
  await save({vendorItemCode:""},first.id);
  assert.deepEqual(vendorRow(sql,"T001",vendor),{code:"C001",name:"廠商叫法"},"clearing one line forgets nothing");
  const again=await save({itemCode:"T001",quantityText:"2"});
  assert.equal(again.vendorItemCode,"C001");assert.equal(again.vendorItemName,"廠商叫法");
  // 沒品號的新品：用品名記，填上品號時帶到商品底下；品號邊打邊存也不會掉。
  const fresh=await save({itemName:"全新商品",vendorItemCode:"N9",vendorItemName:"新品廠商名",quantityText:"1"});
  assert.deepEqual(memoryRow(sql,"NAME","全新商品",vendor),{code:"N9",name:"新品廠商名"});
  await save({itemCode:"T00"},fresh.id,false);
  const coded=await save({itemCode:"T002"},fresh.id);
  assert.equal(coded.vendorItemCode,"N9");assert.equal(coded.vendorItemName,"新品廠商名");
  assert.deepEqual(vendorRow(sql,"T002",vendor),{code:"N9",name:"新品廠商名"});
  assert.equal(memoryRow(sql,"CODE","T00",vendor),undefined,"a half-typed 品號 is not remembered");
  // 品號已有這家廠商的資料時，用商品的，不被新品的蓋掉。
  const other=await save({itemName:"另一個新品",vendorItemCode:"N8",quantityText:"1"});
  const known=await save({itemCode:"T001"},other.id);
  assert.equal(known.vendorItemCode,"C001");assert.deepEqual(vendorRow(sql,"T001",vendor),{code:"C001",name:"廠商叫法"});
  // 品號還沒同步到商品：先記著，商品進來後下次叫貨就搬過去。
  const early=await save({itemCode:"T777",itemName:"還沒同步",vendorItemCode:"C777",quantityText:"1"});
  assert.deepEqual(memoryRow(sql,"CODE","T777",vendor),{code:"C777",name:""});
  insertItem(sql,"T777","還沒同步");
  assert.equal((await call("/vendor-memory?sourceId="+vendor+"&itemCode=T777")).body.data.vendor_item_code,"C777");
  await save({vendorItemName:"同步後補品名"},early.id);
  assert.deepEqual(vendorRow(sql,"T777",vendor),{code:"C777",name:"同步後補品名"});assert.equal(memoryRow(sql,"CODE","T777",vendor),undefined);
 }finally{sql.close()}
});
test("商品頁 edits vendor codes: one per vendor, listed in 修改紀錄, a stopped vendor stays but cannot be added",async()=>{
 const built=await build({entryPoints:["worker/item/item-service.ts"],bundle:true,write:false,platform:"node",format:"esm"});
 const {ItemService}=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
 const {sql,call,db}=fixture();try{
  const list=(await call("/sources")).body.data,a=list.find(x=>x.name==="永全").id,b=list.find(x=>x.name==="嘉品").id;
  const id=insertItem(sql,"T001","示範商品"),service=new ItemService(db),context={actorMemberId:1,now:"2026-12-30T01:00:00Z",requestId:"r"};
  const save=async vendorCodes=>service.updateWebsite(id,{expectedRevision:(await service.getDetail(id)).revision,vendorCodes},context);
  const fails=(vendorCodes,text)=>assert.rejects(save(vendorCodes),e=>JSON.stringify(e.fields).includes(text));
  let item=await save([{sourceId:a,code:" C001 ",name:""},{sourceId:b,code:"P502",name:"嘉品叫法"}]);
  assert.deepEqual(item.vendorCodes.map(x=>({...x})),[{sourceId:a,sourceName:"永全",code:"C001",name:"",supplierId:null},{sourceId:b,sourceName:"嘉品",code:"P502",name:"嘉品叫法",supplierId:null}]);
  // 商品頁點廠商看供應商資料：主供應商依代號、廠商品號依叫貨廠商對到供應商；沒有這家就不給連結。
  assert.equal(item.mainSupplierId,null);
  const supplier=Number(sql.prepare("INSERT INTO suppliers(supplier_no,short_name,erp_profile_json,erp_synced_at,created_at,updated_at) VALUES('T-V1','測試廠商','{}','x','x','x')").run().lastInsertRowid);
  sql.prepare("UPDATE ordering_sources SET supplier_id=? WHERE id=?").run(supplier,a);
  const profile=no=>sql.prepare("UPDATE items SET erp_profile_json=? WHERE id=?").run(JSON.stringify({version:1,fields:{主供應商:no}}),id);
  profile("T-V1");let linked=await service.getDetail(id);
  assert.equal(linked.mainSupplierId,supplier);assert.equal(linked.vendorCodes[0].supplierId,supplier);
  profile("T-NO");assert.equal((await service.getDetail(id)).mainSupplierId,null);
  await fails([{sourceId:a,code:"1",name:""},{sourceId:a,code:"2",name:""}],"同一家廠商不可重複");
  await fails([{sourceId:a,code:" ",name:""}],"請填廠商品號或廠商品名");
  await fails([{sourceId:0,code:"1",name:""}],"請選擇廠商");
  await fails([{sourceId:99999,code:"1",name:""}],"廠商不存在或已停止叫貨");
  sql.prepare("UPDATE ordering_sources SET is_active=0 WHERE id=?").run(b);
  item=await save([{sourceId:b,code:"P503",name:"嘉品叫法"}]);
  assert.deepEqual(item.vendorCodes.map(x=>x.code),["P503"]);
  item=await service.updateWebsite(id,{expectedRevision:item.revision,notes:"只改備註"},context);
  assert.equal(item.vendorCodes.length,1,"other edits leave them alone");
  const history=await service.listPriceHistory(id);
  assert.deepEqual(history.map(x=>[x.action,x.before,x.after]).slice(0,1),[["item.vendor_codes_changed",{"廠商品號/永全":"C001","廠商品號/嘉品":"P502 嘉品叫法"},{"廠商品號/永全":null,"廠商品號/嘉品":"P503 嘉品叫法"}]]);
  assert.equal(history.length,2);
  await save([]);
  await assert.rejects(save([{sourceId:b,code:"P1",name:""}]),"a stopped vendor cannot be added again");
 }finally{sql.close()}
});

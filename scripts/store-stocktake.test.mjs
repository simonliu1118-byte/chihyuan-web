import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {build} from "esbuild";

async function compile(entry,name){
 const output=await build({entryPoints:[entry],bundle:true,write:false,platform:"node",format:"esm"});
 return (await import("data:text/javascript;base64,"+Buffer.from(output.outputFiles[0].text).toString("base64")))[name];
}
const [handleStocktake,handleErp,runErpHousekeeping]=await Promise.all([
 compile("worker/http/store-stocktake-routes.ts","handleStoreStocktakeRoute"),
 compile("worker/http/erp-item-query-routes.ts","handleErpItemQueryRoute"),
 compile("worker/http/erp-housekeeping.ts","runErpHousekeeping")
]);
const TOKEN="a".repeat(64);
function fixture(role="SUPER_ADMIN",grant=true){
 const sql=new DatabaseSync(":memory:");
 sql.exec("PRAGMA foreign_keys=ON");
 for(const file of readdirSync(new URL("../migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort())
   sql.exec(readFileSync(new URL("../migrations/"+file,import.meta.url),"utf8"));
 const now="2026-10-29T01:00:00Z";
 sql.prepare("INSERT INTO app_members(identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(?,?,?,?,?,?)")
   .run("stocktake-worker","9000","合成盤點員甲",1,now,now);
 if(grant)sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at) VALUES(1,'STORE_STOCKTAKE',1,?)").run(now);
 sql.prepare("INSERT INTO erp_item_agent_credentials(id,token_hash,created_at) VALUES(1,?,?)")
   .run(createHash("sha256").update(TOKEN).digest("hex"),now);
 const scans={details:0};
 const db={
  prepare(query){if(query.includes("FROM stocktake_lines l LEFT JOIN"))scans.details++;let bindings=[];const stmt=sql.prepare(query);const execute=()=>{
    const results=stmt.all(...bindings);
    return {results,meta:{changes:sql.prepare("SELECT changes() n").get().n,last_row_id:sql.prepare("SELECT last_insert_rowid() n").get().n}};
   };
   return {bind(...params){bindings=params;return this},async first(){return execute().results[0]??null},
    async all(){return execute()},async run(){return execute()},execute}
  },
  async batch(stmts){
   sql.exec("BEGIN");
   try{const results=stmts.map(s=>s.execute());sql.exec("COMMIT");return results}
   catch(e){sql.exec("ROLLBACK");throw e}
  }
 };
 const principal={workspaceId:"test-workspace",employeeId:"stocktake-worker",employeeNo:"9000",displayName:"合成盤點員甲",
  workspaceRole:role,isIdentityAdmin:false,emailVerified:true,isWorkspaceSuperAdmin:role==="SUPER_ADMIN",
  credentialVersion:1,employeeRevision:1};
 const env={DB:db,IDENTITY_APPLICATION_ID:"APP_TEST",IDENTITY_WORKSPACE_ID:"test-workspace",
  IDENTITY:{async fetch(){return Response.json({principal,session:{expiresAt:"2999-01-01T00:00:00Z"}})}}};
 const api=async(path,method="GET",body,agent=false)=>{
  const req=new Request("https://acceptance.test"+path,{method,headers:{
   "content-type":"application/json",...(agent?{authorization:"Bearer "+TOKEN}:{cookie:"cyweb_identity_session=cyid_"+"a".repeat(64)})},
   body:body===undefined?undefined:JSON.stringify(body)});
  const fn=path.startsWith("/api/erp")?handleErp:handleStocktake;
  const res=await fn(req,env,"synthetic-stocktake-request");
  return {status:res.status,...await res.json()};
 };
 // Legacy tests use the unique single-location count cell of each original ERP seq.
 // Separate multi-location cases below exercise explicit locationCountId requests.
 const user=(path,method="GET",body)=>{
  if(path.endsWith("/line")&&method==="PATCH"&&body?.lineKey){
   const sheetNo=path.split("/")[1];
   const cell=sql.prepare("SELECT id,version FROM stocktake_location_counts WHERE sheet_no=? AND source_line_key=? ORDER BY id LIMIT 1")
    .get(sheetNo,body.lineKey);
   const status=sql.prepare("SELECT status FROM stocktake_sheets WHERE sheet_no=?").get(sheetNo)?.status;
   // Legacy test fixtures still read parent-row versions. In recount, use the child's
   // latest version; explicit locationCountId tests below exercise stale-version conflicts.
   body={locationCountId:cell?.id,expectedVersion:status==="RECOUNTING"?cell?.version:body.expectedVersion,quantity:body.quantity};
  }
  if(path.endsWith("/batches")&&method==="POST"&&body?.itemCode&&!Object.hasOwn(body,"locationCode"))
   body={...body,warehouseName:"倉甲",locationCode:"1324"};
  if(path.endsWith("/batches")&&method==="DELETE"&&!Object.hasOwn(body??{},"expectedSheetVersion")){
   const sh=sql.prepare("SELECT version FROM stocktake_sheets WHERE sheet_no=?").get(path.split("/")[1]);
   body={...body,expectedSheetVersion:sh?.version};
  }
  return api("/api/business/store/stocktake"+path,method,body);
 };
 const agent=(path,body)=>api("/api/erp-agent"+path,"POST",body,true);
 const sheet=(number="990001")=>user("/"+number);
 const row=(seq,batch,bookQty,code="X0001")=>({
  seq,itemCode:code,itemName:"合成品名",spec:"測試規格",warehouseName:"倉甲",location:"1324",unit:"個",batch,bookQty
 });
 const insert=(number="990001",data=[row("00001","B1","2"),row("00002","B2","1")])=>{
  sql.prepare("INSERT INTO stocktake_sheets(sheet_no,sheet_date,status,detail_read_at,total_lines,recount_needed,created_at,updated_at) VALUES(?,?,'COUNTING',?,?,?, ?,?)")
   .run(number,"2026-10-28",now,data.length,data.length,now,now);
  for(const line of data){
   sql.prepare("INSERT INTO stocktake_lines(sheet_no,line_key,seq,item_code,item_name,spec,warehouse_name,location,unit,batch,book_qty) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
    .run(number,line.seq,line.seq,line.itemCode,line.itemName,line.spec,line.warehouseName,line.location,line.unit,line.batch,line.bookQty);
   for(const location of (line.location.trim()?line.location.split(";").map(x=>x.trim()):[""]))
    sql.prepare("INSERT INTO stocktake_location_counts(sheet_no,source_line_key,warehouse_name,location_code,erp_location_code) VALUES(?,?,?,?,?)")
     .run(number,line.seq,line.warehouseName,location,location);
  }
  const n=sql.prepare("SELECT COUNT(*) n FROM stocktake_location_counts WHERE sheet_no=?").get(number).n;
  sql.prepare("UPDATE stocktake_sheets SET total_lines=?,recount_needed=? WHERE sheet_no=?").run(n,n,number);
 };
 return {sql,db,api,user,agent,sheet,row,insert,scans,housekeeping:()=>runErpHousekeeping(db,Date.now())};
}

test("access denied without STOCKTAKE grant; normal user cannot confirm",async()=>{
 const f=fixture("USER",false);try{assert.equal((await f.user("")).status,403)}finally{f.sql.close()}
 const g=fixture("USER");try{
  g.insert();assert.equal((await g.user("/990001")).status,200);
  assert.equal((await g.user("/990001/first-confirm","POST",{expectedVersion:1})).status,403);
  assert.equal((await g.user("/ignore","POST",{sheetNo:"999888"})).status,403);
 }finally{g.sql.close()}
});

async function completeInventory(f,{sheets=[],details=[],listComplete=true,extra={}}={}){
 const job=await f.user("/sync","POST");assert.equal(job.status,200,JSON.stringify(job));
 const claim=await f.agent("/item-queries/claim",{agentVersion:"synthetic",erpState:"BROWSE",queryTypes:["STOCKTAKE_SYNC"]});
 assert.equal(claim.data.job.id,job.data.id);
 const result=await f.agent("/item-queries/"+job.data.id+"/complete",{
  outcome:details.length?"FOUND":"NOT_FOUND",sheets,details,listComplete,elapsedMs:20,agentVersion:"synthetic",...extra});
 return {result,id:job.data.id};
}

test("complete ERP inventory archives a disappeared sheet atomically and retains people, item summary and exact differences",async()=>{
 const f=fixture();try{
  f.insert("990001",[f.row("00001","B1","2"),f.row("00002","B2","3")]);
  for(const [lineKey,quantity] of [["00001","5"],["00002","3"]]){
   const save=await f.user("/990001/line","PATCH",{lineKey,expectedVersion:1,quantity});assert.equal(save.status,200,JSON.stringify(save));
  }
  f.sql.prepare("UPDATE stocktake_sheets SET first_confirmed_by=1,first_confirmed_at=?,second_confirmed_by=1,second_confirmed_at=?,erp_confirmed_at=? WHERE sheet_no='990001'")
   .run("2026-10-29T01:00:00Z","2026-10-29T02:00:00Z","2026-10-29T03:00:00Z");
  f.sql.exec("UPDATE stocktake_lines SET locked=1");
  const {result,id}=await completeInventory(f);assert.equal(result.status,200,JSON.stringify(result));
  assert.deepEqual((await f.user("")).data,[]);
  assert.equal((await f.sheet()).status,404);
  for(const table of ["stocktake_sheets","stocktake_lines","stocktake_location_counts","stocktake_line_history","stocktake_participants"])
   assert.equal(f.sql.prepare("SELECT count(*) n FROM "+table).get().n,0,table);
  const page=await f.user("/records");assert.equal(page.status,200,JSON.stringify(page));
  assert.equal(page.data.records.length,1);const record=page.data.records[0];
  assert.equal(record.sheetNo,"990001");assert.equal(record.sheetDate,"2026-10-28");
  assert.deepEqual(record.items,[{itemCode:"X0001",itemName:"合成品名"}],"one item summary despite two batches");
  assert.equal(record.firstConfirmedName,"合成盤點員甲");assert.equal(record.erpConfirmedAt,"2026-10-29T03:00:00Z");
  assert.equal(record.participants[0].name,"合成盤點員甲");assert.ok(record.participants[0].firstCountAt);
  const diff=await f.user("/records/"+record.id);assert.equal(diff.status,200,JSON.stringify(diff));
  assert.equal(diff.data.rows.length,1);assert.equal(diff.data.rows[0].bookQty,"2");assert.equal(diff.data.rows[0].actualQty,"5");
  assert.equal(diff.data.rows[0].difference,"3");assert.deepEqual(diff.data.rows[0].firstPeople,["合成盤點員甲"]);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_events WHERE entity_type='stocktake_sync' AND entity_key=?").get(id).n,1);
  assert.deepEqual(f.sql.prepare("PRAGMA foreign_key_check").all(),[]);
  const retry=await f.agent("/item-queries/"+id+"/complete",{outcome:"NOT_FOUND",sheets:[],details:[],listComplete:true,elapsedMs:20,agentVersion:"synthetic"});
  assert.equal(retry.status,409);assert.equal(f.sql.prepare("SELECT count(*) n FROM stocktake_records").get().n,1);
 }finally{f.sql.close()}
});

test("legacy or incomplete and failed syncs never archive; a complete all-skipped list preserves present sheets",async()=>{
 const f=fixture();try{
  f.insert();
  for(const listComplete of [false,undefined]){
   const {result}=await completeInventory(f,{extra:{listComplete}});assert.equal(result.status,200,JSON.stringify(result));
   assert.equal((await f.sheet()).status,200);
  }
  const {result}=await completeInventory(f,{extra:{outcome:"FAILED",errorCode:"ERP_STATE",errorMessage:null}});
  assert.equal(result.status,200);assert.equal((await f.sheet()).status,200);
  const present=await completeInventory(f,{sheets:[{sheetNo:"990001",date:"2026-10-28"}]});
  assert.equal(present.result.status,200);assert.equal((await f.sheet()).status,200);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM stocktake_records").get().n,0);
 }finally{f.sql.close()}
});

test("archive rollback preserves the active sheet and sync job when snapshot persistence fails",async()=>{
 const f=fixture();try{
  f.insert();f.sql.exec("CREATE TRIGGER synthetic_archive_failure BEFORE INSERT ON stocktake_record_items BEGIN SELECT RAISE(ABORT,'synthetic archive failure'); END");
  const {result,id}=await completeInventory(f);assert.equal(result.status,500);
  assert.equal((await f.sheet()).status,200);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM stocktake_records").get().n,0);
  assert.equal(f.sql.prepare("SELECT status FROM erp_item_queries WHERE id=?").get(id).status,"RUNNING");
 }finally{f.sql.close()}
});

test("archive respects request generations and pending ERP writes, and a reused sheet number gets its own history",async()=>{
 const f=fixture();try{
  f.insert();
  const job=await f.user("/sync","POST");await f.agent("/item-queries/claim",{agentVersion:"synthetic",erpState:"BROWSE",queryTypes:["STOCKTAKE_SYNC"]});
  f.insert("990002");
  const done=await f.agent("/item-queries/"+job.data.id+"/complete",{outcome:"NOT_FOUND",sheets:[],details:[],listComplete:true,elapsedMs:20,agentVersion:"synthetic"});
  assert.equal(done.status,200,JSON.stringify(done));assert.equal((await f.sheet("990002")).status,200);
  assert.equal((await f.sheet()).status,404);
  // Re-create the same ERP sheet number with a different generation after it was archived.
  f.insert();f.sql.exec("UPDATE stocktake_sheets SET created_at='2026-11-01T00:00:00Z' WHERE sheet_no='990001'");
  const again=await completeInventory(f);assert.equal(again.result.status,200,JSON.stringify(again.result));
  assert.equal(f.sql.prepare("SELECT count(*) n FROM stocktake_records WHERE sheet_no='990001'").get().n,2);
 }finally{f.sql.close()}
 const writing=fixture();try{
  await prepareWrite(writing);
  writing.sql.exec("UPDATE erp_item_queries SET status='QUEUED',claim_hash=NULL,started_at=NULL WHERE query_type='STOCKTAKE_WRITE'");
  const {result}=await completeInventory(writing);assert.equal(result.status,200,JSON.stringify(result));
  assert.equal((await writing.sheet()).status,200);assert.equal(writing.sql.prepare("SELECT count(*) n FROM stocktake_records").get().n,0);
 }finally{writing.sql.close()}
});

test("record reads require module access, have stable date/id pagination, and do not expose raw count history",async()=>{
 const denied=fixture("USER",false);try{assert.equal((await denied.user("/records")).status,403)}finally{denied.sql.close()}
 const f=fixture("USER");try{
  for(let i=1;i<=12;i++)f.insert(String(990000+i));
  const {result}=await completeInventory(f);assert.equal(result.status,200,JSON.stringify(result));
  const first=(await f.user("/records")).data;assert.equal(first.records.length,10);assert.ok(first.nextBefore);
  const last=(await f.user("/records?before="+encodeURIComponent(first.nextBefore))).data;
  assert.equal(last.records.length,2);assert.equal(last.nextBefore,null);
  assert.equal(new Set([...first.records,...last.records].map(r=>r.id)).size,12);
  assert.equal(first.records[0].sheetNo,"990012");
  assert.equal(JSON.stringify(first).includes("bookQty"),false,"list reads items/participants, differences are lazy");
  assert.equal((await f.user("/records?before=invalid")).status,422);
  assert.equal((await f.user("/records/999999")).status,404);
  assert.equal((await f.user("/records/"+first.records[0].id+"?before=bad%7Ccursor")).status,422);
 }finally{f.sql.close()}
});

test("multi-location archive sums each ERP batch once, preserves fractional/negative differences and leaves incomplete recount unknown",async()=>{
 const f=fixture();try{
  f.insert("990001",[{...f.row("00001","B1","1.0001"),location:"1324;1325"},f.row("00002","B2","2")]);
  f.sql.exec("UPDATE stocktake_location_counts SET first_qty='0.25',first_by=1,first_at='2026-10-29T01:00:00Z' WHERE source_line_key='00001'");
  f.sql.exec("UPDATE stocktake_location_counts SET first_qty='2',first_by=1,first_at='2026-10-29T01:00:00Z' WHERE source_line_key='00002'");
  f.sql.exec("UPDATE stocktake_sheets SET first_confirmed_at='2026-10-29T02:00:00Z'; UPDATE stocktake_lines SET locked=1 WHERE line_key='00001'");
  const {result}=await completeInventory(f);assert.equal(result.status,200,JSON.stringify(result));
  const record=(await f.user("/records")).data.records[0];
  const rows=(await f.user("/records/"+record.id)).data.rows;
  assert.equal(rows[0].firstQty,"0.5");assert.equal(rows[0].bookQty,"1.0001");assert.equal(rows[0].difference,"-0.5001");
  assert.equal(rows[1].firstQty,"2");assert.equal(rows[1].actualQty,null);assert.equal(rows[1].difference,null);
 }finally{f.sql.close()}
});

test("single-sheet refresh cannot archive other sheets and archive data survives portable backup/restore",async()=>{
 const f=fixture(),target=fixture();try{
  f.insert();f.insert("990002");
  const job=await f.user("/990001/refresh","POST");assert.equal(job.status,200);
  await f.agent("/item-queries/claim",{agentVersion:"synthetic",erpState:"BROWSE",queryTypes:["STOCKTAKE_SYNC"]});
  const done=await f.agent("/item-queries/"+job.data.id+"/complete",{outcome:"FOUND",listComplete:true,sheets:[{sheetNo:"990001",date:"2026-10-28"}],
   details:[{sheetNo:"990001",rows:[f.row("00001","B1","2")]}],elapsedMs:20,agentVersion:"synthetic"});
  assert.equal(done.status,200,JSON.stringify(done));assert.equal((await f.sheet("990002")).status,200);
  await completeInventory(f);
  const backup=await build({entryPoints:["scripts/test-support/portable-backup.ts"],bundle:true,write:false,platform:"node",format:"esm"});
  const {exportPortableBackup,restoreIntoEmptyDatabase}=await import("data:text/javascript;base64,"+Buffer.from(backup.outputFiles[0].text).toString("base64"));
  const bundle=await exportPortableBackup(f.db,{workspaceScope:"synthetic",appVersion:"0.12.1"});
  // Restore targets must be empty; fixture's member/grant/credential rows are synthetic seeds.
  target.sql.exec("DELETE FROM app_member_module_access; DELETE FROM app_members; DELETE FROM erp_item_agent_credentials");
  await restoreIntoEmptyDatabase(target.db,bundle,"synthetic");
  for(const table of ["stocktake_records","stocktake_record_items","stocktake_record_participants","stocktake_record_differences"])
   assert.deepEqual(target.sql.prepare("SELECT * FROM "+table+" ORDER BY 1,2").all(),f.sql.prepare("SELECT * FROM "+table+" ORDER BY 1,2").all());
  assert.deepEqual(target.sql.prepare("PRAGMA foreign_key_check").all(),[]);
 }finally{f.sql.close();target.sql.close()}
});

test("archive totals above JSON safe integers remain exact, and lazy difference pages can reach every row",async()=>{
 const f=fixture();try{
  f.insert("990001",[f.row("00001","B1","1")]);
  f.sql.exec("DELETE FROM stocktake_location_counts; WITH RECURSIVE n(i) AS (SELECT 1000 UNION ALL SELECT i+1 FROM n WHERE i<2000) INSERT INTO stocktake_location_counts(sheet_no,source_line_key,warehouse_name,location_code,erp_location_code,first_qty,first_by,first_at) SELECT '990001','00001','倉甲',printf('%04d',i),'1324','999999999.9999',1,'2026-10-29T01:00:00Z' FROM n");
  const {result}=await completeInventory(f);assert.equal(result.status,200,JSON.stringify(result));
  const stored=f.sql.prepare("SELECT first_units,difference_units FROM stocktake_record_differences").get();
  const expected=9999999999999n*1001n;
  assert.equal(stored.first_units,String(expected));assert.equal(stored.difference_units,String(expected-10000n));
  const record=(await f.user("/records")).data.records[0];
  assert.equal((await f.user("/records/"+record.id)).data.rows[0].actualQty,"1000999999999.8999");
 }finally{f.sql.close()}
 const pages=fixture();try{
  pages.insert("990001",Array.from({length:105},(_,i)=>pages.row(String(i+1).padStart(5,"0"),"B"+i,"1")));
  pages.sql.exec("UPDATE stocktake_location_counts SET first_qty='0',first_by=1,first_at='2026-10-29T01:00:00Z'");
  await completeInventory(pages);
  const record=(await pages.user("/records")).data.records[0];
  const first=(await pages.user("/records/"+record.id)).data;
  assert.equal(first.rows.length,100);assert.equal(first.nextBefore,"00100");
  const second=(await pages.user("/records/"+record.id+"?before="+first.nextBefore)).data;
  assert.equal(second.rows.length,5);assert.equal(second.nextBefore,null);
  assert.equal(new Set([...first.rows,...second.rows].map(r=>r.lineKey)).size,105);
 }finally{pages.sql.close()}
});
test("blind COUNTING API has no bookQty, audit does not include per-line changes, conflict is per row",async()=>{
 const f=fixture();try{
  f.insert();
  let d=(await f.sheet()).data;
  assert.equal(d.sheet.status,"COUNTING");
  assert.ok(d.lines.every(l=>!("bookQty" in l)),JSON.stringify(d.lines));
  assert.equal(JSON.stringify(d).includes("bookQty"),false);
  const first=d.lines[0],second=d.lines[1];
  const one=await f.user("/990001/line","PATCH",{lineKey:first.lineKey,quantity:"1",expectedVersion:first.version});
  assert.equal(one.status,200,JSON.stringify(one));
  assert.equal((await f.user("/990001/line","PATCH",{lineKey:first.lineKey,quantity:"3",expectedVersion:1})).status,409);
  assert.equal((await f.user("/990001/line","PATCH",{lineKey:second.lineKey,quantity:"2",expectedVersion:second.version})).status,200);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM stocktake_line_history").get().n,2);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_type='stocktake'").get().n,0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM stocktake_participants").get().n,1);
  d=(await f.sheet()).data;
  const c=await f.user("/990001/first-confirm","POST",{expectedVersion:d.sheet.version});
  assert.equal(c.status,200,JSON.stringify(c));
  assert.equal(c.data.sheet.status,"RECOUNTING");
  assert.ok(c.data.lines.every(l=>"bookQty" in l));
  assert.ok(c.data.lines.every(l=>l.locked),"1+2 vs 2+1 must lock at item total, not batch");
 }finally{f.sql.close()}
});
test("adding a batch requires an existing batch-managed item and rejects duplicates",async()=>{
 const f=fixture();try{
  f.insert();
  assert.equal((await f.user("/990001/batches","POST",{itemCode:"X9999",batch:"B9",quantity:"1"})).status,422);
  assert.equal((await f.user("/990001/batches","POST",{itemCode:"X0001",batch:"B1",quantity:"1"})).status,409);
  const added=await f.user("/990001/batches","POST",{itemCode:"X0001",batch:"B9",quantity:"1"});
  assert.equal(added.status,200,JSON.stringify(added));assert.equal(added.data.sheet.total,3);
  const newLine=added.data.line;
  assert.equal(newLine.bookQty,undefined,"blind even for added batch");
  assert.equal((await f.user("/990001/batches","DELETE",{lineKey:newLine.lineKey,expectedVersion:newLine.version})).status,409);
  assert.equal((await f.user("/990001/batches","DELETE",{lineKey:newLine.lineKey,expectedVersion:newLine.version,confirmNonEmpty:true})).status,200);
 }finally{f.sql.close()}
});
test("difference triggers recount; write sends only changed existing batches plus new",async()=>{
 const f=fixture();try{
  f.insert();
  let d=(await f.sheet()).data;
  for(const l of d.lines) {
   const save=await f.user("/990001/line","PATCH",{lineKey:l.lineKey,expectedVersion:l.version,quantity:l.seq==="00001"?"4":"1"});
   assert.equal(save.status,200,JSON.stringify(save));
  }
  d=(await f.sheet()).data;
  assert.equal((await f.user("/990001/first-confirm","POST",{expectedVersion:d.sheet.version})).status,200);
  d=(await f.sheet()).data;
  assert.equal(d.sheet.recountNeeded,2);
  for(const l of d.lines){
   const saved=await f.user("/990001/line","PATCH",{lineKey:l.lineKey,quantity:l.seq==="00001"?"5":"1",expectedVersion:l.version});
   assert.equal(saved.status,200,JSON.stringify(saved));
  }
  d=(await f.sheet()).data;
  const confirm=await f.user("/990001/second-confirm","POST",{expectedVersion:d.sheet.version});
  assert.equal(confirm.status,200,JSON.stringify(confirm));
  const stored=f.sql.prepare("SELECT keyword FROM erp_item_queries WHERE id=?").get(confirm.data.id);
  const sent=JSON.parse(stored.keyword);
  assert.equal(sent.rows.length,1);
  assert.deepEqual(sent.rows[0],{key:"00001",seq:"00001",itemCode:"X0001",batch:"B1",quantity:"5"});
  assert.equal((await f.sheet()).data.sheet.status,"WRITING");
 }finally{f.sql.close()}
});
test("a book-matched (locked) item refuses a new location cell, which would be lost on write",async()=>{
 const f=fixture();try{
  f.insert("990001",[f.row("00001","B1","2"),{...f.row("00002","C1","3"),itemCode:"X0002"}]);
  let d=(await f.sheet()).data;
  for(const c of d.locationCounts){
   const saved=await f.user("/990001/line","PATCH",{locationCountId:c.id,expectedVersion:c.version,quantity:c.sourceLineKey==="00001"?"1":"3"});
   assert.equal(saved.status,200,JSON.stringify(saved));
  }
  d=(await f.sheet()).data;
  assert.equal((await f.user("/990001/first-confirm","POST",{expectedVersion:d.sheet.version})).status,200);
  const locked=(await f.sheet()).data.lines.find(l=>l.locked);
  assert.equal(locked.itemCode,"X0002");
  const add=await f.user("/990001/batches","POST",{itemCode:"X0002",batch:"C1",warehouseName:locked.warehouseName,locationCode:"9999",quantity:"1"});
  assert.equal(add.status,409,JSON.stringify(add));
 }finally{f.sql.close()}
});
test("SYNC validates exact job payload and never reveals book quantities in user read",async()=>{
 const f=fixture();try{
  const created=await f.user("/sync","POST");
  assert.equal(created.status,200,JSON.stringify(created));
  const claimed=await f.agent("/item-queries/claim",{agentVersion:"synthetic",erpState:"BROWSE",queryTypes:["STOCKTAKE_SYNC"]});
  assert.equal(claimed.status,200,JSON.stringify(claimed));
  assert.deepEqual(claimed.data.job.skipSheets,[]);
  assert.equal(claimed.data.job.onlySheet,null);
  const invalid=await f.agent("/item-queries/"+created.data.id+"/complete",{outcome:"FOUND",sheets:[{sheetNo:"990001",date:"2026-10-28"}],
   details:[{sheetNo:"990001",rows:[f.row("001","B1","2")]}],elapsedMs:25,agentVersion:"synthetic"});
  assert.equal(invalid.status,400,"seq must have 5 digits");
  const ok=await f.agent("/item-queries/"+created.data.id+"/complete",{outcome:"FOUND",sheets:[{sheetNo:"990001",date:"2026-10-28"}],
   details:[{sheetNo:"990001",rows:[f.row("00001","B1","2")]}],elapsedMs:25,agentVersion:"synthetic"});
  assert.equal(ok.status,200,JSON.stringify(ok));
  const d=(await f.sheet()).data;
  assert.equal(d.lines.length,1);
  assert.equal(JSON.stringify(d).includes("bookQty"),false);
  assert.equal(f.sql.prepare("SELECT result_json FROM erp_item_queries WHERE id=?").get(created.data.id).result_json,null);
  const repeat=await f.user("/sync","POST");
  assert.equal(repeat.status,200);
  const second=await f.agent("/item-queries/claim",{agentVersion:"synthetic",erpState:"BROWSE",queryTypes:["STOCKTAKE_SYNC"]});
  assert.deepEqual(second.data.job.skipSheets,["990001"]);
 }finally{f.sql.close()}
});


async function prepareWrite(f, counts=["4","1"], recount=["5","1"]) {
 f.insert();
 for(const line of (await f.sheet()).data.lines){
   const n=Number(line.seq)-1;
   const result=await f.user("/990001/line","PATCH",{lineKey:line.lineKey,expectedVersion:line.version,quantity:counts[n]});
   assert.equal(result.status,200,JSON.stringify(result));
 }
 let d=(await f.sheet()).data;
 assert.equal((await f.user("/990001/first-confirm","POST",{expectedVersion:d.sheet.version})).status,200);
 d=(await f.sheet()).data;
 for(const line of d.lines){
   if(line.locked)continue;
   const n=Number(line.seq)-1;
   const result=await f.user("/990001/line","PATCH",{lineKey:line.lineKey,expectedVersion:line.version,quantity:recount[n]});
   assert.equal(result.status,200,JSON.stringify(result));
 }
 d=(await f.sheet()).data;
 const created=await f.user("/990001/second-confirm","POST",{expectedVersion:d.sheet.version});
 assert.equal(created.status,200,JSON.stringify(created));
 const claimed=await f.agent("/item-queries/claim",{
   agentVersion:"synthetic",erpState:"BROWSE",queryTypes:["STOCKTAKE_WRITE"]});
 assert.equal(claimed.status,200,JSON.stringify(claimed));
 assert.equal(claimed.data.job.id,created.data.id);
 assert.equal(claimed.data.job.sheetNo,"990001");
 return {id:created.data.id,rows:claimed.data.job.rows};
}
function writeComplete(id,rows,overrides={}) {
 return {outcome:"FOUND",sheetNo:"990001",
  results:rows.map(l=>({key:l.key,ok:true,erpSeq:l.seq,message:"已核對"})),
  confirmed:true,mismatches:[],elapsedMs:15,agentVersion:"synthetic",...overrides};
}
test("WRITE complete is atomic, ERP_CONFIRMED, never writes quantities to shared Audit",async()=>{
 const f=fixture();try{
   const {id,rows}=await prepareWrite(f);
   assert.equal(rows.length,1);
   assert.equal(rows[0].key,"00001");
   const response=await f.agent("/item-queries/"+id+"/complete",writeComplete(id,rows));
   assert.equal(response.status,200,JSON.stringify(response));
   assert.equal((await f.sheet()).data.sheet.status,"ERP_CONFIRMED");
   assert.ok((await f.sheet()).data.sheet.erpConfirmedAt);
   const job=f.sql.prepare("SELECT status,result_json FROM erp_item_queries WHERE id=?").get(id);
   assert.equal(job.status,"DONE");
   assert.equal(job.result_json,null);
   const audit=f.sql.prepare("SELECT metadata_json FROM audit_events WHERE entity_type='erp_item_query' AND action='erp_item_query.completed' AND entity_key=?").get(id);
   assert.ok(audit);
   assert.doesNotMatch(audit.metadata_json,/"quantity"/);
   assert.doesNotMatch(audit.metadata_json,/"rows"/);
   assert.equal((await f.user("/990001/retry-write","POST",{expectedVersion:(await f.sheet()).data.sheet.version})).status,409);
 }finally{f.sql.close()}
});
test("WRITE mismatch on a never-written original line is accepted, blocks confirmation and permits explicit retry",async()=>{
 const f=fixture();try{
   const {id,rows}=await prepareWrite(f);
   const mismatch={key:"00002",seq:"00002",itemCode:"X0001",batch:"B2",expected:"1",actual:"0"};
   let response=await f.agent("/item-queries/"+id+"/complete",
     writeComplete(id,rows,{confirmed:false,mismatches:[mismatch]}));
   assert.equal(response.status,200,JSON.stringify(response));
   let sheet=(await f.sheet()).data.sheet;
   assert.equal(sheet.status,"WRITE_FAILED");
   assert.deepEqual(sheet.writeResult.mismatches,[mismatch]);
   assert.equal(f.sql.prepare("SELECT status FROM erp_item_queries WHERE id=?").get(id).status,"FAILED");
   const retry=await f.user("/990001/retry-write","POST",{expectedVersion:sheet.version});
   assert.equal(retry.status,200,JSON.stringify(retry));
   assert.notEqual(retry.data.id,id);
   const claim=await f.agent("/item-queries/claim",{
      agentVersion:"synthetic",erpState:"BROWSE",queryTypes:["STOCKTAKE_WRITE"]});
   assert.equal(claim.status,200,JSON.stringify(claim));
   assert.deepEqual(claim.data.job.rows,rows);
   response=await f.agent("/item-queries/"+retry.data.id+"/complete",writeComplete(retry.data.id,rows));
   assert.equal(response.status,200,JSON.stringify(response));
   sheet=(await f.sheet()).data.sheet;
   assert.equal(sheet.status,"ERP_CONFIRMED");
   assert.equal(sheet.secondConfirmedAt!==null,true);
 }finally{f.sql.close()}
});
test("WRITE rejects unrelated INVR11 mismatch keys and inconsistent confirmation without finishing job",async()=>{
 const f=fixture();try{
   const {id,rows}=await prepareWrite(f);
   for(const extra of [
     {confirmed:false,mismatches:[{key:"FAKE",seq:"00002",itemCode:"X0001",batch:"B2",expected:"1",actual:"0"}]},
     {confirmed:true,mismatches:[{key:"00002",seq:"00002",itemCode:"X0001",batch:"B2",expected:"1",actual:"0"}]},
     {results:[{key:"WRONG",ok:true,erpSeq:"00001",message:"ok"}]},
   ]){
     const response=await f.agent("/item-queries/"+id+"/complete",writeComplete(id,rows,extra));
     assert.equal(response.status,400,JSON.stringify(response));
     assert.equal(f.sql.prepare("SELECT status FROM erp_item_queries WHERE id=?").get(id).status,"RUNNING");
     assert.equal((await f.sheet()).data.sheet.status,"WRITING");
   }
 }finally{f.sql.close()}
});
test("WRITE empty rows still requires INVR11/INVI06 confirmation",async()=>{
 const f=fixture();try{
   const {id,rows}=await prepareWrite(f,["2","1"],["2","1"]);
   assert.deepEqual(rows,[]);
   const completed=await f.agent("/item-queries/"+id+"/complete",writeComplete(id,rows));
   assert.equal(completed.status,200,JSON.stringify(completed));
   assert.equal((await f.sheet()).data.sheet.status,"ERP_CONFIRMED");
 }finally{f.sql.close()}
});


test("running WRITE 3600-second timeout releases WRITING and requires an explicit supervisor retry",async()=>{
 const f=fixture();try{
   const {id}=await prepareWrite(f);
   f.sql.prepare("UPDATE erp_item_queries SET started_at='2020-01-01T00:00:00.000Z' WHERE id=?").run(id);
   const poll=await f.agent("/item-queries/claim",{agentVersion:"synthetic",erpState:"BROWSE",
      queryTypes:["STOCKTAKE_WRITE"]});
   assert.equal(poll.status,200,JSON.stringify(poll));
   await f.housekeeping();
   assert.equal(f.sql.prepare("SELECT status,error_code FROM erp_item_queries WHERE id=?").get(id).status,"FAILED");
   const sheet=(await f.sheet()).data.sheet;
   assert.equal(sheet.status,"WRITE_FAILED");
   assert.match(JSON.stringify(sheet.writeResult),/逾時/);
   const retry=await f.user("/990001/retry-write","POST",{expectedVersion:sheet.version});
   assert.equal(retry.status,200,JSON.stringify(retry));
   assert.equal((await f.sheet()).data.sheet.status,"WRITING");
 }finally{f.sql.close()}
});
test("pre-existing untouched COUNTING sheet may refresh only before any counts are entered",async()=>{
 const f=fixture();try{
   f.insert();
   let refreshed=await f.user("/990001/refresh","POST");
   assert.equal(refreshed.status,200,JSON.stringify(refreshed));
   let claimed=await f.agent("/item-queries/claim",{agentVersion:"synthetic",erpState:"BROWSE",
      queryTypes:["STOCKTAKE_SYNC"]});
   assert.equal(claimed.status,200,JSON.stringify(claimed));
   assert.equal(claimed.data.job.onlySheet,"990001");
   const complete=await f.agent("/item-queries/"+refreshed.data.id+"/complete",{
     outcome:"FOUND",sheets:[{sheetNo:"990001",date:"2026-10-28"}],
     details:[{sheetNo:"990001",rows:[f.row("00001","B1","5")]}],
     elapsedMs:35,agentVersion:"synthetic"
   });
   assert.equal(complete.status,200,JSON.stringify(complete));
   let d=(await f.sheet()).data;
   assert.equal(d.lines.length,1,"missing original line must disappear on an approved unfilled refresh");
   assert.equal(JSON.stringify(d).includes("bookQty"),false);
   assert.equal((await f.user("/990001/line","PATCH",{
     lineKey:d.lines[0].lineKey,expectedVersion:d.lines[0].version,quantity:"5"
   })).status,200);
   refreshed=await f.user("/990001/refresh","POST");
   assert.equal(refreshed.status,409,"filled count cannot be overwritten by ERP reimport");
 }finally{f.sql.close()}
});


test("STOCKTAKE_WRITE progress accepts only STOCK and preserves monotonic completion",async()=>{
 const f=fixture();try{
  const {id,rows}=await prepareWrite(f);
  const wrong=await f.agent("/item-queries/"+id+"/progress",{stage:"REPORT",done:1,total:1});
  assert.equal(wrong.status,400,JSON.stringify(wrong));
  const valid=await f.agent("/item-queries/"+id+"/progress",{stage:"STOCK",done:1,total:rows.length});
  assert.equal(valid.status,200,JSON.stringify(valid));
  const older=await f.agent("/item-queries/"+id+"/progress",{stage:"STOCK",done:0,total:rows.length});
  assert.equal(older.status,200,JSON.stringify(older));
  const row=f.sql.prepare("SELECT progress_stage,progress_done,progress_total FROM erp_item_queries WHERE id=?").get(id);
  assert.deepEqual({...row},{progress_stage:"STOCK",progress_done:1,progress_total:rows.length});
 }finally{f.sql.close()}
});
test("blind current-count rows include the actual actor name but no book quantity",async()=>{
 const f=fixture();try{
  f.insert();
  const d=(await f.sheet()).data;
  const row=d.lines[0];
  const save=await f.user("/990001/line","PATCH",{
     lineKey:row.lineKey,quantity:"2",expectedVersion:row.version});
  assert.equal(save.status,200,JSON.stringify(save));
  const fresh=(await f.sheet()).data;
  assert.equal(fresh.locationCounts[0].firstByName,"合成盤點員甲");
  assert.equal(fresh.locationCounts[0].firstBy,1);
  assert.ok(fresh.lines.every(l=>!("bookQty" in l)));
 }finally{f.sql.close()}
});


test("unignored pre-created stub is not skipped and receives its first ERP details",async()=>{
 const f=fixture();try{
  const ignored=await f.user("/ignore","POST",{sheetNo:"990001"});
  assert.equal(ignored.status,200,JSON.stringify(ignored));
  assert.deepEqual((await f.user("")).data,[]);
  const shown=(await f.user("?ignored=true")).data;
  assert.equal(shown.length,1);
  const unignored=await f.user("/ignore","DELETE",{sheetNo:"990001"});
  assert.equal(unignored.status,200,JSON.stringify(unignored));
  assert.equal((await f.user("/ignore","POST",{sheetNo:"990001"})).status,200);
  assert.equal((await f.user("/ignore","POST",{sheetNo:"990001"})).status,409,"a duplicate ignore is refused");
  assert.equal((await f.user("/ignore","DELETE",{sheetNo:"990001"})).status,200);
  assert.deepEqual(f.sql.prepare("SELECT action FROM audit_events WHERE entity_type='stocktake' AND entity_key='990001' ORDER BY id").all().map(r=>r.action),
   ["stocktake.sync_ignored","stocktake.sync_unignored","stocktake.sync_ignored","stocktake.sync_unignored"]);
  assert.deepEqual((await f.user("")).data,[],"removing ignore must not create a WEB sheet");
  assert.deepEqual((await f.user("?ignored=true")).data,[]);
  const sync=await f.user("/sync","POST");
  assert.equal(sync.status,200,JSON.stringify(sync));
  const claimed=await f.agent("/item-queries/claim",{agentVersion:"synthetic",erpState:"BROWSE",
   queryTypes:["STOCKTAKE_SYNC"]});
  assert.equal(claimed.status,200,JSON.stringify(claimed));
  assert.deepEqual(claimed.data.job.skipSheets,[]);
  const completed=await f.agent("/item-queries/"+sync.data.id+"/complete",{
    outcome:"FOUND",sheets:[{sheetNo:"990001",date:"2026-10-28"}],
    details:[{sheetNo:"990001",rows:[f.row("00001","B1","2")]}],
    elapsedMs:15,agentVersion:"synthetic"
  });
  assert.equal(completed.status,200,JSON.stringify(completed));
  const d=(await f.sheet()).data;
  assert.equal(d.lines.length,1);
  assert.equal(d.sheet.status,"COUNTING");
  assert.equal(d.lines[0].bookQty,undefined);
 }finally{f.sql.close()}
});


test("STOCKTAKE_SYNC imports 3000 rows with bulk JSON1 in one atomic completion; 3001 is rejected",async()=>{
 const f=fixture();try{
  const created=await f.user("/sync","POST");
  assert.equal(created.status,200,JSON.stringify(created));
  const claim=await f.agent("/item-queries/claim",{agentVersion:"synthetic",erpState:"BROWSE",
    queryTypes:["STOCKTAKE_SYNC"]});
  assert.equal(claim.status,200,JSON.stringify(claim));
  const rows=Array.from({length:3000},(_,i)=>f.row(String(i+1).padStart(5,"0"),"LOT"+i,"1"));
  const body={outcome:"FOUND",sheets:[{sheetNo:"990001",date:"2026-10-28"}],
    details:[{sheetNo:"990001",rows}],elapsedMs:1500,agentVersion:"synthetic"};
  const tooMany=await f.agent("/item-queries/"+created.data.id+"/complete",
    {...body,details:[{sheetNo:"990001",rows:[...rows, f.row("03001","LOT3001","1")]}]});
  assert.equal(tooMany.status,400,JSON.stringify(tooMany).slice(0,1000));
  assert.equal(f.sql.prepare("SELECT count(*) n FROM stocktake_lines").get().n,0);
  const saved=await f.agent("/item-queries/"+created.data.id+"/complete",body);
  assert.equal(saved.status,200,JSON.stringify(saved).slice(0,1000));
  assert.equal(f.sql.prepare("SELECT count(*) n FROM stocktake_lines").get().n,3000);
  assert.equal(f.sql.prepare("SELECT result_json FROM erp_item_queries WHERE id=?")
    .get(created.data.id).result_json,null);
  const detail=await f.sheet();
  assert.equal(detail.status,200);
  assert.equal(detail.data.lines.length,3000);
  assert.equal(JSON.stringify(detail.data).includes("bookQty"),false);
 }finally{f.sql.close()}
});


test("new batch must receive ERP sequence and existing batch must keep its sequence before CONFIRMED",async()=>{
 const validate=await compile("worker/http/stocktake-erp.ts","validateWriteResult");
 const base={outcome:"FOUND",sheetNo:"990001",confirmed:true,mismatches:[]};
 const added=[{key:"N0001",seq:null,itemCode:"X0001",batch:"NEW",quantity:"3"}];
 assert.throws(()=>validate({...base,results:[{key:"N0001",ok:true,erpSeq:null,message:"ok"}]},
   "990001",added),/ERP/);
 assert.deepEqual(validate({...base,results:[{key:"N0001",ok:true,erpSeq:"00003",message:"ok"}]},
   "990001",added).results.map(x=>x.erpSeq),["00003"]);
 const existing=[{key:"00001",seq:"00001",itemCode:"X0001",batch:"B1",quantity:"1"}];
 assert.throws(()=>validate({...base,results:[{key:"00001",ok:true,erpSeq:"00002",message:"ok"}]},
   "990001",existing),/ERP/);
});


test("each member has at most 3 active stocktake ERP jobs and fourth receives actionable 409",async()=>{
 const f=fixture();try{
  for(let i=0;i<3;i++){
   const created=await f.user("/sync","POST");
   assert.equal(created.status,200,JSON.stringify(created));
  }
  const fourth=await f.user("/sync","POST");
  assert.equal(fourth.status,409,JSON.stringify(fourth));
  assert.equal(fourth.error.code,"ERP_QUEUE_LIMIT");
  assert.equal(f.sql.prepare("SELECT count(*) n FROM erp_item_queries WHERE status='QUEUED'").get().n,3);
 }finally{f.sql.close()}
});

// Claude review (2026-10-29): robustness fixes.
test("a failed WRITE may carry no rows and leaves the sheet WRITE_FAILED for retry",async()=>{
 const f=fixture();try{
  const {id}=await prepareWrite(f);
  const failed=await f.agent("/item-queries/"+id+"/complete",{outcome:"FAILED",sheetNo:"990001",results:[],confirmed:false,mismatches:[],
   errorCode:"ERP_SEATS_FULL",errorMessage:null,elapsedMs:5,agentVersion:"synthetic"});
  assert.equal(failed.status,200,JSON.stringify(failed));
  assert.equal((await f.sheet()).data.sheet.status,"WRITE_FAILED");
 }finally{f.sql.close()}
});
test("a failed SYNC may omit the lists; a refresh may list every sheet; a sheet ignored meanwhile is skipped",async()=>{
 const f=fixture();try{
  const first=await f.user("/sync","POST");
  await f.agent("/item-queries/claim",{agentVersion:"synthetic",erpState:"BROWSE",queryTypes:["STOCKTAKE_SYNC"]});
  const failed=await f.agent("/item-queries/"+first.data.id+"/complete",{outcome:"FAILED",errorCode:"ERP_NOT_OPEN",errorMessage:null,elapsedMs:5,agentVersion:"synthetic"});
  assert.equal(failed.status,200,JSON.stringify(failed));
  // Ignored after the claim: its details are skipped, the other sheet is kept.
  const second=await f.user("/sync","POST");
  await f.agent("/item-queries/claim",{agentVersion:"synthetic",erpState:"BROWSE",queryTypes:["STOCKTAKE_SYNC"]});
  assert.equal((await f.user("/ignore","POST",{sheetNo:"990002"})).status,200);
  const done=await f.agent("/item-queries/"+second.data.id+"/complete",{outcome:"FOUND",
   sheets:[{sheetNo:"990001",date:"2026-10-28"},{sheetNo:"990002",date:"2026-10-28"}],
   details:[{sheetNo:"990001",rows:[f.row("00001","B1","2"),f.row("00002","B1","3")]},{sheetNo:"990002",rows:[f.row("00001","B1","2")]}],
   elapsedMs:5,agentVersion:"synthetic"});
  assert.equal(done.status,200,JSON.stringify(done));
  assert.equal((await f.sheet("990001")).data.lines.length,2,"the same 品號＋批號 twice on an ERP sheet is kept");
  assert.equal(f.sql.prepare("SELECT COUNT(*) AS n FROM stocktake_sheets WHERE sheet_no='990002'").get().n,0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM stocktake_lines WHERE sheet_no='990002'").get().n,0);
  // Refresh: the agent may return the whole list with only this sheet's details.
  const refresh=await f.user("/990001/refresh","POST");
  assert.equal(refresh.status,200,JSON.stringify(refresh));
  await f.agent("/item-queries/claim",{agentVersion:"synthetic",erpState:"BROWSE",queryTypes:["STOCKTAKE_SYNC"]});
  const refreshed=await f.agent("/item-queries/"+refresh.data.id+"/complete",{outcome:"FOUND",
   sheets:[{sheetNo:"990001",date:"2026-10-28"},{sheetNo:"990002",date:"2026-10-28"}],
   details:[{sheetNo:"990001",rows:[f.row("00001","B1","5")]}],elapsedMs:5,agentVersion:"synthetic"});
  assert.equal(refreshed.status,200,JSON.stringify(refreshed));
  assert.equal((await f.sheet("990001")).data.lines.length,1);
 }finally{f.sql.close()}
});
test("a counted quantity cannot be negative",async()=>{
 const f=fixture();try{
  f.insert();const line=(await f.sheet()).data.lines[0];
  assert.equal((await f.user("/990001/line","PATCH",{lineKey:line.lineKey,expectedVersion:line.version,quantity:"-1"})).status,422);
  assert.equal((await f.user("/990001/line","PATCH",{lineKey:line.lineKey,expectedVersion:line.version,quantity:"0"})).status,200);
 }finally{f.sql.close()}
});

test("incremental GET returns only changed lines and deletion tombstones",async()=>{
 const f=fixture();try{
   f.insert();
   const before=(await f.sheet()).data;
   assert.equal(before.sheet.total,2);
   assert.equal(before.sheet.counted,0);
   const scannedBefore=f.scans.details;
   const idle=(await f.user("/990001?since="+before.sheet.version)).data;
   assert.deepEqual(idle.lines,[]);
   assert.equal(f.scans.details,scannedBefore,"unchanged revision must not query line detail");
   const first=before.lines[0];
   const patched=await f.user("/990001/line","PATCH",{lineKey:first.lineKey,quantity:"2",expectedVersion:first.version});
   assert.equal(patched.status,200,JSON.stringify(patched));
   assert.equal(patched.data.sheet.counted,1);
   assert.equal(patched.data.locationCount.sourceLineKey,first.lineKey);
   assert.equal(patched.data.lines,undefined);
   const delta=(await f.user("/990001?since="+before.sheet.version)).data;
   assert.equal(delta.lines.length,0,"only the modified location cell should be returned");
   assert.equal(delta.locationCounts.length,1);
   assert.equal(delta.locationCounts[0].sourceLineKey,first.lineKey);
   assert.equal(delta.sheet.counted,1);
   const added=await f.user("/990001/batches","POST",{itemCode:"X0001",batch:"NEW",quantity:"1"});
   assert.equal(added.status,200,JSON.stringify(added));
   assert.equal(added.data.sheet.total,3);
   assert.equal(added.data.sheet.counted,2);
   const revision=added.data.sheet.version;
   const removed=await f.user("/990001/batches","DELETE",{lineKey:added.data.line.lineKey,expectedVersion:added.data.line.version,confirmNonEmpty:true});
   assert.equal(removed.status,200,JSON.stringify(removed));
   assert.equal(removed.data.sheet.total,2);
   assert.equal(removed.data.sheet.counted,1);
   const changes=(await f.user("/990001?since="+revision)).data;
   assert.deepEqual(changes.removedKeys,[added.data.line.lineKey]);
   assert.deepEqual(changes.lines,[]);
 }finally{f.sql.close()}
});

test("multi-location single ERP seq: separate first/recount cells, no partial confirmation, one write row",async()=>{
 const f=fixture();try{
  f.insert("990001",[{...f.row("00001","LOT1","100"),location:"1324;3133"}]);
  let data=(await f.sheet()).data;
  assert.equal(data.lines.length,1);
  assert.equal(data.locationCounts.length,2);
  assert.equal(data.sheet.total,2);
  const a=data.locationCounts.find(c=>c.locationCode==="1324"),b=data.locationCounts.find(c=>c.locationCode==="3133");
  assert.equal((await f.user("/990001/line","PATCH",{locationCountId:a.id,quantity:"40",expectedVersion:a.version})).status,200);
  assert.equal((await f.user("/990001/first-confirm","POST",{expectedVersion:2})).status,409);
  assert.equal((await f.user("/990001/line","PATCH",{locationCountId:b.id,quantity:"55",expectedVersion:b.version})).status,200);
  data=(await f.sheet()).data;assert.equal(data.sheet.counted,2);
  assert.equal((await f.user("/990001/first-confirm","POST",{expectedVersion:data.sheet.version})).status,200);
  data=(await f.sheet()).data;assert.equal(data.sheet.recountNeeded,2);
  assert.equal(data.lines[0].locked,false);
  for(const c of data.locationCounts){
   const qty=c.locationCode==="1324"?"42":"53";
   const r=await f.user("/990001/line","PATCH",{locationCountId:c.id,quantity:qty,expectedVersion:c.version});
   assert.equal(r.status,200,JSON.stringify(r));
  }
  data=(await f.sheet()).data;
  const confirmed=await f.user("/990001/second-confirm","POST",{expectedVersion:data.sheet.version});
  assert.equal(confirmed.status,200,JSON.stringify(confirmed));
  const job=f.sql.prepare("SELECT keyword FROM erp_item_queries WHERE id=?").get(confirmed.data.id);
  const sent=JSON.parse(job.keyword);
  assert.equal(sent.rows.length,1);
  assert.deepEqual(sent.rows[0],{key:"00001",seq:"00001",itemCode:"X0001",batch:"LOT1",quantity:"95"});
 }finally{f.sql.close()}
});

test("separate location version conflicts do not collide, null is unfilled, zero is counted",async()=>{
 const f=fixture();try{
  f.insert("990001",[{...f.row("00001","LOT1","1"),location:"1324;3133"}]);
  const cells=(await f.sheet()).data.locationCounts;
  const one=await f.user("/990001/line","PATCH",{locationCountId:cells[0].id,quantity:"0",expectedVersion:1});
  assert.equal(one.status,200,JSON.stringify(one));
  const two=await f.user("/990001/line","PATCH",{locationCountId:cells[1].id,quantity:"1",expectedVersion:1});
  assert.equal(two.status,200,JSON.stringify(two));
  assert.equal((await f.sheet()).data.sheet.counted,2);
  assert.equal((await f.user("/990001/line","PATCH",{locationCountId:cells[0].id,quantity:"3",expectedVersion:1})).status,409);
  const latest=(await f.sheet()).data.locationCounts.find(c=>c.id===cells[0].id);
  assert.equal((await f.user("/990001/line","PATCH",{locationCountId:latest.id,quantity:null,expectedVersion:latest.version})).status,200);
  assert.equal((await f.sheet()).data.sheet.counted,1);
 }finally{f.sql.close()}
});

test("existing batch can be counted at another location; rename creates audited manual ERP task",async()=>{
 const f=fixture();try{
  f.insert();
  let added=await f.user("/990001/batches","POST",{itemCode:"X0001",batch:"B1",warehouseName:"倉甲",locationCode:"3133",quantity:"2"});
  assert.equal(added.status,200,JSON.stringify(added));
  assert.equal((await f.sheet()).data.lines.length,2,"same batch must not create another ERP source seq");
  assert.equal((await f.sheet()).data.locationCounts.length,3);
  assert.equal((await f.user("/990001/batches","POST",{itemCode:"X0001",batch:"B1",warehouseName:"倉甲",locationCode:"3133"})).status,409);
  let d=(await f.sheet()).data;
  assert.equal((await f.user("/990001/locations","PATCH",{
   itemCode:"X0001",warehouseName:"倉甲",fromLocation:"3133",toLocation:"0004",expectedVersion:d.sheet.version
  })).status,200);
  d=(await f.sheet()).data;
  assert.equal(d.locationCounts.find(c=>c.locationCode==="0004").erpLocationCode,"");
  const outstanding=await f.user("/990001/manual-locations");
  assert.equal(outstanding.status,200);
  const todo=outstanding.data.find(c=>c.locationCode==="0004");
  assert.equal(todo.verifiedAt,null);
  const cell=d.locationCounts.find(c=>c.id===todo.locationCountId);
  assert.equal((await f.user("/990001/manual-locations","PATCH",{
   locationCountId:todo.locationCountId,expectedVersion:cell.version,verified:true
  })).status,200);
  assert.ok((await f.user("/990001/manual-locations")).data.find(c=>c.locationCountId===cell.id).verifiedAt);
  assert.equal((await f.user("/990001/locations","PATCH",{
   itemCode:"X0001",warehouseName:"倉甲",fromLocation:"0004",toLocation:"1324",expectedVersion:(await f.sheet()).data.sheet.version
  })).status,409,"duplicate destination must never silently merge count cells");
 }finally{f.sql.close()}
});

test("ERP import rejects malformed or duplicate 4-digit locations without creating a sheet",async()=>{
 const f=fixture();try{
  const created=await f.user("/sync","POST");
  const claimed=await f.agent("/item-queries/claim",{agentVersion:"synthetic",erpState:"BROWSE",queryTypes:["STOCKTAKE_SYNC"]});
  assert.equal(claimed.status,200);
  const bad=await f.agent("/item-queries/"+created.data.id+"/complete",{outcome:"FOUND",sheets:[{sheetNo:"990001",date:"2026-10-28"}],
    details:[{sheetNo:"990001",rows:[{...f.row("00001","LOT1","1"),location:"1324;1324"}]}],elapsedMs:5,agentVersion:"synthetic"});
  // The Agent's report is accepted; the sync fails with the reason the user sees in the toast.
  assert.equal(bad.status,200,JSON.stringify(bad));
  const job=f.sql.prepare("SELECT status,error_code,error_message FROM erp_item_queries WHERE id=?").get(created.data.id);
  assert.equal(job.status,"FAILED");assert.equal(job.error_code,"DATA_INVALID");
  assert.match(job.error_message,/990001.*00001.*1324;1324/);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM stocktake_sheets").get().n,0);
 }finally{f.sql.close()}
});

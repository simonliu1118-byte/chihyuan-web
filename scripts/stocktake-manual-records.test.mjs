import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {build} from "esbuild";

async function compile(entry,name){
 const output=await build({entryPoints:[entry],bundle:true,write:false,platform:"node",format:"esm"});
 return (await import("data:text/javascript;base64,"+Buffer.from(output.outputFiles[0].text).toString("base64")))[name];
}
const handle=await compile("worker/http/store-stocktake-routes.ts","handleStoreStocktakeRoute");
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");

const PEOPLE={
 creator:{id:"emp-a",no:"9001",name:"合成人員甲",role:"USER"},
 other:{id:"emp-b",no:"9002",name:"合成人員乙",role:"USER"},
 admin:{id:"emp-c",no:"9003",name:"合成管理員",role:"ADMIN"},
};
function fixture(){
 const sql=new DatabaseSync(":memory:");
 sql.exec("PRAGMA foreign_keys=ON");
 for(const file of readdirSync(new URL("../migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort())
  sql.exec(read("migrations/"+file));
 const now="2026-12-16T01:00:00Z";
 Object.values(PEOPLE).forEach((p,i)=>{
  sql.prepare("INSERT INTO app_members(identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(?,?,?,?,?,?)").run(p.id,p.no,p.name,1,now,now);
  sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at) VALUES(?,'STORE_STOCKTAKE',1,?)").run(i+1,now);
 });
 const db={
  prepare(query){let bindings=[];const stmt=sql.prepare(query);const execute=()=>{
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
 let who=PEOPLE.creator;
 const env={DB:db,IDENTITY_APPLICATION_ID:"APP_TEST",IDENTITY_WORKSPACE_ID:"test-workspace",
  IDENTITY:{async fetch(){return Response.json({principal:{workspaceId:"test-workspace",employeeId:who.id,employeeNo:who.no,displayName:who.name,
   workspaceRole:who.role,isIdentityAdmin:false,emailVerified:true,isWorkspaceSuperAdmin:false,credentialVersion:1,employeeRevision:1},
   session:{expiresAt:"2999-01-01T00:00:00Z"}})}}};
 const call=async(as,path,method="GET",body)=>{
  who=PEOPLE[as];
  const res=await handle(new Request("https://acceptance.test/api/business/store/stocktake"+path,{method,
   headers:{"content-type":"application/json",cookie:"cyweb_identity_session=cyid_"+"a".repeat(64)},body:body===undefined?undefined:JSON.stringify(body)}),env,"synthetic-request");
  return {status:res.status,...await res.json()};
 };
 const erp=(sheetNo,sheetDate)=>{
  sql.prepare(`INSERT INTO stocktake_records(sheet_no,sheet_date,source_created_at,source_status,sync_job_id,archived_at) VALUES(?,?,?,?,?,?)`)
   .run(sheetNo,sheetDate,"2026-12-01T00:00:00Z","ERP_CONFIRMED","job-"+sheetNo,"2026-12-10T00:00:00Z");
  const id=sql.prepare("SELECT last_insert_rowid() n").get().n;
  sql.prepare("INSERT INTO stocktake_record_items(record_id,item_code,item_name) VALUES(?,?,?)").run(id,"A001","合成品名甲");
  sql.prepare("INSERT INTO stocktake_record_items(record_id,item_code,item_name) VALUES(?,?,?)").run(id,"A002","合成品名乙");
  return id;
 };
 return {sql,call,erp};
}
const good={recordDate:"2026-12-05",content:"一樓書櫃\n二樓雜誌架",sheetNo:"X-1",firstPerson:"小明",recountPerson:"小華",note:"補登"};
const audits=f=>f.sql.prepare("SELECT action,entity_key,actor_employee_id,before_json,after_json FROM audit_events WHERE entity_type='stocktake_record' ORDER BY id").all();

test("server validates required fields, date and lengths without writing or auditing",async()=>{
 const f=fixture();try{
  for(const bad of [{...good,recordDate:""},{...good,recordDate:"2026-02-30"},{...good,recordDate:"12/05"},{...good,content:"   "},{...good,content:undefined},
   {...good,content:"x".repeat(2001)},{...good,sheetNo:"x".repeat(41)},{...good,firstPerson:"x".repeat(41)},{...good,recountPerson:"x".repeat(41)},{...good,note:"x".repeat(501)},{...good,note:7}]){
   const r=await f.call("creator","/records/manual","POST",bad);
   assert.equal(r.status,422,JSON.stringify(bad));assert.equal(r.error.code,"STOCKTAKE_INVALID");
  }
  assert.equal((await f.call("creator","/records/manual","POST",[])).status,422);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM stocktake_manual_records").get().n,0);
  assert.equal(audits(f).length,0);
  const ok=await f.call("creator","/records/manual","POST",{recordDate:"2026-12-05",content:"  只有必填  "});
  assert.equal(ok.status,201,JSON.stringify(ok));
  assert.equal(ok.data.manual.content,"只有必填");assert.equal(ok.data.sheetNo,null);assert.equal(ok.data.manual.firstPerson,null);assert.equal(ok.data.manual.note,null);
 }finally{f.sql.close()}
});

test("create, edit and delete write one audit row each; only creator or admin may change a manual record",async()=>{
 const f=fixture();try{
  const created=await f.call("creator","/records/manual","POST",good);
  assert.equal(created.status,201,JSON.stringify(created));
  const id=created.data.id;
  assert.equal(created.data.source,"MANUAL");assert.equal(created.data.manual.canManage,true);assert.equal(created.data.manual.createdName,"合成人員甲");
  assert.equal(created.data.manual.content,"一樓書櫃\n二樓雜誌架");
  // Another ordinary user can read it but not change it.
  const seen=(await f.call("other","/records")).data.records.find(r=>r.source==="MANUAL"&&r.id===id);
  assert.equal(seen.manual.canManage,false);
  assert.equal((await f.call("other",`/records/manual/${id}`,"PUT",{...good,content:"改"})).status,403);
  assert.equal((await f.call("other",`/records/manual/${id}`,"DELETE")).status,403);
  assert.equal(f.sql.prepare("SELECT content FROM stocktake_manual_records").get().content,good.content);
  assert.equal(audits(f).length,1,"denied changes leave no audit");
  const edited=await f.call("creator",`/records/manual/${id}`,"PUT",{...good,content:"改過的內容",firstPerson:""});
  assert.equal(edited.status,200,JSON.stringify(edited));assert.equal(edited.data.manual.firstPerson,null);
  const adminEdit=await f.call("admin",`/records/manual/${id}`,"PUT",{...good,note:"管理員修改"});
  assert.equal(adminEdit.status,200);
  assert.equal((await f.call("admin","/records")).data.records[0].manual.canManage,true);
  assert.equal((await f.call("creator",`/records/manual/${id}`,"PUT",{...good,content:""})).status,422);
  assert.equal((await f.call("creator","/records/manual/999","PUT",good)).status,404);
  assert.equal((await f.call("creator",`/records/manual/${id}`,"DELETE")).status,200);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM stocktake_manual_records").get().n,0);
  assert.equal((await f.call("creator",`/records/manual/${id}`,"DELETE")).status,404);
  const rows=audits(f);
  assert.deepEqual(rows.map(r=>r.action),["stocktake.manual_record_created","stocktake.manual_record_updated","stocktake.manual_record_updated","stocktake.manual_record_deleted"]);
  assert.ok(rows.every(r=>r.entity_key==="M"+id));
  assert.deepEqual(rows.map(r=>r.actor_employee_id),[1,1,3,1]);
  assert.equal(JSON.parse(rows[1].before_json).content,good.content);assert.equal(JSON.parse(rows[1].after_json).content,"改過的內容");
  assert.equal(JSON.parse(rows[3].before_json).note,"管理員修改");
 }finally{f.sql.close()}
});

test("ERP-archived records stay read-only and the manual routes never touch them",async()=>{
 const f=fixture();try{
  const erpId=f.erp("990001","2026-12-05");
  assert.equal((await f.call("admin",`/records/manual/${erpId}`,"PUT",good)).status,404);
  assert.equal((await f.call("admin",`/records/manual/${erpId}`,"DELETE")).status,404);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM stocktake_records").get().n,1);
  const rec=(await f.call("creator","/records")).data.records[0];
  assert.equal(rec.source,"ERP");assert.equal(rec.manual,null);assert.equal(rec.items.length,2);
  assert.equal((await f.call("creator",`/records/${erpId}`)).status,200,"difference route keeps serving ERP ids");
 }finally{f.sql.close()}
});

test("list merges ERP and manual records by 盤點日期 and paginates with the before cursor across both sources",async()=>{
 const f=fixture();try{
  const dates=[];
  for(let i=1;i<=7;i++){f.erp("9900"+String(i).padStart(2,"0"),`2026-11-${String(i*2).padStart(2,"0")}`);dates.push(`2026-11-${String(i*2).padStart(2,"0")}`)}
  for(let i=1;i<=7;i++){
   const day=`2026-11-${String(i*2+(i%2?0:1)).padStart(2,"0")}`;dates.push(day);
   assert.equal((await f.call("creator","/records/manual","POST",{recordDate:day,content:"手動"+i})).status,201);
  }
  // Same date in both sources: both rows survive the cursor boundary.
  f.erp("990099","2026-12-20");
  assert.equal((await f.call("creator","/records/manual","POST",{recordDate:"2026-12-20",content:"同日手動"})).status,201);
  dates.push("2026-12-20","2026-12-20");
  const first=(await f.call("creator","/records")).data;
  assert.equal(first.records.length,10);assert.ok(first.nextBefore);
  assert.deepEqual(first.records.slice(0,2).map(r=>r.source),["MANUAL","ERP"],"manual sorts before ERP on the same date");
  const second=(await f.call("creator","/records?before="+encodeURIComponent(first.nextBefore))).data;
  assert.equal(second.records.length,6);assert.equal(second.nextBefore,null);
  const all=[...first.records,...second.records];
  assert.equal(new Set(all.map(r=>r.source+r.id)).size,16);
  assert.deepEqual(all.map(r=>r.sheetDate),[...dates].sort().reverse());
  assert.ok(first.nextBefore.includes("|"));
  assert.equal((await f.call("creator","/records?before=2026-11-01%7CM%7C0")).status,422);
  assert.equal((await f.call("creator","/records?before=2026-11-01%7CX%7C3")).status,422);
  assert.equal((await f.call("creator","/records?before=invalid")).status,422);
 }finally{f.sql.close()}
});

test("module access is required for every manual record route",async()=>{
 const f=fixture();try{
  f.sql.exec("DELETE FROM app_member_module_access WHERE member_id=2");
  assert.equal((await f.call("other","/records/manual","POST",good)).status,403);
  assert.equal((await f.call("other","/records/manual/1","PUT",good)).status,403);
  assert.equal((await f.call("other","/records/manual/1","DELETE")).status,403);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM stocktake_manual_records").get().n,0);
 }finally{f.sql.close()}
});

test("UI source: one-line content, detail dialog table, manual form and labels",()=>{
 const dialog=read("src/runtime/modules/StocktakeRecordsDialog.tsx"),css=read("src/runtime/modules/store.css");
 assert.match(dialog,/"共 "\+r\.items\.length\+" 項："/);
 assert.match(css,/\.cy-stocktake-record-line\{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis\}/);
 assert.match(dialog,/<span className="cy-stocktake-record-line">\{recordContentSummary\(r\)\}<\/span>/);
 assert.doesNotMatch(dialog,/ExpandToggle|RecordHistory|StoreHistoryChain/,"detail is a dialog, not an expanded row");
 assert.match(dialog,/icon=\{Icons\.eye\} label="顯示詳細"/);
 assert.match(dialog,/Icons\.edit[\s\S]*?Icons\.remove\} tone="danger"/,"manual rows edit and delete in the row");
 assert.match(dialog,/rowActionsWidth\(3\)/);
 assert.doesNotMatch(dialog,/RowTextButton/);
 const detailDialog=dialog.slice(dialog.indexOf("{current?<Dialog"),dialog.indexOf("{form?<Dialog"));
 assert.doesNotMatch(detailDialog,/footer=|showCloseButton/,"detail dialog closes with the header x only");
 assert.match(dialog,/<th scope="col">項次<\/th><th scope="col">品號<\/th><th scope="col">品名<\/th>/);
 assert.match(dialog,/StatusChip tone="neutral">手動</);
 assert.match(dialog,/新增紀錄/);
 assert.match(dialog,/showCloseButton=\{false\}/);
 assert.equal((dialog.match(/showCloseButton=\{false\}/g)||[]).length,2,"list and form dialogs use footer buttons only");
 assert.match(dialog,/size="medium" showCloseButton=\{false\} title=\{form\.id===null\?"新增盤點紀錄":"修改盤點紀錄"\}/);
 assert.match(dialog,/onKeyDown=\{enterAdvancesFields\}/);
 assert.match(dialog,/label:"盤點日期",required:true/);assert.match(dialog,/label:"盤點內容",required:true/);
 assert.match(dialog,/>取消<\/button>[\s\S]*?>儲存<\/button>/);
 const labels=read("src/runtime/modules/change-log-labels.ts");
 for(const a of ["manual_record_created","manual_record_updated","manual_record_deleted"])assert.match(labels,new RegExp("stocktake\\."+a));
 assert.match(labels,/stocktake_record:"盤點紀錄"/);
});

test("0111 migration, backup columns, validators and docs agree",()=>{
 const migrations=readdirSync(new URL("../migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort();
 assert.ok(migrations.includes("0111_stocktake_manual_records.sql"));
 assert.equal(migrations.at(-1),"0126_erp_missing_reviews_finance_settings.sql");
 assert.match(read("worker/backup/portable-backup.ts"),/CURRENT_MIGRATION = "0126_erp_missing_reviews_finance_settings"/);
 assert.match(read("worker/backup/schema-columns.ts"),/"stocktake_manual_records":/);
 assert.match(read("scripts/validate_d1_local.py"),/0111_stocktake_manual_records\.sql/);
 for(const doc of ["BACKUP_ARCHITECTURE","CANONICAL_DATA_MODEL","FINAL_DATA_DICTIONARY","API_CONTRACT"])
  assert.match(read("docs/architecture/"+doc+".md"),/stocktake_manual_records|Stocktake manual records/);
 assert.match(read("CHANGELOG.md"),/## CY Web V0\.33\.54 /,"0111 shipped in V0.33.54");
});

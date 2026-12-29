// V0.34.11 工作日誌：主管退回（待確認→草稿）、日誌類型設定、migration 0114 與備份。
import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {build} from "esbuild";
const load=async f=>import("data:text/javascript;base64,"+Buffer.from((await build({entryPoints:[f],bundle:true,write:false,platform:"node",format:"esm"})).outputFiles[0].text).toString("base64"));
const {handleBusinessApiPhase2Route}=await load("worker/http/business-api-phase2-routes.ts");
const {handleSettingsAuditRoute}=await load("worker/http/settings-audit-routes.ts");
const {exportPortableBackup,restoreIntoEmptyDatabase}=await load("scripts/test-support/portable-backup.ts");
const read=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
const migrations=readdirSync(new URL("../migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort();
const t="2026-12-22T00:00:00Z";
function connection(){
 const sql=new DatabaseSync(":memory:");sql.exec("PRAGMA foreign_keys=ON");
 for(const file of migrations)sql.exec(read("migrations/"+file));
 const db={
  prepare(query){let bind=[];const s=sql.prepare(query);const exec=()=>({results:s.all(...bind),meta:{changes:sql.prepare("SELECT changes() n").get().n,last_row_id:sql.prepare("SELECT last_insert_rowid() n").get().n}});
   return {bind(...p){bind=p;return this},async first(){return exec().results[0]??null},async all(){return exec()},async run(){return exec()},execute:exec}},
  async batch(stmts){sql.exec("BEGIN");try{const out=stmts.map(s=>s.execute());sql.exec("COMMIT");return out}catch(e){sql.exec("ROLLBACK");throw e}}
 };
 return {sql,db};
}
// 1 = 填寫人（一般使用者），2 = 主管，3 = 另一位主管
function fixture(){
 const {sql,db}=connection();
 const people=[["owner","USER"],["boss","ADMIN"],["boss2","ADMIN"]];
 people.forEach(([id],i)=>{
  sql.prepare("INSERT INTO app_members(id,identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)").run(i+1,id,"900"+i,"測試"+id,t,t);
  sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at) VALUES(?,'WORKLOGS',1,?)").run(i+1,t);
 });
 const env=([id,role])=>({DB:db,IDENTITY_APPLICATION_ID:"APP_TEST",IDENTITY_WORKSPACE_ID:"workspace-test",IDENTITY:{async fetch(){return Response.json({principal:{workspaceId:"workspace-test",employeeId:id,employeeNo:"9000",displayName:id,workspaceRole:role,isIdentityAdmin:false,emailVerified:true,isWorkspaceSuperAdmin:false,credentialVersion:1,employeeRevision:1},session:{expiresAt:"2999-01-01T00:00:00Z"}})}}});
 const call=(who,handler,base)=>async(path,method="GET",json)=>{
  const req=new Request("https://acceptance.test"+base+path,{method,headers:{cookie:"cyweb_identity_session=cyid_"+"a".repeat(64),"content-type":"application/json"},body:json===undefined?undefined:JSON.stringify(json)});
  const res=await handler(req,env(who),"worklog-test");return {status:res.status,body:await res.json()};
 };
 const logs=who=>call(who,handleBusinessApiPhase2Route,"/api/business/worklogs");
 const settings=who=>call(who,handleSettingsAuditRoute,"/api/admin/settings");
 return {sql,db,owner:logs(people[0]),boss:logs(people[1]),boss2:logs(people[2]),ownerSettings:settings(people[0]),bossSettings:settings(people[1])};
}
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body.data};
const profile=(over={})=>({logDate:"2026-12-22",dateFrom:"2026-12-22",dateTo:"2026-12-22",workDays:"1",typeCode:"日誌",entries:[{entryTypeCode:"工作",content:"整理貨架",categories:[]}],...over});
const create=async(f,over)=>ok(await f.owner("","POST",profile(over)),201);
const move=async(who,log,action,extra={})=>who("/"+log.id+"/"+action,"POST",{expectedRevision:log.revision,...extra});

test("a reviewer returns a pending log with a required reason; submitting again clears it and keeps the audit",async()=>{
 const f=fixture();try{
  let log=await create(f);
  assert.equal((await move(f.boss,log,"return",{reason:"x"})).status,422,"only pending logs");
  log=ok(await move(f.owner,log,"submit"));
  assert.equal((await move(f.owner,log,"return",{reason:"x"})).status,403,"a normal user, including the owner, cannot return");
  for(const reason of [undefined,"","   "])assert.equal((await move(f.boss,log,"return",{reason})).status,422);
  assert.equal((await f.boss("/"+log.id+"/return","POST",{expectedRevision:log.revision-1,reason:"舊版本"})).status,409);
  const returned=ok(await move(f.boss,log,"return",{reason:" 請補上數量 "}));
  assert.equal(returned.statusCode,"created");assert.equal(returned.returnReason,"請補上數量");
  assert.equal(returned.returnedByName,"boss","the name CYID reports");assert.ok(returned.returnedAt);assert.equal(returned.revision,log.revision+1);
  assert.equal((await move(f.boss,log,"return",{reason:"重複"})).status,409);
  // Owner edits (the banner data stays) and resubmits (it is cleared).
  const edited=ok(await f.owner("/"+log.id,"PATCH",{...profile(),expectedRevision:returned.revision}));
  assert.equal(edited.returnReason,"請補上數量");
  const again=ok(await move(f.owner,edited,"submit"));
  assert.equal(again.returnReason,null);assert.equal(again.returnedAt,null);assert.equal(again.returnedByName,null);
  const events=f.sql.prepare("SELECT action,status_from,status_to,metadata_json FROM audit_events WHERE entity_type='work_log' AND action='work_log.review.returned'").all();
  assert.equal(events.length,1);assert.equal(events[0].status_to,"created");assert.match(events[0].metadata_json,/請補上數量/);
  // An admin's own log cannot be returned by that admin, but another one can.
  let own=ok(await f.boss("","POST",profile()),201);own=ok(await move(f.boss,own,"submit"));
  assert.equal((await move(f.boss,own,"return",{reason:"自己"})).status,403);
  ok(await move(f.boss2,own,"return",{reason:"由另一位主管退回"}));
 }finally{f.sql.close()}
});

test("the database keeps a return reason only on a draft with its reviewer and time",async()=>{
 const f=fixture();try{
  const log=await create(f);
  assert.throws(()=>f.sql.prepare("UPDATE work_logs SET return_reason='x' WHERE id=?").run(log.id),/CHECK/);
  f.sql.prepare("UPDATE work_logs SET return_reason='x',returned_by=2,returned_at=? WHERE id=?").run(t,log.id);
  assert.throws(()=>f.sql.prepare("UPDATE work_logs SET status_code='pending_review' WHERE id=?").run(log.id),/CHECK/);
  ok(await f.owner("/"+log.id,"DELETE",{expectedRevision:log.revision}));
 }finally{f.sql.close()}
});

test("日誌類型: settings CRUD, required when active types exist, fixed 日誌 otherwise",async()=>{
 const f=fixture();try{
  assert.equal((await f.ownerSettings("/worklog-types","POST",{code:"T1",name:"類型甲"})).status,403);
  const old=await create(f);
  assert.equal(old.typeCode,"日誌");assert.equal(old.typeName,null);
  ok(await f.bossSettings("/worklog-types","POST",{code:"T1",name:"類型甲",sortOrder:1}));
  assert.equal((await f.bossSettings("/worklog-types","POST",{code:"T1",name:"重複"})).status,409);
  let row=ok(await f.bossSettings("")).workLogTypes[0];
  assert.deepEqual([row.code,row.name,row.isActive],["T1","類型甲",true]);
  assert.deepEqual(ok(await f.owner("/configuration")).types.map(x=>x.name),["類型甲"]);
  assert.equal((await f.owner("","POST",profile())).status,422,"a listed type is required now");
  const typed=await create(f,{typeCode:"T1"});assert.equal(typed.typeName,"類型甲");
  assert.equal(ok(await f.owner("")).items.find(x=>x.id===typed.id).typeName,"類型甲");
  // A legacy value may be kept while editing, but not switched to another unknown one.
  const kept=ok(await f.owner("/"+old.id,"PATCH",{...profile(),expectedRevision:old.revision}));
  assert.equal(kept.typeCode,"日誌");
  assert.equal((await f.owner("/"+old.id,"PATCH",{...profile({typeCode:"亂填"}),expectedRevision:kept.revision})).status,422);
  ok(await f.bossSettings("/worklog-types/"+row.id,"PATCH",{name:"類型甲改",sortOrder:2,isActive:false,expectedUpdatedAt:row.updatedAt}));
  assert.deepEqual(ok(await f.owner("/configuration")).types,[]);
  await create(f);
  assert.equal(ok(await f.owner("/"+typed.id)).typeName,"類型甲改","inactive types keep their name on old logs");
  assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_events WHERE entity_type='work_log_type'").get().n,2);
 }finally{f.sql.close()}
});

test("unscored logs are confirmed with 「確認」 and only scored logs with 「確認與計分」",()=>{
 const page=read("src/runtime/modules/WorkLogOperationalPage.tsx");
 assert.match(page,/\{scored\?"確認與計分":"確認"\}<\/Button>/);
 assert.match(page,/record\.scoring\?"確認與計分":"確認工作日誌"/);
 assert.match(page,/record\.scoring\?"確認與計分":"確認"\}<\/button>/);
 assert.doesNotMatch(page,/工作分類|日誌類別/);
 assert.doesNotMatch(read("src/runtime/modules/ModuleSettingsPanel.tsx"),/工作分類|日誌類別/);
});

test("0114 migration, backup round trip and older backups",async()=>{
 assert.ok(migrations.includes("0114_worklog_return_and_types.sql"));
 assert.match(read("worker/backup/portable-backup.ts"),/CURRENT_MIGRATION = "0126_erp_missing_reviews_finance_settings"/);
 assert.match(read("scripts/validate_d1_local.py"),/0114_worklog_return_and_types\.sql/);
 for(const doc of ["BACKUP_ARCHITECTURE","CANONICAL_DATA_MODEL","FINAL_DATA_DICTIONARY","API_CONTRACT"])assert.match(read("docs/architecture/"+doc+".md"),/work_log_types/);
 assert.match(read("CHANGELOG.md"),/## CY Web V0\.34\.11 /);
 const f=fixture(),target=connection(),legacy=connection(),scope={workspaceScope:"synthetic",appVersion:"0.34.11"};
 try{
  ok(await f.bossSettings("/worklog-types","POST",{code:"T1",name:"類型甲"}));
  let log=await create(f,{typeCode:"T1"});log=ok(await move(f.owner,log,"submit"));ok(await move(f.boss,log,"return",{reason:"合成退回"}));
  const bundle=await exportPortableBackup(f.db,scope);
  await restoreIntoEmptyDatabase(target.db,bundle,"synthetic");
  for(const table of ["work_logs","work_log_types"])assert.deepEqual(target.sql.prepare("SELECT * FROM "+table).all(),f.sql.prepare("SELECT * FROM "+table).all());
  // A 0113 backup has neither the table nor the columns.
  const {createHash}=await import("node:crypto");
  const manifest=JSON.parse(Buffer.from(bundle.manifestBytes)),data=JSON.parse(Buffer.from(bundle.dataBytes));
  manifest.schemaMigration="0113_store_order_ordering_links";delete data.tables.work_log_types;delete manifest.recordCounts.work_log_types;
  manifest.totalRecordCount=Object.values(manifest.recordCounts).reduce((a,b)=>a+b,0);
  for(const column of ["returned_by","returned_at","return_reason"]){const i=data.tables.work_logs.columns.indexOf(column);data.tables.work_logs.columns.splice(i,1);data.tables.work_logs.rows.forEach(r=>r.splice(i,1))}
  const dataBytes=Buffer.from(JSON.stringify(data));manifest.dataSha256=createHash("sha256").update(dataBytes).digest("hex");manifest.dataByteLength=dataBytes.length;
  await restoreIntoEmptyDatabase(legacy.db,{manifestBytes:Buffer.from(JSON.stringify(manifest)),dataBytes},"synthetic");
  const row=legacy.sql.prepare("SELECT type_code,return_reason FROM work_logs").get();
  assert.equal(row.type_code,"T1");assert.equal(row.return_reason,null);
  assert.equal(legacy.sql.prepare("SELECT count(*) n FROM work_log_types").get().n,0);
 }finally{f.sql.close();target.sql.close();legacy.sql.close()}
});

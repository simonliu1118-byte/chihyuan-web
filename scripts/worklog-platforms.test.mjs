// V0.34.13 工作日誌平台複選與平台顏色：migration 0115 複製舊值、多平台存讀、驗證、設定顏色、備份與畫面來源。
import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {build} from "esbuild";
const load=async f=>import("data:text/javascript;base64,"+Buffer.from((await build({entryPoints:[f],bundle:true,write:false,platform:"node",format:"esm"})).outputFiles[0].text).toString("base64"));
const {handleBusinessApiPhase2Route}=await load("worker/http/business-api-phase2-routes.ts");
const {handleSettingsAuditRoute}=await load("worker/http/settings-audit-routes.ts");
const {exportPortableBackup,restoreIntoEmptyDatabase}=await load("scripts/test-support/portable-backup.ts");
const read=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
const migrations=readdirSync(new URL("../migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort();
const MIGRATION="0115_worklog_platform_multi_color";
const t="2026-12-22T00:00:00Z";
function connection(files=migrations){
 const sql=new DatabaseSync(":memory:");sql.exec("PRAGMA foreign_keys=ON");
 for(const file of files)sql.exec(read("migrations/"+file));
 const db={
  prepare(query){let bind=[];const s=sql.prepare(query);const exec=()=>({results:s.all(...bind),meta:{changes:sql.prepare("SELECT changes() n").get().n,last_row_id:sql.prepare("SELECT last_insert_rowid() n").get().n}});
   return {bind(...p){bind=p;return this},async first(){return exec().results[0]??null},async all(){return exec()},async run(){return exec()},execute:exec}},
  async batch(stmts){sql.exec("BEGIN");try{const out=stmts.map(s=>s.execute());sql.exec("COMMIT");return out}catch(e){sql.exec("ROLLBACK");throw e}}
 };
 return {sql,db};
}
function fixture(){
 const {sql,db}=connection();
 const people=[["owner","USER"],["boss","ADMIN"]];
 people.forEach(([id],i)=>{
  sql.prepare("INSERT INTO app_members(id,identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)").run(i+1,id,"900"+i,"測試"+id,t,t);
  sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at) VALUES(?,'WORKLOGS',1,?)").run(i+1,t);
 });
 const env=([id,role])=>({DB:db,IDENTITY_APPLICATION_ID:"APP_TEST",IDENTITY_WORKSPACE_ID:"workspace-test",IDENTITY:{async fetch(){return Response.json({principal:{workspaceId:"workspace-test",employeeId:id,employeeNo:"9000",displayName:id,workspaceRole:role,isIdentityAdmin:false,emailVerified:true,isWorkspaceSuperAdmin:false,credentialVersion:1,employeeRevision:1},session:{expiresAt:"2999-01-01T00:00:00Z"}})}}});
 const call=(who,handler,base)=>async(path,method="GET",json)=>{
  const req=new Request("https://acceptance.test"+base+path,{method,headers:{cookie:"cyweb_identity_session=cyid_"+"a".repeat(64),"content-type":"application/json"},body:json===undefined?undefined:JSON.stringify(json)});
  const res=await handler(req,env(who),"worklog-test");return {status:res.status,body:await res.json()};
 };
 return {sql,db,owner:call(people[0],handleBusinessApiPhase2Route,"/api/business/worklogs"),boss:call(people[1],handleSettingsAuditRoute,"/api/admin/settings")};
}
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body.data};
const entry=(over={})=>({entryTypeCode:"工作",content:"整理貨架",categories:[],...over});
const profile=(...entries)=>({logDate:"2026-12-22",dateFrom:"2026-12-22",dateTo:"2026-12-22",workDays:"1",typeCode:"日誌",entries:entries.length?entries:[entry()]});
async function platforms(f,count){
 for(let i=1;i<=count;i++)ok(await f.boss("/worklog-platforms","POST",{code:"P"+i,name:"平台"+i,sortOrder:i}));
 return ok(await f.boss("")).workLogPlatforms;
}
const links=f=>f.sql.prepare("SELECT e.sort_order entry,p.work_log_platform_id platform,p.sort_order position FROM work_log_entry_platforms p JOIN work_log_entries e ON e.id=p.work_log_entry_id ORDER BY 1,3").all().map(r=>Object.values(r));

test("0115 copies each entry's platform into the link table and keeps platform_id",()=>{
 const before=migrations.filter(f=>f<MIGRATION);
 const {sql}=connection(before);try{
  sql.exec(`INSERT INTO app_members(id,identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(1,'a','9000','測試',1,'${t}','${t}');
   INSERT INTO work_log_platforms(id,code,name,sort_order,is_active,updated_at) VALUES(5,'P','平台',0,0,'${t}');
   INSERT INTO work_logs(id,employee_id,log_date,date_from,date_to,work_days,type_code,status_code,created_by,created_at,updated_at) VALUES(1,1,'2026-12-22','2026-12-22','2026-12-22',10000,'日誌','created',1,'${t}','${t}');
   INSERT INTO work_log_entries(id,work_log_id,entry_type_code,content,platform_id,sort_order) VALUES(1,1,'工作','甲',5,0),(2,1,'工作','乙',NULL,1);`);
  sql.exec(read("migrations/"+MIGRATION+".sql"));
  assert.deepEqual(sql.prepare("SELECT * FROM work_log_entry_platforms").all().map(r=>({...r})),[{work_log_entry_id:1,work_log_platform_id:5,sort_order:0}]);
  assert.equal(sql.prepare("SELECT platform_id FROM work_log_entries WHERE id=1").get().platform_id,5);
  assert.equal(sql.prepare("SELECT color FROM work_log_platforms").get().color,null,"no seeded colours");
  assert.throws(()=>sql.exec("UPDATE work_log_platforms SET color='red'"),/CHECK/);
  assert.throws(()=>sql.exec("INSERT INTO work_log_entry_platforms VALUES(1,5,1)"),/UNIQUE/);
  assert.throws(()=>sql.exec("DELETE FROM work_log_platforms WHERE id=5"),/FOREIGN KEY/);
  sql.exec("DELETE FROM work_log_entries WHERE id=1");
  assert.equal(sql.prepare("SELECT count(*) n FROM work_log_entry_platforms").get().n,0,"cascade");
 }finally{sql.close()}
});

test("several platforms are saved and read in order; platform_id keeps the first",async()=>{
 const f=fixture();try{
  const [a,b,c]=await platforms(f,3);
  let log=ok(await f.owner("","POST",profile(entry({platformIds:[b.id,a.id]}),entry({platformIds:[]}),entry({platformId:c.id}))),201);
  assert.deepEqual(log.entries.map(e=>e.platformIds),[[b.id,a.id],[],[c.id]]);
  assert.deepEqual(log.entries.map(e=>e.platformId),[b.id,null,c.id]);
  assert.deepEqual(links(f),[[0,b.id,0],[0,a.id,1],[2,c.id,0]]);
  log=ok(await f.owner("/"+log.id,"PATCH",{...profile(entry({platformIds:[c.id]})),expectedRevision:log.revision}));
  assert.deepEqual(log.entries.map(e=>e.platformIds),[[c.id]]);
  assert.deepEqual(links(f),[[0,c.id,0]]);
  assert.equal((await f.owner("/"+log.id,"PATCH",{...profile(entry({platformIds:[a.id]})),expectedRevision:log.revision-1})).status,409);
  assert.deepEqual(links(f),[[0,c.id,0]],"a stale save writes no links");
  // Written by the previous Worker after the migration: only platform_id.
  f.sql.exec("DELETE FROM work_log_entry_platforms");
  assert.deepEqual(ok(await f.owner("/"+log.id)).entries[0].platformIds,[c.id]);
 }finally{f.sql.close()}
});

test("platform validation: list, maximum 10, no duplicates, active only except already saved ones",async()=>{
 const f=fixture();try{
  const rows=await platforms(f,11),ids=rows.map(r=>r.id),[a,b]=rows;
  for(const bad of [ids,[a.id,a.id],[99999],[0],["1"],a.id])
   assert.equal((await f.owner("","POST",profile(entry({platformIds:bad})))).status,422,JSON.stringify(bad));
  let log=ok(await f.owner("","POST",profile(entry({platformIds:ids.slice(0,10)}))),201);
  log=ok(await f.owner("/"+log.id,"PATCH",{...profile(entry({platformIds:[a.id]})),expectedRevision:log.revision}));
  for(const row of [a,b])ok(await f.boss("/worklog-platforms/"+row.id,"PATCH",{name:row.name,sortOrder:row.sortOrder,isActive:false,expectedUpdatedAt:row.updatedAt}));
  log=ok(await f.owner("/"+log.id,"PATCH",{...profile(entry({platformIds:[a.id]})),expectedRevision:log.revision}));
  assert.deepEqual(log.entries[0].platformIds,[a.id]);
  assert.equal((await f.owner("/"+log.id,"PATCH",{...profile(entry({platformIds:[a.id,b.id]})),expectedRevision:log.revision})).status,422);
  assert.equal((await f.owner("","POST",profile(entry({platformIds:[a.id]})))).status,422);
 }finally{f.sql.close()}
});

test("platform colour: optional #rrggbb, kept when omitted, cleared with null, audited",async()=>{
 const f=fixture();try{
  for(const color of ["red","#FFF","#12345g",5])assert.equal((await f.boss("/worklog-platforms","POST",{code:"X",name:"甲",color})).status,422,String(color));
  ok(await f.boss("/worklog-platforms","POST",{code:"P1",name:"平台甲",color:"#EE4D2D"}));
  let row=ok(await f.boss("")).workLogPlatforms[0];
  assert.equal(row.color,"#ee4d2d");
  assert.equal(ok(await f.owner("/configuration")).platforms[0].color,"#ee4d2d");
  const patch=async extra=>{ok(await f.boss("/worklog-platforms/"+row.id,"PATCH",{name:row.name,sortOrder:row.sortOrder,isActive:true,expectedUpdatedAt:row.updatedAt,...extra}));return row=ok(await f.boss("")).workLogPlatforms[0]};
  assert.equal((await patch({})).color,"#ee4d2d");
  assert.equal((await patch({color:"#1877f2"})).color,"#1877f2");
  assert.equal((await patch({color:null})).color,null);
  assert.match(f.sql.prepare("SELECT group_concat(after_json) m FROM audit_events WHERE entity_type='work_log_platform'").get().m??"",/#1877f2/);
  ok(await f.boss("/worklog-types","POST",{code:"T1",name:"類型甲"}));
  const type=ok(await f.boss("")).workLogTypes[0];
  ok(await f.boss("/worklog-types/"+type.id,"PATCH",{name:"類型乙",sortOrder:0,isActive:true,expectedUpdatedAt:type.updatedAt}));
 }finally{f.sql.close()}
});

test("0115 backup round trip, and a 0114 backup restores its single platforms as links",async()=>{
 const f=fixture(),target=connection(),legacy=connection(),scope={workspaceScope:"synthetic",appVersion:"0.34.13"};
 try{
  const [a,b]=await platforms(f,2);
  ok(await f.owner("","POST",profile(entry({platformIds:[a.id,b.id]}))),201);
  const bundle=await exportPortableBackup(f.db,scope);
  await restoreIntoEmptyDatabase(target.db,bundle,"synthetic");
  for(const table of ["work_log_entries","work_log_entry_platforms","work_log_platforms"])assert.deepEqual(target.sql.prepare("SELECT * FROM "+table).all(),f.sql.prepare("SELECT * FROM "+table).all());
  const manifest=JSON.parse(Buffer.from(bundle.manifestBytes)),data=JSON.parse(Buffer.from(bundle.dataBytes));
  manifest.schemaMigration="0114_worklog_return_and_types";delete data.tables.work_log_entry_platforms;delete manifest.recordCounts.work_log_entry_platforms;
  manifest.totalRecordCount=Object.values(manifest.recordCounts).reduce((x,y)=>x+y,0);
  const table=data.tables.work_log_platforms,i=table.columns.indexOf("color");table.columns.splice(i,1);table.rows.forEach(r=>r.splice(i,1));
  const dataBytes=Buffer.from(JSON.stringify(data));manifest.dataSha256=createHash("sha256").update(dataBytes).digest("hex");manifest.dataByteLength=dataBytes.length;
  await restoreIntoEmptyDatabase(legacy.db,{manifestBytes:Buffer.from(JSON.stringify(manifest)),dataBytes},"synthetic");
  assert.deepEqual(legacy.sql.prepare("SELECT work_log_platform_id p FROM work_log_entry_platforms").all().map(r=>r.p),[a.id]);
  assert.equal(legacy.sql.prepare("SELECT color FROM work_log_platforms WHERE id=?").get(a.id).color,null);
 }finally{f.sql.close();target.sql.close();legacy.sql.close()}
});

test("0115 wiring and UI source: toggle pills, coloured pills in view and review, colour swatches",()=>{
 assert.equal(migrations.at(-1),"0126_erp_missing_reviews_finance_settings.sql");
 assert.doesNotMatch(read("migrations/"+MIGRATION+".sql"),/^UPDATE|INSERT INTO work_log_platforms/m);
 assert.match(read("worker/backup/portable-backup.ts"),/CURRENT_MIGRATION = "0126_erp_missing_reviews_finance_settings"/);
 assert.match(read("scripts/validate_d1_local.py"),/0115_worklog_platform_multi_color\.sql/);
 for(const doc of ["BACKUP_ARCHITECTURE","CANONICAL_DATA_MODEL","FINAL_DATA_DICTIONARY","API_CONTRACT","WORK_LOG_MODULE_CONTRACT"])assert.match(read("docs/architecture/"+doc+".md"),/work_log_entry_platforms/);
 assert.match(read("CHANGELOG.md"),/## CY Web V0\.34\.13 /);
 const page=read("src/runtime/modules/WorkLogOperationalPage.tsx");
 assert.match(page,/<CheckField key=\{a\.id\} label=\{a\.name\} pill=\{\{color:a\.color\}\}/);
 assert.match(page,/view:r=>platformPills\(r\.platformIds\)/);
 assert.match(page,/platformPills\(reviewDraft\.record\.entries\[i\]\.platformIds\)/);
 assert.match(read("src/runtime/modules/ModuleSettingsPanel.tsx"),/<ColorSwatches label="顏色"[^>]*colors=\{WORK_LOG_PLATFORM_COLORS\}/);
 assert.match(read("src/ui/forms/Field.tsx"),/<input type=\{type\} \{\.\.\.input\} \/><StatusChip/);
});

test("V0.34.14: colour swatches are a text-free grid with 無 and one native custom cell", () => {
  const swatches = readFileSync("src/ui/forms/ColorSwatches.tsx", "utf8");
  assert.match(swatches, /role="radio" aria-checked=\{value === cell\.value\} aria-label=\{cell\.label\}\s+data-tooltip=\{cell\.label\}/);
  assert.match(swatches, /<input ref=\{input\} type="color" aria-label="自訂顏色"/);
  assert.doesNotMatch(swatches, /<label|>\{cell\.label\}<|>自訂</);
});

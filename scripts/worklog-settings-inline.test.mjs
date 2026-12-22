// V0.34.14 日誌設定：手把排序、表格內編輯、免填代碼、停用按鈕、膠囊刷淡。
import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {build} from "esbuild";
const load=async f=>import("data:text/javascript;base64,"+Buffer.from((await build({entryPoints:[f],bundle:true,write:false,platform:"node",format:"esm"})).outputFiles[0].text).toString("base64"));
const {handleSettingsAuditRoute}=await load("worker/http/settings-audit-routes.ts");
const {chipTones,contrast}=await load("src/ui/primitives/chip-tones.ts");
const {WORK_LOG_PLATFORM_COLORS}=await load("shared/settings.ts");
const read=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
const t="2026-12-22T00:00:00Z";
function fixture(role="SUPER_ADMIN"){
 const sql=new DatabaseSync(":memory:");sql.exec("PRAGMA foreign_keys=ON");
 for(const file of readdirSync(new URL("../migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort())sql.exec(read("migrations/"+file));
 const db={
  prepare(query){let bind=[];const s=sql.prepare(query);const exec=()=>({results:s.all(...bind),meta:{changes:sql.prepare("SELECT changes() n").get().n,last_row_id:sql.prepare("SELECT last_insert_rowid() n").get().n}});
   return {bind(...p){bind=p;return this},async first(){return exec().results[0]??null},async all(){return exec()},async run(){return exec()},execute:exec}},
  async batch(stmts){sql.exec("BEGIN");try{const out=stmts.map(s=>s.execute());sql.exec("COMMIT");return out}catch(e){sql.exec("ROLLBACK");throw e}}
 };
 sql.prepare("INSERT INTO app_members(id,identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(1,'boss','9000','測試主管',1,?,?)").run(t,t);
 const env={DB:db,IDENTITY_APPLICATION_ID:"APP_TEST",IDENTITY_WORKSPACE_ID:"workspace-test",IDENTITY:{async fetch(){return Response.json({principal:{workspaceId:"workspace-test",employeeId:"boss",employeeNo:"9000",displayName:"boss",workspaceRole:role,isIdentityAdmin:false,emailVerified:true,isWorkspaceSuperAdmin:role==="SUPER_ADMIN",credentialVersion:1,employeeRevision:1},session:{expiresAt:"2999-01-01T00:00:00Z"}})}}};
 const call=async(path,method="GET",json)=>{
  const req=new Request("https://acceptance.test/api/admin/settings"+path,{method,headers:{cookie:"cyweb_identity_session=cyid_"+"a".repeat(64),"content-type":"application/json"},body:json===undefined?undefined:JSON.stringify(json)});
  const res=await handleSettingsAuditRoute(req,env,"settings-test");return {status:res.status,body:await res.json()};
 };
 return {sql,call};
}
const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.body));return r.body.data};
const KINDS=[["worklog-types","workLogTypes","work_log_type",{}],["worklog-categories","workLogCategories","work_log_category",{inputMode:"quantity",unitLabel:"件"}],["worklog-platforms","workLogPlatforms","work_log_platform",{color:"#1877f2"}]];

test("work-log lookups: created without a code, the code is generated once and never changes",async()=>{
 const f=fixture("ADMIN");try{
  for(const [path,key,,extra] of KINDS){
   for(const name of ["甲","乙"])ok(await f.call("/"+path,"POST",{name,...extra}));
   const [a,b]=ok(await f.call(""))[key];
   assert.ok(a.code&&b.code&&a.code!==b.code,path);
   assert.deepEqual([a.name,a.sortOrder,b.name,b.sortOrder],["甲",10,"乙",20],"new rows go last");
   ok(await f.call(`/${path}/${b.id}`,"PATCH",{name:"乙改",isActive:true,expectedUpdatedAt:b.updatedAt,...extra,code:"HACK"}));
   const after=ok(await f.call(""))[key][1];
   assert.deepEqual([after.code,after.name,after.sortOrder],[b.code,"乙改",20],"code and order kept");
  }
 }finally{f.sql.close()}
});

test("work-log lookups: an existing production code is untouched; structural lookups need no code either",async()=>{
 const f=fixture();try{
  f.sql.prepare("INSERT INTO work_log_types(id,code,name,sort_order,is_active,updated_at) VALUES(7,'美編','美編',0,1,?)").run(t);
  ok(await f.call("/worklog-types/7","PATCH",{name:"美術編輯",isActive:false,expectedUpdatedAt:t}));
  assert.deepEqual({...f.sql.prepare("SELECT code,name,is_active FROM work_log_types WHERE id=7").get()},{code:"美編",name:"美術編輯",is_active:0});
  for(const [kind,table] of [["department","departments"],["customer_category","customer_categories"],["item_category","item_categories"]]){
   ok(await f.call("/lookups/"+kind,"POST",{name:"測試項目",parentId:null}));
   assert.match(f.sql.prepare(`SELECT code FROM ${table} WHERE name='測試項目'`).get().code,/^L[0-9a-f]{12}$/);
  }
 }finally{f.sql.close()}
});

test("toggle active keeps the row in the list with its order and extra fields",async()=>{
 const f=fixture("ADMIN");try{
  for(const [path,key,,extra] of KINDS){
   ok(await f.call("/"+path,"POST",{name:"甲",...extra}));
   let row=ok(await f.call(""))[key][0];
   for(const isActive of [false,true]){
    ok(await f.call(`/${path}/${row.id}`,"PATCH",{name:row.name,isActive,expectedUpdatedAt:row.updatedAt,...extra}));
    // updated_at is the concurrency token; keep it distinct even within one millisecond.
    f.sql.prepare(`UPDATE ${path==="worklog-types"?"work_log_types":path==="worklog-platforms"?"work_log_platforms":"work_log_categories"} SET updated_at=? WHERE id=?`).run(`2026-12-22T00:00:0${+isActive+1}Z`,row.id);
    row=ok(await f.call(""))[key][0];
    assert.equal(row.isActive,isActive);assert.equal(row.sortOrder,10);
    if(extra.color)assert.equal(row.color,extra.color);if(extra.unitLabel)assert.equal(row.unitLabel,extra.unitLabel);
   }
  }
 }finally{f.sql.close()}
});

test("reorder: saves 10,20,30, audits setting.reordered once, and refuses a stale or invalid list",async()=>{
 const f=fixture("ADMIN");try{
  const rows={};
  for(const [path,key,entity,extra] of KINDS){
   for(const name of ["甲","乙","丙"])ok(await f.call("/"+path,"POST",{name,...extra}));
   rows[path]=[key,entity];
  }
  for(const name of ["一","二","三"])ok(await f.call("/worklog-scoring-rows","PUT",{customName:name}));
  rows["worklog-scoring-rows"]=["workLogScoringRows","work_log_scoring"];
  for(const [path,[key,entity]] of Object.entries(rows)){
   const before=ok(await f.call(""))[key].map(r=>r.id),ids=[before[2],before[0],before[1]];
   ok(await f.call(`/${path}/order`,"PUT",{ids}));
   assert.deepEqual(ok(await f.call(""))[key].map(r=>[r.id,r.sortOrder]),[[ids[0],10],[ids[1],20],[ids[2],30]],path);
   const audit=f.sql.prepare("SELECT action,before_json,after_json FROM audit_events WHERE entity_type=? AND entity_key='order'").all(entity);
   assert.equal(audit.length,1,path);assert.equal(audit[0].action,"setting.reordered");
   assert.deepEqual(JSON.parse(audit[0].before_json),{ids:before});assert.deepEqual(JSON.parse(audit[0].after_json),{ids});
   assert.equal((await f.call(`/${path}/order`,"PUT",{ids:ids.slice(1)})).status,409,"a row is missing");
   assert.equal((await f.call(`/${path}/order`,"PUT",{ids:[...ids,9999]})).status,409,"an unknown row");
   assert.equal((await f.call(`/${path}/order`,"PUT",{ids:[ids[0],ids[0],ids[1]]})).status,422,"duplicate");
  }
 }finally{f.sql.close()}
});

test("scoring rows: editing or toggling without a sort order keeps the dragged position",async()=>{
 const f=fixture("ADMIN");try{
  for(const name of ["一","二"])ok(await f.call("/worklog-scoring-rows","PUT",{customName:name}));
  const row=ok(await f.call("")).workLogScoringRows[1];
  ok(await f.call("/worklog-scoring-rows","PUT",{id:row.id,customName:"二改",isActive:false,expectedUpdatedAt:row.updatedAt}));
  const after=ok(await f.call("")).workLogScoringRows[1];
  assert.deepEqual([after.customName,after.sortOrder,after.isActive],["二改",20,false]);
 }finally{f.sql.close()}
});

test("UI source: no 代碼 or 排序 inputs, drag handle, in-row editing, disable button, compact phone rows",()=>{
 const panel=read("src/runtime/modules/ModuleSettingsPanel.tsx"),lookup=read("src/runtime/modules/LookupSettingsTable.tsx"),table=read("src/runtime/modules/SortableSettingsTable.tsx");
 for(const source of [panel,lookup,table])assert.doesNotMatch(source,/label="(代碼|排序)"|header: "(代碼|排序)"|<th[^>]*>(代碼|排序)<\/th>|編輯設定|draft\.code|sortOrder: Number|cy-rt/);
 assert.match(table,/<ReorderHandle draggable=\{canMove\}/);
 assert.match(table,/event\.key !== "ArrowUp" && event\.key !== "ArrowDown"/);
 assert.match(table,/<th scope="col" className="cy-sheet-seq">項次<\/th>/);
 assert.match(table,/icon=\{row\.isActive \? Icons\.disable : Icons\.enable\}/);
 assert.match(table,/if \(next\) next\.focus\(\); else onSave\(\);/);
 assert.match(panel,/useUnsavedChangesGuard\(\{ active: dirty/);
 assert.match(panel,/<SortableSettingsTable label="計分參考列"/);
 assert.doesNotMatch(read("src/runtime/modules/WorkLogPeople.tsx"),/cy-rt/);
 assert.match(read("src/runtime/modules/module-settings.css"),/@media \(max-width: 820px\)[\s\S]*tbody tr > td::before \{ content: none; \}/);
});

test("UI source: no up/down row buttons; platform colour is its own button and small dialog",()=>{
 const panel=read("src/runtime/modules/ModuleSettingsPanel.tsx"),lookup=read("src/runtime/modules/LookupSettingsTable.tsx"),table=read("src/runtime/modules/SortableSettingsTable.tsx"),swatches=read("src/ui/forms/ColorSwatches.tsx");
 assert.doesNotMatch(table,/triangleUp|triangleDown|label=\{`[上下]移/);
 assert.match(lookup,/label=\{`修改顏色「\$\{row\.name\}」`\}/);
 assert.doesNotMatch(lookup,/<ColorSwatches/,"the inline name edit has no colour grid");
 // 浮動選色（使用者 2026-12-22）：開在顏色按鈕下方，不用置中視窗。
 assert.match(panel,/<div className="cy-color-popover" role="dialog" aria-label=\{`顏色：\$\{colorRow\.name\}`\}/);
 assert.doesNotMatch(panel,/title=\{`顏色：/);
 assert.match(lookup,/colorOpenId === row\.id \? colorPopover : null/);
 assert.match(swatches,/addEventListener\("change", commit\)/,"custom colour saves once, when picked");
});

test("platform name and colour are saved independently",async()=>{
 const f=fixture("ADMIN");try{
  ok(await f.call("/worklog-platforms","POST",{name:"甲"}));
  let row=ok(await f.call("")).workLogPlatforms[0];
  assert.equal(row.color,null,"new platforms start without a colour");
  ok(await f.call("/worklog-platforms/"+row.id,"PATCH",{name:row.name,isActive:true,color:"#1877f2",expectedUpdatedAt:row.updatedAt}));
  f.sql.prepare("UPDATE work_log_platforms SET updated_at=?").run(t);
  ok(await f.call("/worklog-platforms/"+row.id,"PATCH",{name:"乙",isActive:true,expectedUpdatedAt:t}));
  row=ok(await f.call("")).workLogPlatforms[0];
  assert.deepEqual([row.name,row.color],["乙","#1877f2"]);
 }finally{f.sql.close()}
});

test("colour pills are washed out and readable (WCAG 4.5) for any colour, light and dark",()=>{
 const colors=[...WORK_LOG_PLATFORM_COLORS.map(c=>c.value),"#ee4d2d","#000000","#ffffff","#ffff00","#00ff00","#0000ff","#ff0000","#fefefe","#010101","#808080"];
 for(const color of colors)for(const [theme,tone] of Object.entries(chipTones(color))){
  assert.ok(contrast(tone.ink,tone.bg)>=4.5,`${color} ${theme} ${tone.ink} on ${tone.bg}: ${contrast(tone.ink,tone.bg)}`);
  assert.ok(contrast(tone.bg,theme==="light"?"#ffffff":"#23232f")<2.5,`${color} ${theme} background stays soft`);
 }
 assert.match(read("src/ui/primitives/chip-tones.ts"),/light: "#ffffff", dark: "#23232f"/);
});

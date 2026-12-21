import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {build} from "esbuild";
const compiled=await build({entryPoints:["worker/http/home-hub-routes.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {handleHomeHubRoute}=await import("data:text/javascript;base64,"+Buffer.from(compiled.outputFiles[0].text).toString("base64"));
function fixture(){
 const sql=new DatabaseSync(":memory:");
 sql.exec("PRAGMA foreign_keys=ON");
 for(const file of readdirSync(new URL("../migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort())sql.exec(readFileSync(new URL("../migrations/"+file,import.meta.url),"utf8"));
 const now="2026-11-08T00:00:00.000Z";
 for(let i=1;i<=3;i++)sql.prepare("INSERT INTO app_members(id,identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)").run(i,"synthetic-"+i,String(i).padStart(4,"0"),"測試使用者"+i,now,now);
 let actor=1,grantCodes=[];
 const db={
  prepare(query){const statement=sql.prepare(query);let args=[];
   const execute=()=>({results:statement.all(...args),meta:{changes:sql.prepare("SELECT changes() n").get().n,last_row_id:sql.prepare("SELECT last_insert_rowid() n").get().n}});
   return {bind(...params){args=params;return this},async first(){return execute().results[0]??null},async all(){return execute()},async run(){return execute()},execute};
  },
  async batch(stmts){sql.exec("BEGIN");try{const results=stmts.map(s=>s.execute());sql.exec("COMMIT");return results}catch(e){sql.exec("ROLLBACK");throw e}},
 };
 const env={DB:db,IDENTITY_APPLICATION_ID:"APP_TEST",IDENTITY_WORKSPACE_ID:"workspace-test",
  IDENTITY:{async fetch(){return Response.json({principal:{workspaceId:"workspace-test",employeeId:"synthetic-"+actor,employeeNo:String(actor).padStart(4,"0"),displayName:"測試使用者"+actor,workspaceRole:actor===1?"SUPER_ADMIN":"USER",isIdentityAdmin:false,emailVerified:true,isWorkspaceSuperAdmin:actor===1,credentialVersion:1,employeeRevision:1},session:{expiresAt:"2999-01-01T00:00:00Z"}})}}
 };
 const cookie="cyweb_identity_session=cyid_"+"a".repeat(64);
 async function call(user,path,method="GET",data,authenticated=true){
  actor=user;
  const request=new Request("https://acceptance.test"+path,{method,headers:{"content-type":"application/json",...(authenticated?{cookie}:{})},body:data===undefined?undefined:JSON.stringify(data)});
  const response=await handleHomeHubRoute(request,env,"home-hub-synthetic");
  return {status:response.status,body:await response.json()};
 }
 return {sql,call,close(){sql.close()}};
}
const ok=result=>{assert.equal(result.status,200,JSON.stringify(result.body));return result.body.data};
const created=result=>{assert.equal(result.status,201,JSON.stringify(result.body));return result.body.data};
test("unauthenticated requests fail; all logged-in users can create only their own todos",async()=>{
 const f=fixture();try{
  assert.equal((await f.call(1,"/api/hub/summary","GET",undefined,false)).status,401);
  const t=created(await f.call(2,"/api/hub/todos","POST",{title:"私人工作",detail:"準備資料",dueDate:null,dueTime:null,priority:"important"}));
  assert.equal(t.title,"私人工作");
  assert.equal(ok(await f.call(2,"/api/hub/todos?status=open")).items[0].id,t.id);
  assert.equal((await f.call(3,"/api/hub/todos/"+t.id)).status,404);
  assert.equal((await f.call(3,"/api/hub/todos/"+t.id,"PATCH",{completed:true})).status,404);
  assert.equal((await f.call(3,"/api/hub/todos/"+t.id,"DELETE")).status,404);
  assert.equal(ok(await f.call(2,"/api/hub/todos/"+t.id,"PATCH",{completed:true})).completedAt!==null,true);
  assert.equal(ok(await f.call(2,"/api/hub/todos?status=done")).items[0].id,t.id);
  assert.equal(ok(await f.call(3,"/api/hub/summary")).todos.length,0);
  assert.equal(ok(await f.call(2,"/api/hub/reminders")).counts.total,0);
 }finally{f.close()}
});
test("personal notice sender grant is separate; recipient identity and receipts are isolated",async()=>{
 const f=fixture();try{
  assert.equal((await f.call(2,"/api/hub/recipients")).status,403);
  assert.equal((await f.call(2,"/api/hub/notices","POST",{kind:"personal",title:"越權",body:"不得發",recipients:[3]})).status,403);
  assert.equal((await f.call(2,"/api/hub/notices","POST",{kind:"company",title:"越權",body:"不得發"})).status,403);
  const posted=created(await f.call(1,"/api/hub/notices","POST",{kind:"personal",title:"請查閱",body:"指定使用者",recipients:[2]}));
  assert.equal(posted.kind,"personal");
  assert.equal(ok(await f.call(2,"/api/hub/notices?kind=personal&mode=inbox")).items[0].id,posted.id);
  assert.equal(ok(await f.call(3,"/api/hub/notices?kind=personal&mode=inbox")).items.length,0);
  assert.equal((await f.call(3,"/api/hub/notices/"+posted.id)).status,404);
  assert.equal((await f.call(3,"/api/hub/notices/"+posted.id+"/read","POST",{})).status,404);
  assert.equal(ok(await f.call(2,"/api/hub/reminders")).counts.personal,1);
  assert.equal(ok(await f.call(2,"/api/hub/notices/"+posted.id+"/read","POST",{})).read,true);
  assert.equal(ok(await f.call(2,"/api/hub/reminders")).counts.personal,0);
  assert.equal((await f.call(2,"/api/hub/notices/"+posted.id+"/receipts")).status,403);
  const receipts=ok(await f.call(1,"/api/hub/notices/"+posted.id+"/receipts"));
  assert.equal(receipts.length,1);assert.ok(receipts[0].readAt);
  assert.equal((await f.call(2,"/api/hub/notices?kind=personal&mode=sent")).status,403);
  const sent=ok(await f.call(1,"/api/hub/notices?kind=personal&mode=sent"));
  assert.equal(sent.items[0].id,posted.id);
  assert.equal(ok(await f.call(1,"/api/hub/notices/"+posted.id+"/revoke","POST",{})).revoked,true);
  assert.equal((await f.call(2,"/api/hub/notices/"+posted.id)).status,404);
 }finally{f.close()}
});
test("company announcements are available to all readers, distinct from recipient-specific notices",async()=>{
 const f=fixture();try{
  const posted=created(await f.call(1,"/api/hub/notices","POST",{kind:"company",title:"公司公告",body:"所有人可讀"}));
  assert.equal(ok(await f.call(2,"/api/hub/summary")).counts.company,1);
  assert.equal(ok(await f.call(3,"/api/hub/notices?kind=company&mode=inbox")).items[0].id,posted.id);
  assert.equal(ok(await f.call(3,"/api/hub/notices/"+posted.id)).kind,"company");
  assert.equal(ok(await f.call(2,"/api/hub/notices/"+posted.id+"/read","POST",{})).read,true);
  assert.equal(ok(await f.call(2,"/api/hub/summary")).counts.company,0);
  assert.equal(ok(await f.call(3,"/api/hub/summary")).counts.company,1);
 }finally{f.close()}
});
test("bell count includes all reminders and keyset cursor can page past first five without duplicates",async()=>{
 const f=fixture();try{
  const posted=[];
  for(let i=0;i<13;i++)posted.push(created(await f.call(1,"/api/hub/notices","POST",{kind:"company",title:"公告 "+i,body:"合成公告內容 "+i})).id);
  const first=ok(await f.call(2,"/api/hub/reminders?limit=5"));
  assert.equal(first.counts.total,13);
  assert.equal(first.items.length,5);
  assert.equal(first.more,true);
  assert.ok(first.nextCursor);
  const second=ok(await f.call(2,"/api/hub/reminders?limit=10&before="+encodeURIComponent(first.nextCursor)));
  assert.equal(second.items.length,8);
  assert.equal(second.more,false);
  assert.equal(new Set([...first.items,...second.items].map(x=>x.id)).size,13);
  assert.equal(second.counts.total,13);
 }finally{f.close()}
});

test("independent user grants enable only their corresponding notice composition and recipient directory",async()=>{
 const f=fixture();try{
  const now="2026-11-08T00:00:00.000Z";
  f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at) VALUES(2,'PERSONAL_NOTICE_SEND',1,?)").run(now);
  assert.equal(ok(await f.call(2,"/api/hub/recipients")).length,3);
  const privateNotice=created(await f.call(2,"/api/hub/notices","POST",{kind:"personal",title:"一對一公告",body:"指定的人收得到",recipients:[3]}));
  assert.equal(privateNotice.kind,"personal");
  assert.equal((await f.call(2,"/api/hub/notices","POST",{kind:"company",title:"無權公告",body:"不能發布"})).status,403);
  assert.equal(ok(await f.call(3,"/api/hub/notices?kind=personal&mode=inbox")).items[0].id,privateNotice.id);
  f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at) VALUES(3,'ANNOUNCEMENT_PUBLISH',1,?)").run(now);
  const companyNotice=created(await f.call(3,"/api/hub/notices","POST",{kind:"company",title:"有效公告",body:"正式發布"}));
  assert.equal(companyNotice.kind,"company");
  assert.equal((await f.call(3,"/api/hub/notices","POST",{kind:"personal",title:"無權私訊",body:"不能發",recipients:[2]})).status,403);
  assert.equal((await f.call(3,"/api/hub/recipients")).status,403);
 }finally{f.close()}
});
test("SUPER_ADMIN can see receipts of and revoke another sender's personal notice (2026-11-09)",async()=>{
 const f=fixture();try{
  f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at) VALUES(2,'PERSONAL_NOTICE_SEND',1,'2026-11-09T00:00:00Z')").run();
  const posted=created(await f.call(2,"/api/hub/notices","POST",{kind:"personal",title:"給三號",body:"內容",recipients:[3]}));
  assert.equal(ok(await f.call(1,"/api/hub/notices/"+posted.id+"/receipts")).length,1);
  assert.equal(ok(await f.call(1,"/api/hub/notices/"+posted.id+"/revoke","POST",{})).revoked,true);
  assert.equal(ok(await f.call(3,"/api/hub/notices?kind=personal&mode=inbox")).items.length,0);
  // An ordinary user without the grant still cannot manage it.
  assert.equal((await f.call(3,"/api/hub/notices/"+posted.id+"/revoke","POST",{})).status,404);
 }finally{f.close()}
});
test("company notices before a member's join date count as read (user 2026-11-09)",async()=>{
 const f=fixture();try{
  created(await f.call(1,"/api/hub/notices","POST",{kind:"company",title:"舊公告",body:"到職前發布"}));
  assert.equal(ok(await f.call(3,"/api/hub/reminders")).counts.company,1);
  f.sql.prepare("UPDATE app_members SET created_at='2099-01-01T00:00:00.000Z' WHERE id=3").run();
  const reminders=ok(await f.call(3,"/api/hub/reminders"));
  assert.equal(reminders.counts.company,0);
  assert.equal(reminders.items.filter(item=>item.kind==="company").length,0);
  const listed=ok(await f.call(3,"/api/hub/notices?kind=company&mode=inbox")).items;
  assert.equal(listed.length,1);
  assert.notEqual(listed[0].readAt,null);
 }finally{f.close()}
});

test("BOT 待審稿件 count toward 待辦事項 and the bell only for members with BOT 管理中心 access",async()=>{
 const f=fixture();try{
  f.sql.exec("INSERT INTO bot_profiles(id,code,label,updated_at) VALUES(1,'EDITOR','示範小編','2026-11-01T00:00:00Z')");
  f.sql.exec("INSERT INTO bot_drafts(id,bot_id,title,body,created_at) VALUES(1,1,'舊稿','內容','2026-11-01T02:00:00Z'),(2,1,'今日稿','內容',strftime('%Y-%m-%dT%H:%M:%fZ','now'))");
  const admin=ok(await f.call(1,"/api/hub/summary")).counts;
  assert.equal(admin.bot,2);assert.equal(admin.botOverdue,1);assert.equal(admin.total,2+admin.legalWatch,"+ 法規修正待施行（SUPER_ADMIN）");
  const bell=ok(await f.call(1,"/api/hub/reminders"));
  assert.equal(bell.items.find(x=>x.kind==="bot").kind,"bot");assert.match(bell.items.find(x=>x.kind==="bot").title,/BOT 待審稿件 2 件/);
  const user=ok(await f.call(2,"/api/hub/summary")).counts;
  assert.equal(user.bot,0);assert.equal(user.total,0);
  assert.ok(!ok(await f.call(2,"/api/hub/reminders")).items.some(x=>x.kind==="bot"));
 }finally{f.close()}
});

test("V0.34.8: a blocked BOT shows 「BOT 受阻」 in the bell until real work happens after it; only for BOT 管理中心 access",async()=>{
 const f=fixture();try{
  f.sql.exec("INSERT INTO bot_profiles(id,code,label,status,summary,updated_at) VALUES(1,'EDITOR','示範小編','blocked','登入失效','2026-11-01T00:00:00Z')");
  const c=ok(await f.call(1,"/api/hub/summary")).counts;assert.equal(c.botBlocked,1);
  const item=ok(await f.call(1,"/api/hub/reminders")).items.find(x=>x.kind==="bot"&&x.id==="blocked");
  assert.equal(item.title,"BOT 受阻：示範小編");
  assert.equal(ok(await f.call(2,"/api/hub/summary")).counts.botBlocked,0);
  f.sql.exec("INSERT INTO bot_reports(bot_id,title,body,reported_at) VALUES(1,'回','b','2026-11-02T00:00:00Z')");
  assert.equal(ok(await f.call(1,"/api/hub/summary")).counts.botBlocked,0,"work after the block resolves it");
 }finally{f.close()}
});

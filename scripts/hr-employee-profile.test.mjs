import assert from "node:assert/strict";
import test from "node:test";
import {botCenterFixture} from "./test-support/bot-center-fixture.mjs";
import {compiled} from "./test-support/hr-ui-fixture.mjs";

const {HrService}=await compiled("worker/hr/hr-service.ts");
const {handleHrRoute}=await compiled("worker/http/hr-routes.ts");
const {completedYears}=await compiled("shared/hr-employee-profile.ts");
const {exportPortableBackup,restoreIntoEmptyDatabase}=await compiled("scripts/test-support/portable-backup.ts");
const ctx={actor:1,now:"2026-12-10T03:00:00Z",requestId:"synthetic-hr-profile"};
const employee={employeeNo:"DEMO9001",name:"示範人員",nationalId:"A123456789",gender:"男",birthDate:"1995-12-11",
  mobile:"0900000000",mailingAddress:"示範地址",registeredAddress:"示範地址",hireDate:"2021-01-01",
  storeId:1,jobTitleId:1,contacts:[{name:"示範聯絡人",phone:"0900000000"}],education:[{school:"示範學校"}]};
const profileDetails={marital:"已婚",military:"免役",height:"172.50",weight:"65",blood:"AB",category:"身心障礙",
  disabilityType:"示範類別",disabilityLevel:"示範等級",email:"demo@example.invalid",expertise:"示範專長",certificates:"示範證照",
  licence:{selected:["其他","機車","機車"],other:"示範駕照"},vehicle:{selected:["汽車"],other:"忽略"},
  language:{selected:["國語","其他"],other:"西班牙語"}};

test("年齡在生日當天增加，缺值、未來、非法日期均省略",()=>{
  assert.equal(completedYears("1995-12-11","2026-12-10"),30);
  assert.equal(completedYears("1995-12-11","2026-12-11"),31);
  assert.equal(completedYears("2000-02-29","2026-02-28"),25);
  assert.equal(completedYears("2000-02-29","2026-03-01"),26);
  for(const value of ["","2026-12-11","2020-02-30","0000-01-01"])assert.equal(completedYears(value,"2026-12-10"),null);
});

test("人事欄位與畢肄業可讀寫，條件驗證在伺服器執行，舊資料及稽核維持最小揭露",async t=>{
  const f=botCenterFixture();t.after(()=>f.sql.close());const service=new HrService(f.db);
  const legacy=await service.create(employee,ctx);
  assert.equal(legacy.profileDetails.category,"");
  assert.equal(legacy.education[0].graduation,null);
  const raw={...employee,revision:legacy.revision,education:[{school:"示範學校",graduation:"畢業"}]};
  for(const [field,value] of [["military","不合法"],["height","-172"],["email","demo"],["disabilityLevel",""],
    ["licence",{selected:["其他"]}],["language",{selected:["俄語"]}]]){
    await assert.rejects(service.update(legacy.id,{...raw,profileDetails:{...profileDetails,[field]:value}},ctx),e=>e.status===422);
  }
  const saved=await service.update(legacy.id,{...raw,profileDetails},ctx);
  assert.equal(saved.profileDetails.height,"172.5");
  assert.deepEqual(saved.profileDetails.licence,{selected:["機車","其他"],other:"示範駕照"});
  assert.equal(saved.profileDetails.vehicle.other,"");
  assert.equal(saved.education[0].graduation,"畢業");
  const oldClient=await service.update(legacy.id,{...employee,gender:"F",revision:saved.revision},ctx);
  assert.equal(oldClient.profileDetails.military,"");
  assert.equal(oldClient.education[0].graduation,"畢業");
  assert.equal(oldClient.profileDetails.disabilityLevel,"示範等級");
  assert.equal((await service.list("",undefined,0)).items[0].profileDetails,undefined);
  const audit=f.sql.prepare("SELECT * FROM audit_events WHERE action='hr_employee.updated'").all();
  assert.ok(audit.length);
  assert.doesNotMatch(JSON.stringify(audit),/demo@example\.invalid|示範類別|示範等級/);
});

test("附件限定超級管理員，替換保留備份所指舊物件，舊網址失效並可在隔離庫還原，刪除員工時附件一併刪除",async t=>{
  const f=botCenterFixture(),denied=botCenterFixture("ADMIN"),restore=botCenterFixture("SUPER_ADMIN",false,{seedMember:false});
  t.after(()=>{f.sql.close();denied.sql.close();restore.sql.close();});
  const objects=new Map();
  f.env.HR_FILES=denied.env.HR_FILES={async put(key,contents){objects.set(key,contents)},async get(key){return objects.has(key)?{body:objects.get(key)}:null},async delete(key){for(const k of [key].flat())objects.delete(k)},
    async list({prefix}){return {objects:[...objects.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false}}};
  const saved=await new HrService(f.db).create({...employee,profileDetails,education:[{school:"示範學校",graduation:"肄業"}]},ctx);
  const route="https://test.invalid/api/business/hr/employees/"+saved.id+"/files/personnel-form";
  const jpeg=Uint8Array.of(255,216,255,192,0,8,8,0,12,0,8,0,255,217);
  const cookie="cyweb_identity_session=cyid_"+"a".repeat(64);
  const req=(previous="",bytes=jpeg)=>new Request(route,{method:"POST",headers:{cookie,"content-type":"image/jpeg","x-file-name":encodeURIComponent("示範掃描.png"),"x-previous-file":previous},body:bytes});
  const get=(suffix="")=>new Request(route+suffix,{headers:{cookie}});
  assert.equal((await handleHrRoute(req(),denied.env,ctx.requestId)).status,403);
  assert.equal((await handleHrRoute(req("",Uint8Array.of(1,2,3)),f.env,ctx.requestId)).status,422);
  const initial=await handleHrRoute(req(),f.env,ctx.requestId);
  assert.equal(initial.status,200);const first=(await initial.json()).data;
  assert.equal(first.name,"示範掃描.jpg");
  const visible=await handleHrRoute(get("/"+first.id),f.env,ctx.requestId);
  assert.equal(visible.headers.get("cache-control"),"private, no-store");
  assert.equal((await handleHrRoute(get("/"+first.id),denied.env,ctx.requestId)).status,403);
  // Attachments do not block deleting a mistaken employee (user 2026-12-10).
  assert.equal((await new HrService(f.db).get(saved.id)).deletable,true);
  const bundle=await exportPortableBackup(f.db,{workspaceScope:"synthetic",appVersion:"0.33.8"});
  assert.equal((await handleHrRoute(req(),f.env,ctx.requestId)).status,409);
  const replacement=await handleHrRoute(req(first.id),f.env,ctx.requestId);
  assert.equal(replacement.status,200);
  const second=(await replacement.json()).data;
  assert.notEqual(second.id,first.id);
  assert.equal(objects.size,2);
  assert.equal((await handleHrRoute(get("/"+first.id),f.env,ctx.requestId)).status,404);
  await restoreIntoEmptyDatabase(restore.db,bundle,"synthetic");
  const recovered=await new HrService(restore.db).get(saved.id);
  assert.equal(recovered.files["personnel-form"].id,first.id);
  assert.equal(recovered.education[0].graduation,"肄業");
  assert.equal(recovered.profileDetails.email,"demo@example.invalid");
  // Deleting the employee removes the attachment row and every stored version, including the replaced one.
  assert.ok([...objects.keys()].every(key=>key.startsWith("hr-employee/"+saved.id+"/")));
  await new HrService(f.db).remove(saved.id,{confirmEmployeeNo:employee.employeeNo},ctx,f.env.HR_FILES);
  assert.equal(objects.size,0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_employee_files").get().n,0);
});

test("帳號清單回傳已綁定的人事資料；同一帳號不可綁定兩位員工（409）；清單可一次篩多個狀態",async t=>{
  const f=botCenterFixture();t.after(()=>f.sql.close());const service=new HrService(f.db);
  const insert=f.sql.prepare("INSERT INTO app_members(identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(?,?,?,1,?,?)");
  const idOf=key=>{insert.run(key,"X"+key,"合成"+key,ctx.now,ctx.now);return f.sql.prepare("SELECT id FROM app_members WHERE identity_employee_id=?").get(key).id;};
  const bound=idOf("acct-bound"),free=idOf("acct-free");
  const holder=await service.create({...employee,employeeNo:"DEMO9101",name:"示範甲",memberId:bound},ctx);
  // Members route: the live CYID accounts with the 人事資料 each is bound to.
  const original=f.env.IDENTITY.fetch;
  f.env.IDENTITY={async fetch(request,...rest){
    if(String(request.url??request).includes("/identity/snapshot"))return Response.json({ok:true,employees:[
      {employee_id:"acct-bound",employee_no:"3001",name:"甲",enabled:1},{employee_id:"acct-free",employee_no:"3002",name:"乙",enabled:1}]});
    return original(request,...rest);
  }};
  const cookie="cyweb_identity_session=cyid_"+"a".repeat(64);
  const response=await handleHrRoute(new Request("https://test.invalid/api/business/hr/members",{headers:{cookie}}),f.env,ctx.requestId);
  assert.equal(response.status,200);
  const items=(await response.json()).data;
  assert.deepEqual(items.find(x=>x.employeeId==="acct-bound").boundEmployee,{id:holder.id,employeeNo:"DEMO9101",name:"示範甲"});
  assert.equal(items.find(x=>x.employeeId==="acct-free").boundEmployee,null);
  // Binding the same account to another employee is a readable 409, on create and on update.
  await assert.rejects(service.create({...employee,employeeNo:"DEMO9102",name:"示範乙",memberId:bound},ctx),
    e=>e.status===409&&e.message==="此帳號已綁定 DEMO9101 示範甲");
  const other=await service.create({...employee,employeeNo:"DEMO9103",name:"示範丙",memberId:free},ctx);
  await assert.rejects(service.update(other.id,{...employee,employeeNo:"DEMO9103",name:"示範丙",memberId:bound,revision:other.revision},ctx),
    e=>e.status===409&&e.message==="此帳號已綁定 DEMO9101 示範甲");
  // Keeping its own account is not a conflict.
  await service.update(holder.id,{...employee,employeeNo:"DEMO9101",name:"示範甲",memberId:bound,revision:holder.revision},ctx);
  // 人員 default view: several statuses in one filter.
  await service.statusChange(other.id,{effectiveDate:"2026-01-01",nextStatus:"active",reason:"轉正"},ctx);
  const names=async status=>(await service.list("",status,0,40)).items.map(x=>x.employee_no).sort();
  assert.deepEqual(await names("probation,active"),["DEMO9101","DEMO9103"]);
  assert.deepEqual(await names("active"),["DEMO9103"]);
  assert.equal((await names(undefined)).length,2);
  await assert.rejects(service.list("","active,bogus",0,40),e=>e.status===422);
});

test("離職異動只有一個日期與一個原因：離職日即生效日期，離職原因即原因",async t=>{
  const f=botCenterFixture();t.after(()=>f.sql.close());const service=new HrService(f.db);
  const saved=await service.create({...employee,employeeNo:"DEMO9201",name:"示範離職"},ctx);
  // What the dialog sends when 離職 is ticked: one date and one reason, repeated into the two server fields.
  await service.statusChange(saved.id,{effectiveDate:"2026-12-01",nextStatus:"terminated",terminationDate:"2026-12-01",terminationReason:"個人因素",reason:"個人因素"},ctx);
  const row=f.sql.prepare("SELECT termination_date,termination_reason FROM hr_employees WHERE id=?").get(saved.id);
  const change=f.sql.prepare("SELECT effective_date,reason FROM hr_status_changes WHERE employee_id=? AND next_status='terminated'").get(saved.id);
  assert.deepEqual({...row},{termination_date:change.effective_date,termination_reason:change.reason});
});

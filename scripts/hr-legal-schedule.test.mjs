import assert from 'node:assert/strict';
import test from 'node:test';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
import {compiled} from './test-support/hr-ui-fixture.mjs';
// V0.33.46: 待施行的法規修正。性平法 115/12/02 修正的新天數先寫好，施行日期空著＝照舊；填上施行日期後，事件日期在那天以後才用新規定。
const {statutoryLeaveRule,childcareLastDay,newRuleApplies,legalScheduleText,maternityUnpaid}=await compiled('shared/hr-legal-schedule.ts');
const {MIGRATION_SEEDS}=await compiled('shared/backup-migration-seeds.ts');
const {handleHrRoute}=await compiled('worker/http/hr-routes.ts');
const {HrLeaveService}=await compiled('worker/hr/hr-leave-service.ts');
const cookie='cyweb_identity_session=cyid_'+'a'.repeat(64);
const ROOT='/api/business/hr/settings/legal-schedules';
const call=(f,method,json)=>handleHrRoute(new Request('https://example.test'+ROOT,{method,headers:{cookie,'content-type':'application/json'},body:json===undefined?undefined:JSON.stringify(json)}),f.env,'schedule-test').then(async r=>({status:r.status,body:await r.json()}));
const ctx={actor:1,now:'2026-12-15T02:00:00Z',requestId:'synthetic-legal-schedule'};
const setDate=(f,d)=>f.sql.prepare("UPDATE hr_legal_schedules SET effective_date=? WHERE key='gender-equality-2026'").run(d);
function employee(f,no='SYNTHETIC-LEGAL',hire='2025-01-01'){
 f.sql.prepare("INSERT INTO hr_employees(employee_no,name,status,hire_date,seniority_start_date,store_id,employment_type,schedule_mode,skip_roster_checks,created_at,updated_at) VALUES(?,'合成員工','active',?,?,1,'full','shift',1,?,?)").run(no,hire,hire,ctx.now,ctx.now);// 例假檢查另案：長期產假目前會被「每週至少要有一天例假」擋下
 return f.sql.prepare("SELECT id FROM hr_employees WHERE employee_no=?").get(no).id;
}
const typeId=(f,code)=>f.sql.prepare("SELECT id FROM hr_leave_types WHERE code=?").get(code).id;
const days=(from,n)=>new Date(Date.parse(from+'T00:00:00Z')+(n-1)*86400000).toISOString().slice(0,10);

test('rules: empty date keeps the old law; the event date decides old or new',()=>{
 const 產={code:'產',quotaDays:56,eventQuotaOptions:null},陪={code:'陪',quotaDays:7,eventQuotaOptions:null},育={code:'育',quotaDays:60,eventQuotaOptions:null};
 assert.equal(statutoryLeaveRule(產,'2027-03-01',null).eventQuotaOptions,'56,28,7,5','no date: old law even for a future event');
 assert.equal(statutoryLeaveRule(產,'2026-12-31','2027-01-01').eventQuotaOptions,'56,28,7,5');
 assert.deepEqual(statutoryLeaveRule(產,'2027-01-01','2027-01-01'),{quotaDays:98,eventQuotaOptions:'98,28,14,10',allowed:true});
 assert.equal(statutoryLeaveRule(陪,'2026-12-31','2027-01-01').quotaDays,7);
 assert.equal(statutoryLeaveRule(陪,'2027-01-02','2027-01-01').quotaDays,14);
 assert.equal(statutoryLeaveRule(育,'2020-05-01',null).allowed,false);
 assert.equal(statutoryLeaveRule(育,'2020-05-01','2027-01-01').allowed,true);
 assert.equal(statutoryLeaveRule({code:'婚',quotaDays:14,eventQuotaOptions:null},'2027-02-01','2027-01-01').quotaDays,14,'other leave types untouched');
 assert.equal(newRuleApplies(null,'2030-01-01'),false);
 assert.equal(childcareLastDay('2018-06-15'),'2027-06-14');
 assert.equal(childcareLastDay('2020-02-29'),'2029-02-28');
 assert.equal(legalScheduleText(null),'已準備，施行日期尚未公布');
 assert.equal(legalScheduleText('2027-01-01'),'已排定 2027/01/01 施行');
 assert.equal(maternityUnpaid(7),true);assert.equal(maternityUnpaid(14),false);assert.equal(maternityUnpaid(10),false);
});

test('migration 0108 seeds the schedule without a date and an active statutory 育兒假; restore seeds match',()=>{
 const f=botCenterFixture();try{
  assert.deepEqual({...f.sql.prepare("SELECT key,law_key,effective_date FROM hr_legal_schedules").get()},{key:'gender-equality-2026',law_key:'law:gender',effective_date:null});
  const row=f.sql.prepare("SELECT * FROM hr_leave_types WHERE code='育'").get();
  assert.equal(row.name,'育兒假');assert.equal(row.quota_days,60);assert.equal(row.quota_period,'event');assert.equal(row.pay_ratio,0);assert.equal(row.is_statutory,1);assert.equal(row.sort_order,19);
  for(const table of ['hr_leave_types','hr_legal_schedules']){
   const seed=MIGRATION_SEEDS[table];
   assert.equal(f.sql.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,seed.count,table);
   assert.equal(f.sql.prepare(`SELECT COUNT(*) n FROM ${table} WHERE ${seed.predicate}`).get().n,seed.count,table);
  }
  assert.throws(()=>setDate(f,'2027/01/01'),/CHECK|constraint/);
 }finally{f.sql.close()}
});

test('super admin fills, changes and clears the date; each change is audited; bad dates are refused',async()=>{
 const f=botCenterFixture();try{
  const first=await call(f,'GET');assert.equal(first.status,200);assert.equal(first.body.data[0].effective_date,null);
  const saved=await call(f,'PATCH',{key:'gender-equality-2026',effectiveDate:'2027-01-01'});assert.equal(saved.status,200,JSON.stringify(saved.body));
  assert.equal(saved.body.data[0].effective_date,'2027-01-01');
  assert.equal((await call(f,'PATCH',{key:'gender-equality-2026',effectiveDate:'2027-02-30'})).status,422);
  assert.equal((await call(f,'PATCH',{key:'other',effectiveDate:'2027-01-01'})).status,422);
  const cleared=await call(f,'PATCH',{key:'gender-equality-2026',effectiveDate:null});assert.equal(cleared.body.data[0].effective_date,null);
  const audits=f.sql.prepare("SELECT before_json,after_json FROM audit_events WHERE entity_key='legal-schedule:gender-equality-2026' ORDER BY id").all();
  assert.equal(audits.length,2);assert.equal(JSON.parse(audits[0].after_json).effectiveDate,'2027-01-01');assert.equal(JSON.parse(audits[1].after_json).effectiveDate,null);
 }finally{f.sql.close()}
});

test('a USER without HR access cannot change the date',async()=>{
 const f=botCenterFixture('USER');try{
  assert.equal((await call(f,'PATCH',{key:'gender-equality-2026',effectiveDate:'2027-01-01'})).status,403);
  assert.equal(f.sql.prepare("SELECT effective_date d FROM hr_legal_schedules").get().d,null);
 }finally{f.sql.close()}
});

test('leave forms: 產假 offers its legal days again, the new days need the date, 陪產 14 and 育兒假 only after it',async()=>{
 const f=botCenterFixture();try{
  const leave=new HrLeaveService(f.db),id=employee(f),產=typeId(f,'產'),陪=typeId(f,'陪'),育=typeId(f,'育');
  const types=await leave.types();
  assert.equal(types.find(t=>t.code==='產').legal_effective_date,null);assert.equal(types.find(t=>t.code==='特').legal_effective_date,undefined);
  const birth=(from,n,extra={})=>leave.create({employeeId:id,leaveTypeId:產,wholeDay:true,from,to:days(from,n),eventDate:from,eventQuotaDays:n,reason:'合成測試',...extra},ctx);
  await birth('2027-01-04',56);// was impossible before: the 產 row has no options in the table
  await assert.rejects(()=>birth('2027-06-01',98),/事件額度/,'no date: 98 days is not offered');
  setDate(f,'2027-05-01');
  await assert.rejects(()=>birth('2027-04-01',98),/事件額度/,'event before the date: still the old law');
  await birth('2027-06-01',98);
  // 陪產檢及陪產假
  const dad=employee(f,'SYNTHETIC-DAD'),parent=employee(f,'SYNTHETIC-PARENT');
  const paternity=(from,n,eventDate)=>leave.create({employeeId:dad,leaveTypeId:陪,wholeDay:true,from,to:days(from,n),eventDate},ctx);
  const quota=e=>e.code==='HR_LEAVE_QUOTA';
  await assert.rejects(()=>paternity('2027-04-01',8,'2027-04-01'),quota,'before the date: 7 days');
  await paternity('2027-04-10',7,'2027-04-10');
  await paternity('2027-09-01',14,'2027-09-01');
  await assert.rejects(()=>paternity('2027-10-01',15,'2027-10-01'),quota,'after the date: 14 days');
  // 育兒假
  setDate(f,null);
  await assert.rejects(()=>leave.create({employeeId:parent,leaveTypeId:育,wholeDay:true,from:'2027-08-02',to:'2027-08-02',eventDate:'2020-01-01'},ctx),/施行日期/);
  setDate(f,'2027-05-01');
  await assert.rejects(()=>leave.create({employeeId:parent,leaveTypeId:育,wholeDay:true,from:'2027-04-30',to:'2027-04-30',eventDate:'2020-01-01'},ctx),/施行日期以後/);
  await assert.rejects(()=>leave.create({employeeId:parent,leaveTypeId:育,wholeDay:true,from:'2027-08-02',to:'2027-08-02',eventDate:'2018-06-01'},ctx),/8 歲以下/);
  await assert.rejects(()=>leave.create({employeeId:parent,leaveTypeId:育,wholeDay:false,date:'2027-08-02',startTime:'09:00',endTime:'12:00',eventDate:'2020-01-01'},ctx),/以日為單位/);
  await leave.create({employeeId:parent,leaveTypeId:育,wholeDay:true,from:'2027-08-02',to:'2027-08-06',eventDate:'2020-01-01'},ctx);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_leave_records WHERE employee_id=? AND leave_type_id=? AND event_date='2020-01-01'").get(parent,育).n,5);
  assert.ok((await leave.types()).find(t=>t.code==='育').legal_effective_date==='2027-05-01');
 }finally{f.sql.close()}
});

test('V0.33.56: 就業保險法 is listed as a reminder only — no date can be filled, nothing applies',async()=>{
 assert.equal(legalScheduleText(null,{key:'x',lawKey:'law:employment',title:'t',changes:[],waiting:'等正式分級表與施行日期公布，不會自動套用'}),'等正式分級表與施行日期公布，不會自動套用');
 const f=botCenterFixture();try{
  const list=await call(f,'GET');assert.deepEqual(list.body.data.map(r=>r.key),['gender-equality-2026','employment-insurance-2026']);
  assert.equal((await call(f,'PATCH',{key:'employment-insurance-2026',effectiveDate:'2027-01-01'})).status,422);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_legal_schedules WHERE key='employment-insurance-2026'").get().n,0);
 }finally{f.sql.close()}
});

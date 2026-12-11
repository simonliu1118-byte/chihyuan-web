import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
import {compiled} from './test-support/hr-ui-fixture.mjs';
const {HrMonthCloseService,HrMonthCloseBlockedError}=await compiled('worker/hr/hr-month-close.ts');
const {HrRosterService}=await compiled('worker/hr/hr-roster-service.ts');
const {HrAttendanceService}=await compiled('worker/hr/hr-attendance-service.ts');
const {HrAttendanceCorrectionService}=await compiled('worker/hr/hr-attendance-correction.ts');
const {HrLeaveService}=await compiled('worker/hr/hr-leave-service.ts');
const {HrCompService}=await compiled('worker/hr/hr-comp-service.ts');
const {HrPayrollService}=await compiled('worker/hr/hr-payroll-service.ts');
const {handleHrPhase2aRoute}=await compiled('worker/http/hr-phase2a-routes.ts');
const {rosterPrintTitle}=await compiled('src/runtime/modules/hr-roster-print.ts');
const ctx={actor:1,now:'2026-12-05T00:00:00Z',requestId:'month-close'};
const LOCKED=/2026\/11 已月結，請先解除月結/;
const lockedError=error=>error?.status===409&&LOCKED.test(error.message);
function add(f,no,{type='full',mode='shift',skip=1}={}){
 f.sql.prepare("INSERT INTO hr_employees(employee_no,name,status,hire_date,seniority_start_date,store_id,employment_type,schedule_mode,skip_roster_checks,created_at,updated_at) VALUES(?,?,'active','2025-01-01','2025-01-01',1,?,?,?,?,?)").run(no,'員'+no,type,mode,skip,ctx.now,ctx.now);
 return f.sql.prepare("SELECT id FROM hr_employees WHERE employee_no=?").get(no).id;
}
const shift=(f,code)=>f.sql.prepare("SELECT id FROM hr_shift_types WHERE code=?").get(code).id;
const cell=(f,id,date,shiftId)=>f.sql.prepare("INSERT INTO hr_schedule_days(employee_id,store_id,work_date,kind,shift_type_id,updated_at,updated_by) VALUES(?,1,?,'shift',?,?,1)").run(id,date,shiftId,ctx.now);
const punch=(f,id,date,in1,out1)=>f.sql.prepare("INSERT INTO hr_attendance_days(employee_id,work_date,in1,out1,updated_at,updated_by) VALUES(?,?,?,?,?,1)").run(id,date,in1,out1,ctx.now);
const close=f=>f.sql.prepare("INSERT INTO hr_month_closes(store_id,month,closed_at,closed_by) VALUES(1,'2026-11',?,1)").run(ctx.now);
const request=(f,method,path,body)=>handleHrPhase2aRoute(new Request('https://example.test/api/business/hr/rosters/1/2026-11/'+path,{method,body:body?JSON.stringify(body):undefined,headers:{'content-type':'application/json'}}),f.db,ctx);

test('migration 0098 creates hr_month_closes keyed by store and month', () => {
 const f=botCenterFixture();try{
  const cols=f.sql.prepare("PRAGMA table_info(hr_month_closes)").all().map(c=>c.name);
  assert.deepEqual(cols,['store_id','month','closed_at','closed_by','revision']);
  close(f);assert.throws(()=>close(f),/UNIQUE/);
  assert.throws(()=>f.sql.prepare("INSERT INTO hr_month_closes(store_id,month,closed_at,closed_by) VALUES(1,'2026-1',?,1)").run(ctx.now),/CHECK/);
 }finally{f.sql.close();}
});

test('close is blocked by absence, missing punch and pending approval, and the route answers 409 with the list', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A'),b=add(f,'B'),c=add(f,'C',{type:'casual',mode:'hours',skip:0});
  const early=shift(f,'早');
  cell(f,a,'2026-11-03',early);                       // 未打卡、無請假 → 曠職
  cell(f,b,'2026-11-04',early);punch(f,b,'2026-11-04','09:00',null); // 缺卡
  f.sql.prepare("INSERT INTO hr_schedule_days(employee_id,store_id,work_date,kind,hours,updated_at,updated_by) VALUES(?,1,'2026-11-10','hours',9,?,1)").run(c,ctx.now);punch(f,c,'2026-11-10','09:00','18:00'); // 兼職超過八小時未核准
  const svc=new HrMonthCloseService(f.db);
  const state=await svc.get(1,'2026-11');
  assert.equal(state.closed,false);
  const kinds=state.blockers.map(x=>x.kind+'|'+x.employeeId+'|'+x.date).sort();
  assert.deepEqual(kinds,['absent|'+a+'|2026-11-03','missing_punch|'+b+'|2026-11-04','roster_approval|'+c+'|2026-11-10'].sort());
  assert.ok(state.blockers.every(x=>x.name&&x.message));
  await assert.rejects(svc.close(1,'2026-11',ctx),e=>e instanceof HrMonthCloseBlockedError&&e.blockers.length===3);
  const response=await request(f,'POST','close');
  assert.equal(response.status,409);const body=await response.json();
  assert.equal(body.error.code,'HR_MONTH_CLOSE_BLOCKED');assert.equal(body.error.items.length,3);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_month_closes").get().n,0);
  const read=await (await request(f,'GET','close')).json();assert.equal(read.data.closed,false);assert.equal(read.data.blockers.length,3);
 }finally{f.sql.close();}
});

test('an existing 曠班 review resolves the absence; lateness alone never blocks; a flexible shift is clean', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A'),b=add(f,'B'),c=add(f,'C');
  cell(f,a,'2026-11-03',shift(f,'早'));
  cell(f,b,'2026-11-04',shift(f,'早'));punch(f,b,'2026-11-04','10:30','17:30'); // 遲到、早退，但打卡完整
  cell(f,c,'2026-11-05',shift(f,'彈'));                                         // 彈性班別無異常
  const svc=new HrMonthCloseService(f.db);
  assert.deepEqual((await svc.get(1,'2026-11')).blockers.map(x=>x.employeeId),[a]);
  f.sql.prepare("INSERT INTO hr_payroll_day_reviews(employee_id,work_date,kind,reason,updated_at,updated_by) VALUES(?,'2026-11-03','absence','確認曠班',?,1)").run(a,ctx.now);
  assert.deepEqual((await svc.get(1,'2026-11')).blockers,[]);
 }finally{f.sql.close();}
});

test('close succeeds when clean, records who and when, audits, and exposes the state on the roster', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A');cell(f,a,'2026-11-03',shift(f,'早'));punch(f,a,'2026-11-03','09:00','17:30');
  const svc=new HrMonthCloseService(f.db);
  const state=await svc.close(1,'2026-11',ctx);
  assert.equal(state.closed,true);assert.equal(state.closedAt,ctx.now);assert.deepEqual(state.blockers,[]);
  const row=f.sql.prepare("SELECT * FROM hr_month_closes WHERE store_id=1").get();assert.equal(row.month,'2026-11');assert.equal(row.closed_by,1);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='hr_month_close.closed'").get().n,1);
  await assert.rejects(svc.close(1,'2026-11',ctx),e=>e.status===409);
  const roster=await new HrRosterService(f.db).get(1,'2026-11');assert.equal(roster.monthClose.closed,true);
  assert.equal((await new HrRosterService(f.db).get(1,'2026-10')).monthClose.closed,false);
  assert.equal((await new HrAttendanceService(f.db).get(a,'2026-11')).monthClosed,true);
 }finally{f.sql.close();}
});

test('every locked write path answers 409 「2026/11 已月結，請先解除月結」 and changes nothing; reads and other months stay open', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A');
  const early=shift(f,'早'),leaveType=f.sql.prepare("SELECT id FROM hr_leave_types WHERE code='事'").get().id;
  cell(f,a,'2026-11-03',early);punch(f,a,'2026-11-03','09:00','17:30');
  // 月結前建立的假單、加班補休，月結後不可銷假、結清、延期。
  const leave=new HrLeaveService(f.db);
  const made=await leave.create({employeeId:a,leaveTypeId:leaveType,date:'2026-11-12',startTime:'09:00',endTime:'11:00',reason:'合成'},ctx);
  f.sql.prepare("INSERT INTO hr_overtime_days(employee_id,work_date,minutes,settlement,comp_expires_on,updated_at,updated_by) VALUES(?,'2026-11-04',60,'comp','2026-12-01',?,1)").run(a,ctx.now);
  const overtimeId=f.sql.prepare("SELECT id FROM hr_overtime_days").get().id;
  f.sql.prepare("INSERT INTO hr_holidays(date,name) VALUES('2026-11-20','合成假日') ON CONFLICT(date) DO NOTHING").run();
  const snapshot=()=>JSON.stringify(['hr_schedule_days','hr_attendance_days','hr_leave_records','hr_overtime_days','hr_comp_time_grants','hr_comp_time_settlements'].map(t=>f.sql.prepare('SELECT * FROM '+t).all()));
  close(f);const before=snapshot();
  const roster=new HrRosterService(f.db),att=new HrAttendanceService(f.db),comp=new HrCompService(f.db);
  const attempts={
   'roster put':()=>roster.put(1,'2026-11',{changes:[{employeeId:a,date:'2026-11-06',kind:'shift',shiftTypeId:early}]},ctx),
   'roster put (store-support flag)':()=>roster.put(1,'2026-11',{changes:[{employeeId:a,date:'2026-11-03',kind:'shift',shiftTypeId:early,storeSupport:true}]},ctx),
   'roster notes':()=>roster.put(1,'2026-11',{employeeNotes:{[a]:'備註'}},ctx),
   'attendance punches':()=>att.put(a,'2026-11',{days:[{date:'2026-11-03',in1:'10:00',out1:'17:30',revision:1}],overtime:[]},ctx),
   'attendance overtime':()=>att.put(a,'2026-11',{days:[],overtime:[{date:'2026-11-05',minutes:60,settlement:'pay'}]},ctx),
   'attendance correction':()=>new HrAttendanceCorrectionService(f.db,1,'SUPER_ADMIN').correct({employeeId:a,date:'2026-11-03',revision:1,out1:'18:00',reason:'誤打'},ctx),
   'leave create':()=>leave.create({employeeId:a,leaveTypeId:leaveType,date:'2026-11-13',startTime:'09:00',endTime:'10:00',reason:'合成'},ctx),
   'leave cancel':()=>leave.cancel(made.batchId,{reason:'取消'},ctx),
   'comp settle':()=>comp.settle(overtimeId,ctx),
   'comp extend':()=>comp.extend('overtime',overtimeId,ctx),
   'comp holiday grant':()=>comp.grant(a,{kind:'holiday',minutes:480,holidayDate:'2026-11-20'},ctx),
  };
  for(const [name,run] of Object.entries(attempts))await assert.rejects(run(),e=>lockedError(e),name);
  assert.equal(snapshot(),before,'locked writes leave every table untouched');
  // 讀取不受影響；其他月份、其他門市不受影響。
  assert.equal((await att.get(a,'2026-11')).days.length,30);
  await roster.put(1,'2026-10',{changes:[{employeeId:a,date:'2026-10-06',kind:'shift',shiftTypeId:early}]},ctx);
  await att.put(a,'2026-10',{days:[{date:'2026-10-06',in1:'09:00',out1:'17:30',revision:0}],overtime:[]},ctx);
  await leave.create({employeeId:a,leaveTypeId:leaveType,date:'2026-10-13',startTime:'09:00',endTime:'10:00',reason:'合成'},ctx);
 }finally{f.sql.close();}
});

test('a close that lands between the pre-check and the write batch still aborts the write (guard is inside the batch)', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A'),early=shift(f,'早');
  const realBatch=f.db.batch.bind(f.db);let injected=0;
  f.db.batch=async statements=>{if(!injected++)close(f);return realBatch(statements)};
  await assert.rejects(new HrAttendanceService(f.db).put(a,'2026-11',{days:[{date:'2026-11-03',in1:'09:00',out1:'17:30',revision:0}],overtime:[]},ctx),lockedError);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_attendance_days").get().n,0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='hr_attendance.updated'").get().n,0);
  assert.ok(early);
 }finally{f.sql.close();}
});

test('reopen needs a reason, audits it, deletes the close row and unlocks the month', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A');const svc=new HrMonthCloseService(f.db);
  await svc.close(1,'2026-11',ctx);
  await assert.rejects(svc.reopen(1,'2026-11',{},ctx),e=>e.status===422&&e.field==='reason');
  await assert.rejects(svc.reopen(1,'2026-11',{reason:'   '},ctx),e=>e.status===422);
  assert.equal((await (await request(f,'POST','reopen',{})).json()).ok,false);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_month_closes").get().n,1);
  const response=await request(f,'POST','reopen',{reason:'11/20 補打卡'});assert.equal(response.status,200);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_month_closes").get().n,0);
  const audit=f.sql.prepare("SELECT * FROM audit_events WHERE action='hr_month_close.reopened'").get();
  assert.ok(audit&&/11\/20 補打卡/.test(audit.after_json),'the reason is part of the audit record');
  await assert.rejects(svc.reopen(1,'2026-11',{reason:'再來一次'},ctx),e=>e.status===409);
  await new HrAttendanceService(f.db).put(a,'2026-11',{days:[{date:'2026-11-03',in1:'09:00',out1:'17:30',revision:0}],overtime:[]},ctx);
 }finally{f.sql.close();}
});

test('confirming payroll needs the month closed for the employee store; draft calculation does not', async () => {
 const f=botCenterFixture();try{
  const id=add(f,'P');
  f.sql.prepare("INSERT INTO hr_payroll_runs(employee_id,month,pay_date,status,source_hash,source_json,input_json,result_json,created_at,created_by,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,?,1,?,1)").run(id,'2026-11','2026-12-05','draft','h','{}','{}','{"issues":[]}',ctx.now,ctx.now);
  const run=f.sql.prepare("SELECT id,revision FROM hr_payroll_runs").get();
  const service=new HrPayrollService(f.db);
  await assert.rejects(service.transition(run.id,{action:'confirm',revision:run.revision},ctx),e=>e.status===409&&e.message==='請先完成 2026/11 月結');
  assert.equal(f.sql.prepare("SELECT status FROM hr_payroll_runs").get().status,'draft');
  close(f);
  // 月結後才會進到後面的來源檢查（這筆合成快照不是真的計算結果，所以在那裡被擋下，而不是月結）。
  await assert.rejects(service.transition(run.id,{action:'confirm',revision:run.revision},ctx),e=>!/月結/.test(e.message));
 }finally{f.sql.close();}
});

test('print title switches between 最終版 and 預覽; the print copy gets a 簽名 column and the screen keeps 備註', () => {
 assert.equal(rosterPrintTitle('志遠高雄門市','2026-11',true),'志遠高雄門市 2026年11月 班表（最終版）');
 assert.equal(rosterPrintTitle('志遠高雄門市','2026-11',false),'志遠高雄門市 2026年11月 班表（預覽）');
 const panel=readFileSync('src/runtime/modules/HrRosterPanel.tsx','utf8'),css=readFileSync('src/runtime/modules/hr-phase2a.css','utf8');
 assert.match(panel,/rosterPrintTitle\(data\.store\.name,month,closed\)/);
 assert.match(panel,/<th rowSpan=\{2\} className="hr-note-head">備註<\/th><th rowSpan=\{2\} className="hr-print-sign">簽名<\/th>/);
 assert.match(css,/hr-roster-print-sheet \.hr-roster-table col\.hr-col-note,[^}]*td\.hr-person-note\)\{display:none\}/);
 assert.match(css,/\.hr-roster-table \.hr-print-sign,\.hr-roster-table col\.hr-col-sign\{display:none\}/);
 assert.match(css,/col\.hr-col-sign\{display:table-column;width:90px\}/);
 assert.match(css,/hr-roster-print-sheet \.hr-roster-table :is\(th,td\)\.hr-print-sign\{display:table-cell\}/);
 // 月結後格子不開窗、備註唯讀；月結／解除月結按鈕在標題列。
 assert.match(panel,/function open\(id:number,d:string\)\{if\(data\?\.monthClose\?\.closed\)return;/);
 assert.match(panel,/<HrMonthCloseButton /);assert.match(panel,/已月結/);
});

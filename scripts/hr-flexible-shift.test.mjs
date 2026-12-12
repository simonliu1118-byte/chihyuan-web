import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateAttendance} from '../shared/hr-attendance.ts';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
import {compiled} from './test-support/hr-ui-fixture.mjs';
const {calculatePayroll}=await compiled('shared/hr-payroll.ts');
const {leaveMinutes}=await compiled('shared/hr-leave.ts');
const {shiftPayload,HrSettingsService}=await compiled('worker/hr/hr-settings-service.ts');
const {HrAttendanceService}=await compiled('worker/hr/hr-attendance-service.ts');
const {HrRosterService}=await compiled('worker/hr/hr-roster-service.ts');
const {overtimeSuggestion}=await compiled('shared/hr-overtime.ts');
const flexible={startTime:'09:00',endTime:'18:00',breakStart:'12:00',breakEnd:'13:00',normalMinutes:480,flexible:true};
const schedule={kind:'shift'};
test('flexible shift day: no punches raises no anomaly and counts a full normal day', () => {
  const r=evaluateAttendance(schedule,flexible,{});
  assert.deepEqual(r.anomalies,[]);assert.equal(r.workedMinutes,480);assert.equal(r.lateMinutes,0);assert.equal(r.earlyMinutes,0);
});
test('flexible shift day: odd punches never raise late, early or missing-card', () => {
  for(const punches of [{in1:'11:30',out1:'14:00'},{in1:'10:00'},{out1:'16:00'},{in1:'08:00',out1:'22:00'}]){
    const r=evaluateAttendance(schedule,flexible,punches);
    assert.deepEqual(r.anomalies,[]);assert.equal(r.lateMinutes,0);assert.equal(r.earlyMinutes,0);assert.equal(r.workedMinutes,480);
  }
  // 同樣的打卡在固定班別仍會算遲到、早退。
  const fixed=evaluateAttendance(schedule,{...flexible,flexible:false},{in1:'11:30',out1:'14:00'});
  assert.ok(fixed.anomalies.includes('遲到')&&fixed.anomalies.includes('早退'));
});
test('flexible shift day pays a full day and whole-day leave is 480 minutes', () => {
  const profile={laborEnabled:false,employmentInsurance:false,laborBasis:0,healthEnabled:false,healthBasis:0,dependents:0,healthAtMonthEnd:false,pensionEnabled:false,pensionBasis:0,pensionEmployerRate:6,pensionSelfRate:0,insuredFrom:'2025-01-01',insuredTo:null,occupationalBasis:0,occupationalRate:0,taxResidence:'resident',taxMethod:'table'};
  const r=evaluateAttendance(schedule,flexible,{});
  const day={date:'2026-11-02',...r,normalMinutes:480,holiday:false,consecutiveSix:false,schedule:{kind:'shift',rest_label:null,code:null},overtime:null};
  const pay=calculatePayroll({employeeId:1,month:'2026-11',payDate:'2026-12-05'},{hireDate:'2025-01-01',terminationDate:null},profile,[{id:1,effective_date:'2025-01-01',payment_type:'monthly',base_amount:30000,attendance_amount:3000,allowances:[]}],[day],[],[]);
  assert.equal(pay.attendanceAmount,3000);assert.ok(!pay.lines.some(l=>/遲到|早退|曠職/.test(l.label)&&l.amount!==0));assert.equal(pay.net,33000);
  assert.equal(leaveMinutes('full',{date:'2026-11-02',kind:'shift'},null,{wholeDay:true}),480);
  const whole=evaluateAttendance(schedule,flexible,{},{approvedLeave:[{wholeDay:true,startTime:null,endTime:null}]});
  assert.equal(whole.workedMinutes,0);assert.deepEqual(whole.anomalies,[]);
  const part=evaluateAttendance(schedule,flexible,{},{approvedLeave:[{wholeDay:false,startTime:'14:00',endTime:'16:00'}]});
  assert.equal(part.workedMinutes,360);
  assert.equal(overtimeSuggestion({workDate:'2026-11-02',out1:'22:00',workedMinutes:480,employmentType:'full',hasPunch:true},{endTime:'18:00',normalMinutes:480,flexible:true},[],null).minutes,0);
});
test('shift settings: flexible needs no times, fixed shifts still require them', () => {
  const f=shiftPayload({code:'彈',name:'彈性',isFlexible:true});
  assert.equal(f.flexible,true);assert.equal(f.normalMinutes,480);
  assert.throws(()=>shiftPayload({code:'早',name:'早班'}),/必填/);
  assert.throws(()=>shiftPayload({code:'早',name:'早班',isFlexible:false,endTime:'17:30'}));
  const fixed=shiftPayload({code:'早',name:'早班',startTime:'09:00',endTime:'17:30',breakStart:'13:00',breakEnd:'13:30'});
  assert.equal(fixed.flexible,false);assert.equal(fixed.normalMinutes,480);
});
test('migration seeds the 彈 shift and the settings service saves the flexible flag', async () => {
  const f=botCenterFixture();try{
    const seed=f.sql.prepare("SELECT * FROM hr_shift_types WHERE code='彈'").get();
    assert.equal(seed.name,'彈性');assert.equal(seed.is_flexible,1);assert.equal(seed.normal_minutes,480);assert.equal(seed.id,7);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_shift_types WHERE is_flexible=1").get().n,1);
    const ctx={actor:1,now:'2026-12-01T00:00:00Z',requestId:'flex'};
    await new HrSettingsService(f.db).write('shift-types',{code:'店',name:'店長彈性',isFlexible:true,sortOrder:9},ctx);
    const row=f.sql.prepare("SELECT * FROM hr_shift_types WHERE code='店'").get();
    assert.equal(row.is_flexible,1);assert.equal(row.start_time,'09:00');
  }finally{f.sql.close();}
});
test('attendance service: scheduled flexible day has no anomaly without punches', async () => {
  const f=botCenterFixture();try{
    const ctx={actor:1,now:'2026-12-01T00:00:00Z',requestId:'flex'};
    f.sql.prepare("INSERT INTO hr_employees(employee_no,name,status,hire_date,seniority_start_date,store_id,employment_type,schedule_mode,created_at,updated_at) VALUES('SYNTHETIC-FLEX','合成店長','active','2025-01-01','2025-01-01',1,'full','shift',?,?)").run(ctx.now,ctx.now);
    const e=f.sql.prepare("SELECT id FROM hr_employees WHERE employee_no='SYNTHETIC-FLEX'").get();
    const sh=f.sql.prepare("SELECT id FROM hr_shift_types WHERE code='彈'").get();
    f.sql.prepare("INSERT INTO hr_schedule_days(employee_id,store_id,work_date,kind,shift_type_id,updated_at,updated_by) VALUES(?,1,'2026-11-18','shift',?,?,1)").run(e.id,sh.id,ctx.now);
    const svc=new HrAttendanceService(f.db);
    const day=async()=>(await svc.get(e.id,'2026-11')).days.find(d=>d.date==='2026-11-18');
    let d=await day();assert.deepEqual(d.anomalies,[]);assert.equal(d.workedMinutes,480);
    assert.ok(!(await svc.anomalies(1,'2026-11')).some(x=>x.employeeId===e.id));
    await svc.put(e.id,'2026-11',{days:[{date:'2026-11-18',in1:'13:00',out1:'15:00',revision:0}],overtime:[]},ctx);
    d=await day();assert.deepEqual(d.anomalies,[]);assert.equal(d.lateMinutes,0);assert.equal(d.earlyMinutes,0);
  }finally{f.sql.close();}
});
test('roster: 支援門市 flag persists, is kept on same shift, cleared otherwise, audited, and rejected for 店長/門市', async () => {
  const f=botCenterFixture();try{
    const ctx={actor:1,now:'2026-12-05T00:00:00Z',requestId:'support'};
    const add=(no,title)=>{f.sql.prepare("INSERT INTO hr_employees(employee_no,name,status,hire_date,seniority_start_date,store_id,job_title_id,employment_type,schedule_mode,skip_roster_checks,created_at,updated_at) VALUES(?,?,'active','2025-01-01','2025-01-01',1,?,'full','shift',1,?,?)").run(no,no,title,ctx.now,ctx.now);return f.sql.prepare("SELECT id FROM hr_employees WHERE employee_no=?").get(no).id};
    const sales=add('SALES-S',3),clerk=add('CLERK-S',2);
    const shiftId=f.sql.prepare("SELECT id FROM hr_shift_types WHERE code='早'").get().id,flex=f.sql.prepare("SELECT id FROM hr_shift_types WHERE code='彈'").get().id,leave=f.sql.prepare("SELECT id FROM hr_leave_types WHERE code='事'").get().id;
    const svc=new HrRosterService(f.db);
    const put=changes=>svc.put(1,'2026-11',{changes},ctx);
    const cell=(id,d)=>f.sql.prepare("SELECT * FROM hr_schedule_days WHERE employee_id=? AND work_date=?").get(id,d);
    await put([{employeeId:sales,date:'2026-11-03',kind:'shift',shiftTypeId:shiftId,storeSupport:true},{employeeId:sales,date:'2026-11-04',kind:'shift',shiftTypeId:flex,storeSupport:true},{employeeId:sales,date:'2026-11-05',kind:'shift',shiftTypeId:shiftId}]);
    assert.equal(cell(sales,'2026-11-03').store_support,1);assert.equal(cell(sales,'2026-11-04').store_support,1);assert.equal(cell(sales,'2026-11-05').store_support,0);
    const roster=await svc.get(1,'2026-11');
    assert.equal(roster.days.find(x=>x.employee_id===sales&&x.work_date==='2026-11-03').store_support,1);
    // 同班別重送（沒帶旗標）沿用；換班別或改成假別則清除。
    await put([{employeeId:sales,date:'2026-11-03',kind:'shift',shiftTypeId:shiftId,note:'改備註'}]);
    assert.equal(cell(sales,'2026-11-03').store_support,1);
    await put([{employeeId:sales,date:'2026-11-03',kind:'shift',shiftTypeId:flex}]);
    assert.equal(cell(sales,'2026-11-03').store_support,0);
    await put([{employeeId:sales,date:'2026-11-04',kind:'leave',leaveTypeId:leave}]);
    assert.equal(cell(sales,'2026-11-04').store_support,0);
    await put([{employeeId:sales,date:'2026-11-05',kind:'shift',shiftTypeId:shiftId,storeSupport:true}]);
    await put([{employeeId:sales,date:'2026-11-05',kind:'off',offMark:'slash'}]);
    assert.equal(cell(sales,'2026-11-05').store_support,0);
    await assert.rejects(put([{employeeId:clerk,date:'2026-11-03',kind:'shift',shiftTypeId:shiftId,storeSupport:true}]),/支援門市/);
    const audit=f.sql.prepare("SELECT after_json FROM audit_events WHERE action='hr_roster.updated' ORDER BY id").all().map(r=>r.after_json).join('\n');
    assert.match(audit,/"storeSupport":true/);
  }finally{f.sql.close();}
});

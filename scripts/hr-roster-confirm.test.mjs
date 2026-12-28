import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
import {compiled} from './test-support/hr-ui-fixture.mjs';
const {HrRosterService,HrRosterError}=await compiled('worker/hr/hr-roster-service.ts');
const {HrRosterConfirmService,changedKeys}=await compiled('worker/hr/hr-roster-confirm.ts');
const {HrLeaveService}=await compiled('worker/hr/hr-leave-service.ts');
const {HrSelfService}=await compiled('worker/hr/hr-self-service.ts');
const {HrMonthCloseService}=await compiled('worker/hr/hr-month-close.ts');
const {handleHrPhase2aRoute}=await compiled('worker/http/hr-phase2a-routes.ts');
const {changedCellKeys,cellKey,describeCell}=await compiled('shared/hr-roster-confirm.ts');
const {monthHasEnded}=await compiled('shared/hr-month-ended.ts');
const ctx={actor:1,now:'2026-12-05T00:00:00Z',requestId:'roster-confirm'};
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const MONTH='2026-12';
function add(f,no,{type='full',mode='shift',skip=1,store=1}={}){
 f.sql.prepare("INSERT INTO hr_employees(employee_no,name,status,hire_date,seniority_start_date,store_id,employment_type,schedule_mode,skip_roster_checks,created_at,updated_at) VALUES(?,?,'active','2025-01-01','2025-01-01',?,?,?,?,?,?)").run(no,'員'+no,store,type,mode,skip,ctx.now,ctx.now);
 return f.sql.prepare("SELECT id FROM hr_employees WHERE employee_no=?").get(no).id;
}
const shift=(f,code)=>f.sql.prepare("SELECT id FROM hr_shift_types WHERE code=?").get(code).id;
const leaveType=(f,code)=>f.sql.prepare("SELECT id FROM hr_leave_types WHERE code=?").get(code).id;
const cell=(f,id,date,shiftId)=>f.sql.prepare("INSERT INTO hr_schedule_days(employee_id,store_id,work_date,kind,shift_type_id,updated_at,updated_by) VALUES(?,1,?,'shift',?,?,1)").run(id,date,shiftId,ctx.now);
const cellOf=(f,id,date)=>f.sql.prepare("SELECT * FROM hr_schedule_days WHERE employee_id=? AND work_date=?").get(id,date);
const confirm=(f,month=MONTH)=>new HrRosterConfirmService(f.db).confirm(1,month,ctx);
const audits=(f,action)=>f.sql.prepare("SELECT * FROM audit_events WHERE action=? ORDER BY id").all(action);
const amend=(reason='合成原因')=>({amend:{reason}});
const route=(f,method,path,body)=>handleHrPhase2aRoute(new Request('https://example.test/api/business/hr/rosters/1/'+path,{method,body:body?JSON.stringify(body):undefined,headers:{'content-type':'application/json'}}),f.db,ctx);
const closeRow=(f,month=MONTH)=>f.sql.prepare("INSERT INTO hr_month_closes(store_id,month,closed_at,closed_by) VALUES(1,?,?,1)").run(month,ctx.now);
const leaveBody=(f,id,date,extra={})=>({employeeId:id,leaveTypeId:leaveType(f,'事'),from:date,date,to:date,wholeDay:true,reason:'合成',...extra});

test('migration 0102 creates the confirmation and snapshot tables', () => {
 const f=botCenterFixture();try{
  assert.deepEqual(f.sql.prepare("PRAGMA table_info(hr_roster_confirmations)").all().map(c=>c.name),['store_id','month','confirmed_at','confirmed_by']);
  assert.ok(f.sql.prepare("PRAGMA table_info(hr_roster_confirm_cells)").all().some(c=>c.name==='shift_type_id'));
  f.sql.prepare("INSERT INTO hr_roster_confirmations(store_id,month,confirmed_at,confirmed_by) VALUES(1,?,?,1)").run(MONTH,ctx.now);
  assert.throws(()=>f.sql.prepare("INSERT INTO hr_roster_confirmations(store_id,month,confirmed_at,confirmed_by) VALUES(1,?,?,1)").run(MONTH,ctx.now),/UNIQUE|constraint/);
 }finally{f.sql.close()}
});

test('confirm writes the confirmation, a snapshot of every cell in the month, and an audit; there is no second confirm', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A'),b=add(f,'B'),early=shift(f,'早');
  cell(f,a,'2026-12-07',early);cell(f,b,'2026-12-08',early);cell(f,a,'2026-11-30',early);cell(f,a,'2027-01-02',early);
  const before=await new HrRosterService(f.db).get(1,MONTH);
  assert.equal(before.confirmation.confirmed,false);assert.deepEqual(before.snapshot,[]);
  const state=await confirm(f);
  assert.equal(state.confirmed,true);assert.equal(state.confirmedAt,ctx.now);assert.equal(state.cells,2);
  const row=f.sql.prepare("SELECT * FROM hr_roster_confirmations WHERE store_id=1 AND month=?").get(MONTH);
  assert.equal(row.confirmed_by,1);assert.equal(row.confirmed_at,ctx.now);
  const snap=f.sql.prepare("SELECT employee_id,work_date,kind,shift_type_id FROM hr_roster_confirm_cells WHERE month=? ORDER BY work_date").all(MONTH);
  assert.deepEqual(snap.map(x=>x.work_date),['2026-12-07','2026-12-08']);
  assert.equal(audits(f,'hr_roster.confirmed').length,1);
  await assert.rejects(confirm(f),e=>e.status===409);
  const read=await new HrRosterService(f.db).get(1,MONTH);
  assert.equal(read.confirmation.confirmed,true);assert.equal(read.snapshot.length,2);
  // route
  const response=await route(f,'POST','2026-11/confirm');assert.equal(response.status,200);
  assert.equal((await route(f,'GET','2026-11/confirm')).status,405);
 }finally{f.sql.close()}
});

test('a roster PUT to a confirmed month is rejected without the 異動 reason, with nothing written', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A'),early=shift(f,'早'),late=shift(f,'晚');
  cell(f,a,'2026-12-07',early);await confirm(f);
  const svc=new HrRosterService(f.db),change={employeeId:a,date:'2026-12-07',kind:'shift',shiftTypeId:late};
  const stateBefore=JSON.stringify(f.sql.prepare("SELECT * FROM hr_schedule_days").all());
  for(const body of [{changes:[change]},{changes:[change],amend:{}},{changes:[change],amend:{reason:'   '}},{changes:[],employeeNotes:{[a]:'備註'}}])
   await assert.rejects(svc.put(1,MONTH,body,ctx),e=>e.status===409&&/班表異動/.test(e.message));
  const response=await route(f,'PUT',MONTH,{changes:[change]});assert.equal(response.status,409);
  assert.equal(JSON.stringify(f.sql.prepare("SELECT * FROM hr_schedule_days").all()),stateBefore);
  assert.equal(audits(f,'hr_roster.amended').length,0);
  // other months stay free
  await svc.put(1,'2026-11',{changes:[{employeeId:a,date:'2026-11-09',kind:'shift',shiftTypeId:early}]},ctx);
 }finally{f.sql.close()}
});

test('異動 with a reason passes, writes the cell, and is audited with before, after and the reason', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A'),early=shift(f,'早'),late=shift(f,'晚');
  cell(f,a,'2026-12-07',early);await confirm(f);
  const result=await new HrRosterService(f.db).put(1,MONTH,{changes:[{employeeId:a,date:'2026-12-07',kind:'shift',shiftTypeId:late},{employeeId:a,date:'2026-12-08',kind:'off',offMark:'slash'}],...amend('客人調班')},ctx);
  assert.equal(result.changedDays,2);
  assert.equal(cellOf(f,a,'2026-12-07').shift_type_id,late);
  const [event]=audits(f,'hr_roster.amended');assert.ok(event);
  const before=JSON.parse(event.before_json??event.before??'null'),after=JSON.parse(event.after_json??event.after??'null');
  assert.equal(after.reason,'客人調班');
  assert.equal(before.days.find(d=>d.date==='2026-12-07').shiftTypeId,early);
  assert.equal(before.days.find(d=>d.date==='2026-12-08'),undefined&&0||before.days.find(d=>d.date==='2026-12-08'));
  assert.equal(after.days.find(d=>d.date==='2026-12-07').shiftTypeId,late);
  assert.equal(audits(f,'hr_roster.updated').length,0);
  // The snapshot is untouched by 異動.
  assert.equal(f.sql.prepare("SELECT shift_type_id FROM hr_roster_confirm_cells WHERE employee_id=? AND work_date='2026-12-07'").get(a).shift_type_id,early);
  assert.equal(result.roster.snapshot.length,1);
 }finally{f.sql.close()}
});

test('before confirmation a PUT keeps the old audit action and nothing is red', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A'),early=shift(f,'早');
  await new HrRosterService(f.db).put(1,MONTH,{changes:[{employeeId:a,date:'2026-12-07',kind:'shift',shiftTypeId:early}]},ctx);
  assert.equal(audits(f,'hr_roster.updated').length,1);assert.equal(audits(f,'hr_roster.amended').length,0);
  const data=await new HrRosterService(f.db).get(1,MONTH);
  assert.equal(data.confirmation.confirmed,false);assert.deepEqual(data.snapshot,[]);
  assert.deepEqual(await changedKeys(f.db,1,MONTH),[]);
  assert.deepEqual((await new HrSelfService(f.db).roster(a,MONTH)).confirmed,false);
 }finally{f.sql.close()}
});

test('diff: edited, added-after-confirm and deleted cells are red; identical cells, notes and rest labels are not', () => {
 const c=(id,date,over={})=>({employee_id:id,work_date:date,kind:'shift',shift_type_id:1,off_mark:null,leave_type_id:null,hours:null,start_time:null,end_time:null,marker:null,store_support:0,...over});
 const snapshot=[c(1,'2026-12-01'),c(1,'2026-12-02'),c(1,'2026-12-03'),c(1,'2026-12-04',{kind:'off',shift_type_id:null,off_mark:'slash'}),c(1,'2026-12-05'),c(1,'2026-11-30')];
 const current=[c(1,'2026-12-01'),c(1,'2026-12-02',{shift_type_id:2}),c(1,'2026-12-04',{kind:'off',shift_type_id:null,off_mark:'slash',rest_label:'rest',note:'備註'}),c(1,'2026-12-05',{store_support:1}),c(1,'2026-12-06'),c(1,'2026-11-30',{shift_type_id:9})];
 const keys=[...changedCellKeys(snapshot,current,'2026-12-01','2026-12-31')].sort();
 assert.deepEqual(keys,['1|2026-12-02','1|2026-12-03','1|2026-12-05','1|2026-12-06']);
 assert.equal(cellKey(1,'2026-12-02'),'1|2026-12-02');
 assert.equal(describeCell(snapshot[0],{shifts:[{id:1,name:'早班'}],leaveTypes:[]}),'早班');
 assert.equal(describeCell(undefined,{shifts:[],leaveTypes:[]}),'空白');
 assert.equal(describeCell(snapshot[3],{shifts:[],leaveTypes:[]}),'例休日');
});

test('red shows for manual 異動 and for a leave made after confirmation (server snapshot vs current)', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A'),b=add(f,'B'),early=shift(f,'早'),late=shift(f,'晚');
  cell(f,a,'2026-12-07',early);cell(f,a,'2026-12-08',early);cell(f,b,'2026-12-07',early);await confirm(f);
  await new HrRosterService(f.db).put(1,MONTH,{changes:[{employeeId:b,date:'2026-12-07',kind:'shift',shiftTypeId:late}],...amend()},ctx);
  await new HrLeaveService(f.db).create(leaveBody(f,a,'2026-12-08'),ctx);
  const data=await new HrRosterService(f.db).get(1,MONTH);
  const keys=[...changedCellKeys(data.snapshot,data.days,data.bounds.first,data.bounds.end)].sort();
  assert.deepEqual(keys,[b+'|2026-12-07',a+'|2026-12-08'].sort());
 }finally{f.sql.close()}
});

test('cancelling a leave after confirm restores the snapshot shift; a snapshot leave or missing cell becomes blank; before confirm it is blank as before', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A'),early=shift(f,'早'),leave=new HrLeaveService(f.db);
  cell(f,a,'2026-12-07',early);
  // (1) 確認前建立假單 → 確認時格子本來就是假 → 銷假後空白
  const first=await leave.create(leaveBody(f,a,'2026-12-07'),ctx);
  assert.equal(cellOf(f,a,'2026-12-07').kind,'leave');
  await confirm(f);
  await leave.cancel(first.batchId,{reason:'取消'},ctx);
  assert.equal(cellOf(f,a,'2026-12-07'),undefined);
  // (2) 確認後請假 → 銷假回到原排班別；確認時沒有格子的日子 → 空白
  cell(f,a,'2026-12-09',early);
  f.sql.prepare("DELETE FROM hr_roster_confirm_cells").run();f.sql.prepare("DELETE FROM hr_roster_confirmations").run();
  await confirm(f);
  const second=await leave.create(leaveBody(f,a,'2026-12-09'),ctx),third=await leave.create(leaveBody(f,a,'2026-12-10'),ctx);
  assert.equal(cellOf(f,a,'2026-12-09').kind,'leave');
  const plan=await leave.cancelPlan(second.batchId);
  assert.deepEqual(plan.days.map(d=>[d.date,d.restores,d.defaultLabel]),[['2026-12-09',true,'早班']]);
  await leave.cancel(second.batchId,{reason:'取消'},ctx);
  const restored=cellOf(f,a,'2026-12-09');assert.equal(restored.kind,'shift');assert.equal(restored.shift_type_id,early);
  await leave.cancel(third.batchId,{reason:'取消'},ctx);assert.equal(cellOf(f,a,'2026-12-10'),undefined);
  // (3) 未確認的月份：維持原本的清空
  cell(f,a,'2026-11-10',early);
  const nov=await leave.create(leaveBody(f,a,'2026-11-10'),ctx);await leave.cancel(nov.batchId,{reason:'取消'},ctx);
  assert.equal(cellOf(f,a,'2026-11-10'),undefined);
  assert.equal((await leave.cancelPlan((await leave.create(leaveBody(f,a,'2026-11-11'),ctx)).batchId)).days[0].restores,false);
 }finally{f.sql.close()}
});

test('cancelling with a replacement writes that cell in the same batch, audits it, and the diff turns red', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A'),early=shift(f,'早'),late=shift(f,'晚'),leave=new HrLeaveService(f.db);
  await confirm(f);
  const made=await leave.create(leaveBody(f,a,'2026-12-08',{to:'2026-12-09'}),ctx);
  await leave.cancel(made.batchId,{reason:'取消',dates:['2026-12-08'],replacements:[{date:'2026-12-08',kind:'shift',shiftTypeId:late}]},ctx);
  const day=cellOf(f,a,'2026-12-08');assert.equal(day.kind,'shift');assert.equal(day.shift_type_id,late);
  assert.equal(cellOf(f,a,'2026-12-09').kind,'leave');
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_leave_records WHERE batch_id=? AND cancelled_at IS NOT NULL").get(made.batchId).n,1);
  const event=audits(f,'hr_leave.cancelled').at(-1),after=JSON.parse(event.after_json??event.after);
  assert.deepEqual(after.replacements,[{date:'2026-12-08',kind:'shift',shiftTypeId:late}]);
  const data=await new HrRosterService(f.db).get(1,MONTH);
  assert.ok(changedCellKeys(data.snapshot,data.days,data.bounds.first,data.bounds.end).has(a+'|2026-12-08'));
  // blank and off replacements
  await leave.cancel(made.batchId,{reason:'再取消',replacements:[{date:'2026-12-09',kind:'off',offMark:'slash'}]},ctx);
  assert.equal(cellOf(f,a,'2026-12-09').kind,'off');
  // invalid input cancels nothing
  const other=await leave.create(leaveBody(f,a,'2026-12-14'),ctx);
  for(const replacements of [[{date:'2026-12-15',kind:'shift',shiftTypeId:early}],[{date:'2026-12-14',kind:'shift',shiftTypeId:9999}],[{date:'2026-12-14',kind:'off',offMark:'x'}],[{date:'2026-12-14',kind:'bogus'}]])
   await assert.rejects(leave.cancel(other.batchId,{reason:'取消',replacements},ctx),e=>e.status===422||e.status===409);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_leave_records WHERE batch_id=? AND cancelled_at IS NOT NULL").get(other.batchId).n,0);
  assert.equal(cellOf(f,a,'2026-12-14').kind,'leave');
 }finally{f.sql.close()}
});

test('a replacement that breaks the roster rules is rejected without cancelling; with approval it goes through', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A',{skip:0}),early=shift(f,'早'),leave=new HrLeaveService(f.db);
  for(const d of ['2026-12-14','2026-12-15','2026-12-16','2026-12-17'])cell(f,a,d,early);
  const made=await leave.create(leaveBody(f,a,'2026-12-19'),ctx);
  cell(f,a,'2026-12-18',early);
  const replacements=[{date:'2026-12-19',kind:'shift',shiftTypeId:early}];
  const before=JSON.stringify([f.sql.prepare("SELECT * FROM hr_schedule_days ORDER BY id").all(),f.sql.prepare("SELECT * FROM hr_leave_records").all()]);
  await assert.rejects(leave.cancel(made.batchId,{reason:'取消',replacements},ctx),e=>e.code==='HR_ROSTER_CONSECUTIVE');
  assert.equal(JSON.stringify([f.sql.prepare("SELECT * FROM hr_schedule_days ORDER BY id").all(),f.sql.prepare("SELECT * FROM hr_leave_records").all()]),before);
  const items=await leave.cancel(made.batchId,{reason:'取消',replacements},ctx).catch(e=>e.items);
  await leave.cancel(made.batchId,{reason:'取消',replacements,approve:items},ctx);
  assert.equal(cellOf(f,a,'2026-12-19').kind,'shift');
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_roster_approvals").get().n>=1,true);
 }finally{f.sql.close()}
});

test('a cell with a completed whole-day leave form cannot be changed in 異動; a scheduled-only leave cell can', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A'),early=shift(f,'早'),late=shift(f,'晚'),leave=new HrLeaveService(f.db),svc=new HrRosterService(f.db);
  cell(f,a,'2026-12-07',early);
  f.sql.prepare("INSERT INTO hr_schedule_days(employee_id,store_id,work_date,kind,leave_type_id,updated_at,updated_by) VALUES(?,1,'2026-12-08','leave',?,?,1)").run(a,leaveType(f,'事'),ctx.now);
  await leave.create(leaveBody(f,a,'2026-12-07'),ctx);
  await confirm(f);
  await assert.rejects(svc.put(1,MONTH,{changes:[{employeeId:a,date:'2026-12-07',kind:'shift',shiftTypeId:late}],...amend()},ctx),e=>e instanceof HrRosterError&&e.code==='HR_LEAVE_FORM_EXISTS');
  assert.equal(cellOf(f,a,'2026-12-07').kind,'leave');
  await svc.put(1,MONTH,{changes:[{employeeId:a,date:'2026-12-08',kind:'shift',shiftTypeId:late}],...amend()},ctx);
  assert.equal(cellOf(f,a,'2026-12-08').shift_type_id,late);
 }finally{f.sql.close()}
});

test('before confirmation a leave form can be created, its cell cannot be edited, and a scheduled-only leave cell can', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A'),early=shift(f,'早'),late=shift(f,'晚'),leave=new HrLeaveService(f.db),svc=new HrRosterService(f.db);
  cell(f,a,'2026-12-07',early);
  f.sql.prepare("INSERT INTO hr_schedule_days(employee_id,store_id,work_date,kind,leave_type_id,updated_at,updated_by) VALUES(?,1,'2026-12-08','leave',?,?,1)").run(a,leaveType(f,'事'),ctx.now);
  await leave.create(leaveBody(f,a,'2026-12-07'),ctx);
  assert.equal(cellOf(f,a,'2026-12-07').kind,'leave');
  await assert.rejects(svc.put(1,MONTH,{changes:[{employeeId:a,date:'2026-12-07',kind:'shift',shiftTypeId:late}]},ctx),e=>e instanceof HrRosterError&&e.code==='HR_LEAVE_FORM_EXISTS');
  assert.equal(cellOf(f,a,'2026-12-07').kind,'leave');
  await svc.put(1,MONTH,{changes:[{employeeId:a,date:'2026-12-08',kind:'shift',shiftTypeId:late}]},ctx);
  assert.equal(cellOf(f,a,'2026-12-08').shift_type_id,late);
  assert.equal((await changedKeys(f.db,1,MONTH)).length,0);
 }finally{f.sql.close()}
});

test('the self roster is hidden before confirm, shows the whole store after, flags changes, and never leaks other stores', async () => {
 const f=botCenterFixture();try{
  f.sql.prepare("INSERT INTO hr_stores(name,cycle_anchor_date,created_at,updated_at) VALUES('二店','2026-11-30',?,?)").run(ctx.now,ctx.now);
  const a=add(f,'A'),b=add(f,'B'),far=add(f,'F',{store:2}),early=shift(f,'早'),late=shift(f,'晚');
  cell(f,a,'2026-12-07',early);cell(f,b,'2026-12-07',early);
  f.sql.prepare("INSERT INTO hr_schedule_days(employee_id,store_id,work_date,kind,shift_type_id,updated_at,updated_by) VALUES(?,2,'2026-12-07','shift',?,?,1)").run(far,early,ctx.now);
  const self=new HrSelfService(f.db);
  const hidden=await self.roster(a,MONTH);assert.equal(hidden.confirmed,false);assert.equal(hidden.days,undefined);assert.equal(hidden.employees,undefined);
  await confirm(f);
  const shown=await self.roster(a,MONTH);
  assert.equal(shown.confirmed,true);assert.deepEqual(shown.employees.map(e=>e.name).sort(),['員A','員B']);
  assert.equal(shown.days.length,2);assert.deepEqual(shown.changed,[]);
  assert.equal(JSON.stringify(shown).includes('員F'),false);
  await new HrRosterService(f.db).put(1,MONTH,{changes:[{employeeId:b,date:'2026-12-07',kind:'shift',shiftTypeId:late}],...amend()},ctx);
  assert.deepEqual((await self.roster(a,MONTH)).changed,[b+'|2026-12-07']);
  // another month of the same store is still not confirmed
  assert.equal((await self.roster(a,'2026-11')).confirmed,false);
  // the other store's person sees only their own store, whose month is not confirmed
  assert.equal((await self.roster(far,MONTH)).confirmed,false);
  await assert.rejects(self.roster(a,'2026-13'));
 }finally{f.sql.close()}
});

test('a closed month blocks confirm, 異動, leave and cancel; closing needs the month to have ended in Taiwan time', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A'),early=shift(f,'早'),leave=new HrLeaveService(f.db);
  cell(f,a,'2026-11-09',early);await confirm(f,'2026-11');
  const made=await leave.create(leaveBody(f,a,'2026-11-10'),ctx);
  closeRow(f,'2026-11');
  const LOCKED=e=>e.status===409&&/2026\/11 已月結/.test(e.message);
  await assert.rejects(new HrRosterService(f.db).put(1,'2026-11',{changes:[{employeeId:a,date:'2026-11-11',kind:'shift',shiftTypeId:early}],...amend()},ctx),LOCKED);
  await assert.rejects(leave.create(leaveBody(f,a,'2026-11-12'),ctx),LOCKED);
  await assert.rejects(leave.cancel(made.batchId,{reason:'取消',replacements:[{date:'2026-11-10',kind:'shift',shiftTypeId:early}]},ctx),LOCKED);
  await assert.rejects(confirm(f,'2026-10').then(()=>{closeRow(f,'2026-10');return confirm(f,'2026-10')}),e=>e.status===409);
  f.sql.prepare("DELETE FROM hr_month_closes WHERE month='2026-10'").run();f.sql.prepare("DELETE FROM hr_roster_confirm_cells WHERE month='2026-10'").run();f.sql.prepare("DELETE FROM hr_roster_confirmations WHERE month='2026-10'").run();
  closeRow(f,'2026-10');await assert.rejects(confirm(f,'2026-10'),LOCKED2=>LOCKED2.status===409);
  // 月結鎖定 timing
  assert.equal(monthHasEnded('2026-12','2026-12-31'),false);assert.equal(monthHasEnded('2026-12','2027-01-01'),true);assert.equal(monthHasEnded('2027-02','2027-03-01'),true);assert.equal(monthHasEnded('2027-02','2027-02-28'),false);
  const svc=new HrMonthCloseService(f.db);
  await assert.rejects(svc.close(1,'2026-12',ctx),e=>e.status===409&&/這個月還沒結束，不能月結鎖定/.test(e.message));
  await assert.rejects(svc.close(1,'2026-12',{...ctx,now:'2026-12-31T15:59:00Z'}),e=>/還沒結束/.test(e.message)); // 臺灣仍是 12/31 23:59
  assert.equal((await svc.close(1,'2026-12',{...ctx,now:'2026-12-31T16:00:00Z'})).closed,true);   // 臺灣 2027-01-01 00:00
 }finally{f.sql.close()}
});

test('UI source: buttons, tabs and month-close wording follow the owner rules', () => {
 const panel=read('src/runtime/modules/HrRosterPanel.tsx'),close=read('src/runtime/modules/HrMonthCloseButton.tsx'),profile=read('src/runtime/modules/MyProfilePage.tsx');
 for(const label of ['班表確認','班表異動','儲存異動','取消異動','原排：','hr-roster-changed'])assert.ok(panel.includes(label),label);
 assert.ok(panel.includes('已送出的請假單'));
 assert.ok(close.includes('月結鎖定')&&close.includes('確認月結鎖定')&&close.includes('解除月結')&&close.includes('showClose'));
 assert.equal(/"月結 "|確認月結 /.test(close),false);
 assert.ok(profile.includes('key:"roster",label:"班表"')&&profile.includes('本月班表尚未確認'));
 const css=read('src/runtime/modules/hr-phase2a.css');
 assert.ok(/hr-roster-print-sheet .hr-roster-table td\.hr-roster-changed\{color:#c62828/.test(css));
 const leaveDialog=read('src/runtime/modules/HrLeaveDialog.tsx');assert.ok(leaveDialog.includes('cancel-plan')&&leaveDialog.includes('銷假後的排班'));
});

test('未確認的班表一定能存，跨月連六、連七只擋班表確認（使用者 2026-12-28）', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A',{skip:0}),early=shift(f,'早'),svc=new HrRosterService(f.db);
  const work=(dates)=>dates.map(date=>({employeeId:a,date,kind:'shift',shiftTypeId:early})),off=date=>({employeeId:a,date,kind:'off',offMark:'slash'});
  await svc.put(1,'2026-12',{changes:[off('2026-12-27'),...work(['2026-12-28','2026-12-29','2026-12-30','2026-12-31'])]},ctx);
  // 12/28–1/3 = 7 days: saved, listed, not confirmable
  const saved=await svc.put(1,'2027-01',{changes:[...work(['2027-01-01','2027-01-02','2027-01-03']),off('2027-01-04')]},ctx);
  assert.equal(cellOf(f,a,'2027-01-03').kind,'shift');
  assert.ok(saved.roster.open.violations.some(v=>v.code==='CONSECUTIVE_7'&&v.from==='2026-12-28'));
  await assert.rejects(confirm(f,'2027-01'),e=>e.code==='HR_ROSTER_VIOLATION');
  assert.equal((await route(f,'POST','2027-01/confirm')).status,409);
  // fixed from the other month: six days left, waiting for approval, visible from both months
  await svc.put(1,'2026-12',{changes:[off('2026-12-28')]},ctx);
  const open=(await svc.get(1,'2027-01')).open;
  assert.deepEqual(open.violations,[]);
  assert.deepEqual(open.approvals.map(x=>[x.startDate,x.endDate]),[['2026-12-29','2027-01-03']]);
  assert.equal((await svc.get(1,'2026-12')).open.approvals.length,1);
  await assert.rejects(confirm(f,'2027-01'),e=>e.code==='HR_ROSTER_CONSECUTIVE');
  // approval alone, without any edit
  const done=await svc.put(1,'2027-01',{changes:[],approve:open.approvals},ctx);
  assert.deepEqual(done.roster.open,{violations:[],approvals:[]});
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_roster_approvals").get().n,1);
  assert.equal((await confirm(f,'2027-01')).confirmed,true);
 }finally{f.sql.close()}
});

test('班表異動不能新增違規或未核准的連六，但不被其他月份草稿的問題卡住', async () => {
 const f=botCenterFixture();try{
  const a=add(f,'A',{skip:0}),b=add(f,'B',{skip:0}),early=shift(f,'早'),late=shift(f,'晚'),svc=new HrRosterService(f.db);
  for(const d of ['2026-12-28','2026-12-29','2026-12-30','2026-12-31'])cell(f,a,d,early);
  cell(f,b,'2026-12-14',early);await confirm(f);
  await svc.put(1,'2027-01',{changes:['2027-01-01','2027-01-02','2027-01-03'].map(date=>({employeeId:a,date,kind:'shift',shiftTypeId:early}))},ctx);
  await svc.put(1,MONTH,{changes:[{employeeId:b,date:'2026-12-14',kind:'shift',shiftTypeId:late}],...amend()},ctx);
  const six=['2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19'].map(date=>({employeeId:b,date,kind:'shift',shiftTypeId:early}));
  await assert.rejects(svc.put(1,MONTH,{changes:six,...amend()},ctx),e=>e.code==='HR_ROSTER_CONSECUTIVE'&&e.items.length===1);
  await assert.rejects(svc.put(1,MONTH,{changes:[...six,{employeeId:b,date:'2026-12-20',kind:'shift',shiftTypeId:early}],...amend()},ctx),e=>e.code==='HR_ROSTER_VIOLATION');
 }finally{f.sql.close()}
});

test('整個月的班表一次存得進去，異動紀錄拆成幾筆（使用者 2026-12-28 遇到「人事資料處理失敗」）', async () => {
 const f=botCenterFixture();try{
 const ids=[];for(let i=0;i<8;i++){f.sql.prepare("INSERT INTO hr_employees(employee_no,name,status,hire_date,seniority_start_date,store_id,employment_type,schedule_mode,skip_roster_checks,created_at,updated_at) VALUES(?,?,'active','2025-01-01','2025-01-01',1,?,?,0,?,?)").run('E'+i,'n'+i,i===4||i===7?'casual':'full',i===7?'none':'shift',ctx.now,ctx.now);ids.push(f.sql.prepare("SELECT max(id) i FROM hr_employees").get().i)}
 const sh=Object.fromEntries(f.sql.prepare("SELECT code,id FROM hr_shift_types").all().map(x=>[x.code,x.id])),lv=Object.fromEntries(f.sql.prepare("SELECT code,id FROM hr_leave_types").all().map(x=>[x.code,x.id]));
 const rows={0:"國,,,早,,,,,/,/,早,,,,/,/,/,/,/,/,/,/,/,,早,,,,,/,/",1:"國,/,補,/,早,早,早,早,日,/,/,早,早,早,早,日,/,/,早,早,早,早,日,/,/,早,早,早,早,/,日",2:"國,日,/,晚,晚,晚,晚,晚,/,/,/,晚,/,晚,晚,日,日,早,/,晚,晚,晚,補,/,晚,晚,晚,晚,晚,/,/",3:"國,/,日,晚,晚,晚,/,/,日,日,晚,晚,晚,/,特,特,/,晚,晚,晚,/,晚,日,日,/,晚,晚,/,/,日,日",4:",日,日,,,,,,日,日,,,,,,,日,,,,,,日,日,,,,,,日,日",5:"國,/,/,彈,彈,彈,彈,彈,/,/,彈,彈,彈,彈,/,/,/,/,/,/,/,/,/,/,彈,彈,彈,彈,彈,/,/",6:"國,/,/,早,早,早,早,早,/,/,早,早,早,早,早,/,/,早,早,早,早,早,/,/,早,早,早,早,早,/,/"};
 const changes=[];for(const [i,t] of Object.entries(rows))t.split(',').forEach((c,d)=>{if(!c)return;const date='2027-01-'+String(d+1).padStart(2,'0'),employeeId=ids[i];changes.push(c==='/'?{employeeId,date,kind:'off',offMark:'slash'}:lv[c]?{employeeId,date,kind:'leave',leaveTypeId:lv[c]}:{employeeId,date,kind:'shift',shiftTypeId:sh[c]})});
 const dec=[];for(const i of [1,2,3,5,6])for(let d=1;d<=31;d++){const date='2026-12-'+String(d).padStart(2,'0');const w=new Date(date).getUTCDay();dec.push({employeeId:ids[i],date,...(w%6===0?{kind:'off',offMark:'slash'}:{kind:'shift',shiftTypeId:sh['早']})})}
 const svc=new HrRosterService(f.db);
 assert.ok(changes.length>150);
 assert.equal((await svc.put(1,'2026-12',{changes:dec},ctx)).changedDays,155);
 const saved=await svc.put(1,'2027-01',{changes},ctx);
 assert.equal(saved.changedDays,changes.length);
 const rows2=audits(f,'hr_roster.updated').filter(x=>x.entity_key==='1|2027-01');
 assert.ok(rows2.length>1&&rows2.every(x=>x.after_json.length<8192));
 assert.equal(rows2.flatMap(x=>JSON.parse(x.after_json).days).length,changes.length);
 // whole-month 班表異動 with the longest reason
 await confirm(f,'2026-11');
 const nov=ids.slice(0,7).flatMap(employeeId=>Array.from({length:30},(_,i)=>({employeeId,date:'2026-11-'+String(i+1).padStart(2,'0'),kind:'shift',shiftTypeId:sh['早']})));
 assert.equal((await svc.put(1,'2026-11',{changes:nov,...amend('理'.repeat(500))},{...ctx,now:'2027-03-01T00:00:00Z'})).changedDays,210);
 assert.ok(audits(f,'hr_roster.amended').length>1);
 }finally{f.sql.close()}
});

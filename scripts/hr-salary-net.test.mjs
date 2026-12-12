import test from 'node:test';
import assert from 'node:assert/strict';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
import {closeAllHrMonths} from './test-support/hr-month-close.mjs';
import {compiled} from './test-support/hr-ui-fixture.mjs';
const {calculatePayroll,NET_SUBSIDY_LABEL}=await compiled('shared/hr-payroll.ts');
const {HrPayrollService,extraEarnings}=await compiled('worker/hr/hr-payroll-service.ts');
const {handleHrRoute}=await compiled('worker/http/hr-routes.ts');
const profile={laborEnabled:true,employmentInsurance:true,laborBasis:30300,healthEnabled:true,healthAtMonthEnd:true,healthBasis:30300,dependents:1,pensionEnabled:false,pensionBasis:0,pensionEmployerRate:6,pensionSelfRate:0,insuredFrom:'2025-01-01',insuredTo:null,occupationalBasis:0,occupationalRate:0,taxResidence:'resident',taxMethod:'table',taxDependents:0,taxSalaryKind:'primary',nhiSupplementCategory:'exempt',nhiExemptionReference:'合成已核對免扣資料',nhiUnitKey:'合成投保單位'};
const rules=[
 {id:1,kind:'tax',effective_date:'2026-01-01',valid_until:'2026-12-31',source_url:'https://www.ntbt.gov.tw/test',source_hash:'test',data:{rows:[{from:80001,to:500000,amounts:[2020,0]}],nonresidentThreshold:44250}},
 {id:2,kind:'labor',effective_date:'2026-01-01',valid_until:'2026-12-31',source_url:'https://apiservice.mol.gov.tw/test',source_hash:'test2',data:{minimum:29500,rows:[{basis:30300,laborRate:11.5,employmentRate:1,worker:758,employer:2651}]}},
 {id:4,kind:'health',effective_date:'2026-01-01',valid_until:'9999-12-31',source_url:'synthetic',source_hash:'h',data:{rows:[{basis:30300,worker:[470,940,1410,1880],employer:1466}]}},
];
const salary=(patch={})=>[{id:1,effective_date:'2025-01-01',payment_type:'monthly',base_amount:35000,net_guaranteed:0,attendance_amount:0,allowances:[],...patch}];
const day=(patch={})=>({date:'2026-11-02',workedMinutes:480,lateMinutes:0,earlyMinutes:0,anomalies:[],normalMinutes:480,holiday:false,consecutiveSix:false,schedule:{kind:'shift',rest_label:null,code:null},overtime:null,...patch});
const calc=(s,days=[day()],input={})=>calculatePayroll({employeeId:1,month:'2026-11',payDate:'2026-12-05',...input},{hireDate:'2025-01-01',terminationDate:null},profile,s,days,[],rules);
const line=(r,label)=>r.lines.find(l=>l.label===label);
const insuranceTotal=r=>['勞保','就保','健保'].reduce((n,label)=>n+(line(r,label)?.amount??0),0);

test('實領: 勞保、就保、健保自付額（含眷屬）以福利給付補回，實領不受保費影響，且只計入應稅所得一次',()=>{
 const plain=calc(salary()),net=calc(salary({net_guaranteed:1}));
 assert.deepEqual(plain.issues,[]);assert.deepEqual(net.issues,[]);
 const subsidy=insuranceTotal(net);
 assert.ok(subsidy>0&&line(plain,'健保').amount===940,'dependents are part of the 健保 deduction');
 assert.equal(line(net,NET_SUBSIDY_LABEL).amount,subsidy);assert.equal(line(net,NET_SUBSIDY_LABEL).kind,'earning');
 assert.equal(line(plain,NET_SUBSIDY_LABEL),undefined);
 assert.equal(net.net,plain.net+subsidy);
 assert.equal(net.regularTaxable,plain.regularTaxable+subsidy,'taxable salary income includes the subsidy exactly once');
 assert.equal(NET_SUBSIDY_LABEL,'勞健保自付額補貼（福利）');
});
test('實領 補貼不是工資: 不進加班時薪基礎、最低工資補足，也不含勞退自提與所得稅',()=>{
 const overtime={minutes:120,settlement:'pay'},days=[day({workedMinutes:600,overtime})];
 const plain=calc(salary(),days),net=calc(salary({net_guaranteed:1}),days);
 assert.equal(line(net,'加班費').amount,line(plain,'加班費').amount);
 assert.deepEqual(net.wageRates,plain.wageRates);
 const low=calc(salary({base_amount:29000,net_guaranteed:1})),lowPlain=calc(salary({base_amount:29000}));
 assert.equal(line(low,'最低工資補足').amount,500);assert.equal(line(low,'最低工資補足').amount,line(lowPlain,'最低工資補足').amount);
 const pension=calculatePayroll({employeeId:1,month:'2026-11',payDate:'2026-12-05'},{hireDate:'2025-01-01',terminationDate:null},{...profile,pensionEnabled:true,pensionBasis:30300,pensionFrom:'2025-01-01',pensionSelfRate:6},salary({net_guaranteed:1}),[day()],[],[...rules,{id:3,kind:'pension',effective_date:'2026-01-01',valid_until:'9999-12-31',source_url:'synthetic',source_hash:'p',data:{amounts:[30300]}}]);
 assert.ok(line(pension,'勞退個人自提').amount>0);assert.equal(line(pension,NET_SUBSIDY_LABEL).amount,insuranceTotal(pension));
});
test('時薪記錄不補貼；全勤取自薪資紀錄且保留遲到／事假扣發規則',()=>{
 const hourly=calc(salary({payment_type:'hourly',base_amount:200,net_guaranteed:1}));
 assert.equal(line(hourly,NET_SUBSIDY_LABEL),undefined);
 const att=calc(salary({attendance_amount:2000}));assert.equal(att.attendanceAmount,2000);assert.equal(line(att,'全勤').amount,2000);
 assert.equal(calc(salary({attendance_amount:2000}),[day({lateMinutes:6})]).attendanceAmount,0);
 assert.equal(calc(salary()).lines.some(l=>l.label==='全勤'),false,'0 = 不適用');
 // 全勤仍計入加班時薪基礎（月薪30000+全勤3000）
 const days=[day({workedMinutes:600,overtime:{minutes:120,settlement:'pay'}})];
 assert.ok(line(calc(salary({base_amount:30000,attendance_amount:3000}),days),'加班費').amount>line(calc(salary({base_amount:30000}),days),'加班費').amount);
});
test('本月加給: 逐筆列為應發，併入當月扣繳，不進加班基礎與最低工資比較',()=>{
 const extras=[{itemTypeId:1,amount:1500,label:'績效加給'},{itemTypeId:2,amount:500,label:'交通加給'}];
 const days=[day({workedMinutes:600,overtime:{minutes:120,settlement:'pay'}})];
 const base=calc(salary(),days),withExtra=calc(salary(),days,{extraEarnings:extras});
 assert.equal(line(withExtra,'績效加給').amount,1500);assert.equal(line(withExtra,'績效加給').detail,'本月加給');assert.equal(line(withExtra,'交通加給').amount,500);
 assert.equal(withExtra.net,base.net+2000);assert.equal(withExtra.regularTaxable,base.regularTaxable+2000);
 assert.equal(line(withExtra,'加班費').amount,line(base,'加班費').amount);
 assert.equal(line(calc(salary({base_amount:29000}),[day()],{extraEarnings:extras}),'最低工資補足').amount,500,'extra earnings do not reduce the minimum-wage top-up');
});
test('extraEarnings 驗證: 最多10筆、金額須為正整數、項目須為整數代碼',()=>{
 assert.deepEqual(extraEarnings(undefined),[]);assert.deepEqual(extraEarnings([{itemTypeId:3,amount:100}]),[{itemTypeId:3,amount:100}]);
 assert.throws(()=>extraEarnings(Array.from({length:11},()=>({itemTypeId:1,amount:1}))),/最多10筆/);
 for(const bad of [{itemTypeId:1,amount:0},{itemTypeId:1,amount:-5},{itemTypeId:1,amount:1.5},{itemTypeId:0,amount:5},{amount:5},'x'])assert.throws(()=>extraEarnings([bad]),/./);
 assert.throws(()=>extraEarnings('x'));
});

const ctx={actor:1,now:'2026-11-15T10:00:00Z',requestId:'synthetic-salary-net'};
function seed(f,salaryRow="30000,0"){
 closeAllHrMonths(f);
 f.sql.prepare("INSERT INTO hr_employees(employee_no,name,status,hire_date,seniority_start_date,store_id,skip_roster_checks,created_at,updated_at) VALUES('SYN-NET','合成實領員工','active','2025-01-01','2025-01-01',1,1,?,?)").run(ctx.now,ctx.now);
 f.sql.prepare("INSERT INTO hr_status_changes(employee_id,effective_date,previous_status,next_status,reason,handled_by,created_at) VALUES(1,'2025-01-01','active','active','建檔',1,?)").run(ctx.now);
 f.sql.prepare("INSERT INTO hr_salary_records(employee_id,effective_date,payment_type,base_amount,attendance_amount,reason,created_at,created_by) VALUES(1,'2025-01-01','monthly',"+salaryRow+",'合成測試',?,1)").run(ctx.now);
 f.sql.prepare("INSERT INTO hr_salary_item_types(name,kind,created_at,updated_at) VALUES('績效加給','bonus',?,?),('伙食津貼','allowance',?,?)").run(ctx.now,ctx.now,ctx.now,ctx.now);
 for(const r of rules)f.sql.prepare('INSERT INTO hr_payroll_rule_versions(id,kind,effective_date,valid_until,source_url,source_hash,payload_json,source_text,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(r.id,r.kind,r.effective_date,r.valid_until,r.source_url,r.source_hash,JSON.stringify(r.data),'synthetic',ctx.now);
}
const route=f=>async(path,method='GET',body)=>{const r=await handleHrRoute(new Request('https://acceptance.test/api/business/hr'+path,{method,headers:{cookie:'cyweb_identity_session=cyid_'+'a'.repeat(64),'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),f.env,'salary-net');return {status:r.status,body:await r.json()};};
const body=(patch={})=>({effectiveDate:'2026-02-01',paymentType:'monthly',baseAmount:32000,reason:'合成調薪',netGuaranteed:true,attendanceAmount:2000,allowances:[{itemTypeId:2,amount:3000,isRegular:true}],...patch});

test('薪資紀錄 API: 新增、修改、刪除；實領僅限月薪；明細附 locked 與 lockedMonth；修改與刪除寫入稽核',async()=>{
 const f=botCenterFixture();try{seed(f);const call=route(f);
 assert.equal((await call('/employees/1/salary-records','POST',body({paymentType:'hourly',baseAmount:200}))).status,400);
 assert.equal((await call('/employees/1/salary-records','POST',body({netGuaranteed:'yes'}))).status,400);
 assert.equal((await call('/employees/1/salary-records','POST',body({attendanceAmount:-1}))).status,422);
 assert.equal((await call('/employees/1/salary-records','POST',body())).status,200);
 const row=f.sql.prepare('SELECT * FROM hr_salary_records WHERE effective_date=?').get('2026-02-01');
 assert.equal(row.net_guaranteed,1);assert.equal(row.attendance_amount,2000);
 assert.deepEqual(f.sql.prepare('SELECT item_type_id,amount,is_regular FROM hr_salary_allowances WHERE salary_record_id=?').all(row.id).map(r=>({...r})),[{item_type_id:2,amount:3000,is_regular:1}]);
 let detail=(await call('/employees/1')).body.data;
 assert.deepEqual(detail.salaryRecords.map(r=>[r.locked,r.lockedMonth]),[[false,null],[false,null]]);
 assert.equal(detail.salaryRecords[0].net_guaranteed,1);assert.equal(detail.salaryRecords[0].attendance_amount,2000);
 // update
 const upd=await call('/employees/1/salary-records/'+row.id,'PATCH',body({baseAmount:33000,netGuaranteed:false,attendanceAmount:0,allowances:[],reason:'合成更正'}));assert.equal(upd.status,200);
 const after=f.sql.prepare('SELECT * FROM hr_salary_records WHERE id=?').get(row.id);
 assert.deepEqual([after.base_amount,after.net_guaranteed,after.attendance_amount,after.reason,after.updated_by],[33000,0,0,'合成更正',1]);assert.ok(after.updated_at);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM hr_salary_allowances WHERE salary_record_id=?').get(row.id).n,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='hr_salary_record.updated'").get().n,1);
 assert.equal((await call('/employees/1/salary-records/9999','PATCH',body())).status,404);
 // delete
 assert.equal((await call('/employees/1/salary-records/'+row.id,'DELETE')).status,200);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM hr_salary_records WHERE id=?').get(row.id).n,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='hr_salary_record.deleted'").get().n,1);
 assert.deepEqual(f.sql.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{f.sql.close();}
});
test('薪資紀錄鎖定: 已確認／已發薪月份（含之後）鎖定修改與刪除，回覆409；草稿與較早月份不鎖',async()=>{
 const f=botCenterFixture();try{seed(f);const call=route(f);
 await call('/employees/1/salary-records','POST',body({effectiveDate:'2026-06-01',netGuaranteed:false}));
 const rec=f.sql.prepare("SELECT id FROM hr_salary_records WHERE effective_date='2026-06-01'").get().id,first=f.sql.prepare("SELECT id FROM hr_salary_records WHERE effective_date='2025-01-01'").get().id;
 const run=(month,status)=>f.sql.prepare("INSERT INTO hr_payroll_runs(employee_id,month,pay_date,status,source_hash,source_json,input_json,result_json,created_at,created_by,updated_at,updated_by) VALUES(1,?,?,?,'h','{}','{}','{}',?,1,?,1)").run(month,month+'-28',status,ctx.now,ctx.now);
 run('2026-05','draft');run('2026-04','confirmed');
 const count=()=>f.sql.prepare('SELECT COUNT(*) n FROM hr_salary_records').get().n,before=count();
 for(const effectiveDate of ['2026-03-01','2026-04-01','2026-04-30']){
  const refused=await call('/employees/1/salary-records','POST',body({effectiveDate}));
  assert.equal(refused.status,409,effectiveDate);assert.match(refused.body.error?.message??JSON.stringify(refused.body),/2026\/04 薪資已確認/);
 }
 assert.equal(count(),before,'nothing written when creation is refused');
 assert.equal((await call('/employees/1/salary-records','POST',body({effectiveDate:'2026-05-01',baseAmount:41000}))).status,200,'a later month is open');
 f.sql.prepare("DELETE FROM hr_salary_allowances WHERE salary_record_id=(SELECT id FROM hr_salary_records WHERE effective_date='2026-05-01')").run();f.sql.prepare("DELETE FROM hr_salary_records WHERE effective_date='2026-05-01'").run();
 let detail=(await call('/employees/1')).body.data,by=Object.fromEntries(detail.salaryRecords.map(r=>[r.id,r]));
 assert.equal(by[rec].locked,false,'a confirmed month before the effective month does not lock it');
 assert.deepEqual([by[first].locked,by[first].lockedMonth],[true,'2026-04']);
 const blocked=await call('/employees/1/salary-records/'+first,'PATCH',body({effectiveDate:'2025-01-01'}));
 assert.equal(blocked.status,409);assert.match(blocked.body.error?.message??JSON.stringify(blocked.body),/此薪資設定已用於 2026\/04 薪資，無法修改，請新增異動或走前期更正/);
 assert.equal((await call('/employees/1/salary-records/'+first,'DELETE')).status,409);
 // moving an unlocked record back into a confirmed month would rewrite that month
 assert.equal((await call('/employees/1/salary-records/'+rec,'PATCH',body({effectiveDate:'2026-03-01'}))).status,409);
 assert.equal((await call('/employees/1/salary-records/'+rec,'PATCH',body({effectiveDate:'2026-06-01',baseAmount:34000}))).status,200);
 f.sql.prepare("UPDATE hr_payroll_runs SET status='paid' WHERE month='2026-04'").run();
 run('2026-07','paid');
 assert.equal((await call('/employees/1/salary-records/'+rec,'DELETE')).status,409,'a later paid month locks the record');
 // The lock is enforced inside the write too: a payroll confirmed between the pre-check and the batch cannot slip through.
 const g=botCenterFixture();try{seed(g);const call2=route(g);await call2('/employees/1/salary-records','POST',body({effectiveDate:'2026-06-01'}));
  const id=g.sql.prepare("SELECT id FROM hr_salary_records WHERE effective_date='2026-06-01'").get().id,batch=g.db.batch.bind(g.db);
  g.db.batch=async statements=>{g.sql.prepare("INSERT INTO hr_payroll_runs(employee_id,month,pay_date,status,source_hash,source_json,input_json,result_json,created_at,created_by,updated_at,updated_by) VALUES(1,'2026-08','2026-08-28','confirmed','h','{}','{}','{}',?,1,?,1)").run(ctx.now,ctx.now);return batch(statements);};
  assert.equal((await call2('/employees/1/salary-records/'+id,'PATCH',body({effectiveDate:'2026-06-01',baseAmount:40000}))).status,409);
  assert.equal(g.sql.prepare('SELECT base_amount FROM hr_salary_records WHERE id=?').get(id).base_amount,32000);
  g.db.batch=batch;g.sql.prepare("DELETE FROM hr_payroll_runs").run();
  g.db.batch=async statements=>{g.sql.prepare("INSERT INTO hr_payroll_runs(employee_id,month,pay_date,status,source_hash,source_json,input_json,result_json,created_at,created_by,updated_at,updated_by) VALUES(1,'2026-09','2026-09-28','paid','h','{}','{}','{}',?,1,?,1)").run(ctx.now,ctx.now);return batch(statements);};
  const total=g.sql.prepare('SELECT COUNT(*) n FROM hr_salary_records').get().n;
  assert.equal((await call2('/employees/1/salary-records','POST',body({effectiveDate:'2026-09-01'}))).status,409,'create is fenced inside the write too');
  assert.equal(g.sql.prepare('SELECT COUNT(*) n FROM hr_salary_records').get().n,total);
  assert.equal(g.sql.prepare('SELECT COUNT(*) n FROM hr_salary_allowances WHERE salary_record_id=?').get(id).n,1,'allowances untouched');
 }finally{g.sql.close();}
 }finally{f.sql.close();}
});
test('薪資變更使未確認草稿過期；本月加給存入草稿並納入來源檢查，確認後鎖定薪資紀錄',async()=>{
 const f=botCenterFixture();try{seed(f,"30000,3000");const s=new HrPayrollService(f.db),call=route(f);
 await s.saveProfile(1,{settings:{...profile,laborEnabled:false,healthEnabled:false,employmentInsurance:false,laborBasis:0,healthBasis:0,dependents:0},effectiveDate:'2026-01-01',reason:'合成',expectedId:0},ctx);
 const input={employeeId:1,month:'2026-11',payDate:'2026-12-05'};
 await assert.rejects(s.calculate({...input,extraEarnings:[{itemTypeId:99,amount:100}]},ctx),/薪資項目不存在/);
 await assert.rejects(s.calculate({...input,extraEarnings:[{itemTypeId:1,amount:0}]},ctx));
 let r=await s.calculate({...input,extraEarnings:[{itemTypeId:1,amount:1200}]},ctx);
 assert.deepEqual(r.result.issues,[]);assert.equal(r.result.lines.find(l=>l.label==='績效加給').amount,1200);assert.equal(r.result.lines.find(l=>l.label==='全勤').amount,3000);assert.equal(r.result.net,34200);
 assert.deepEqual(r.input.extraEarnings,[{itemTypeId:1,amount:1200}]);
 const sameHash=r.source_hash;r=await s.calculate({...input,extraEarnings:[{itemTypeId:1,amount:1300}]},ctx);assert.notEqual(r.source_hash,sameHash,'extra earnings are part of the source hash');
 // a draft does not lock; changing the salary then makes confirmation require a recalculation
 const salaryId=f.sql.prepare('SELECT id FROM hr_salary_records').get().id;
 assert.equal((await call('/employees/1/salary-records/'+salaryId,'PATCH',body({effectiveDate:'2025-01-01',attendanceAmount:3000,netGuaranteed:false,allowances:[],baseAmount:31000}))).status,200);
 await assert.rejects(s.transition(r.id,{action:'confirm',revision:r.revision,reason:'核對'},ctx),/重算/);
 r=await s.calculate({...input,extraEarnings:[{itemTypeId:1,amount:1300}]},ctx);assert.equal(r.result.net,35300);
 r=await s.transition(r.id,{action:'confirm',revision:r.revision,reason:'核對'},ctx);assert.equal(r.status,'confirmed');
 assert.equal((await call('/employees/1/salary-records/'+salaryId,'PATCH',body({effectiveDate:'2025-01-01',baseAmount:32000}))).status,409);
 assert.equal((await call('/employees/1')).body.data.salaryRecords.find(x=>x.id===salaryId).lockedMonth,'2026-11');
 }finally{f.sql.close();}
});

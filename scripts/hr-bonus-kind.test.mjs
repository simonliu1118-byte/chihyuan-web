import test from 'node:test';import assert from 'node:assert/strict';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
import {closeAllHrMonths} from './test-support/hr-month-close.mjs';
import {compiled} from './test-support/hr-ui-fixture.mjs';
const {HrBonusService}=await compiled('worker/hr/hr-bonus-service.ts');
const {HrPayrollService}=await compiled('worker/hr/hr-payroll-service.ts');
const {paymentTaxes}=await compiled('shared/hr-payroll-supplement.ts');
const {handleHrRoute}=await compiled('worker/http/hr-routes.ts');
const ctx={actor:1,now:'2026-11-24T00:00:00Z',requestId:'synthetic-bonus-kind'};
// 投保金額 30,300 → 年度門檻 4 × 30,300 = 121,200；補充保費率 2.11%。
const settings={laborEnabled:false,employmentInsurance:false,laborBasis:0,healthEnabled:false,healthBasis:30300,dependents:0,healthAtMonthEnd:false,pensionEnabled:false,pensionBasis:0,pensionEmployerRate:6,pensionSelfRate:0,insuredFrom:null,insuredTo:null,occupationalBasis:0,occupationalRate:0,taxResidence:'resident',taxMethod:'table',taxDependents:0,taxSalaryKind:'primary',nhiSupplementCategory:'own',nhiUnitKey:'synthetic-unit',bonusOpeningYear:2026,bonusOpeningThrough:'2025-12-31',bonusOpeningAmount:0,bonusOpeningReference:'synthetic-opening'};
function fixture(t){const f=botCenterFixture();closeAllHrMonths(f);t.after(()=>f.sql.close());const payroll=new HrPayrollService(f.db);
 for(let id=1;id<=2;id++){
  f.sql.prepare("INSERT INTO hr_employees(id,employee_no,name,status,hire_date,seniority_start_date,skip_roster_checks,created_at,updated_at) VALUES(?,?,?,'active','2025-01-01','2025-01-01',1,?,?)").run(id,'SYNTHETIC-'+id,'合成員工'+id,ctx.now,ctx.now);
  f.sql.prepare("INSERT INTO hr_salary_records(employee_id,effective_date,payment_type,base_amount,reason,created_at,created_by) VALUES(?,'2025-01-01','monthly',30000,'synthetic',?,1)").run(id,ctx.now);
  f.sql.prepare("INSERT INTO hr_payroll_profiles(employee_id,effective_date,settings_json,reason,created_at,created_by) VALUES(?,'2026-01-01',?,'synthetic',?,1)").run(id,JSON.stringify(settings),ctx.now);
 }
 f.sql.prepare("INSERT INTO hr_salary_item_types(name,kind,created_at,updated_at) VALUES('激勵獎金','bonus',?,?),('職務津貼','allowance',?,?)").run(ctx.now,ctx.now,ctx.now,ctx.now);
 f.sql.prepare("INSERT INTO hr_payroll_rule_versions(kind,effective_date,valid_until,source_url,source_hash,payload_json,source_text,created_at) VALUES('tax','2026-01-01','2026-12-31','https://www.ntbt.gov.tw/synthetic','synthetic',?,'synthetic',?)").run(JSON.stringify({rows:[{from:90501,to:1000000,amounts:[3000]}],nonresidentThreshold:44250,nonMonthlyThreshold:90501}),ctx.now);
 f.sql.prepare("INSERT INTO hr_payroll_supplement_versions(effective_date,payload_json,source_url,source_hash,content_hash,source_text,created_at) VALUES('2021-01-01',?,'https://www.nhi.gov.tw/synthetic','synthetic','synthetic','synthetic',?)").run(JSON.stringify({rate:2.11,cap:10000000,multiple:4}),ctx.now);
 f.sql.prepare("INSERT INTO hr_payroll_rule_versions(kind,effective_date,valid_until,source_url,source_hash,payload_json,source_text,created_at) VALUES('labor','2026-01-01','2026-12-31','https://apiservice.mol.gov.tw/synthetic','synthetic',?,'synthetic',?)").run(JSON.stringify({minimum:29500,rows:[]}),ctx.now);
 return {...f,bonuses:new HrBonusService(f.db),payroll};
}
const BONUS_ITEM=1,ALLOWANCE_ITEM=2;
/** 計算一張薪資草稿（本月加給為獎金性質項目）。 */
const draft=(f,month,payDate,amount,employeeId=1)=>f.payroll.calculate({employeeId,month,payDate,extraEarnings:amount?[{itemTypeId:BONUS_ITEM,amount}]:[]},ctx);
const confirm=async(f,r,pay=false)=>{r=await f.payroll.transition(r.id,{action:'confirm',revision:r.revision,reason:'核對'},ctx);return pay?f.payroll.transition(r.id,{action:'pay',revision:r.revision,reason:'核對'},ctx):r;};
const bonus=(f,amount,payDate,key='k'+payDate+amount)=>f.bonuses.save({requestKey:key,payDate,category:'年終獎金',attributionYear:2026,payments:[{employeeId:1,amount,note:''}]},ctx);
const premium=r=>r.result.nhiPremium,line=(r,label)=>r.result.lines.find(l=>l.label===label);

test('本月加給的獎金累計未超過門檻：不扣補充保費，稅併入當月薪資扣繳而非獎金5%',async t=>{
 const f=fixture(t);const r=await draft(f,'2026-10','2026-11-25',100000);
 assert.deepEqual(r.result.issues,[]);assert.equal(premium(r),0);assert.equal(line(r,'健保補充保費'),undefined);
 assert.equal(r.result.nhiBonusExtra,100000);assert.equal(line(r,'激勵獎金').amount,100000);
 // 稅：30,000＋100,000 為當月薪資，依扣繳表 3,000；獎金5%路徑（taxBonus）不使用。
 assert.equal(r.result.regularTaxable,130000);assert.equal(r.result.taxRegular,3000);assert.equal(r.result.taxBonus,0);assert.equal(r.result.bonusGross,0);
});
test('本月加給使年度獎金累計超過門檻：只對超過的部分扣補充保費',async t=>{
 const f=fixture(t);const r=await draft(f,'2026-10','2026-11-25',150000);
 assert.deepEqual(r.result.issues,[]);
 // (150,000 − 121,200) × 2.11% = 607.68 → 608，不是對全額 150,000 計算。
 assert.equal(premium(r),608);assert.equal(line(r,'健保補充保費').amount,608);assert.equal(r.result.taxBonus,0);
 assert.equal(r.result.net,r.result.gross-r.result.deductions);
});
test('獎金發放計入已確認／已發薪薪資的本月加給；薪資的本月加給也計入先前的獎金發放',async t=>{
 const f=fixture(t);
 let a=await draft(f,'2026-10','2026-11-25',100000);a=await confirm(f,a);
 const later=await bonus(f,50000,'2026-12-01');
 // 先前已確認的 100,000 計入：150,000 − 121,200 = 28,800 超過，單次 50,000 較大，故對 28,800 計 608。
 assert.equal(later.payments[0].result.nhiPremium,608);
 const g=fixture(t);
 let paid=await bonus(g,130000,'2026-11-25');paid=await g.bonuses.transition(paid.id,{action:'pay',revision:paid.revision},ctx);
 assert.equal(paid.payments[0].result.nhiPremium,186);
 const run=await draft(g,'2026-11','2026-12-05',10000);
 // 先前已發獎金 130,000 計入：本次 10,000 全額超過 → 211。
 assert.equal(premium(run),211);assert.equal(run.result.taxBonus,0);
});
test('草稿與已撤回的薪資不計入年度累計', async t=>{
 const f=fixture(t);
 await draft(f,'2026-10','2026-11-25',100000);// 草稿
 const onlyDraft=await bonus(f,130000,'2026-12-01','draft-only');assert.equal(onlyDraft.payments[0].result.nhiPremium,186,'草稿的 100,000 不計入，只有本筆 130,000 超過 8,800');
 const g=fixture(t);let a=await draft(g,'2026-10','2026-11-25',100000);a=await confirm(g,a);
 a=await g.payroll.transition(a.id,{action:'reopen',revision:a.revision,reason:'核對撤回'},ctx);assert.equal(a.status,'void');
 const afterVoid=await bonus(g,130000,'2026-12-01','void-only');assert.equal(afterVoid.payments[0].result.nhiPremium,186,'已撤回的薪資不計入');
});
test('每筆只計一次：確認後再發薪、再有下月薪資，累計不重複', async t=>{
 const f=fixture(t);
 let a=await draft(f,'2026-10','2026-11-25',100000);a=await confirm(f,a,true);
 assert.equal(a.status,'paid');
 const b=await draft(f,'2026-11','2026-12-05',30000);
 // 100,000 只算一次：130,000 − 121,200 = 8,800 → 186。重複計算會變成 633。
 assert.equal(premium(b),186);
 // 已確認（尚未發薪）時亦只計一次，且同日給付會扣除已確認薪資已扣的保費。
 const g=fixture(t);let c=await draft(g,'2026-10','2026-11-25',150000);assert.equal(premium(c),608);c=await confirm(g,c);
 const same=await draft(g,'2026-11','2026-11-25',10000);
 // 同日合併：(150,000＋10,000 − 121,200)×2.11%＝819，扣除已確認薪資已扣的 608，本筆補扣 211。
 assert.equal(premium(same),211);
});
test('過期草稿不可確認：期間內另一筆給付改變了年度累計', async t=>{
 const f=fixture(t);
 const b=await draft(f,'2026-11','2026-12-05',30000);
 const a=await draft(f,'2026-10','2026-11-25',100000);await confirm(f,a);
 await assert.rejects(f.payroll.transition(b.id,{action:'confirm',revision:b.revision,reason:'核對'},ctx),/重算|給付順序|待補/);
 const g=fixture(t);let pending=await bonus(g,50000,'2026-12-01','stale');
 const run=await draft(g,'2026-10','2026-11-25',100000);await confirm(g,run);
 await assert.rejects(g.bonuses.transition(pending.id,{action:'pay',revision:pending.revision},ctx),/重新計算|給付順序|待補/);
 assert.equal((await g.bonuses.get(pending.id)).status,'draft');
});
test('撤回已被後續給付引用的本月加給會被擋下', async t=>{
 const f=fixture(t);let a=await draft(f,'2026-10','2026-11-25',100000);a=await confirm(f,a);
 let later=await bonus(f,50000,'2026-12-01');later=await f.bonuses.transition(later.id,{action:'pay',revision:later.revision},ctx);
 await assert.rejects(f.payroll.transition(a.id,{action:'reopen',revision:a.revision,reason:'核對撤回'},ctx),/後續/);
 assert.equal(f.sql.prepare('SELECT status FROM hr_payroll_runs WHERE id=?').get(a.id).status,'confirmed');
});
test('引擎：獎金性質加給納入累計，其他性質或未標記的加給不影響補充保費', ()=>{
 const rule={rows:[{from:90501,to:1000000,amounts:[3000]}],nonresidentThreshold:44250,nonMonthlyThreshold:90501},policy={id:1,effectiveDate:'2021-01-01',rate:2.11,cap:10000000,multiple:4,source:'x'};
 const p={...settings},run=(regular,extra,rest={})=>{const issues=[];return {...paymentTaxes('2026-12-05',regular,0,p,rule,{policy,bonusInRegular:extra,...rest},s=>issues.push(s)),issues};};
 assert.equal(run(130000,100000).nhiPremium,0);assert.equal(run(180000,150000).nhiPremium,608);
 assert.equal(run(180000,0).nhiPremium,0,'未標記為獎金性質的加給不累計');
 const ledger=[{date:'2026-11-25',amount:100000}];
 assert.equal(run(80000,50000,{bonusExtras:ledger}).nhiPremium,608);
 assert.equal(run(80000,50000,{bonusExtras:[{date:'2025-11-25',amount:100000}]}).nhiPremium,0,'前一年度不計入');
 assert.equal(run(80000,50000,{bonusExtras:[{date:'2026-12-20',amount:100000}]}).nhiPremium,0,'較晚給付不計入');
 assert.equal(run(80000,50000,{bonusExtras:[{date:'2026-12-05',amount:100000,premium:300}]}).nhiPremium,Math.max(0,Math.floor(Math.min(150000,28800)*2.11/100+0.5)-300));
 assert.equal(run(80000,50000,{bonusExtras:[{date:'2026-12-05',amount:100000,premium:300}]}).issues.length,0);
 const missing=run(80000,50000,{bonusExtras:ledger,paidIncome:[]});assert.equal(missing.issues.length,0);
 const noOpening=[];paymentTaxes('2026-12-05',80000,0,{...p,bonusOpeningYear:undefined},rule,{policy,bonusInRegular:50000},s=>noOpening.push(s));assert.ok(noOpening.some(s=>s.includes('期初累計')),'加給與獎金相同，須先核對期初累計');
});
test('獎金卡：列出隨薪資發放的獎金性質加給與年度累計／門檻，只含已確認或已發薪', async t=>{
 const f=fixture(t);
 let a=await draft(f,'2026-09','2026-10-25',18000);a=await confirm(f,a,true);
 let b=await draft(f,'2026-10','2026-11-25',50000);b=await confirm(f,b);
 await draft(f,'2026-11','2026-12-05',7000);// 草稿不列
 let paid=await bonus(f,20000,'2026-12-10');await f.bonuses.transition(paid.id,{action:'pay',revision:paid.revision},ctx);
 const page=await f.bonuses.list(2026,1);
 assert.deepEqual(page.salaryRows.map(r=>[r.pay_date,r.item_name,r.amount,r.month,r.status]),[['2026-11-25','激勵獎金',50000,'2026-10','confirmed'],['2026-10-25','激勵獎金',18000,'2026-09','paid']]);
 assert.equal(page.items.length,1);
 assert.deepEqual(page.summary,{year:2026,cumulative:88000,threshold:121200});
 assert.equal((await f.bonuses.list(2025,1)).summary.cumulative,0);
 assert.equal((await f.bonuses.list(2026,2)).salaryRows.length,0);
 // 沒有給付日有效的投保金額時不給門檻
 f.sql.prepare("UPDATE hr_payroll_profiles SET settings_json=? WHERE employee_id=2").run(JSON.stringify({...settings,healthBasis:0}));
 assert.deepEqual((await f.bonuses.list(2026,2)).summary,{year:2026,cumulative:0,threshold:null});
});
const route=f=>async(path,method='GET',body)=>{const r=await handleHrRoute(new Request('https://acceptance.test/api/business/hr'+path,{method,headers:{cookie:'cyweb_identity_session=cyid_'+'a'.repeat(64),'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),f.env,'bonus-kind');return {status:r.status,body:await r.json()};};
test('薪資項目性質：設定 API、薪資異動拒絕獎金項目、本月加給拒絕津貼項目', async t=>{
 const f=fixture(t),call=route(f);
 const list=(await call('/settings/salary-item-types')).body.data;assert.deepEqual(list.map(x=>[x.name,x.kind]),[['激勵獎金','bonus'],['職務津貼','allowance']]);
 assert.equal((await call('/settings/salary-item-types','POST',{name:'全勤津貼'})).status,200);
 assert.equal((await call('/settings/salary-item-types','POST',{name:'年節獎金',kind:'bonus'})).status,200);
 assert.equal((await call('/settings/salary-item-types','POST',{name:'錯誤',kind:'other'})).status,400);
 const rows=(await call('/settings/salary-item-types')).body.data;assert.deepEqual(rows.map(x=>x.kind),['bonus','allowance','allowance','bonus']);
 const body={effectiveDate:'2026-02-01',paymentType:'monthly',baseAmount:32000,reason:'合成調薪',allowances:[{itemTypeId:ALLOWANCE_ITEM,amount:3000,isRegular:true}]};
 assert.equal((await call('/employees/1/salary-records','POST',body)).status,200);
 const rejected=await call('/employees/1/salary-records','POST',{...body,effectiveDate:'2026-03-01',allowances:[{itemTypeId:BONUS_ITEM,amount:3000,isRegular:false}]});
 assert.equal(rejected.status,400);assert.match(JSON.stringify(rejected.body),/本月加給/);
 const id=f.sql.prepare("SELECT id FROM hr_salary_records WHERE effective_date='2026-02-01'").get().id;
 assert.equal((await call('/employees/1/salary-records/'+id,'PATCH',{...body,allowances:[{itemTypeId:BONUS_ITEM,amount:3000,isRegular:false}]})).status,400);
 await assert.rejects(f.payroll.calculate({employeeId:1,month:'2026-10',payDate:'2026-11-25',extraEarnings:[{itemTypeId:ALLOWANCE_ITEM,amount:500}]},ctx),/津貼性質/);
 // 已被使用的項目不能改性質
 assert.equal((await call('/settings/salary-item-types','PATCH',{id:ALLOWANCE_ITEM,name:'職務津貼',isActive:true,kind:'bonus'})).status,409);
 await draft(f,'2026-10','2026-11-25',500);
 assert.equal((await call('/settings/salary-item-types','PATCH',{id:BONUS_ITEM,name:'激勵獎金',isActive:true,kind:'allowance'})).status,409);
 assert.equal((await call('/settings/salary-item-types','PATCH',{id:3,name:'全勤津貼',isActive:true,kind:'bonus'})).status,200);
 assert.equal((await call('/settings/salary-item-types','PATCH',{id:BONUS_ITEM,name:'激勵獎金（新）',isActive:true})).status,409,'已使用的項目連名稱都不能改');
 assert.equal((await call('/settings/salary-item-types','PATCH',{id:BONUS_ITEM,name:'激勵獎金',isActive:false})).status,200,'已使用的項目仍可停用');
 assert.equal((await call('/settings/salary-item-types','PATCH',{id:BONUS_ITEM,name:'激勵獎金',isActive:true})).status,200,'也可重新啟用');
 assert.deepEqual((await call('/settings/salary-item-types')).body.data.map(x=>[x.id,x.used]).slice(0,4),[[1,true],[2,true],[3,false],[4,false]],'used 旗標：只有被薪資單或津貼引用的才為 true');
 assert.equal(f.sql.prepare('SELECT kind FROM hr_salary_item_types WHERE id=1').get().kind,'bonus');
});
test('薪資項目刪除：未被使用才可刪除，已使用回 409 並提示改為停用；新增、修改、刪除皆寫稽核', async t=>{
 const f=fixture(t),call=route(f);
 await call('/settings/salary-item-types','POST',{name:'交通津貼'});await call('/settings/salary-item-types','POST',{name:'季獎金',kind:'bonus'});
 const unused=f.sql.prepare("SELECT id FROM hr_salary_item_types WHERE name='交通津貼'").get().id;
 // 引用於薪資異動的津貼
 f.sql.prepare("INSERT INTO hr_salary_allowances(salary_record_id,item_type_id,amount,is_regular) VALUES((SELECT id FROM hr_salary_records WHERE employee_id=1),?,100,1)").run(ALLOWANCE_ITEM);
 const inUse=await call('/settings/salary-item-types?id='+ALLOWANCE_ITEM,'DELETE');
 assert.equal(inUse.status,409);assert.match(JSON.stringify(inUse.body),/此項目已被薪資紀錄或薪資單使用，無法刪除，可改為停用/);
 // 引用於薪資單的本月加給（含草稿）
 await draft(f,'2026-10','2026-11-25',500);
 assert.equal((await call('/settings/salary-item-types?id='+BONUS_ITEM,'DELETE')).status,409);
 assert.equal((await call('/settings/salary-item-types','PATCH',{id:BONUS_ITEM,name:'激勵獎金',isActive:false})).status,200,'停用仍可');
 assert.equal((await call('/settings/salary-item-types?id=999','DELETE')).status,404);
 assert.equal((await call('/settings/salary-item-types?id='+unused,'DELETE')).status,200);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM hr_salary_item_types WHERE id=?').get(unused).n,0);
 // 未使用的項目可改性質、改名
 const free=f.sql.prepare("SELECT id FROM hr_salary_item_types WHERE name='季獎金'").get().id;
 assert.equal((await call('/settings/salary-item-types','PATCH',{id:free,name:'季獎金',isActive:true,kind:'allowance'})).status,200);
 assert.equal(f.sql.prepare('SELECT kind FROM hr_salary_item_types WHERE id=?').get(free).kind,'allowance');
 const actions=f.sql.prepare("SELECT action,COUNT(*) n FROM audit_events WHERE entity_type='hr_setting' GROUP BY action").all().map(r=>r.action+':'+r.n).sort();
 assert.ok(actions.some(x=>x.startsWith('hr_setting.deleted:1')),actions.join());assert.ok(actions.some(x=>x.startsWith('hr_setting.updated')));
});
test('薪資項目排序：啟用在前、津貼在前獎金在後、名稱依中文筆畫', async()=>{
 const {compareSalaryItems,sortSalaryItems}=await compiled('src/runtime/modules/hr-salary-items.ts');
 const item=(name,kind,is_active=1)=>({name,kind,is_active});
 const shuffled=[item('激勵獎金','bonus'),item('舊獎金','bonus',0),item('職務津貼','allowance'),item('年終獎金','bonus'),item('舊津貼','allowance',0),item('全勤津貼','allowance'),item('工作津貼','allowance')];
 assert.deepEqual(sortSalaryItems(shuffled).map(x=>x.name),['工作津貼','全勤津貼','職務津貼','年終獎金','激勵獎金','舊津貼','舊獎金']);
 assert.ok(compareSalaryItems(item('職務津貼','allowance'),item('工作獎金','bonus'))<0,'津貼先於獎金，與筆畫無關');
 assert.ok(compareSalaryItems(item('甲','bonus',0),item('職務津貼','allowance'))>0,'停用排在啟用之後');
 assert.ok(compareSalaryItems(item('一','allowance'),item('二','allowance'))<0,'1 劃先於 2 劃');
 assert.equal(shuffled[0].name,'激勵獎金','不改動原陣列');
 // 數字開頭（依數值）→ 英文（不分大小寫）→ 中文（依筆畫）
 const mixed=['交通津貼','b津貼','10月加給','伙食津貼','A津貼','2月加給'].map(n=>item(n,'allowance'));
 assert.deepEqual(sortSalaryItems(mixed).map(x=>x.name),['2月加給','10月加給','A津貼','b津貼','交通津貼','伙食津貼']);
});

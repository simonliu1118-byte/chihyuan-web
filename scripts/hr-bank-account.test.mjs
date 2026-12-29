import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
import {compiled} from './test-support/hr-ui-fixture.mjs';

// 薪資匯款帳戶 (V0.33.31): validation, masking, audited reveal, self edit + bell, payroll transfer table, official bank list refresh.
const alias={'cloudflare:workers':'./scripts/test-support/cloudflare-workers-shim.mjs'};
async function bundled(entry){const r=await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'esm',alias});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64'))}
const {handleHrRoute}=await compiled('worker/http/hr-routes.ts');
const {parseBankAccount,normalizeAccountNo,HrBankAccountService}=await compiled('worker/hr/hr-bank-account.ts');
const {parseBankDirectory,updateBankDirectory,lookupBank}=await bundled('worker/hr/hr-bank-directory.ts');
const {handleHomeHubRoute}=await bundled('worker/http/home-hub-routes.ts');
const {maskAccountNo,BANK_DIRECTORY_URL}=await compiled('shared/hr-bank.ts');
const cookie='cyweb_identity_session=cyid_'+'a'.repeat(64);
const now='2026-12-10T03:00:00.000Z';
const ACCOUNT={bankCode:'004',bankName:'臺灣銀行',branchCode:'0037',branchName:'營業部',accountNo:'123-456-789012',accountName:'示範人員'};
const call=(f,method,path,json)=>handleHrRoute(new Request('https://example.test/api/business/hr'+path,{method,headers:{cookie,'content-type':'application/json'},body:json===undefined?undefined:JSON.stringify(json)}),f.env,'bank-test');
const bell=f=>handleHomeHubRoute(new Request('https://fixture.invalid/api/hub/reminders?limit=5',{headers:{cookie}}),f.env,'bell').then(r=>r.json());
function employee(f,no='E001',{bind=false}={}){
 f.sql.prepare("INSERT INTO hr_employees(employee_no,name,status,hire_date,seniority_start_date,store_id,employment_type,schedule_mode,member_id,created_at,updated_at) VALUES(?,?,'active','2025-01-01','2025-01-01',1,'full','shift',?,?,?)").run(no,'員工'+no,bind?1:null,now,now);
 return f.sql.prepare('SELECT id FROM hr_employees WHERE employee_no=?').get(no).id;
}
const audits=(f,action)=>f.sql.prepare('SELECT * FROM audit_events WHERE action=? ORDER BY id').all(action);
function run(f,id,month,status,{net=30000,paidAt=null}={}){
 f.sql.prepare("INSERT INTO hr_payroll_runs(employee_id,month,pay_date,status,source_hash,source_json,input_json,result_json,created_at,created_by,updated_at,updated_by,paid_at) VALUES(?,?,?,?,'s','{}','{}',?,?,1,?,1,?)")
  .run(id,month,month+'-28',status,JSON.stringify({net}),now,now,paidAt);
}
const csvOf=(n,extra='')=>'﻿銀行代號/總機構代碼,分支機構代號,金融機構名稱,分支機構名稱,地址\n'+Array.from({length:n},(_,i)=>{const b=String(100+Math.floor(i/50)),c=String(1000+i%50);return b+','+c+',合成銀行'+b+',合成分行'+c+',"合成地址"'}).join('\n')+'\n004,,臺灣銀行,,"總行"\n'+extra;

test('validation: 3-digit bank, 4-digit branch, account 1–16 digits (hyphens allowed), names required',()=>{
 assert.deepEqual(parseBankAccount(ACCOUNT),{...ACCOUNT,accountNo:'123456789012'});
 assert.equal(normalizeAccountNo(' 1234-5678 '),'12345678');assert.equal(normalizeAccountNo('1'),'1');
 for(const bad of ['','12a4','1'.repeat(17),'--',null,12])assert.throws(()=>normalizeAccountNo(bad),/帳號/);
 for(const patch of [{bankCode:'04'},{bankCode:'0044'},{bankCode:'00a'},{branchCode:'037'},{branchCode:'00370'},{bankName:' '},{branchName:''},{accountName:'x'.repeat(61)},{accountName:undefined}])
  assert.throws(()=>parseBankAccount({...ACCOUNT,...patch}),/代碼|必填/,JSON.stringify(patch));
 assert.throws(()=>parseBankAccount(null));
 assert.equal(maskAccountNo('123456789012'),'****9012');assert.equal(maskAccountNo('1234'),'****');assert.equal(maskAccountNo(null),'');
});

test('migration 0104 rejects malformed rows in the database itself',()=>{
 const f=botCenterFixture();try{
  const id=employee(f);const put=(...v)=>f.sql.prepare("INSERT INTO hr_bank_accounts(employee_id,bank_code,bank_name,branch_code,branch_name,account_no,account_name,updated_at,updated_via) VALUES(?,?,?,?,?,?,?,?,'hr')").run(id,...v,now);
  assert.throws(()=>put('04','行','0037','分','123','名'),/CHECK|constraint/);assert.throws(()=>put('004','行','0037','分','12-3','名'),/CHECK|constraint/);
  assert.throws(()=>put('004','行','0037','分','1'.repeat(17),'名'),/CHECK|constraint/);put('004','行','0037','分','123','名');
 }finally{f.sql.close()}
});

test('HR: masked by default, saved with audit (masked before/after), full account only through the audited reveal; ADMIN is refused',async()=>{
 const f=botCenterFixture(),denied=botCenterFixture('ADMIN');try{
  const id=employee(f);employee(denied);
  assert.equal((await call(f,'GET','/employees/'+id+'/bank-account').then(r=>r.json())).data.account,null);
  const saved=await call(f,'PUT','/employees/'+id+'/bank-account',ACCOUNT);assert.equal(saved.status,200);
  const body=await saved.json();assert.equal(body.data.account.accountMasked,'****9012');assert.equal(JSON.stringify(body).includes('123456789012'),false);
  const got=await call(f,'GET','/employees/'+id+'/bank-account').then(r=>r.text());assert.equal(got.includes('123456789012'),false,'GET never carries the full number');
  const log=audits(f,'hr_bank_account.updated');assert.equal(log.length,1);assert.equal(JSON.stringify(log[0]).includes('123456789012'),false);assert.match(log[0].after_json??JSON.stringify(log[0]),/9012/);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM hr_bank_account_changes').get().n,1);
  assert.equal(audits(f,'hr_bank_account.viewed').length,0);
  const shown=await call(f,'POST','/employees/'+id+'/bank-account/reveal',{}).then(r=>r.json());assert.equal(shown.data.accountNo,'123456789012');
  assert.equal(audits(f,'hr_bank_account.viewed').length,1,'every reveal is audited');
  for(const [m,p,b] of [['GET','/employees/1/bank-account'],['PUT','/employees/1/bank-account',ACCOUNT],['POST','/employees/1/bank-account/reveal',{}],['POST','/employees/1/bank-account/acknowledge',{}],['GET','/bank-directory?bank=004']])
   assert.equal((await call(denied,m,p,b)).status,403,m+' '+p);
  assert.equal((await call(f,'PUT','/employees/'+id+'/bank-account',{...ACCOUNT,bankCode:'04'})).status,422);
  assert.equal(f.sql.prepare('SELECT bank_code FROM hr_bank_accounts WHERE employee_id=?').get(id).bank_code,'004','a refused save changes nothing');
 }finally{f.sql.close();denied.sql.close()}
});

test('self edit: effective at once, audited and masked, bell line for HR until acknowledged; own reveal is bound to the account',async()=>{
 const f=botCenterFixture();try{
  const me=employee(f,'E001',{bind:true}),other=employee(f,'E002');
  assert.equal((await call(f,'GET','/me/bank-account').then(r=>r.json())).data.account,null);
  assert.equal((await call(f,'PUT','/me/bank-account',ACCOUNT)).status,200);
  assert.equal(f.sql.prepare('SELECT account_no,updated_via FROM hr_bank_accounts WHERE employee_id=?').get(me).account_no,'123456789012');
  assert.equal(f.sql.prepare('SELECT updated_via v FROM hr_bank_accounts WHERE employee_id=?').get(me).v,'self');
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM hr_bank_accounts WHERE employee_id=?').get(other).n,0,'only the bound row');
  const first=audits(f,'hr_bank_account.self_updated');assert.equal(first.length,1);assert.equal(JSON.stringify(first[0]).includes('123456789012'),false);
  await call(f,'PUT','/me/bank-account',{...ACCOUNT,accountNo:'999988887777'});
  const second=audits(f,'hr_bank_account.self_updated');assert.equal(second.length,2);
  assert.match(JSON.stringify(second[1]),/9012/,'before is masked');assert.match(JSON.stringify(second[1]),/7777/,'after is masked');assert.equal(JSON.stringify(second[1]).includes('999988887777'),false);
  assert.equal((await call(f,'GET','/me/bank-account').then(r=>r.text())).includes('999988887777'),false);
  assert.equal((await call(f,'POST','/me/bank-account/reveal',{}).then(r=>r.json())).data.accountNo,'999988887777');assert.equal(audits(f,'hr_bank_account.self_viewed').length,1);
  assert.equal((await call(f,'DELETE','/me/bank-account')).status,405);
  let r=(await bell(f)).data;assert.equal(r.counts.bankAccounts,1,'two changes by one person count once');
  const line=r.items.find(i=>i.kind==='bankAccount');assert.equal(line.title,'薪資帳戶已變更 1 人');assert.match(line.subtitle,/員工E001/);assert.equal(r.counts.total,1+r.counts.legalWatch,'+ 法規修正待施行（性平法、就保法，SUPER_ADMIN）');
  assert.equal((await call(f,'GET','/employees/'+me+'/bank-account').then(r=>r.json())).data.pendingChange!==null,true);
  assert.equal((await call(f,'POST','/employees/'+me+'/bank-account/acknowledge',{}).then(r=>r.json())).data.acknowledged,2);
  r=(await bell(f)).data;assert.equal(r.counts.bankAccounts,0);assert.equal(r.items.some(i=>i.kind==='bankAccount'),false);
  await call(f,'PUT','/me/bank-account',ACCOUNT);assert.equal((await bell(f)).data.counts.bankAccounts,1,'a new self change reminds again');
  await call(f,'PUT','/employees/'+me+'/bank-account',ACCOUNT);
  assert.equal(audits(f,'hr_bank_account.updated').length,1);
 }finally{f.sql.close()}
});

test('bell: HR edits do not ring, and only the HR permission (SUPER_ADMIN) sees the line',async()=>{
 const f=botCenterFixture(),admin=botCenterFixture('ADMIN');try{
  const id=employee(f);await call(f,'PUT','/employees/'+id+'/bank-account',ACCOUNT);assert.equal((await bell(f)).data.counts.bankAccounts,0);
  const mine=employee(admin,'E001',{bind:true});await call(admin,'PUT','/me/bank-account',ACCOUNT);assert.equal((await bell(admin)).data.counts.bankAccounts,0,'ADMIN without HR permission');void mine;
  assert.equal(admin.sql.prepare('SELECT COUNT(*) n FROM hr_bank_accounts').get().n,1,'still saved');
 }finally{f.sql.close();admin.sql.close()}
});

test('payroll transfer: only a confirmed, unpaid month; audited; flags changed accounts; lists missing accounts',async()=>{
 const f=botCenterFixture();try{
  const a=employee(f,'E001'),b=employee(f,'E002'),c=employee(f,'E003'),d=employee(f,'E004');
  const post=month=>call(f,'POST','/payroll/bank-transfer',{month});
  assert.equal((await post('2026-11')).status,409,'nothing in the month');
  run(f,a,'2026-11','draft');assert.equal((await post('2026-11')).status,409,'draft is not confirmed');
  assert.equal(audits(f,'hr_payroll_transfer.viewed').length,0,'a refusal shows nothing and logs no view');
  // A: account set long ago and unchanged; B: changed this month; C: no account; D: changed after the previous paid payroll.
  for(const id of [a,b,d])await new HrBankAccountService(f.db).save(id,{...ACCOUNT,accountNo:'1000'+id},{actor:1,requestId:'x',now:'2026-09-01T00:00:00.000Z'},'hr');
  run(f,a,'2026-10','paid',{paidAt:'2026-10-30T08:00:00.000Z'});run(f,d,'2026-10','paid',{paidAt:'2026-10-30T08:00:00.000Z'});
  await new HrBankAccountService(f.db).save(d,{...ACCOUNT,accountNo:'55556666'},{actor:1,requestId:'x',now:'2026-11-05T00:00:00.000Z'},'self');
  await new HrBankAccountService(f.db).save(b,{...ACCOUNT,accountNo:'77778888'},{actor:1,requestId:'x',now:'2026-11-20T00:00:00.000Z'},'hr');
  f.sql.prepare("UPDATE hr_payroll_runs SET status='confirmed' WHERE employee_id=? AND month='2026-11'").run(a);
  for(const [id,net] of [[b,41000],[c,38000],[d,52000]])run(f,id,'2026-11','confirmed',{net});
  const res=await post('2026-11');assert.equal(res.status,200);const rows=(await res.json()).data.rows;
  assert.deepEqual(rows.map(r=>r.employeeNo),['E001','E002','E003','E004']);
  assert.deepEqual(rows.map(r=>r.changed),[false,true,false,true]);
  assert.equal(rows[2].account,null);assert.equal(rows[1].net,41000);assert.equal(rows[0].account.accountNo,'1000'+a,'the full number, for paying');
  const log=audits(f,'hr_payroll_transfer.viewed');assert.equal(log.length,1);assert.equal(JSON.stringify(log[0]).includes('1000'+a),false,'the audit has counts only');
  await post('2026-11');assert.equal(audits(f,'hr_payroll_transfer.viewed').length,2,'every reveal is audited');
  f.sql.prepare("UPDATE hr_payroll_runs SET status='paid',paid_at=? WHERE month='2026-11'").run('2026-11-28T08:00:00.000Z');
  assert.equal((await post('2026-11')).status,409,'once paid the server refuses');
  assert.equal((await post('2026-1')).status,422);assert.equal((await post('')).status,422);
  const denied=botCenterFixture('ADMIN');try{assert.equal((await call(denied,'POST','/payroll/bank-transfer',{month:'2026-11'})).status,403)}finally{denied.sql.close()}
 }finally{f.sql.close()}
});

test('bank list: strict parse of the official CSV fixture (no network), atomic refresh, lookup, manual entry when empty',async()=>{
 const rows=parseBankDirectory(csvOf(1200));assert.equal(rows.length,1200,'head-office rows without a branch code are skipped');
 assert.deepEqual(rows[0],{bankCode:'100',branchCode:'1000',bankName:'合成銀行100',branchName:'合成分行1000'});
 for(const bad of [csvOf(1200).replace('分支機構名稱','別的'),csvOf(10),csvOf(1200,'12,0001,短碼,分行,"x"\n'),csvOf(1200,'005,12,銀行,分行,"x"\n')])assert.throws(()=>parseBankDirectory(bad),/官方銀行清單/);
 const f=botCenterFixture();try{
  const id=employee(f);
  let r=await call(f,'GET','/bank-directory?bank=004&branch=0037').then(x=>x.json());assert.deepEqual(r.data,{bankName:null,branchName:null,directoryCount:0});
  assert.equal((await call(f,'PUT','/employees/'+id+'/bank-account',ACCOUNT)).status,200,'names typed by hand while the list is empty');
  const urls=[];const ok=async url=>{urls.push(url);return new Response(csvOf(1200,'004,0037,臺灣銀行,營業部,"x"\n'))};
  const done=await updateBankDirectory(f.db,now,1,ok);assert.equal(done.ok,true);assert.equal(done.count,1201);assert.deepEqual(urls,[BANK_DIRECTORY_URL]);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM hr_bank_directory').get().n,1201);
  r=await call(f,'GET','/bank-directory?bank=004&branch=0037').then(x=>x.json());assert.deepEqual(r.data,{bankName:'臺灣銀行',branchName:'營業部',directoryCount:1201});
  const summary=f.sql.prepare("SELECT branch_count,options_json FROM hr_bank_directory_lists WHERE bank_code=''").get(),banks=JSON.parse(summary.options_json);
  assert.equal(summary.branch_count,1201);assert.deepEqual(banks,f.sql.prepare('SELECT DISTINCT bank_code code,bank_name name FROM hr_bank_directory ORDER BY code,name').all().map(x=>({...x})),'one row replaces scanning every branch');
  const one=f.sql.prepare("SELECT branch_count,options_json FROM hr_bank_directory_lists WHERE bank_code='100'").get();assert.equal(one.branch_count,50);assert.deepEqual(JSON.parse(one.options_json)[0],{code:'1000',name:'合成分行1000'});
  assert.equal((await lookupBank(f.db,'999',null)).bankName,null);
  assert.equal((await call(f,'GET','/bank-directory?bank=4')).status,422);
  // A failing or truncated download keeps the good list and records the error.
  for(const fetcher of [async()=>new Response('x',{status:503}),async()=>new Response(csvOf(5))]){
   const bad=await updateBankDirectory(f.db,'2026-12-11T03:00:00.000Z',1,fetcher);assert.equal(bad.ok,false);
   assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM hr_bank_directory').get().n,1201);
  }
  assert.ok(f.sql.prepare("SELECT error FROM hr_official_update_state WHERE key='bank:directory'").get().error.length>0);
  // The same scheduled period is not downloaded twice.
  assert.equal((await updateBankDirectory(f.db,now,null,ok,'2026-12-20')).ok,true);assert.equal((await updateBankDirectory(f.db,now,null,ok,'2026-12-20')).ok,false);
  const status=await call(f,'GET','/settings/bank-directory').then(x=>x.json());assert.equal(status.data.count,1201);assert.equal(status.data.sourceUrl,BANK_DIRECTORY_URL);
 }finally{f.sql.close()}
});

test('the official list is never embedded: the host is one constant and no bank data ships in the repo',()=>{
 const src=readFileSync(new URL('../worker/hr/hr-bank-directory.ts',import.meta.url),'utf8'),shared=readFileSync(new URL('../shared/hr-bank.ts',import.meta.url),'utf8');
 assert.match(shared,/export const BANK_DIRECTORY_URL = "https:\/\/www\.fisc\.com\.tw\//);assert.equal(/https?:\/\//.test(src),false,'the update code has no URL of its own');
 const sql=readFileSync(new URL('../migrations/0104_hr_bank_accounts.sql',import.meta.url),'utf8');assert.equal(/INSERT/i.test(sql),false);
});

test('deleting an employee removes the account rows; backup lists carry the account tables but not the downloaded list',async()=>{
 const f=botCenterFixture();try{
  const id=employee(f);await new HrBankAccountService(f.db).save(id,ACCOUNT,{actor:1,requestId:'x',now},'hr');
  const {BACKUP_COLUMNS}=await compiled('worker/backup/schema-columns.ts');
  assert.ok(BACKUP_COLUMNS.hr_bank_accounts&&BACKUP_COLUMNS.hr_bank_account_changes);assert.equal('hr_bank_directory' in BACKUP_COLUMNS,false);
  assert.equal((await call(f,'DELETE','/employees/'+id,{confirmEmployeeNo:'E001'})).status,200);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM hr_bank_accounts').get().n+f.sql.prepare('SELECT COUNT(*) n FROM hr_bank_account_changes').get().n,0);
 }finally{f.sql.close()}
});

test('UI wiring: payroll action only for confirmed rows, 5-minute auto hide, red changed mark, shared reveal, no grey helper text',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const monthly=read('src/runtime/modules/HrPayrollMonthly.tsx'),dialog=read('src/runtime/modules/HrBankTransferDialog.tsx'),panel=read('src/runtime/modules/HrBankAccountPanel.tsx'),css=read('src/runtime/modules/hr-bank-account.css');
 assert.match(monthly,/rows\.some\(r=>r\.run\?\.status==='confirmed'\)\?<button[\s\S]*?>顯示匯款資料/);
 assert.match(read('shared/hr-bank.ts'),/BANK_TRANSFER_REVEAL_SECONDS = 300/);assert.match(dialog,/BANK_TRANSFER_REVEAL_SECONDS/);
 for(const head of ['員工','銀行','分行','帳號','戶名','實發金額'])assert.ok(dialog.includes('<th'+(head==='實發金額'?' className="num"':'')+'>'+head+'</th>'),head);
 assert.ok(dialog.includes('本月帳戶已變更')&&dialog.includes('未設定帳戶')&&/\.cy-bank-changed\{color:var\(--cy-danger\)\}/.test(css));
 assert.ok(dialog.includes('showCloseButton={false}')&&dialog.includes('size="xlarge"'),'one close control, standard size');
 assert.ok(panel.includes('NationalIdReveal')&&panel.includes('plainHint')&&!/text-muted|font-size/.test(css),'reveal reused, no grey or small helper text');
 assert.ok(read('src/runtime/modules/HrEmployeeSheet.tsx').includes('HrBankAccountPanel')&&read('src/runtime/modules/MyProfilePage.tsx').includes('/api/business/hr/me/bank-account'));
});

test('V0.33.53 layout: 薪資帳戶 sits inside 人事資料 with the shared section spacing and no duplicate empty line',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const panel=read('src/runtime/modules/HrBankAccountPanel.tsx'),css=read('src/runtime/modules/hr-bank-account.css'),me=read('src/runtime/modules/MyProfilePage.tsx');
 assert.ok(panel.includes('className="cy-sheet-rows cy-bank"'),'same section class as 學歷／異動紀錄');
 assert.ok(!panel.includes('尚未設定薪資帳戶'),'the dash row already says it is empty');
 assert.doesNotMatch(css,/\.cy-bank-actions\{[^}]*margin:\s*-/);
 assert.equal(panel.match(/<Button [^>]*cy-header-action/g)?.length,4);
 assert.match(me,/<h2>人事資料<\/h2>\s*<FieldSheet[^\n]*\n\s*<HrBankAccountPanel base="\/api\/business\/hr\/me\/bank-account"/);
 assert.ok(!me.includes('<section className="cy-op-panel"><HrBankAccountPanel'),'no separate card any more');
});

test("directory options distinguish institutions with a shared code, validate self and HR saves",async()=>{
 const f=botCenterFixture();try{
  const id=employee(f,'E001',{bind:true});
  f.sql.exec("INSERT INTO hr_bank_directory VALUES('004','0037','臺灣銀行','營業部'),('004','1111','合成銀行','合成分行')");
  for(const prefix of ['/me','']){
   const choices=async extra=>(await (await call(f,'GET',prefix+'/bank-directory?options=1'+extra)).json()).data;
   assert.equal((await choices('')).length,2);
   assert.deepEqual(await choices('&bank=004&name='+encodeURIComponent('臺灣銀行')),[{code:'0037',name:'營業部'}]);
   assert.deepEqual(await choices('&bank=004&name='+encodeURIComponent('合成銀行')),[{code:'1111',name:'合成分行'}]);
   assert.equal((await call(f,'GET',prefix+'/bank-directory?options=1&bank=00')).status,422);
   const path=(prefix||'/employees/'+id)+'/bank-account';
   assert.equal((await call(f,'PUT',path,{...ACCOUNT,branchCode:'1111',branchName:'合成分行'})).status,422);
   assert.equal((await call(f,'PUT',path,ACCOUNT)).status,200);
  }
 }finally{f.sql.close()}
});

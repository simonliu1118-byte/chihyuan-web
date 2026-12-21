import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
import {compiled} from './test-support/hr-ui-fixture.mjs';
// V0.33.34: AI proposes legal setting changes; SUPER_ADMIN or a 「人事－法規更新確認」 holder only confirms or rejects.
const alias={'cloudflare:workers':'./scripts/test-support/cloudflare-workers-shim.mjs'};
async function bundled(entry){const r=await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'esm',alias});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64'))}
const {handleHrRoute}=await compiled('worker/http/hr-routes.ts');
const {handleHomeHubRoute}=await bundled('worker/http/home-hub-routes.ts');
const {parseChanges}=await compiled('worker/hr/hr-legal-proposals.ts');
const cookie='cyweb_identity_session=cyid_'+'a'.repeat(64);
const ROOT='/api/business/hr/settings/legal-proposals';
const call=(f,method,path,json)=>handleHrRoute(new Request('https://example.test'+path,{method,headers:{cookie,'content-type':'application/json'},body:json===undefined?undefined:JSON.stringify(json)}),f.env,'legal-test').then(async r=>({status:r.status,body:await r.json()}));
const bell=f=>handleHomeHubRoute(new Request('https://fixture.invalid/api/hub/reminders?limit=5',{headers:{cookie}}),f.env,'bell').then(r=>r.json());
const grant=f=>f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,'HR_LEGAL_CONFIRM',1,'2026-12-14T00:00:00.000Z',1)").run();
const marriage=(to=14,from=8,extra={})=>[{target:'leave_type',code:'婚',field:'quota_days',from,to,...extra}];
function propose(f,changes=marriage(),law='law:leave'){
 return Number(f.sql.prepare("INSERT INTO hr_legal_change_proposals(law_key,title,summary,legal_source,changes_json,proposed_by,proposed_at) VALUES(?,?,?,?,?,'Claude','2026-12-14T01:00:00.000Z')")
  .run(law,'婚假額度調整','勞工請假規則修正，婚假由 8 日增為 14 日','勞工請假規則第 2 條（115/09/30 修正）',JSON.stringify(changes)).lastInsertRowid);
}
const value=(f,field='quota_days')=>f.sql.prepare("SELECT "+field+" v FROM hr_leave_types WHERE code='婚'").get().v;
const flag=f=>f.sql.prepare("SELECT review_required n FROM hr_official_update_state WHERE key='law:leave'").get()?.n;
const seedLaw=f=>f.sql.prepare("INSERT OR REPLACE INTO hr_official_update_state(key,revision,review_required,error) VALUES('law:leave','2026-10-01',1,'')").run();

test('migration 0106 keeps existing grants, accepts HR_LEGAL_CONFIRM and validates the proposal table',()=>{
 const f=botCenterFixture('USER');try{
  f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,'BOT_CENTER',1,'x',1)").run();
  grant(f);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM app_member_module_access").get().n,2);
  assert.throws(()=>f.sql.prepare("INSERT INTO hr_legal_change_proposals(title,summary,legal_source,changes_json,proposed_by,proposed_at,status) VALUES('a','b','c','[]','Claude','t','done')").run(),/CHECK|constraint/);
  assert.throws(()=>f.sql.prepare("INSERT INTO hr_legal_change_proposals(title,summary,legal_source,changes_json,proposed_by,proposed_at) VALUES('a','b','c','not json','Claude','t')").run(),/CHECK|constraint/);
 }finally{f.sql.close()}
});

test('confirm applies whitelisted changes with one audit each, marks applied and acknowledges the law',async()=>{
 const f=botCenterFixture();try{
  seedLaw(f);
  const id=propose(f,[...marriage(),{target:'leave_type',code:'婚',field:'legal_basis',from:value(f,'legal_basis'),to:'勞工請假規則第 2 條'}]);
  const list=await call(f,'GET',ROOT);assert.equal(list.status,200);assert.equal(list.body.data[0].changes[0].name,'婚假');assert.equal(list.body.data[0].lawName,'勞工請假規則');
  const r=await call(f,'POST',ROOT+'/'+id+'/confirm',{});assert.equal(r.status,200,JSON.stringify(r.body));
  assert.equal(value(f),14);assert.equal(value(f,'legal_basis'),'勞工請假規則第 2 條');
  const row=f.sql.prepare('SELECT * FROM hr_legal_change_proposals WHERE id=?').get(id);
  assert.equal(row.status,'applied');assert.equal(row.decided_by,1);assert.ok(row.decided_at);
  const audits=f.sql.prepare("SELECT * FROM audit_events WHERE entity_type='hr_setting' AND entity_key='leave-types'").all();assert.equal(audits.length,2);
  const quota=audits.find(a=>JSON.parse(a.before_json).field==='quota_days');
  assert.equal(JSON.parse(quota.before_json).value,8);assert.equal(JSON.parse(quota.after_json).value,14);assert.match(quota.after_json,/勞工請假規則第 2 條（115\/09\/30 修正）/);assert.equal(JSON.parse(quota.after_json).proposalId,id);
  assert.equal(flag(f),0);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_key='law:leave'").get().n,1);
  assert.equal((await call(f,'POST',ROOT+'/'+id+'/confirm',{})).status,409,'already decided');
 }finally{f.sql.close()}
});

test('a stale from value gives 409 and applies nothing',async()=>{
 const f=botCenterFixture();try{
  seedLaw(f);
  const id=propose(f,[{target:'leave_type',code:'事',field:'quota_days',from:14,to:15},...marriage(14,7)]);
  const r=await call(f,'POST',ROOT+'/'+id+'/confirm',{});assert.equal(r.status,409);assert.match(r.body.error.message,/目前設定已變更，請重新提案/);
  assert.equal(value(f),8);assert.equal(f.sql.prepare("SELECT quota_days v FROM hr_leave_types WHERE code='事'").get().v,14);
  assert.equal(f.sql.prepare('SELECT status FROM hr_legal_change_proposals WHERE id=?').get(id).status,'pending');
  assert.equal(flag(f),1);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_type='hr_setting'").get().n,0);
 }finally{f.sql.close()}
});

test('non-whitelisted targets, fields and values are refused',async()=>{
 const f=botCenterFixture();try{
  const bad=[[{...marriage()[0],target:'payroll_rule'}],[{...marriage()[0],field:'pay_ratio',to:1}],[{...marriage()[0],field:'is_active',to:0}],[{...marriage()[0],code:'婚',field:'name',to:'x'}],
   marriage(0),marriage(3651),marriage(1.5),marriage('14'),[{...marriage()[0],field:'quota_period',to:'weekly'}],[{...marriage()[0],field:'event_quota_options',to:'3;6'}],
   [{...marriage()[0],field:'legal_basis',to:'x'.repeat(501)}],marriage(8,8),[...marriage(),...marriage(15)],[]];
  for(const changes of bad)assert.throws(()=>parseChanges(changes),/./,JSON.stringify(changes));
  const ok=parseChanges([{target:'leave_type',code:'喪',field:'event_quota_options',from:'3,6,8',to:'3,6,8,10'},{target:'leave_type',code:'喪',field:'quota_period',from:'event',to:'calendar_year'},...marriage(null)]);assert.equal(ok.length,3);
  const id=propose(f,[{...marriage()[0],field:'pay_ratio',from:null,to:1}]);
  assert.equal((await call(f,'POST',ROOT+'/'+id+'/confirm',{})).status,422);assert.equal(value(f),8);
  const missing=propose(f,[{target:'leave_type',code:'無',field:'quota_days',from:1,to:2}]);assert.equal((await call(f,'POST',ROOT+'/'+missing+'/confirm',{})).status,404);
 }finally{f.sql.close()}
});

test('reject needs a note, applies nothing and leaves the law 待核對',async()=>{
 const f=botCenterFixture();try{
  seedLaw(f);const id=propose(f);
  assert.equal((await call(f,'POST',ROOT+'/'+id+'/reject',{})).status,422);assert.equal((await call(f,'POST',ROOT+'/'+id+'/reject',{note:'  '})).status,422);
  assert.equal(f.sql.prepare('SELECT status FROM hr_legal_change_proposals WHERE id=?').get(id).status,'pending');
  assert.equal((await call(f,'POST',ROOT+'/'+id+'/reject',{note:'施行日期未到'})).status,200);
  const row=f.sql.prepare('SELECT * FROM hr_legal_change_proposals WHERE id=?').get(id);assert.equal(row.status,'rejected');assert.equal(row.decision_note,'施行日期未到');assert.equal(row.decided_by,1);
  assert.equal(value(f),8);assert.equal(flag(f),1);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='hr_legal_proposal.rejected' AND entity_key=?").get(String(id)).n,1);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_type='hr_setting'").get().n,0);
  assert.equal((await call(f,'POST',ROOT+'/'+id+'/reject',{note:'again'})).status,409);
 }finally{f.sql.close()}
});

test('permission: SUPER_ADMIN without a grant can; ADMIN and USER need HR_LEGAL_CONFIRM and get nothing else in HR',async()=>{
 for(const role of ['ADMIN','USER']){
  const f=botCenterFixture(role);try{
   seedLaw(f);const id=propose(f);
   for(const [m,p,b] of [['GET',ROOT],['POST',ROOT+'/'+id+'/confirm',{}],['POST',ROOT+'/'+id+'/reject',{note:'x'}],['GET','/api/business/hr/settings/legal-updates']])assert.equal((await call(f,m,p,b)).status,403,role+' '+p);
   grant(f);
   assert.equal((await call(f,'GET',ROOT)).status,200);assert.equal((await call(f,'GET','/api/business/hr/settings/legal-updates')).status,200);
   for(const [m,p,b] of [['POST','/api/business/hr/settings/legal-updates'],['PATCH','/api/business/hr/settings/legal-updates',{key:'law:leave'}],['GET','/api/business/hr/settings/leave-types'],['GET','/api/business/hr/employees']])assert.equal((await call(f,m,p,b)).status,403,role+' still no '+p);
   assert.equal((await call(f,'POST',ROOT+'/'+id+'/confirm',{})).status,200);assert.equal(value(f),14);
   const id2=propose(f);assert.equal((await call(f,'POST',ROOT+'/'+id2+'/reject',{note:'不採用'})).status,200);
   assert.equal(f.sql.prepare('SELECT decided_by FROM hr_legal_change_proposals WHERE id=?').get(id2).decided_by,1);
  }finally{f.sql.close()}
 }
 const s=botCenterFixture('SUPER_ADMIN');try{const id=propose(s);assert.equal((await call(s,'POST',ROOT+'/'+id+'/confirm',{})).status,200)}finally{s.sql.close()}
});

test('bell: 「人事法規更新提案，待確認 N 項」 for holders and SUPER_ADMIN only; the legalWatch line is 法規修正待施行',async()=>{
 for(const role of ['SUPER_ADMIN','ADMIN','USER']){
  const f=botCenterFixture(role);try{
   propose(f);propose(f,marriage(15),null);
   if(role!=='SUPER_ADMIN'){assert.equal((await bell(f)).data.counts.legalProposals,0);grant(f)}
   const b=(await bell(f)).data,line=b.items.find(i=>i.kind==='legalProposal');
   assert.equal(b.counts.legalProposals,2);assert.equal(line.title,'人事法規更新提案，待確認 2 項');assert.match(line.subtitle,/婚假額度調整/);assert.ok(b.counts.total>=2);
   f.sql.prepare("UPDATE hr_legal_change_proposals SET status='rejected'").run();assert.equal((await bell(f)).data.counts.legalProposals,0);
  }finally{f.sql.close()}
 }
 const f=botCenterFixture();try{
  f.sql.prepare("INSERT INTO hr_official_update_state(key,revision,review_required,error) VALUES('law:leave','2026-12-02',1,'')").run();
  const line=(await bell(f)).data.items.find(i=>i.kind==='legalWatch');
  assert.equal(line.title,'法規修正待施行 2 項','待核對 flags no longer ring the bell; the schedule does');assert.doesNotMatch(line.title,/待核對/);
 }finally{f.sql.close()}
});

test('source wiring: permission, matrix, bell dialog, proposals section, legal_basis column',()=>{
 const mod=readFileSync('shared/modules.ts','utf8');
 assert.match(mod,/code: "HR_LEGAL_CONFIRM", route: null, label: "人事－法規更新確認"/);assert.doesNotMatch(mod,/HR_LEGAL_CONFIRM: \[/);
 assert.match(readFileSync('src/identity/IdentityAccessOverview.tsx','utf8'),/HR_LEGAL_CONFIRM: "法規確認"/);
 const section=readFileSync('src/runtime/modules/HrLegalProposals.tsx','utf8');
 for(const text of ['更新提案','確認套用','退回','顯示已處理','人事法規更新確認','提案者／時間'])assert.ok(section.includes(text),text);
 assert.match(section,/SettingsEditor/);assert.match(section,/LEGAL_PROPOSAL_ROOT/);
 assert.match(readFileSync('src/runtime/modules/HrLegalWatchSettings.tsx','utf8'),/<LegalProposalsSection/);
 const bellUi=readFileSync('src/runtime/modules/NotificationBell.tsx','utf8');
 assert.match(bellUi,/kind==="legalProposal"/);assert.match(bellUi,/LegalProposalsDialog/);assert.match(bellUi,/requestModuleSettings\("hr","legal-watch"\)/);
 assert.match(readFileSync('src/App.tsx','utf8'),/isSuperAdmin=\{session\.user\.workspaceRole==="SUPER_ADMIN"\}/);
 assert.match(readFileSync('src/runtime/modules/HrLeaveTypeSettings.tsx','utf8'),/法定依據/);
 assert.match(readFileSync('worker/http/hr-routes.ts','utf8'),/checkModuleAccess\(env\.DB,gate\.principal,"HR_LEGAL_CONFIRM"\)/);
});

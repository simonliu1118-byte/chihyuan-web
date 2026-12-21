import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
import {compiled} from './test-support/hr-ui-fixture.mjs';
import {companyPcAgent} from './test-support/company-pc-agent.mjs';
import {HR_AGENT_LAW_SOURCES,HR_DIRECT_LAW_SOURCES} from '../shared/hr-official-updates.ts';
// V0.33.33: 人事法規 first fetch is a baseline; 勞動部 pages come through the company PC (OFFICIAL_DOWNLOAD); the bell no longer follows 待核對 flags (V0.34.2: 「法規修正待施行 N 項」 follows LEGAL_SCHEDULES).
const alias={'cloudflare:workers':'./scripts/test-support/cloudflare-workers-shim.mjs'};
async function bundled(entry){const r=await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'esm',alias});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64'))}
const {updateLaws,officialUpdateStatus,acknowledgeLaw,retryLawDownloads}=await compiled('worker/hr/hr-official-updates.ts');
const {handleHomeHubRoute}=await bundled('worker/http/home-hub-routes.ts');
const {runErpHousekeeping}=await bundled('worker/http/erp-housekeeping.ts');
const cookie='cyweb_identity_session=cyid_'+'a'.repeat(64);
const bell=f=>handleHomeHubRoute(new Request('https://fixture.invalid/api/hub/reminders?limit=5',{headers:{cookie}}),f.env,'bell').then(r=>r.json());
const NOW='2026-12-14T02:00:00.000Z',PART=HR_AGENT_LAW_SOURCES.find(s=>s.key==='part-time'),DIS=HR_AGENT_LAW_SOURCES.find(s=>s.key==='disaster');
const page=(name,date)=>Buffer.from('<html><head><title>'+name+'</title></head><body><h1>法規名稱：'+name+'</h1><table><tr><th>修正日期：</th><td>中華民國 '+date+'</td></tr></table></body></html>');
// The Agent works one job at a time: claim and answer until the queue is empty. reply(job) returns bytes or {fail:[code,message]}.
async function answerAll(f,agent,reply){
 f.sql.prepare("UPDATE erp_item_queries SET expires_at='2999-01-01T00:00:00.000Z' WHERE status='QUEUED'").run();
 const seen=[];for(;;){const job=(await agent.claim()).body.data.job;if(!job)return seen;seen.push(job);
  const r=reply(job),body=r.fail?{outcome:'FAILED',fields:[],warehouses:[],errorCode:r.fail[0],errorMessage:r.fail[1],elapsedMs:900,agentVersion:'V1.4.6',purpose:job.purpose}:agent.success(job,r);
  const done=await agent.complete(job.id,body);assert.equal(done.status,200,JSON.stringify(done.body))}
}
const src=job=>HR_AGENT_LAW_SOURCES.find(s=>s.url===job.url);
const noFetch=async u=>{throw Error('must not fetch '+u)};
const direct=async f=>(await officialUpdateStatus(f.db,'legal')).filter(r=>HR_DIRECT_LAW_SOURCES.some(s=>'law:'+s.key===r.key));
const jobs=f=>f.sql.prepare("SELECT * FROM erp_item_queries WHERE query_type='OFFICIAL_DOWNLOAD' AND item_no='HR_LAW_REVISION' ORDER BY created_at,id").all();
const row=(f,key)=>f.sql.prepare('SELECT * FROM hr_official_update_state WHERE key=?').get('law:'+key);
const ok=async(f,at=NOW)=>{const direct=async u=>new Response(HR_DIRECT_LAW_SOURCES.find(s=>s.url===u).name+' 修正日期：民國 114 年 01 月 01 日');return updateLaws(f.db,at,direct)};

test('migration 0105 clears baseline flags older than 2026-06-20 and keeps real amendments',()=>{
 const f=botCenterFixture();try{
  const ins=(k,r,rev)=>f.sql.prepare("INSERT OR REPLACE INTO hr_official_update_state(key,revision,review_required) VALUES(?,?,?)").run(k,rev,r);
  ins('law:labor',1,'2024-07-31');ins('law:leave',1,'2026-09-30');ins('law:employment',1,'2026-12-02');ins('law:gender',1,'2026-12-02');ins('law:pension',1,'');ins('holiday:2026',1,'2020-01-01');
  f.sql.exec(readFileSync(new URL('../migrations/0105_hr_legal_baseline_review.sql',import.meta.url),'utf8'));
  const r=k=>f.sql.prepare('SELECT review_required n FROM hr_official_update_state WHERE key=?').get(k).n;
  assert.deepEqual(['law:labor','law:leave','law:employment','law:gender','law:pension','holiday:2026'].map(r),[0,1,1,1,1,1]);
 }finally{f.sql.close()}
});

test('勞動部 sources enqueue one OFFICIAL_DOWNLOAD per URL, never fetch directly, and show 等待公司電腦下載',async()=>{
 const f=botCenterFixture();try{
  const out=await ok(f);
  assert.ok(out.every(r=>r.ok));
  assert.equal(jobs(f).length,2);
  const [j]=jobs(f).filter(x=>JSON.parse(x.keyword).url===PART.url);
  assert.equal(j.status,'QUEUED');assert.equal(j.owner_member_id,null);assert.equal(j.target_code,'part-time');assert.equal(Date.parse(j.expires_at)-Date.parse(j.created_at),24*3600000);
  assert.deepEqual({...JSON.parse(j.keyword)},{url:PART.url,purpose:'HR_LAW_REVISION',maxBytes:1000000,lawKey:'part-time',lawName:PART.name});
  // 立即更新 again: still one pending job per URL
  await updateLaws(f.db,'2026-12-14T02:10:00.000Z',noFetch);assert.equal(jobs(f).length,2);
  const rows=await officialUpdateStatus(f.db,'legal');
  assert.deepEqual(rows.filter(r=>r.waiting).map(r=>r.key).sort(),['law:disaster','law:part-time']);
  assert.equal((await bell(f)).data.counts.legalWatch,2,'waiting is not a revision; the bell counts 待施行 (性平法 + 就保法) only');
 }finally{f.sql.close()}
});

test('a completed job is parsed: first result is a baseline, a later changed date flags 待核對, the bell ignores the flag, and acknowledging still clears it',async()=>{
 const f=botCenterFixture(),agent=companyPcAgent(f.db,f.sql);try{
  await ok(f);
  await answerAll(f,agent,j=>page(src(j).name,src(j)===PART?'109 年 03 月 02 日':'108 年 01 月 01 日'));
  assert.equal(jobs(f).filter(j=>j.status==='DONE').length,2);
  let r=row(f,'part-time');assert.deepEqual({rev:r.revision,flag:r.review_required,err:r.error},{rev:'2020-03-02',flag:0,err:''});assert.ok(r.success_at);
  assert.equal(row(f,'disaster').revision,'2019-01-01');
  assert.equal(row(f,'part-time').review_required,0);
  await updateLaws(f.db,'2026-12-15T02:00:00.000Z',noFetch);
  await answerAll(f,agent,j=>page(src(j).name,src(j)===PART?'115 年 12 月 02 日':'108 年 01 月 01 日'));
  r=row(f,'part-time');assert.deepEqual({rev:r.revision,flag:r.review_required},{rev:'2026-12-02',flag:1});
  assert.equal(row(f,'disaster').review_required,0,'unchanged date stays clean');
  let b=(await bell(f)).data;assert.equal(b.counts.legalWatch,2,'a 待核對 flag does not change the bell');assert.ok(!b.items.some(i=>/待核對/.test(i.title)));
  await acknowledgeLaw(f.db,'law:part-time',1);
  assert.equal(row(f,'part-time').review_required,0,'acknowledge API (AI/admin use) still clears the flag');
  b=(await bell(f)).data;assert.equal(b.counts.legalWatch,2);
 }finally{f.sql.close()}
});

test('bell 「法規修正待施行 N 項」: SUPER_ADMIN only, 2 with no dates, 性平法 date handled, 就保 (waiting) always counted',async()=>{
 const f=botCenterFixture(),admin=botCenterFixture('ADMIN');try{
  for(const k of ['labor','leave','gender','insurance'])f.sql.prepare("INSERT OR REPLACE INTO hr_official_update_state(key,revision,review_required,error) VALUES(?,?,1,'')").run('law:'+k,'2026-12-02');
  let b=(await bell(f)).data,line=b.items.find(i=>i.kind==='legalWatch');
  assert.equal(b.counts.legalWatch,2);assert.equal(line.title,'法規修正待施行 2 項');assert.equal(line.subtitle,'性別平等工作法（115/12/02 修正）、就業保險法（115/12/02 修正）');assert.doesNotMatch(line.subtitle,/等$/);
  f.sql.prepare("INSERT OR REPLACE INTO hr_legal_schedules(key,law_key,effective_date,updated_at,updated_by) VALUES('gender-equality-2026','law:gender','2027-01-01','2026-12-21T00:00:00Z',1)").run();
  b=(await bell(f)).data;line=b.items.find(i=>i.kind==='legalWatch');
  assert.equal(b.counts.legalWatch,1);assert.equal(line.title,'法規修正待施行 1 項');assert.equal(line.subtitle,'就業保險法（115/12/02 修正）');
  f.sql.prepare("INSERT OR REPLACE INTO hr_legal_schedules(key,law_key,effective_date,updated_at,updated_by) VALUES('employment-insurance-2026','law:employment','2027-01-01','2026-12-21T00:00:00Z',1)").run();
  assert.equal((await bell(f)).data.counts.legalWatch,1,'就保 is a reminder only: a stray date never clears it');
  assert.equal((await bell(admin)).data.counts.legalWatch,0);assert.equal((await bell(admin)).data.items.some(i=>i.kind==='legalWatch'),false);
 }finally{f.sql.close();admin.sql.close()}
});

test('V0.34.2: the 人事法規 table has no 已核對 button or 操作 column',()=>{
 const src=readFileSync(new URL('../src/runtime/modules/HrLegalWatchSettings.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(src,/已核對/);assert.doesNotMatch(src,/>操作</);assert.doesNotMatch(src,/acknowledge/);
});

test('waiting, offline after 24 hours, rejected by an old Agent, failed download, unreadable page',async()=>{
 const f=botCenterFixture(),agent=companyPcAgent(f.db,f.sql);try{
  await ok(f);
  await runErpHousekeeping(f.db,Date.parse(NOW)+3*3600000);assert.equal(jobs(f)[0].status,'QUEUED');assert.equal(row(f,'part-time').error,'');
  await runErpHousekeeping(f.db,Date.parse(NOW)+25*3600000);
  assert.ok(jobs(f).every(j=>j.status==='EXPIRED'));
  assert.equal(row(f,'part-time').error,'公司電腦未在線，尚未下載');assert.equal(row(f,'disaster').error,'公司電腦未在線，尚未下載');
  assert.ok((await officialUpdateStatus(f.db,'legal')).every(r=>!r.waiting));
  // Daily retry asks again.
  await retryLawDownloads(f.db,'2026-12-16T03:00:00.000Z');assert.equal(jobs(f).length,4);
  const order=[];
  await answerAll(f,agent,j=>{order.push(src(j).key);assert.equal(j.purpose,'HR_LAW_REVISION');assert.equal(j.maxBytes,1000000);return {fail:order.length===1?['DOWNLOAD_REJECTED','網址不在清單']:['DOWNLOAD_FAILED','連線逾時，無法下載']}});
  assert.equal(row(f,order[0]).error,'公司電腦程式尚未支援此網站，請更新');
  assert.equal(row(f,order[1]).error,'連線逾時，無法下載');
  // Unreadable page: Chinese error, revision unchanged.
  await updateLaws(f.db,'2026-12-17T02:00:00.000Z',noFetch);
  await answerAll(f,agent,()=>Buffer.from('<html>網站維護中</html>'));
  for(const k of ['part-time','disaster']){assert.match(row(f,k).error,/名稱不符/);assert.equal(row(f,k).revision,'')}
  assert.equal((await bell(f)).data.counts.legalWatch,2);
 }finally{f.sql.close()}
});

test('UI shows the three states, no manual text, and the bell opens the 人事法規 pane',()=>{
 const ui=readFileSync('src/runtime/modules/HrLegalWatchSettings.tsx','utf8'),bellUi=readFileSync('src/runtime/modules/NotificationBell.tsx','utf8'),btn=readFileSync('src/runtime/modules/HrSettingsButton.tsx','utf8');
 assert.match(ui,/LAW_WAITING_TEXT/);assert.match(ui,/LAW_REVIEW_TEXT/);assert.doesNotMatch(ui,/需手動檢查|待人工核對/);
 assert.match(bellUi,/requestModuleSettings\("hr","legal-watch"\)/);assert.match(btn,/takeModuleSettingsRequest\("hr"\)/);
 assert.match(readFileSync('shared/hr-official-updates.ts','utf8'),/LAW_WAITING_TEXT="等待公司電腦下載"/);
});
test("law name match ignores whitespace and a mismatch reports the page title and length",async()=>{
 const {build}=await import("esbuild");
 const r=await build({entryPoints:["worker/hr/hr-official-updates.ts"],bundle:true,write:false,platform:"node",format:"esm",target:"node22",external:["cloudflare:*"]});
 const {lawRevision}=await import("data:text/javascript;base64,"+Buffer.from(r.outputFiles[0].text).toString("base64"));
 const page='<html><title>法規內容</title><body><h1>僱用部分時間工作勞工\n應行注意事項</h1><p>修正日期：民國 112 年 6 月 14 日</p></body></html>';
 assert.equal(lawRevision(page,"僱用部分時間工作勞工應行注意事項"),"2023-06-14");
 assert.throws(()=>lawRevision('<html><title>勞動法令查詢系統</title><body>請稍候</body></html>',"僱用部分時間工作勞工應行注意事項"),/官方法規名稱不符（頁面標題：勞動法令查詢系統，\d+ 字）/);
});
test("勞動部 pages written as numeric character references still match and parse",async()=>{
 const {build}=await import("esbuild");
 const r=await build({entryPoints:["worker/hr/hr-official-updates.ts"],bundle:true,write:false,platform:"node",format:"esm",target:"node22",external:["cloudflare:*"]});
 const {lawRevision}=await import("data:text/javascript;base64,"+Buffer.from(r.outputFiles[0].text).toString("base64"));
 const enc=s=>[...s].map(c=>c.charCodeAt(0)>127?"&#"+c.codePointAt(0)+";":c).join("");
 const page='<html><title>勞動部勞動法令查詢系統-'+enc("天然災害發生")+'</title><body>'+enc("天然災害發生事業單位勞工出勤管理及工資給付要點")+' '+enc("修正日期：民國 109 年 6 月 15 日")+'</body></html>';
 assert.equal(lawRevision(page,"天然災害發生事業單位勞工出勤管理及工資給付要點"),"2020-06-15");
 const hex='<p>&#x50F1;&#x7528;&#x90E8;&#x5206;&#x6642;&#x9593;&#x5DE5;&#x4F5C;&#x52DE;&#x5DE5;&#x61C9;&#x884C;&#x6CE8;&#x610F;&#x4E8B;&#x9805; 發布日期：112/6/14</p>';
 assert.equal(lawRevision(hex,"僱用部分時間工作勞工應行注意事項"),"2023-06-14");
});

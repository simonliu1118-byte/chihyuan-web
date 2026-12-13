import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
import {compiled} from './test-support/hr-ui-fixture.mjs';
import {payrollSources} from './test-support/hr-payroll-sources.mjs';
import {companyPcAgent,sha256Hex} from './test-support/company-pc-agent.mjs';
// OFFICIAL_DOWNLOAD: the company PC downloads the 一般健保 table that info.nhi.gov.tw refuses to give cloud IPs.
// Every file here is a synthetic CSV in the official shape, never the real table.
const {syncPayrollRules,payrollRuleStatus}=await compiled('worker/hr/hr-payroll-import.ts');
const housekeeping=await build({entryPoints:['worker/http/erp-housekeeping.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {runErpHousekeeping,expireStaleErpQueries}=await import('data:text/javascript;base64,'+Buffer.from(housekeeping.outputFiles[0].text).toString('base64'));
const SOURCE='https://info.nhi.gov.tw/health';
const NOW='2026-12-12T02:00:00.000Z';
function setup(){
 const f=botCenterFixture(),sources=payrollSources(),agent=companyPcAgent(f.db,f.sql);
 return {f,sources,agent,csv:()=>Buffer.from(sources.bodies.get(SOURCE)),sync:(time=NOW)=>syncPayrollRules(f.db,time,sources.fetcher),
  jobs:()=>f.sql.prepare("SELECT * FROM erp_item_queries WHERE query_type='OFFICIAL_DOWNLOAD' ORDER BY created_at,id").all(),
  health:()=>f.sql.prepare("SELECT * FROM hr_payroll_sync_state WHERE kind='health'").get(),
  versions:()=>f.sql.prepare("SELECT COUNT(*) n FROM hr_payroll_rule_versions WHERE kind='health'").get().n};
}
test('a refresh queues one OFFICIAL_DOWNLOAD whose claim carries url, purpose and maxBytes, and shows the waiting state',async()=>{
 const t=setup();try{
  const results=await t.sync();assert.equal(results.find(r=>r.kind==='health').ok,true);
  assert.equal(t.sources.calls.includes(SOURCE),false,'the Worker must not fetch info.nhi.gov.tw itself');
  const [job]=t.jobs();assert.equal(t.jobs().length,1);
  assert.equal(job.status,'QUEUED');assert.equal(job.item_no,'HR_HEALTH_PREMIUM');assert.equal(job.owner_member_id,null);
  assert.equal(JSON.parse(job.keyword).url,SOURCE);
  assert.equal(Date.parse(job.expires_at)-Date.parse(job.created_at),24*3600000);
  assert.equal(t.health().error,'等待公司電腦下載健保表');assert.equal(t.health().success_at,null);
  const status=await payrollRuleStatus(t.f.db);assert.equal(status.states.find(s=>s.kind==='health').waiting,1);
  t.f.sql.prepare("UPDATE erp_item_queries SET expires_at='2999-01-01T00:00:00.000Z'").run();
  const claim=await t.agent.claim();assert.equal(claim.status,200);
  assert.deepEqual(claim.body.data.job,{id:job.id,queryType:'OFFICIAL_DOWNLOAD',url:SOURCE,purpose:'HR_HEALTH_PREMIUM',maxBytes:2000000});
  assert.equal((await payrollRuleStatus(t.f.db)).states.find(s=>s.kind==='health').waiting,1,'a running download is still waiting');
 }finally{t.f.sql.close();}
});
test('an Agent that does not list OFFICIAL_DOWNLOAD never receives it, and unknown types are ignored',async()=>{
 const t=setup();try{
  await t.sync();t.f.sql.prepare("UPDATE erp_item_queries SET expires_at='2999-01-01T00:00:00.000Z'").run();
  assert.equal((await t.agent.claim(['ITEM_NO','ITEM_SYNC'])).body.data.job,null);
  assert.equal((await t.agent.claim(['ITEM_NO','FUTURE_QUERY'])).body.data.job,null);
  assert.equal(t.jobs()[0].status,'QUEUED');
  assert.equal((await t.agent.claim(['ITEM_NO','OFFICIAL_DOWNLOAD','FUTURE_QUERY'])).body.data.job.queryType,'OFFICIAL_DOWNLOAD');
 }finally{t.f.sql.close();}
});
test('a valid download imports 58 levels through the existing parser, records the Agent evidence and drops the body',async()=>{
 const t=setup();try{
  await t.sync();const done=await t.agent.download(t.csv());assert.equal(done.completed.status,200,JSON.stringify(done.completed));
  const row=t.f.sql.prepare("SELECT payload_json,source_text,source_url,effective_date FROM hr_payroll_rule_versions WHERE kind='health'").get();
  assert.equal(JSON.parse(row.payload_json).rows.length,58);assert.equal(row.effective_date,'2026-01-01');assert.equal(row.source_url,SOURCE);
  const evidence=JSON.parse(row.source_text).download;
  assert.deepEqual({via:evidence.via,agentVersion:evidence.agentVersion,finalUrl:evidence.finalUrl,sha256:evidence.sha256,byteLength:evidence.byteLength},
   {via:'company-pc-agent',agentVersion:'V1.4.6',finalUrl:SOURCE,sha256:sha256Hex(t.csv()),byteLength:t.csv().byteLength});
  assert.ok(Date.parse(evidence.downloadedAt)>0);
  const audit=JSON.parse(t.f.sql.prepare("SELECT after_json FROM audit_events WHERE action='hr_payroll_rule.imported' AND entity_key='health'").get().after_json);
  assert.equal(audit.downloadedBy,'company-pc-agent');assert.equal(audit.agentVersion,'V1.4.6');assert.equal(audit.downloadSha256,sha256Hex(t.csv()));
  const queue=t.jobs()[0];assert.equal(queue.status,'DONE');
  assert.equal(JSON.stringify(queue).includes(Buffer.from(t.csv()).toString('base64').slice(0,40)),false,'the body is not kept on the queue row');
  assert.equal(queue.result_json,null);assert.equal(queue.fields_json,null);
  assert.equal(t.health().error,'');assert.ok(t.health().success_at);assert.equal(t.health().blocking,0);
  assert.equal((await payrollRuleStatus(t.f.db)).states.find(s=>s.kind==='health').waiting,0);
 }finally{t.f.sql.close();}
});
test('downloaded content that fails an integrity check is refused as a failed job and imports nothing',async()=>{
 const cases=[
  ['hash mismatch',csv=>({sha256:'0'.repeat(64)}),/雜湊/],
  ['uppercase hash',csv=>({sha256:sha256Hex(csv).toUpperCase()}),/雜湊格式/],
  ['wrong host',csv=>({finalUrl:'https://evil.example.com/health.csv'}),/最終網址/],
  ['http scheme',csv=>({finalUrl:'http://info.nhi.gov.tw/health.csv'}),/最終網址/],
  ['look-alike host',csv=>({finalUrl:'https://info.nhi.gov.tw.evil.test/a'}),/最終網址/],
  ['byteLength mismatch',csv=>({byteLength:csv.byteLength+1}),/大小/],
  ['non-2xx',csv=>({httpStatus:404}),/HTTP/],
  ['redirect status',csv=>({httpStatus:302}),/HTTP/],
  ['over maxBytes',csv=>({byteLength:2000001}),/上限/],
  ['not base64',csv=>({bodyBase64:'!!not base64!!'}),/編碼/],
  ['missing body',csv=>({bodyBase64:undefined}),/編碼/],
 ];
 for(const [name,patch,message] of cases){
  const t=setup();try{
   await t.sync();const done=await t.agent.download(t.csv(),patch(t.csv()));
   assert.equal(done.completed.status,200,name);
   const job=t.f.sql.prepare('SELECT status,error_code,error_message FROM erp_item_queries WHERE id=?').get(done.job.id);
   assert.equal(job.status,'FAILED',name);assert.equal(job.error_code,'DATA_INVALID',name);
   assert.equal(t.versions(),0,name);assert.match(t.health().error,message,name);assert.equal(t.health().blocking,0,name);assert.equal(t.health().success_at,null,name);
  }finally{t.f.sql.close();}
 }
 const t=setup();try{
  await t.sync();t.f.sql.prepare("UPDATE erp_item_queries SET expires_at='2999-01-01T00:00:00.000Z'").run();
  const claimed=(await t.agent.claim()).body.data.job;
  const body=t.agent.success(claimed,t.csv(),{});body.purpose='SOMETHING_ELSE';
  await t.agent.complete(claimed.id,body);assert.equal(t.versions(),0);assert.match(t.health().error,/用途/);
 }finally{t.f.sql.close();}
});
test('a body that passes the integrity check but is not the health table blocks the health row without a version',async()=>{
 const t=setup();try{
  await t.sync();const done=await t.agent.download(Buffer.from('<html>site error</html>'));
  assert.equal(t.f.sql.prepare('SELECT status FROM erp_item_queries WHERE id=?').get(done.job.id).status,'FAILED');
  assert.equal(t.versions(),0);assert.equal(t.health().blocking,1);assert.ok(t.health().error.length>0);
  assert.equal(t.f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='hr_payroll_rule.imported' AND entity_key='health'").get().n,0);
 }finally{t.f.sql.close();}
});
test('the Agent failure codes DOWNLOAD_REJECTED and DOWNLOAD_FAILED are accepted and its message reaches the health row',async()=>{
 for(const [code,text] of [['DOWNLOAD_REJECTED','網址不在公司電腦的官方網站清單'],['DOWNLOAD_FAILED','連線逾時，無法下載']]){
  const t=setup();try{
   await t.sync();t.f.sql.prepare("UPDATE erp_item_queries SET expires_at='2999-01-01T00:00:00.000Z'").run();
   const job=(await t.agent.claim()).body.data.job;
   const done=await t.agent.complete(job.id,{outcome:'FAILED',fields:[],warehouses:[],errorCode:code,errorMessage:text,elapsedMs:900,agentVersion:'V1.4.6',purpose:'HR_HEALTH_PREMIUM'});
   assert.equal(done.status,200,JSON.stringify(done));
   const row=t.f.sql.prepare('SELECT status,error_code FROM erp_item_queries WHERE id=?').get(job.id);
   assert.deepEqual({...row},{status:'FAILED',error_code:code});
   assert.equal(t.health().error,text);assert.equal(t.health().blocking,0);assert.equal(t.versions(),0);
  }finally{t.f.sql.close();}
 }
});
test('one pending job per URL, and a finished or failed one lets the next refresh queue again',async()=>{
 const t=setup();try{
  await t.sync('2026-12-12T02:00:00.000Z');const again=await t.sync('2026-12-12T02:10:00.000Z');
  assert.match(again.find(r=>r.kind==='health').message,/等待/);assert.equal(t.jobs().length,1);
  assert.throws(()=>t.f.sql.prepare("INSERT INTO erp_item_queries(id,owner_member_id,item_no,status,created_at,expires_at,query_type,keyword) VALUES('dup',NULL,'HR_HEALTH_PREMIUM','QUEUED','2026-12-12T02:11:00.000Z','2026-12-13T02:11:00.000Z','OFFICIAL_DOWNLOAD',?)").run(t.jobs()[0].keyword),/UNIQUE/);
  assert.equal((await t.agent.download(t.csv())).completed.status,200);
  await t.sync('2026-12-12T03:00:00.000Z');assert.equal(t.jobs().length,2);
  // Same content again: no second version, no second import audit.
  assert.equal((await t.agent.download(t.csv())).completed.status,200);
  assert.equal(t.versions(),1);assert.equal(t.f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='hr_payroll_rule.imported' AND entity_key='health'").get().n,1);
  assert.equal(t.health().error,'');
 }finally{t.f.sql.close();}
});
test('a download nobody claims in 24 hours expires and the health row says the company PC is offline; a stuck run times out',async()=>{
 const t=setup();try{
  await t.sync();const job=t.jobs()[0];
  // The Agent being away for minutes does not expire it, as ERP queries do.
  await runErpHousekeeping(t.f.db,Date.parse(NOW)+3*3600000);
  assert.equal(t.jobs()[0].status,'QUEUED');assert.equal(t.health().error,'等待公司電腦下載健保表');
  await runErpHousekeeping(t.f.db,Date.parse(NOW)+25*3600000);
  assert.equal(t.jobs()[0].status,'EXPIRED');
  assert.equal(t.health().error,'公司電腦未在線，健保表尚未下載');assert.equal(t.health().blocking,0);
  assert.equal((await payrollRuleStatus(t.f.db)).states.find(s=>s.kind==='health').waiting,0);
  // The next refresh asks again.
  await t.sync(new Date(Date.parse(NOW)+26*3600000).toISOString());assert.equal(t.jobs().length,2);
  t.f.sql.prepare("UPDATE erp_item_queries SET status='RUNNING',started_at=? WHERE status='QUEUED'").run(new Date(Date.now()-10*60000).toISOString());
  await expireStaleErpQueries(t.f.db,Date.now());
  assert.equal(t.jobs().at(-1).status,'FAILED');assert.equal(t.jobs().at(-1).error_code,'AGENT_TIMEOUT');assert.match(t.health().error,/逾時/);
 }finally{t.f.sql.close();}
});
test('daily housekeeping re-queues the download while the last attempt is unresolved, once per day, and stops after an import',async()=>{
 const t=setup();try{
  const tick=day=>runErpHousekeeping(t.f.db,Date.UTC(2026,11,12+day,19,15),t.sources.fetcher);
  const created=()=>t.f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='erp_item_query.created' AND entity_type='erp_item_query'").get().n;
  await tick(0);assert.equal(t.jobs().length,0,'never attempted: nothing to retry');
  await t.sync(new Date(Date.UTC(2026,11,12,2)).toISOString());assert.equal(t.jobs().length,1);
  await tick(0);assert.equal(t.jobs().length,1,'a pending job is not duplicated');
  // Not claimed for 24 hours: expired and offline, then the next daily tick asks again.
  await runErpHousekeeping(t.f.db,Date.UTC(2026,11,13,19,15),t.sources.fetcher);
  assert.equal(t.jobs().length,2);assert.equal(t.jobs()[0].status,'EXPIRED');assert.equal(t.jobs()[1].status,'QUEUED');assert.equal(t.health().error,'等待公司電腦下載健保表');
  // Only the daily tick retries, not the 5-minute ticks.
  t.f.sql.prepare("UPDATE erp_item_queries SET status='EXPIRED' WHERE status='QUEUED'").run();
  await runErpHousekeeping(t.f.db,Date.UTC(2026,11,14,10,5),t.sources.fetcher);assert.equal(t.jobs().length,2);
  // Bad content keeps retrying daily, one audit per attempt.
  t.f.sql.prepare("UPDATE erp_item_queries SET status='QUEUED',expires_at='2999-01-01T00:00:00.000Z' WHERE id=?").run(t.jobs()[1].id);
  await t.agent.download(Buffer.from('<html>bad</html>'));assert.equal(t.health().blocking,1);
  const before=created();await tick(3);assert.equal(t.jobs().length,3);assert.equal(created(),before+1);
  // A good download imports; no more retries afterwards.
  assert.equal((await t.agent.download(t.csv())).completed.status,200);assert.equal(t.health().error,'');
  await tick(4);await tick(5);assert.equal(t.jobs().length,3);
  // Even with an error left over, a version from the latest URL ends the retries.
  t.f.sql.prepare("UPDATE hr_payroll_sync_state SET error='公司電腦下載逾時，健保表尚未下載' WHERE kind='health'").run();
  await tick(6);assert.equal(t.jobs().length,3);
 }finally{t.f.sql.close();}
});

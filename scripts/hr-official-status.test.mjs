import test from "node:test";import assert from "node:assert/strict";
import {compiled,Host,walk,plugin} from "./test-support/hr-ui-fixture.mjs";
import {botCenterFixture} from "./test-support/bot-center-fixture.mjs";
import {HR_AGENT_LAW_SOURCES,OFFICIAL_UPDATE_INTERRUPTED_TEXT} from "../shared/hr-official-updates.ts";
const {claim,finish,officialUpdateStatus,updateLaws,updateHolidays,scheduledPayrollUpdate,queueLawDownload}=await compiled("worker/hr/hr-official-updates.ts");
const {startBankDirectoryUpdate,bankDirectoryStatus}=await compiled("worker/hr/hr-bank-directory.ts");
const {payrollRuleStatus}=await compiled("worker/hr/hr-payroll-import.ts");
const {HrLegalWatchSettings,lawStatusText}=await compiled("src/runtime/modules/HrLegalWatchSettings.tsx",[plugin]);
const now="2026-12-15T02:00:00.000Z",inside="2026-12-15T02:10:00.000Z",after="2026-12-15T02:20:00.000Z";
const row=async(db,key,at)=>(await officialUpdateStatus(db,key.startsWith("law:")?"legal":"holidays",at)).find(r=>r.key===key);

test("claim leaves the visible row untouched; an expired lease with no finish reads as interrupted",async t=>{
 const f=botCenterFixture();t.after(()=>f.sql.close());
 await f.db.prepare("INSERT INTO hr_official_update_state(key,error,success_at) VALUES('law:labor','',?)").bind("2026-12-01T00:00:00.000Z").run();
 assert.ok(await claim(f.db,"law:labor",now));
 const during=await row(f.db,"law:labor",inside);
 assert.equal(during.running,1);assert.equal(during.error,"","start writes nothing to the row");
 const cut=await row(f.db,"law:labor",after);
 assert.equal(cut.running,0);assert.equal(cut.error,OFFICIAL_UPDATE_INTERRUPTED_TEXT);
 assert.equal(OFFICIAL_UPDATE_INTERRUPTED_TEXT,"更新未完成（可能逾時中斷），請按立即更新重試");
});
test("success clears the lease so no interrupted message; a real failure shows its own message",async t=>{
 const f=botCenterFixture();t.after(()=>f.sql.close());
 const lease=await claim(f.db,"law:labor",now);await finish(f.db,"law:labor",lease,now,"");
 assert.equal((await row(f.db,"law:labor",after)).error,"");
 const l2=await claim(f.db,"law:leave",now);await finish(f.db,"law:leave",l2,now,"無法連線官方網站");
 assert.equal((await row(f.db,"law:leave",after)).error,"無法連線官方網站");
});
test("cron path (period) behaves the same: completed runs never show interrupted, cut-off ones do",async t=>{
 const f=botCenterFixture();t.after(()=>f.sql.close());const real=globalThis.fetch;t.after(()=>{globalThis.fetch=real});
 globalThis.fetch=async()=>new Response("bad",{status:503});
 await updateHolidays(f.db,now,null,undefined,"2026-12-15");
 const rows=await officialUpdateStatus(f.db,"holidays",after);
 assert.ok(rows.length&&rows.every(r=>r.error&&r.error!==OFFICIAL_UPDATE_INTERRUPTED_TEXT&&r.running===0));
 assert.equal(await claim(f.db,"holiday:2099",now,"2026-12-15")!==null,true);
 assert.equal((await row(f.db,"holiday:2099",after)).error,OFFICIAL_UPDATE_INTERRUPTED_TEXT);
 assert.equal(await claim(f.db,"holiday:2099",after,"2026-12-15"),null,"same period is not claimed again");
 await scheduledPayrollUpdate(f.db,now,async()=>new Response("bad",{status:503}));
 assert.equal((await f.db.prepare("SELECT lease_until FROM hr_official_update_state WHERE key='schedule:payroll'").first()).lease_until,null);
});
test("bank directory and payroll: cleared lease is normal, expired lease is interrupted",async t=>{
 const f=botCenterFixture();t.after(()=>f.sql.close());
 await f.db.prepare("INSERT INTO hr_official_update_state(key,lease_until,error) VALUES('bank:directory',?,'')").bind(inside).run();
 assert.equal((await bankDirectoryStatus(f.db,now)).state.error,"");
 const s=await bankDirectoryStatus(f.db,after);assert.equal(s.running,false);assert.equal(s.state.error,OFFICIAL_UPDATE_INTERRUPTED_TEXT);
 await f.db.prepare("INSERT OR REPLACE INTO hr_payroll_sync_state(kind,checked_at,lease_until,error) VALUES('labor',?,?,'')").bind(now,inside).run();
 const p=(await payrollRuleStatus(f.db,after)).states.find(x=>x.kind==="labor");
 assert.equal(p.error,OFFICIAL_UPDATE_INTERRUPTED_TEXT);assert.equal(p.running,0);
 await f.db.prepare("UPDATE hr_payroll_sync_state SET lease_until=NULL WHERE kind='labor'").run();
 assert.equal((await payrollRuleStatus(f.db,after)).states.find(x=>x.kind==="labor").error,"");
});
test("download progress per law: queued, running, failed, offline, done",async t=>{
 const f=botCenterFixture();t.after(()=>f.sql.close());
 const [a,b,c]=HR_AGENT_LAW_SOURCES;assert.ok(a&&b);
 for(const x of [a,b])await f.db.prepare("INSERT INTO hr_official_update_state(key) VALUES(?)").bind("law:"+x.key).run();
 await f.db.prepare("INSERT INTO hr_official_update_state(key) VALUES('law:labor')").run();
 assert.equal(await queueLawDownload(f.db,a,now),true);
 let r=await row(f.db,"law:"+a.key,inside);
 assert.equal(r.waiting,1);assert.deepEqual({status:r.download.status,createdAt:r.download.createdAt,startedAt:r.download.startedAt},{status:"QUEUED",createdAt:now,startedAt:null});
 assert.equal(lawStatusText(r),"等待公司電腦下載（10:00 排入）");
 f.sql.prepare("UPDATE erp_item_queries SET status='RUNNING',started_at=?").run(inside);
 r=await row(f.db,"law:"+a.key,inside);assert.equal(lawStatusText(r),"公司電腦下載中");
 f.sql.prepare("UPDATE erp_item_queries SET status='FAILED',completed_at=?").run(after);
 r=await row(f.db,"law:"+a.key,after);assert.equal(r.waiting,0);
 assert.equal(lawStatusText({...r,error:"頁面無法讀取"}),"公司電腦下載失敗：頁面無法讀取");
 assert.equal(lawStatusText({...r,error:"公司電腦未在線，尚未下載"}),"公司電腦未在線，尚未下載");
 assert.equal(lawStatusText({...r,error:"",success_at:after}),"修正日期未變");
 assert.equal((await row(f.db,"law:labor",after)).download??null,null,"direct laws carry no download");
 assert.equal(lawStatusText({key:"law:x",error:"",success_at:null,revision:"",review_required:0,checked_at:null,source_url:"",download:{status:"DONE",createdAt:now,startedAt:null,completedAt:null}}),"尚未更新");
});
test("UI: polling continues while a download is queued (no lease), and stops once it is done",async()=>{
 const timers=[],real={si:globalThis.setInterval,ci:globalThis.clearInterval};
 globalThis.setInterval=(fn,ms)=>{const t={fn,ms,live:true};timers.push(t);return t};globalThis.clearInterval=t=>{if(t)t.live=false};
 const host=new Host();
 const base={key:"law:"+HR_AGENT_LAW_SOURCES[0].key,checked_at:now,success_at:null,error:"",revision:"",review_required:0,source_url:""};
 let states=[{...base,running:0,waiting:1,download:{status:"QUEUED",createdAt:now,startedAt:null,completedAt:null}}];
 globalThis.hrTransport=async url=>url.endsWith("/legal-updates")?states:[];
 try{
  const tree=await host.settle(HrLegalWatchSettings);
  const pane=walk(tree).find(n=>n.type?.name==="SettingsPane").props;
  assert.equal(pane.running,false,"the button is not busy for a company-PC download");
  const timer=timers.find(x=>x.live);assert.ok(timer&&timer.ms===4000,"keeps polling every 4 s while queued");
  states=[{...base,waiting:0,running:0,success_at:after,download:{status:"DONE",createdAt:now,startedAt:inside,completedAt:after}}];
  timer.fn();await host.settle(HrLegalWatchSettings);
  assert.equal(timers.filter(x=>x.live).length,0,"polling stops after the download finished");
 }finally{host.close();globalThis.setInterval=real.si;globalThis.clearInterval=real.ci;delete globalThis.hrHost;delete globalThis.hrTransport}
});

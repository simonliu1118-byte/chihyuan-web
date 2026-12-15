import test from "node:test";import assert from "node:assert/strict";import {readFileSync} from "node:fs";
import {compiled,Host,walk,text,plugin} from "./test-support/hr-ui-fixture.mjs";
import {botCenterFixture} from "./test-support/bot-center-fixture.mjs";
import {HR_LAW_SOURCES} from "../shared/hr-official-updates.ts";
const {startLawUpdate,startHolidayUpdate,officialUpdateStatus}=await compiled("worker/hr/hr-official-updates.ts");
const {startBankDirectoryUpdate,bankDirectoryStatus}=await compiled("worker/hr/hr-bank-directory.ts");
const {handleHrPhase2aRoute}=await compiled("worker/http/hr-phase2a-routes.ts");
const {HrLegalWatchSettings}=await compiled("src/runtime/modules/HrLegalWatchSettings.tsx",[plugin]);
const {LegalProposalsSection}=await compiled("src/runtime/modules/HrLegalProposals.tsx",[plugin]);
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const now="2026-12-15T02:00:00.000Z",later="2026-12-15T02:00:20.000Z";
const tick=async()=>{for(let i=0;i<20;i++)await new Promise(r=>setImmediate(r))};
/** A fake ExecutionContext: records waitUntil promises instead of tying them to a request. */
const fakeCtx=()=>{const jobs=[];return {jobs,waitUntil:p=>{jobs.push(p)},passThroughOnException(){}}};
function gatedFetch(){let calls=0,release;const gate=new Promise(r=>{release=r});
 const fn=async u=>{calls++;await gate;const s=HR_LAW_SOURCES.find(x=>x.url===u);return new Response((s?.name??"")+" 修正日期：民國 115 年 09 月 30 日")};
 return {fn,release,calls:()=>calls}}

test("legal POST returns at once, runs under waitUntil, reports running, and a second POST starts nothing",async t=>{
 const f=botCenterFixture();t.after(()=>f.sql.close());const real=globalThis.fetch,g=gatedFetch();globalThis.fetch=g.fn;t.after(()=>{globalThis.fetch=real});
 const exec=fakeCtx();
 const first=await startLawUpdate(f.db,exec,now);
 assert.deepEqual({started:first.started,running:first.running,message:first.message},{started:true,running:true,message:"已開始更新"});
 assert.equal(exec.jobs.length,1,"work is handed to waitUntil, not awaited by the request");
 await tick();
 assert.ok(g.calls()>0,"background work is in flight while the request has already answered");
 assert.ok((await officialUpdateStatus(f.db,"legal",now)).some(r=>r.running===1),"lease active = running");
 const calls=g.calls(),second=await startLawUpdate(f.db,exec,now);
 assert.equal(second.started,false);assert.equal(second.running,true);assert.equal(second.message,"更新進行中，請稍候");
 assert.equal(exec.jobs.length,1,"no second background job");assert.equal(g.calls(),calls);
 g.release();await Promise.all(exec.jobs);
 const done=await officialUpdateStatus(f.db,"legal",later);
 assert.ok(done.every(r=>r.running===0));assert.ok(done.some(r=>r.success_at===now&&!r.error));
});
test("the HR route passes ctx to the update and keeps GET as the status endpoint",async t=>{
 const f=botCenterFixture();t.after(()=>f.sql.close());const real=globalThis.fetch,g=gatedFetch();globalThis.fetch=g.fn;t.after(()=>{globalThis.fetch=real});
 const exec=fakeCtx(),hr={actor:1,requestId:"r",now};
 const post=await handleHrPhase2aRoute(new Request("https://x.test/api/business/hr/settings/legal-updates",{method:"POST"}),f.db,hr,exec);
 assert.equal((await post.json()).data.message,"已開始更新");assert.equal(exec.jobs.length,1);
 await tick();
 const get=await handleHrPhase2aRoute(new Request("https://x.test/api/business/hr/settings/legal-updates"),f.db,{...hr,now:later},exec);
 assert.ok((await get.json()).data.some(r=>r.running===1));
 g.release();await Promise.all(exec.jobs);
});
test("holiday and bank directory updates also run under waitUntil with a lease-based running state",async t=>{
 const f=botCenterFixture();t.after(()=>f.sql.close());const real=globalThis.fetch;t.after(()=>{globalThis.fetch=real});
 let release;const gate=new Promise(r=>{release=r});globalThis.fetch=async()=>{await gate;return new Response("bad",{status:503})};
 const exec=fakeCtx();
 assert.equal((await startBankDirectoryUpdate(f.db,exec,now,1)).started,true);await tick();
 assert.equal((await bankDirectoryStatus(f.db,now)).running,true);
 assert.equal((await startBankDirectoryUpdate(f.db,exec,now,1)).started,false);assert.equal(exec.jobs.length,1);
 assert.equal((await startHolidayUpdate(f.db,exec,now,1)).started,true);await tick();
 assert.equal((await startHolidayUpdate(f.db,exec,now,1)).started,false);assert.equal(exec.jobs.length,2);
 release();await Promise.all(exec.jobs);
 assert.equal((await bankDirectoryStatus(f.db,later)).running,false);
 assert.ok((await officialUpdateStatus(f.db,"holidays",later)).every(r=>r.running===0&&r.error));
});
test("without an ExecutionContext the work is awaited (callers outside the Worker keep their old behaviour)",async t=>{
 const f=botCenterFixture();t.after(()=>f.sql.close());const real=globalThis.fetch;t.after(()=>{globalThis.fetch=real});
 globalThis.fetch=async u=>new Response((HR_LAW_SOURCES.find(x=>x.url===u)?.name??"")+" 修正日期：民國 115 年 09 月 30 日");
 await startLawUpdate(f.db,undefined,now);
 assert.ok((await officialUpdateStatus(f.db,"legal",later)).some(r=>r.success_at===now));
});

const row=(key,extra={})=>({key:"law:"+key,checked_at:"2026-12-14T02:00:00.000Z",success_at:"2026-12-14T02:00:00.000Z",error:"",revision:"2024-07-31",review_required:0,source_url:"",running:0,...extra});
function withTimers(){const timers=[],real={si:globalThis.setInterval,ci:globalThis.clearInterval};
 globalThis.setInterval=(fn,ms)=>{const t={fn,ms,live:true};timers.push(t);return t};globalThis.clearInterval=t=>{if(t)t.live=false};
 return {timers,restore(){globalThis.setInterval=real.si;globalThis.clearInterval=real.ci}}}
const pane=tree=>walk(tree).find(n=>n.type?.name==="SettingsPane").props;
test("UI: shows 更新中 again after re-entering a running update, polls every few seconds, and refreshes when done",async()=>{
 const T=withTimers(),host=new Host();let states=[row("labor",{running:1}),row("leave",{success_at:"2026-12-14T03:30:00.000Z"})];
 const posts=[];globalThis.hrTransport=async(url,opts)=>{if(opts?.method==="POST")posts.push(url);return url.endsWith("/legal-updates")?states:[]};
 try{
  const running=pane(await host.settle(HrLegalWatchSettings));
  assert.equal(running.running,true,"a fresh mount of the pane sees the running lease");
  assert.equal(running.busyLabel,"更新中…");assert.equal(running.actionDisabled,true);
  const timer=T.timers.find(t=>t.live);assert.ok(timer&&timer.ms>=3000&&timer.ms<=5000,"polls every 3-5 s");
  states=[row("labor",{checked_at:"2026-12-15T02:00:00.000Z"}),row("leave")];
  timer.fn();const idle=pane(await host.settle(HrLegalWatchSettings));
  assert.equal(idle.running,false,"stops showing 更新中 once the server lease is gone");
  assert.equal(T.timers.filter(t=>t.live).length,0,"polling stops when idle");assert.deepEqual(posts,[]);
 }finally{host.close();T.restore();delete globalThis.hrHost;delete globalThis.hrTransport}
});
test("UI: the header shows 最後更新 (latest success) with the schedule and the button on the same pane",async()=>{
 const host=new Host();globalThis.hrTransport=async url=>url.endsWith("/legal-updates")?[row("labor"),row("leave",{success_at:"2026-12-14T03:30:00.000Z"}),row("gender",{success_at:null})]:[];
 try{
  const p=pane(await host.settle(HrLegalWatchSettings));
  assert.equal(p.title,"人事法規");assert.equal(p.lastUpdate,"2026-12-14T03:30:00.000Z");
  assert.match(p.schedule,/每年 6 月 20 日、12 月 20 日 04:00（臺灣時間）自動更新/);assert.equal(p.actionLabel,"立即更新");
  const paneSource=read("src/runtime/modules/HrSettingsPane.tsx");
  assert.match(paneSource,/<span>\{schedule\}<\/span><span>最後更新：\{lastUpdate \? formatDateTime\(lastUpdate\) : "尚未更新"\}/);
  assert.match(read("src/runtime/modules/hr-settings.css"),/p\.cy-hrs-pane-meta \{[^}]*flex-direction: column;[^}]*color: var\(--cy-text\);/,"two lines, normal colour, not muted");
 }finally{host.close();delete globalThis.hrHost;delete globalThis.hrTransport}
});
test("UI: no proposals shows one compact line instead of an empty table",async()=>{
 const host=new Host();globalThis.hrTransport=async()=>[];
 try{
  const tree=await host.settle(LegalProposalsSection);
  assert.match(text(tree),/更新提案沒有待確認的更新提案/);
  assert.equal(walk(tree).filter(n=>n.type?.name==="SettingsTable").length,0,"no empty table");
 }finally{host.close();delete globalThis.hrHost;delete globalThis.hrTransport}
});
test("UI: all four panes use the header pattern and the background run; the status column is nowrap",()=>{
 for(const f of ["HrPayrollSettings","HrPhase2aSettings","HrLegalWatchSettings","HrBankDirectorySettings"]){
  const s=read(`src/runtime/modules/${f}.tsx`);
  assert.match(s,/lastUpdate=\{/,f);assert.match(s,/schedule=\{HR_OFFICIAL_UPDATE_SCHEDULE_HINT\}/,f);assert.match(s,/useOfficialUpdateRun\(/,f);assert.match(s,/running=\{run\.running\}/,f);
 }
 const legal=read("src/runtime/modules/HrLegalWatchSettings.tsx"),css=read("src/runtime/modules/hr-settings.css");
 assert.match(legal,/data-label="狀態" className=\{[^}]*"cy-hrs-nowrap"\}/);
 assert.match(legal,/className="cy-hrs-law-table"/);assert.match(legal,/<col className="cy-hrs-law-state-col"\/>/);
 assert.match(css,/td\.cy-hrs-nowrap\{white-space:nowrap/);assert.match(css,/\.cy-hrs-law-table th\{white-space:nowrap\}/);
 assert.match(css,/col\.cy-hrs-success-col\{width:1[0-9]{2}px\}/);
 assert.match(read("worker/index.ts"),/handleHrRoute\(request, env, requestId, ctx\)/);
});

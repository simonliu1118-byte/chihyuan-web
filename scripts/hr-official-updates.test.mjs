import test from "node:test";
import assert from "node:assert/strict";
import {compiled} from "./test-support/hr-ui-fixture.mjs";
import {botCenterFixture} from "./test-support/bot-center-fixture.mjs";
import {cywebCronTasks} from "../shared/cyweb-cron.ts";
import {HR_LAW_SOURCES,HR_DIRECT_LAW_SOURCES,HR_AGENT_LAW_SOURCES,HOLIDAY_DATASET} from "../shared/hr-official-updates.ts";
const {normalizeHolidays,holidayResource,lawRevision,updateHolidays,updateLaws,officialUpdateStatus,acknowledgeLaw}=await compiled("worker/hr/hr-official-updates.ts");
const {HrSettingsService}=await compiled("worker/hr/hr-settings-service.ts");
const now="2026-11-28T04:00:00.000Z",ctx={actor:1,now,requestId:"synthetic-official-update"};
const fixed=["01-01","02-28","04-04","04-05","05-01","09-28","10-10","10-25","12-25"];
const lunarNotes={
 2026:{"02-15":"小年夜","02-16":"農曆除夕","02-17":"春節","02-18":"春節","02-19":"春節","06-19":"端午節","09-25":"中秋節"},
 2027:{"02-04":"小年夜","02-05":"農曆除夕","02-06":"春節","02-07":"春節","02-08":"春節","06-09":"端午節","09-15":"中秋節"},
};
const dates2026=[...fixed,...Object.keys(lunarNotes[2026])].sort();
const dates2027=[...fixed,...Object.keys(lunarNotes[2027])].sort();
const governmentMakeup={2026:["02-20","04-06"],2027:["02-09","02-10","04-06"]};
function csv(year,dates){
 const lines=["西元日期,星期,是否放假,備註"];
 for(let n=Date.UTC(year,0,1);n<Date.UTC(year+1,0,1);n+=86400000){
  const d=new Date(n),md=d.toISOString().slice(5,10);
  const weekday=d.getUTCDay();
  const makeup=governmentMakeup[year].includes(md);
  const note=lunarNotes[year][md]??(md==="04-05"?"清明節":makeup?"補假":"");
  const off=dates.includes(md)||[0,6].includes(weekday)||makeup;
  lines.push(d.toISOString().slice(0,10).replaceAll("-","")+","+"日一二三四五六"[weekday]+","+(off?"2":"0")+","+note);
 }
 return lines.join("\n");
}
const url=y=>"https://www.dgpa.gov.tw/FileConversion?filename=synthetic.csv&name="+encodeURIComponent((y-1911)+"年中華民國政府行政機關辦公日曆表.csv");
const page=[2026,2027].map(y=>'<a href="'+url(y)+'">CSV</a>').join("");
const holidayFetcher=async u=>new Response(u===HOLIDAY_DATASET?page:u===url(2026)?csv(2026,dates2026):u===url(2027)?csv(2027,dates2027):"",{status:[HOLIDAY_DATASET,url(2026),url(2027)].includes(u)?200:404});
test("semiannual calendar gate is Taiwan 04:00 on June and December 20 only",()=>{
 for(const d of ["2026-06-19T20:00:00Z","2026-12-19T20:00:00Z","2027-06-19T20:00:00Z"])assert.equal(cywebCronTasks(Date.parse(d)).hrOfficialUpdates,true,d);
 for(const d of ["2026-06-20T20:00:00Z","2026-06-19T20:05:00Z","2026-12-19T19:55:00Z","2027-01-01T20:00:00Z","2026-07-01T20:00:00Z"])assert.equal(cywebCronTasks(Date.parse(d)).hrOfficialUpdates,false,d);
});
test("complete calendar checks actual statutory dates and excludes makeup/ordinary weekend days",()=>{
 for(const [year,dates] of [[2026,dates2026],[2027,dates2027]]){
  const result=normalizeHolidays(csv(year,dates),year);
  assert.deepEqual(result.map(r=>r.date.slice(5)),dates);
  assert.equal(result.length,16);
  assert(!result.some(r=>governmentMakeup[year].includes(r.date.slice(5))));
 }
 assert.equal(holidayResource(page,2027),url(2027));
 assert.throws(()=>holidayResource(page,2028),/尚未公布/);
 assert.throws(()=>normalizeHolidays(csv(2026,dates2026).split("\n").slice(0,-1).join("\n"),2026),/不完整/);
 assert.throws(()=>normalizeHolidays(csv(2026,dates2026.filter(x=>x!=="12-25")),2026),/不一致/);
 assert.throws(()=>normalizeHolidays(csv(2027,dates2027).replace("20270208,一,2,春節","20270208,一,2,補假"),2027),/春節日期不完整/);
});
test("import preserves manual edits and deletions, duplicate schedule does not fetch, failed year keeps data",async t=>{
 const f=botCenterFixture();t.after(()=>f.sql.close());const settings=new HrSettingsService(f.db);
 await settings.saveHoliday({date:"2026-12-25",name:"人工名稱",note:"保留備註"},ctx);
 await settings.saveHoliday({date:"2027-01-01",name:"人工刪除"},ctx);await settings.deleteHoliday("2027-01-01",ctx);
 const result=await updateHolidays(f.db,now,1,holidayFetcher,"2026-12-20");
 assert.ok(result.every(r=>r.ok),JSON.stringify(result));
 assert.deepEqual({...f.sql.prepare("SELECT name,note,source FROM hr_holidays WHERE date='2026-12-25'").get()},{name:"人工名稱",note:"保留備註",source:"manual"});
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_holidays WHERE date='2027-01-01'").get().n,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_holidays WHERE date='2027-12-25' AND source='official'").get().n,1);
 await updateHolidays(f.db,now,1,async()=>{throw Error("must not fetch")},"2026-12-20");
 const before=f.sql.prepare("SELECT COUNT(*) n FROM hr_holidays").get().n;
 await updateHolidays(f.db,"2026-11-29T04:00:00Z",1,async()=>new Response("bad",{status:503}));
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hr_holidays").get().n,before);
 assert.ok((await officialUpdateStatus(f.db,"holidays")).every(r=>r.error&&r.success_at===now));
});
test("legal revision dates, failure retains baseline, duplicate period, review flag persists",async t=>{
 assert.equal(lawRevision("<td>勞動基準法</td><td>修正日期：</td><td>民國 113 年 07 月 31 日</td>","勞動基準法"),"2024-07-31");
 assert.throws(()=>lawRevision("網站錯誤","勞動基準法"));
 const f=botCenterFixture();t.after(()=>f.sql.close());let count=0;
 const at=d=>async u=>{count++;const s=HR_LAW_SOURCES.find(x=>x.url===u);return new Response(s.name+" 修正日期：民國 "+d)};
 const transport=at("115 年 09 月 30 日"),direct=rows=>rows.filter(r=>HR_DIRECT_LAW_SOURCES.some(s=>"law:"+s.key===r.key));
 assert.ok((await updateLaws(f.db,now,transport,"2026-12-20")).every(r=>r.ok));
 assert.equal(count,HR_DIRECT_LAW_SOURCES.length,"勞動部 sources are never fetched directly");
 await updateLaws(f.db,now,transport,"2026-12-20");assert.equal(count,HR_DIRECT_LAW_SOURCES.length);
 let rows=await officialUpdateStatus(f.db,"legal");assert.equal(rows.length,HR_LAW_SOURCES.length);
 assert.ok(direct(rows).every(r=>r.review_required===0&&r.revision==="2026-09-30"),"first fetch is a baseline, not a review item");
 const changed=await updateLaws(f.db,"2026-11-28T05:00:00.000Z",at("115 年 12 月 02 日"));
 assert.ok(changed.filter(r=>HR_DIRECT_LAW_SOURCES.some(s=>"law:"+s.key===r.key)).every(r=>r.message==="修正日期異動，待核對"));
 rows=direct(await officialUpdateStatus(f.db,"legal"));assert.ok(rows.every(r=>r.review_required===1&&r.revision==="2026-12-02"));
 await updateLaws(f.db,"2026-11-29T04:00:00Z",async()=>new Response("blocked",{status:403}));
 assert.ok(direct(await officialUpdateStatus(f.db,"legal")).every(r=>r.error&&r.revision==="2026-12-02"&&r.review_required===1));
 await acknowledgeLaw(f.db,"law:labor",1);
 const after=direct(await officialUpdateStatus(f.db,"legal"));
 assert.equal(after.find(r=>r.key==="law:labor").review_required,0);
 assert.ok(after.filter(r=>r.key!=="law:labor").every(r=>r.review_required===1));
 await assert.rejects(acknowledgeLaw(f.db,"holiday:2026",1));
});
test("law revision parser accepts the 勞動部 page shapes and rejects wrong pages",()=>{
 const n="僱用部分時間工作勞工應行注意事項";
 for(const [html,want] of [
  ["<td>修正日期：</td><td>中華民國 112 年 6 月 14 日</td>","2023-06-14"],
  ["<span>修正日期</span><span>民國112年06月14日</span>","2023-06-14"],
  ["<li>修正日期：113/07/31</li>","2024-07-31"],
  ["<li>發布日期：民國 100 年 1 月 2 日</li>","2011-01-02"],
  ["<li>發布日期：民國 100 年 1 月 2 日</li><li>修正日期：民國 105 年 3 月 4 日</li>","2016-03-04"],
 ])assert.equal(lawRevision("<html><script>var x=1</script><h1>"+n+"</h1>"+html+"</html>",n),want,html);
 assert.throws(()=>lawRevision("<h1>其他法規</h1>修正日期：民國 112 年 6 月 14 日",n),/名稱不符/);
 assert.throws(()=>lawRevision("<h1>"+n+"</h1> 沒有日期",n),/無法辨識/);
 assert.throws(()=>lawRevision("<h1>"+n+"</h1>修正日期：民國 112 年 2 月 31 日",n),/無效/);
});
test("transport errors are Chinese; the manual concept is gone",async()=>{
 const {readFileSync}=await import("node:fs");
 const ui=readFileSync("src/runtime/modules/HrLegalWatchSettings.tsx","utf8"),w=readFileSync("worker/hr/hr-official-updates.ts","utf8");
 assert.doesNotMatch(ui,/需手動檢查|待人工核對/);assert.doesNotMatch(w,/待人工核對/);assert.match(w,/官方網站逾時沒有回應/);assert.match(w,/無法連線官方網站/);
 assert.deepEqual(HR_AGENT_LAW_SOURCES.map(s=>s.key).sort(),["disaster","part-time"]);
});

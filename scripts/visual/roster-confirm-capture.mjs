import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
import {classifyRoster} from "../../shared/hr-roster.ts";
const out=process.argv[2]??"artifacts/roster",port=Number(process.env.PORT??4217),base="http://127.0.0.1:"+port+"/scripts/visual/roster-confirm.html";
mkdirSync(out,{recursive:true});
const month="2026-12",names=["林志明","陳可富","賴宥丞","潘彥伶","劉祐均","王麗媛","吳紹瑜","許莉欣"],titles=["店長","門市","門市","門市","門市","業務","美編","包貨"];
const employees=names.map((name,i)=>({id:i+1,employee_no:String(3001+i),name,job_title_id:i,job_title_name:titles[i],roster_sort:i,employment_type:i===4||i===7?"casual":"full",schedule_mode:i===7?"hours":"shift",skip_roster_checks:i===0?1:0,hire_date:"2021-07-01",termination_date:null}));
const shifts=[["早","早班"],["晚","晚班"],["日","日班"],["A","A 班"],["B","B 班"],["C","C 班"]].map(([code,name],i)=>({id:i+1,code,name,is_active:1,normal_minutes:i<3?480:240}));
const leaveTypes=[["特","特休"],["事","事假"],["病","普通傷病假"],["國","國定假日休"],["補","補休"]].map(([code,name],i)=>({id:i+1,code,name,is_active:1}));
const builds=new Map();
function build(month){if(builds.has(month))return builds.get(month);
const dates=Array.from({length:new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).getUTCDate()},(_,i)=>month+"-"+String(i+1).padStart(2,"0"));
const days=[];
for(const e of employees)for(const [i,d] of dates.entries()){
 const dow=new Date(d+"T00:00:00Z").getUTCDay();
 const off=(dow+e.id)%7<2;
 if(e.id===8){days.push(off?{kind:"off",off_mark:"x"}:{kind:"hours",hours:4});}
 else if(e.id===4&&d===month+"-18")days.push({kind:"leave",leave_type_id:1});
 else if(d===month+"-25"&&e.id%3===0)days.push({kind:"leave",leave_type_id:4});
 else days.push(off?{kind:"off",off_mark:"slash"}:{kind:"shift",shift_type_id:dow===0||dow===6?3:(e.id%2?1:2)});
 Object.assign(days.at(-1),{employee_id:e.id,work_date:d,rest_label:null,shift_type_id:days.at(-1).shift_type_id??null,leave_type_id:days.at(-1).leave_type_id??null,off_mark:days.at(-1).off_mark??null,hours:days.at(-1).hours??null,marker:null,note:""});
}
const classification={};
for(const e of employees){const input=dates.map(d=>{const r=days.find(x=>x.employee_id===e.id&&x.work_date===d);return r.kind==="off"?{date:d,kind:"off",offMark:r.off_mark==="x"?"x":"slash",minutes:0}:r.kind==="shift"?{date:d,kind:"shift",minutes:480}:r.kind==="hours"?{date:d,kind:"hours",minutes:240}:{date:d,kind:"leave",minutes:0}});
 classification[e.id]=classifyRoster(input,null,{anchorMonday:"2026-09-28",employmentType:e.employment_type,skipChecks:e.skip_roster_checks===1,scheduleMode:e.schedule_mode,classificationMonth:month});}
const rules="1.早班 09:00-17:30 (13:00-13:30休息)　晚班 12:30-21:00 (16:30-17:00休息)　週日 10:30-19:00 (14:30-15:00休息)\n  A班 09:00-13:00　B班 13:00-17:00　C班 17:00-21:00\n2.每周休假 2 天，請於每月 20 日前畫休。休假原則上以婚喪喜慶、看病、考試等優先，如有上述需求請告知店長。\n3.遲到超過 5 分鐘，以分鐘為單位不計薪，且扣除當月全勤。\n4.事假、特休須至少兩日前提出，未告知且未出勤者，事假以曠職論處，特休以事假論處。\n5.病假請於上班前 30 分鐘前提出，並於隔日起算 7 天內提供看診收據或診斷診明 (藥袋不可)，若無證明以事假論處。";
const noteItems=[{prefix:"月會:",text:"12/28"},{prefix:"盤點:",text:"12/8-12/11"},{prefix:null,text:"國定假日: 12/25行憲紀念日"},{prefix:null,text:"12/31單人上班，元旦1/1當天店休"}];
const store={id:1,name:"高雄門市",cycle_anchor_date:"2026-09-28",rules_template:""};
const roster={classificationContext:{start:dates[0],end:dates.at(-1),asOf:dates[0],previousRegular:{}},leaveForms:month==="2026-12"?[{employee_id:4,work_date:"2026-12-18",whole_day:1,minutes:480,code:"特",batch_id:"11111111-1111-1111-1111-111111111111"}]:[],store,month,bounds:{start:dates[0],finish:dates.at(-1),first:dates[0],end:dates.at(-1)},employees,shifts,leaveTypes,holidays:[{date:"2026-12-25",name:"行憲紀念日"}],days,classification,staffing:{},actualHours:{},notes:"",rules,noteItems,legacyNotes:"",ruleDefault:process.env.RULEDIFF?rules.replace("5 天","7 天")+"\n6.新規定示範":rules,employeeNotes:{"3":"12/15 起支援台南店"},approvals:[]};

const built={days,classification,roster};builds.set(month,built);return built}
const {days,classification,roster}=build(month);const {rules,store,noteItems}=roster;
const state={confirmed:false};
const snapshot=days.map(d=>({employee_id:d.employee_id,work_date:d.work_date,kind:d.kind,off_mark:d.off_mark,shift_type_id:d.shift_type_id,leave_type_id:d.leave_type_id,hours:d.hours,start_time:null,end_time:null,marker:null,store_support:0}));
const original=JSON.parse(JSON.stringify(days));
// 確認之後的異動：改班別、請假、刪除、新增
const touch=(id,d,patch)=>{const x=days.find(r=>r.employee_id===id&&r.work_date===d);Object.assign(x,patch)};
const applyChanges=()=>{
 touch(2,"2026-12-09",{kind:"shift",shift_type_id:3,off_mark:null});
 touch(3,"2026-12-10",{kind:"leave",leave_type_id:2,shift_type_id:null,off_mark:null});
 touch(4,"2026-12-14",{kind:"shift",shift_type_id:6,off_mark:null});
 touch(6,"2026-12-15",{kind:"off",off_mark:"slash",shift_type_id:null});
 const gone=days.findIndex(r=>r.employee_id===5&&r.work_date==="2026-12-11");if(gone>=0)days.splice(gone,1);
};
const confirmation=()=>state.confirmed?{confirmed:true,confirmedAt:"2026-12-01T02:00:00Z",confirmedBy:"林志明"}:{confirmed:false,confirmedAt:null,confirmedBy:null};
const changedKeys=()=>{const cur=new Map(days.map(x=>[x.employee_id+"|"+x.work_date,JSON.stringify([x.kind,x.off_mark,x.shift_type_id,x.leave_type_id])]));const old=new Map(snapshot.map(x=>[x.employee_id+"|"+x.work_date,JSON.stringify([x.kind,x.off_mark,x.shift_type_id,x.leave_type_id])]));return [...new Set([...cur.keys(),...old.keys()])].filter(k=>cur.get(k)!==old.get(k))};
function selfRoster(){return state.confirmed?{confirmed:true,month,storeName:store.name,confirmedAt:"2026-12-01T02:00:00Z",anchorDate:store.cycle_anchor_date,
 employees:employees.map(e=>({id:e.id,name:e.name,jobTitle:e.job_title_name,scheduleMode:e.schedule_mode,skipChecks:e.skip_roster_checks})),days,shifts,leaveTypes,holidays:roster.holidays,
 labels:Object.fromEntries(Object.entries(classification).map(([id,r])=>[id,r.labels])),staffing:{},rules,noteItems,changed:changedKeys()}:{confirmed:false,month,storeName:store.name}}
function respond2(url,method){const p=new URL(url).pathname;
 if(p.endsWith("/hr/me/roster"))return selfRoster();
 if(p.endsWith("/hr/me"))return {bound:true,employee:{employee_no:"3001",name:"林志明",status:"active",gender:null,birth_date:null,mobile:null,phone:null,mailing_address:null,registered_address:null,hire_date:"2025-01-01",seniority_start_date:"2025-01-01",employment_type:"full",schedule_mode:"shift",nationalIdMasked:null,store_name:"高雄門市",job_title:"店長"},contacts:[],statusChanges:[],salaries:[],insurance:null,payslips:[]};
 if(/\/rosters\/\d+\/\d{4}-\d\d\/close$/.test(p))return {closed:false,blockers:[]};
 if(/\/leave-requests\/[0-9a-f-]+\/cancel-plan$/.test(p))return {days:[{date:"2026-12-18",restores:true,defaultLabel:"晚班"}],shifts:shifts.filter(x=>x.id<=3).map(x=>({id:x.id,code:x.code,name:x.name})),scheduleMode:"shift",employmentType:"full"};
 const rm=/\/rosters\/\d+\/(\d{4}-\d\d)$/.exec(p);
 if(rm){
  const m=rm[1],dec=m===month,b=build(m);
  if(method==="PUT")return {saved:true,changedDays:1,roster:{...roster,confirmation:confirmation(),snapshot:state.confirmed?snapshot:[],monthClose:{closed:false,closedAt:null,closedBy:null}}};
  return {...b.roster,days:b.days,monthClose:{closed:false,closedAt:null,closedBy:null},confirmation:dec?confirmation():{confirmed:false,confirmedAt:null,confirmedBy:null},snapshot:dec&&state.confirmed?snapshot:[]};
 }
 if(p.endsWith("/settings/stores"))return [store];
 if(p.endsWith("/settings/leave-types"))return leaveTypes;
 if(p.includes("/settings/holidays"))return roster.holidays;
 return {employees:[]};
}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
 await page.route("**/api/business/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:respond2(r.request().url(),r.request().method())})}));
 await page.route(/^http:\/\/127\.0\.0\.1:\d+\/api\/(?!business)/,r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:{}})}));
 await page.clock.setFixedTime(new Date("2026-12-05T10:00:00+08:00"));
 page.on("console",m=>{if(m.type()==="error")console.log("C",m.text().slice(0,200))});page.on("pageerror",e=>console.log("E",e.message.slice(0,300)));
 const shot=async(name)=>{await delay(500);await page.screenshot({path:out+"/"+name+".png",fullPage:true})};
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:width>600?1000:844});
  // 1 確認前
  state.confirmed=false;await page.goto(base);await page.waitForSelector(".hr-roster-table",{timeout:20000});await shot("1-before-confirm-"+width);
  // 2 確認後，鎖定檢視、紅字
  state.confirmed=true;applyChanges();await page.goto(base);await page.waitForSelector(".hr-roster-changed",{timeout:20000});await shot("2-locked-red-"+width);
  // 3 班表異動：編輯、原排、原因對話框
  await page.getByRole("button",{name:"班表異動"}).click();await delay(300);
  await page.locator("#hr-roster-2-2026-12-09").click();await delay(500);await page.getByRole("dialog").screenshot({path:out+"/4-red-cell-dialog-"+width+".png"});
  await page.getByRole("button",{name:"套用",exact:true}).click();await delay(400);
  await shot("3-amend-edit-"+width);
  await page.getByRole("button",{name:"儲存異動"}).click();await delay(500);await page.screenshot({path:out+"/3-amend-reason-dialog-"+width+".png"});
  await page.getByRole("dialog").getByRole("button",{name:"取消"}).click();
  await page.getByRole("button",{name:"取消異動"}).click();await delay(300);await page.getByRole("dialog").getByRole("button",{name:"放棄異動"}).click().catch(()=>{});
  // 已送出假單的格子、銷假的改為
  await page.goto(base);await page.waitForSelector(".hr-roster-changed",{timeout:20000});
  await page.getByRole("button",{name:"班表異動"}).click();await delay(300);
  await page.locator("#hr-roster-4-2026-12-18").click();await delay(500);await page.getByRole("dialog").screenshot({path:out+"/7-formed-leave-dialog-"+width+".png"});
  await page.getByRole("button",{name:"查看／補填假單"}).click();await delay(800);await page.screenshot({path:out+"/8-cancel-replacement-"+width+".png"});
  await page.keyboard.press("Escape");await delay(300);
  // 月結鎖定：本月（12 月，今天 12/5）隱藏，已結束的上個月顯示
  await page.goto(base);await page.waitForSelector(".hr-roster-table",{timeout:20000});await delay(400);
  await page.locator(".hr-roster-bar").screenshot({path:out+"/9-month-close-hidden-current-"+width+".png"});
  await page.locator('[aria-label="班表月份"] .cy-month-arrow').first().click();await delay(800);
  await page.locator(".hr-roster-bar").screenshot({path:out+"/9-month-close-visible-past-"+width+".png"});
 // 5 我的資料 班表
  for(const confirmed of [true,false]){
   state.confirmed=confirmed;await page.goto(base.replace("roster-confirm.html","roster-confirm.html?view=profile"));
   await page.getByRole("tab",{name:"班表"}).or(page.getByRole("button",{name:"班表"})).first().click();await delay(800);
   await shot((confirmed?"5-profile-roster-confirmed-":"6-profile-roster-unconfirmed-")+width);
  }
 }
 await browser.close();vite.kill();process.exit(0);
}catch(e){console.log("FAIL",e.message);vite.kill();process.exit(1)}

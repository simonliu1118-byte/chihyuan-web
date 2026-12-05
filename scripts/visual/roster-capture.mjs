import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
import {classifyRoster} from "../../shared/hr-roster.ts";
const out=process.argv[2]??"artifacts/roster",port=Number(process.env.PORT??4181),base="http://127.0.0.1:"+port+"/scripts/visual/roster.html";
mkdirSync(out,{recursive:true});
const month="2026-12",names=["林志明","陳可富","賴宥丞","潘彥伶","劉祐均","王麗媛","吳紹瑜","許莉欣"],titles=["店長","門市","門市","門市","門市","業務","美編","包貨"];
const employees=names.map((name,i)=>({id:i+1,employee_no:String(3001+i),name,job_title_id:i,job_title_name:titles[i],roster_sort:i,employment_type:i===4||i===7?"casual":"full",schedule_mode:i===7?"hours":"shift",skip_roster_checks:i===0?1:0,hire_date:"2021-07-01",termination_date:null}));
const shifts=[["早","早班"],["晚","晚班"],["日","日班"],["A","A 班"],["B","B 班"],["C","C 班"]].map(([code,name],i)=>({id:i+1,code,name,is_active:1,normal_minutes:i<3?480:240}));
const leaveTypes=[["特","特休"],["事","事假"],["病","普通傷病假"],["國","國定假日休"],["補","補休"]].map(([code,name],i)=>({id:i+1,code,name,is_active:1}));
const dates=Array.from({length:31},(_,i)=>month+"-"+String(i+1).padStart(2,"0"));
const days=[];
for(const e of employees)for(const [i,d] of dates.entries()){
 const dow=new Date(d+"T00:00:00Z").getUTCDay();
 const off=(dow+e.id)%7<2;
 if(e.id===8){days.push(off?{kind:"off",off_mark:"x"}:{kind:"hours",hours:4});}
 else if(e.id===4&&d==="2026-12-18")days.push({kind:"leave",leave_type_id:1});
 else if(d==="2026-12-25"&&e.id%3===0)days.push({kind:"leave",leave_type_id:4});
 else days.push(off?{kind:"off",off_mark:"slash"}:{kind:"shift",shift_type_id:dow===0||dow===6?3:(e.id%2?1:2)});
 Object.assign(days.at(-1),{employee_id:e.id,work_date:d,rest_label:null,shift_type_id:days.at(-1).shift_type_id??null,leave_type_id:days.at(-1).leave_type_id??null,off_mark:days.at(-1).off_mark??null,hours:days.at(-1).hours??null,marker:null,note:""});
}
const classification={};
for(const e of employees){const input=dates.map(d=>{const r=days.find(x=>x.employee_id===e.id&&x.work_date===d);return r.kind==="off"?{date:d,kind:"off",offMark:r.off_mark==="x"?"x":"slash",minutes:0}:r.kind==="shift"?{date:d,kind:"shift",minutes:480}:r.kind==="hours"?{date:d,kind:"hours",minutes:240}:{date:d,kind:"leave",minutes:0}});
 classification[e.id]=classifyRoster(input,null,{anchorMonday:"2026-09-28",employmentType:e.employment_type,skipChecks:e.skip_roster_checks===1,scheduleMode:e.schedule_mode,classificationMonth:month});}
const rules="1.早班 09:00-17:30 (13:00-13:30休息)　晚班 12:30-21:00 (16:30-17:00休息)　週日 10:30-19:00 (14:30-15:00休息)\n  A班 09:00-13:00　B班 13:00-17:00　C班 17:00-21:00\n2.每周休假 2 天，請於每月 20 日前畫休。休假原則上以婚喪喜慶、看病、考試等優先，如有上述需求請告知店長。\n3.遲到超過 5 分鐘，以分鐘為單位不計薪，且扣除當月全勤。\n4.事假、特休須至少兩日前提出，未告知且未出勤者，事假以曠職論處，特休以事假論處。\n5.病假請於上班前 30 分鐘前提出，並於隔日起算 7 天內提供看診收據或診斷診明 (藥袋不可)，若無證明以事假論處。";
const noteItems=[{prefix:"月會:",text:"12/28"},{prefix:"盤點:",text:"12/8-12/11"},{prefix:null,text:"國定假日: 12/25行憲紀念日"},{prefix:null,text:"12/31單人上班，元旦1/1當天店休"}];
const store={id:1,name:"高雄門市",cycle_anchor_date:"2026-09-28",rules_template:""};
const roster={classificationContext:{start:"2026-11-16",end:"2027-01-17",asOf:"2026-11-30",previousRegular:{}},leaveForms:[],store,month,bounds:{start:"2026-11-30",finish:"2027-01-10",first:"2026-12-01",end:"2026-12-31"},employees,shifts,leaveTypes,holidays:[{date:"2026-12-25",name:"行憲紀念日"}],days,classification,staffing:{},actualHours:{},notes:"",rules,noteItems,legacyNotes:"",ruleDefault:process.env.RULEDIFF?rules.replace("5 天","7 天")+"\n6.新規定示範":rules,employeeNotes:{"3":"12/15 起支援台南店"},approvals:[]};
function respond(url){const p=new URL(url).pathname;
 if(p.endsWith("/settings/stores"))return [store];
 if(p.endsWith("/settings/leave-types"))return leaveTypes;
 if(p.includes("/settings/holidays"))return roster.holidays;
 if(/\/rosters\/\d+\/\d{4}-\d\d$/.test(p))return roster;
 return {employees:[]};
}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
 await page.route("**/api/business/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:respond(r.request().url())})}));
 await page.clock.setFixedTime(new Date("2026-12-05T10:00:00+08:00"));
 page.on("console",m=>console.log("C",m.text().slice(0,200)));page.on("pageerror",e=>console.log("E",e.message.slice(0,300)));await page.goto(base);await page.waitForSelector(".hr-roster-table",{timeout:15000}).catch(async()=>{await page.screenshot({path:out+"/fail.png"});throw Error("nosel")});await delay(500);
 if(process.env.AUDIT_DIR){
  const A=process.env.AUDIT_DIR;
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:width>600?1000:844});await delay(500);
   await page.locator("#hr-roster-3-2026-12-09").click();await delay(500);
   await page.screenshot({path:A+"/final-roster-cell-"+width+".jpg",type:"jpeg",quality:85});
   await page.keyboard.press("Escape");await delay(400);
   await page.getByRole("button",{name:"人員設定"}).click();await delay(500);
   await page.screenshot({path:A+"/final-roster-staff-"+width+".jpg",type:"jpeg",quality:85});
   await page.getByRole("dialog").getByRole("button",{name:"取消"}).click();await delay(400);
  }
  await browser.close();vite.kill();process.exit(0);
 }
 await page.screenshot({path:out+"/desktop.png",fullPage:true});
 if(process.env.POLISH){
  await page.getByRole("button",{name:/排班門市/}).click();await delay(400);await page.screenshot({path:out+"/store-popover.png",clip:{x:0,y:0,width:1440,height:420}});
  await page.keyboard.press("Escape");await delay(300);
  await page.getByRole("button",{name:/^2026年12月/}).click();await delay(400);await page.screenshot({path:out+"/month-popover.png",clip:{x:0,y:0,width:1440,height:420}});
  await page.keyboard.press("Escape");await delay(300);
  await page.screenshot({path:out+"/toolbar.png",clip:{x:0,y:0,width:1440,height:160}});
  await page.locator(".hr-roster-text-grid").screenshot({path:out+"/notes.png"});
  await page.locator(".hr-roster-table tbody tr").nth(3).screenshot({path:out+"/row-tok.png"});
  await page.setViewportSize({width:390,height:844});await delay(400);await page.screenshot({path:out+"/phone.png",fullPage:true});
  await page.getByRole("button",{name:/^2026年12月/}).click();await delay(400);await page.screenshot({path:out+"/phone-month.png",clip:{x:0,y:0,width:390,height:420}});
  await page.keyboard.press("Escape");
  await page.setViewportSize({width:1440,height:1000});await delay(300);
  await page.evaluate(()=>window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({media:"print"});await delay(300);
  await page.screenshot({path:out+"/print-preview.png",fullPage:true});
  await page.pdf({path:out+"/print.pdf",format:"A4",landscape:true,printBackground:true,preferCSSPageSize:true});
  await browser.close();process.exit(0);
 }
 if(process.env.DIALOGS){
  await page.locator("#hr-roster-3-2026-12-09").click();await delay(400);await page.getByRole("dialog").screenshot({path:out+"/cell.png"});
  await page.keyboard.press("Escape");await delay(300);
  await page.getByRole("button",{name:"人員設定"}).click();await delay(400);await page.getByRole("dialog").screenshot({path:out+"/staff.png"});
  await page.keyboard.press("Escape");await delay(300);
  await page.setViewportSize({width:390,height:844});await delay(400);await page.screenshot({path:out+"/phone.png",fullPage:true});
  await page.setViewportSize({width:1440,height:1000});await delay(300);
 }
 await page.evaluate(()=>window.dispatchEvent(new Event("beforeprint")));
 await page.emulateMedia({media:"print"});
 await page.pdf({path:out+"/print.pdf",format:"A4",landscape:true,printBackground:true,preferCSSPageSize:true});
 await browser.close();
}finally{vite.kill()}

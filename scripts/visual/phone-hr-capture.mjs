// 人事手機版面截圖。node scripts/visual/phone-hr-capture.mjs <輸出目錄>（ONLY=view,view；SCALE）
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/phone-hr",port=4234,origin="http://127.0.0.1:"+port,base=origin+"/scripts/visual/phone-hr.html",scale=Number(process.env.SCALE??1);
mkdirSync(out,{recursive:true});
const employees=[{id:9,employee_no:"3001",name:"測試員工",store_id:1},{id:10,employee_no:"3002",name:"王小明",store_id:1}];
const punch=(in1,out1,in2,out2,note="")=>({in1,out1,in2,out2,revision:1,note});
const day=(n,o={})=>({date:"2026-11-"+String(n).padStart(2,"0"),schedule:{kind:"shift",code:"A",off_mark:null,rest_label:null,hours:null},punches:punch("09:00","12:30","13:30","17:30"),workedMinutes:450,lateMinutes:0,earlyMinutes:0,anomalies:[],overtime:null,overtimeSuggestion:{minutes:0,reason:""},...o});
const attendance={employeeId:9,storeId:1,monthClosed:false,overtimeWarnings:[],totals:{workedMinutes:9450,lateCount:1,lateMinutes:12,missingCard:1,absent:0,overtimeMinutes:90},days:[
 day(1,{schedule:{kind:"off",off_mark:"/",rest_label:"regular"},punches:null,workedMinutes:0}),day(2),day(3,{lateMinutes:12,punches:punch("09:12","12:30","13:30","17:30","公車誤點")}),
 day(4,{punches:punch("09:00",null,null,"17:30"),anomalies:["缺卡"],workedMinutes:0}),day(5,{overtime:{minutes:90,settlement:"pay",revision:1},punches:punch("09:00","12:30","13:30","19:00"),workedMinutes:540}),
 day(6,{overtimeSuggestion:{minutes:60,reason:"延後下班"},punches:punch("09:00","12:30","13:30","18:30"),workedMinutes:510}),day(7,{schedule:{kind:"leave",code:"特"},punches:null,workedMinutes:0})]};
const T=(id,code,name,quota_days=null,quota_period=null)=>({id,code,name,quota_days,quota_period,is_active:1});
const types=[T(1,"特","特休"),T(2,"事","事假",14,"calendar_year"),T(3,"病","病假",30,"calendar_year"),T(4,"補","補休"),T(5,"家","家庭照顧假",7,"calendar_year")];
const sum=(id,no,name,o={})=>({id,employeeNo:no,name,storeId:1,employmentType:"full",annualRemainingMinutes:4800,used:{特:960,事:480,家:240},pending:0,comp:{balanceMinutes:480,advanceMinutes:0,advances:[],credits:[]},...o});
const entry=(id,date,type,o={})=>({id,batch_id:"b"+id,work_date:date,start_time:null,end_time:null,minutes:480,whole_day:1,reason:"家中有事",cancelled_at:null,cancel_reason:null,leave_type_id:type,advance_holiday_name:null,attachmentCount:0,attachmentIds:[],payroll_protection:null,...o});
const credit=(id,kind,o={})=>({id,kind,minutes:480,remainingMinutes:240,issuedOn:"2026-11-08",expiresOn:"2027-05-08",expired:false,expiringSoon:false,holidayName:null,...o});
const leave={closedMonths:["2026-10"],types,pending:[{work_date:"2026-11-20",leave_type_id:3}],
 records:[entry(3,"2026-11-24",1),entry(2,"2026-11-12",3,{start_time:"13:30",end_time:"17:30",minutes:240,whole_day:0,attachmentCount:1,attachmentIds:[1],reason:"感冒就醫",payroll_protection:"statutory"}),entry(1,"2026-10-05",5)],
 annual:[{id:1,periodStart:"2026-07-01",periodEnd:"2027-06-30",entitledMinutes:4800,carriedInDays:2,remainingMinutes:3840,expiredUnpaidMinutes:0,notifiedOn:"2026-07-01",partTime:false,overridden:false,basis:null},{id:2,periodStart:"2025-07-01",periodEnd:"2026-06-30",entitledMinutes:3360,carriedInDays:0,remainingMinutes:0,expiredUnpaidMinutes:480,notifiedOn:null,partTime:true,overridden:false,basis:null}],
 comp:{balanceMinutes:480,advanceMinutes:240,advances:[{holidayDate:"2026-12-25",holidayName:"行憲紀念日",outstandingMinutes:240}],credits:[credit(1,"overtime"),credit(2,"holiday",{holidayName:"國慶日",issuedOn:"2026-10-10",expiresOn:"2026-12-10",expiringSoon:true}),credit(3,"overtime",{issuedOn:"2026-04-02",expiresOn:"2026-10-02",expired:true})]}};
const line=(date,label,amount,kind="earning",minutes=null,detail="固定月薪")=>({date,label,amount,kind,minutes,detail});
const result={employeeId:9,month:"2026-11",payDate:"2026-12-05",gross:42800,deductions:1950,net:40850,employer:6100,attendanceAmount:2000,issues:[],
 ruleVersions:[{id:5,kind:"labor",source:"https://example.test/"},{id:6,kind:"health",source:"https://example.test/"}],nhiPolicyVersion:null,
 lines:[line("","本薪",38000),line("","全勤",2000),line("2026-11-05","平日延長工時",800,"earning",90,"時薪 158.33 × 1.34 × 1.5 小時"),line("","勞保",950,"deduction",null,"投保薪資 42,000 自付 20%"),line("","健保",1000,"deduction"),line("","勞退",2520,"employer")]};
const runs=[{id:11,status:"void",revision:2,reason:"補打卡後重算",updated_at:"2026-12-02 10:12",result}];
const corrections={entries:[{id:1,source_run_id:8,source_month:"2026-10",kind:"salary_topup",amount:1200,reference:"出勤紀錄核對",consent_reference:"",reason:"10 月加班漏計",revision:1,is_active:1,claimed:0},{id:2,source_run_id:7,source_month:"2026-09",kind:"salary_recovery",amount:500,reference:"津貼重複發放",consent_reference:"員工簽回單",reason:"追回",revision:1,is_active:1,claimed:1}],paidRuns:[{id:8,month:"2026-10",payDate:"2026-11-05",net:40000}]};
const legal=[{id:1,kind:"maternity",event_date:"2026-11-02",from_date:"2026-11-02",to_date:"2026-12-27",monthly_basis:42000,average_daily:1400,offsets_json:'{"2026-11":0}',reference:"出生證明",reason:"",is_active:1}];
const pay=(id,date,o={})=>({id,effective_date:date,payment_type:"monthly",base_amount:38000,net_guaranteed:0,attendance_amount:2000,reason:"年度調薪",created_by_name:"管理員",allowances:[{item_name:"職務津貼",amount:2000,is_regular:1}],...o});
const overview=[{id:9,employeeNo:"3001",name:"測試員工",storeId:1,storeName:"示範門市",jobTitle:"門市人員",status:"active",salaryRecords:[pay(2,"2026-03-01"),pay(1,"2025-07-01",{base_amount:35000,allowances:[],attendance_amount:0,reason:"到職"})]},{id:10,employeeNo:"3002",name:"王小明",storeId:1,storeName:"示範門市",jobTitle:"工讀",status:"active",salaryRecords:[pay(3,"2026-01-01",{payment_type:"hourly",base_amount:200,allowances:[],attendance_amount:0})]},{id:11,employeeNo:"3003",name:"新同事",storeId:1,storeName:"示範門市",jobTitle:null,status:"active",salaryRecords:[]}];
const bonus=(id,name,category,amount,status,o={})=>({id,batch_id:id,employee_id:id,employee_no:"300"+id,name,pay_date:"2026-11-"+(10+id),category,attribution_year:"2026",amount,note:"",status,result:{issues:[],net:amount-200,taxRegular:0,taxBonus:200,nhiPremium:0},...o});
const bonuses={nextCursor:null,items:[bonus(3,"測試員工","中秋獎金",6000,"draft"),bonus(2,"王小明","績效獎金",12000,"confirmed",{note:"第三季達標",result:{issues:["扣繳需核對"],net:0}}),bonus(1,"測試員工","端午獎金",5000,"paid")]};
const who=(id,name,o)=>({id,employeeNo:"300"+id,name,...o});
const supplement={units:["示範投保單位"],statement:{month:"2026-11",unit:"示範投保單位",income:285000,basis:252000,rate:2.11,premium:696,issues:[],payments:[who(1,"測試員工",{income:142000}),who(2,"王小明",{income:143000})],insured:[who(1,"測試員工",{profileId:21,basis:126000}),who(2,"王小明",{profileId:22,basis:126000})]}};
function data(p){
 if(p.endsWith("/attendance/anomalies"))return [{employeeId:9,employeeNo:"3001",name:"測試員工",date:"2026-11-04",anomalies:["缺卡"]},{employeeId:10,employeeNo:"3002",name:"王小明",date:"2026-11-09",anomalies:["遲到","缺卡"]}];
 if(p.endsWith("/attendance"))return attendance;if(p.endsWith("/attendance-corrections/capabilities"))return {stores:[{id:1,name:"示範門市"}]};
 if(p.endsWith("/attendance-corrections"))return employees.map((e,i)=>({employeeId:e.id,employee_no:e.employee_no,name:e.name,work_date:"2026-12-0"+(i+1),out1:"12:30",out2:i?null:"17:30",revision:1}));
 if(p.endsWith("/leave/summary"))return {year:2026,types,employees:[sum(9,"3001","測試員工",{pending:1,comp:leave.comp}),sum(10,"3002","王小明",{employmentType:"half"})]};
 if(p.endsWith("/leave"))return leave;if(p.endsWith("/settings/stores"))return [{id:1,name:"示範門市"}];
 if(/\/payroll\/runs\/\d+$/.test(p))return {id:12,employee_id:9,month:"2026-11",pay_date:"2026-12-05",status:"draft",revision:1,result};if(p.endsWith("/payroll/runs"))return runs;
 if(p.includes("/payroll/reviews/"))return [{work_date:"2026-11-09",kind:"holiday_shifted",reason:"門市協議調移",revision:1}];if(p.includes("/payroll/corrections/"))return corrections;if(p.includes("/payroll/legal-cases/"))return legal;
 if(p.endsWith("/employer-supplement"))return supplement;if(p.endsWith("/salary-overview"))return overview;if(p.includes("bonus"))return bonuses;if(p.endsWith("/employees"))return {items:employees,nextCursor:null};return [];}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port),"--strictPort"],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 const shot=async(width,view)=>{
  const page=await browser.newPage({viewport:{width,height:844},deviceScaleFactor:scale});page.setDefaultTimeout(4000);page.setDefaultNavigationTimeout(30000);
  page.on("pageerror",e=>console.log("E",view,e.stack.slice(0,500)));
  await page.route(origin+"/api/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:data(new URL(r.request().url()).pathname)})}));
  await page.goto(base+"?view="+view);await delay(1200);
  const save=async n=>{await page.screenshot({path:`${out}/${n}-${width}.png`,fullPage:true});const wide=await page.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,...[...document.querySelectorAll(".cy-ct")].map(x=>x.scrollWidth-x.clientWidth)]);if(wide.some(x=>x>0))console.log("橫向溢出",n,width,wide)};
  if(view==="supplement"){await page.getByLabel("公司投保單位").selectOption({index:1}).catch(()=>{});await delay(400);await page.getByRole("button",{name:/來源明細/}).click().catch(()=>console.log("沒有來源明細"));await delay(200)}
  if(view==="payroll"){await page.locator("details").evaluateAll(xs=>xs.forEach(x=>{x.open=true}));await delay(600)}
  await save(view);
  if(view==="leave"){await page.getByText("測試員工").first().click();await delay(600);await save("leave-person")}
  if(view==="attendance"&&width===390){await page.getByRole("button",{name:"異常清單"}).click();await delay(400);await page.screenshot({path:`${out}/anomalies-390.png`});await page.getByRole("button",{name:"關閉"}).click();
   const boxes=page.locator("input[data-clock]");await boxes.nth(4).fill("0905");await boxes.nth(4).press("Enter");console.log("打卡轉換",await boxes.nth(4).inputValue(),"下一格",await page.evaluate(()=>document.activeElement?.getAttribute("aria-label")))}
  if(width===390){for(const b of await page.locator(".cy-ct-toggle button").all())await b.click().catch(()=>{});await delay(300);await save(view+"-open")}
  await page.close();};
 const only=process.env.ONLY?.split(","),all=["attendance","corrections","leave","payroll","salary","bonus","supplement"].filter(v=>!only||only.includes(v));
 for(const width of [390,1440])for(let i=0;i<all.length;i+=3)await Promise.all(all.slice(i,i+3).map(v=>shot(width,v)));
 await browser.close();
}finally{vite.kill()}

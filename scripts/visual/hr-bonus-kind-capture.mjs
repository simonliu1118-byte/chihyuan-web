import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {createRequire} from "node:module";
import {emptyHrEmployeeProfile} from "../../shared/hr-employee-profile.ts";

/** 薪資項目性質 (V0.33.12): 薪資卡片、新增／修改薪資異動視窗、查看全部、每月薪資的本月加給。Synthetic data only. */
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const output=process.argv[2]??"docs/handoff/hr-bonus-kind-20261211";
const origin=process.env.VISUAL_ORIGIN??"http://127.0.0.1:4198";
const root="/api/business/hr";
mkdirSync(output,{recursive:true});
const mk=(id,no,name)=>({id,employee_no:no,name,status:"active",store_id:1,store_name:"示範門市",job_title_id:1,employment_type:"full",schedule_mode:"shift",roster_sort:0,skip_roster_checks:0});
const all=[mk(9,"3001","林小安"),mk(10,"3002","王小明")];
const base={member_id:null,nationalIdMasked:"A******000",gender:"女",birth_date:"1995-04-18",hire_date:"2024-07-01",seniority_start_date:"2024-07-01",
  mobile:"0900000000",phone:null,registered_address:"示範市示範路一號",mailing_address:"示範市示範路一號",note:"",revision:1,contacts:[],education:[],workHistory:[],
  statusChanges:[],assignmentChanges:[],seniorityExclusions:[],deletable:false,termination_date:null,termination_reason:null,profileDetails:emptyHrEmployeeProfile(),files:{}};
const al=(id,name,amount,regular=1)=>({item_type_id:id,item_name:name,amount,is_regular:regular});
const rec=(id,date,baseAmount,patch={})=>({id,effective_date:date,payment_type:"monthly",base_amount:baseAmount,net_guaranteed:0,attendance_amount:0,reason:"年度調薪",allowances:[],locked:false,lockedMonth:null,...patch});
const netSalaries=[
  rec(4,"2026-10-01",70000,{net_guaranteed:1,attendance_amount:2000,allowances:[al(1,"職務津貼",3513)],reason:"年度調薪，改為約定實領"}),
  rec(3,"2026-06-01",60000,{attendance_amount:2000,allowances:[al(1,"職務津貼",3468)],locked:true,lockedMonth:"2026-07",reason:"晉升"}),
  rec(2,"2025-07-01",52000,{locked:true,lockedMonth:"2026-07",reason:"試用轉正"}),
  rec(1,"2024-07-01",30000,{locked:true,lockedMonth:"2026-07",reason:"到職"})];
const plainSalaries=[rec(6,"2026-03-01",42000,{attendance_amount:1500,reason:"調薪"}),rec(5,"2024-07-01",38000,{locked:false,reason:"到職"})];
const details={9:{...all[0],...base,salaryRecords:netSalaries},10:{...all[1],...base,id:10,salaryRecords:plainSalaries}};
const itemsSeed=[
 {id:1,name:"職務津貼",is_active:1,kind:"allowance",used:true},{id:2,name:"伙食津貼",is_active:1,kind:"allowance",used:false},
 {id:3,name:"交通津貼",is_active:0,kind:"allowance",used:true},{id:4,name:"激勵獎金",is_active:1,kind:"bonus",used:true},
 {id:5,name:"年終獎金",is_active:1,kind:"bonus",used:false},{id:6,name:"2月加給",is_active:1,kind:"allowance",used:false}];
let items=[...itemsSeed];
const line=(label,amount,kind="earning",detail="")=>({date:"",label,amount,kind,detail});
const result={employeeId:9,month:"2026-12",payDate:"2027-01-05",gross:268513,deductions:4260,net:264253,employer:9000,attendanceAmount:2000,issues:[],ruleVersions:[],nhiPremium:1900,nhiBonusExtra:190000,
  lines:[line("本薪",70000),line("全勤",2000),line("職務津貼",3513),line("激勵獎金",190000,"earning","本月加給"),line("勞保",758,"deduction"),line("健保",940,"deduction"),line("所得稅扣繳",662,"deduction"),line("健保補充保費",1900,"deduction","依給付時身分、獎金年累計／兼職單次門檻及官方生效費率")]};
const monthRow={employeeId:9,employeeNo:"3001",name:"林小安",storeId:1,storeName:"示範門市",voidCount:0,hasSalary:true,
  run:{id:5,status:"draft",revision:1,payDate:"2027-01-05",gross:268513,deductions:4260,net:264253,issues:[],paidDays:null,reason:"2026/12 月薪",extraEarnings:[{itemTypeId:4,amount:190000}]}};
const bonusPage={items:[{id:1,batch_id:1,employee_id:9,employee_no:"3001",name:"林小安",amount:20000,note:"",pay_date:"2026-09-15",category:"中秋禮金",attribution_year:2026,status:"paid",
   result:{gross:20000,deductions:0,net:20000,taxRegular:0,taxBonus:0,bonusGross:20000,regularTaxable:0,nhiPremium:0,nhiIncome:20000,nhiUnitKey:"x",issues:[],profileId:1,taxRuleId:1,policyId:1}}],nextCursor:null,
 salaryRows:[{run_id:7,month:"2026-10",pay_date:"2026-11-25",status:"confirmed",item_type_id:4,item_name:"激勵獎金",amount:30000},{run_id:6,month:"2026-08",pay_date:"2026-09-05",status:"paid",item_type_id:4,item_name:"激勵獎金",amount:18000}],
 summary:{year:2026,cumulative:68000,threshold:293200}};
const browser=await chromium.launch(process.env.PW_CHANNEL?{channel:process.env.PW_CHANNEL}:{});
try{
  for(const width of [1440,390]){
    const page=await browser.newPage({viewport:{width,height:width===1440?980:900}});
    const errors=[];page.on("pageerror",e=>errors.push(e.stack?.split("\n").slice(0,4).join(" / ")??e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text())});
    await page.clock.setFixedTime(new Date("2026-12-11T12:00:00+08:00"));
    const fulfill=(route,data)=>route.fulfill({json:{ok:true,requestId:"synthetic",data}});
    await page.route(origin+root+"/**",async route=>{
      const request=route.request(),url=new URL(request.url()),path=url.pathname;
      if(path===root+"/employees")return fulfill(route,{items:all,nextCursor:null});
      const detail=/\/employees\/(\d+)$/.exec(path);if(detail&&request.method()==="GET")return fulfill(route,details[detail[1]]??details[9]);
      if(path.endsWith("/settings/salary-item-types"))return fulfill(route,items);
      if(path.endsWith("/settings/minimum-wages"))return fulfill(route,[{id:1}]);
      if(path===root+"/members")return fulfill(route,[]);
      if(path.endsWith("/annual-leave"))return fulfill(route,[]);
      if(path.endsWith("/leave"))return fulfill(route,{annual:[],pending:[],comp:{balanceMinutes:0,advances:[],credits:[]}});
      if(path.endsWith("/payroll/bonuses"))return fulfill(route,bonusPage);
      if(path.endsWith("/settings/stores"))return fulfill(route,[{id:1,name:"示範門市",is_active:1}]);
      if(path.endsWith("/settings/job-titles"))return fulfill(route,[{id:1,name:"門市助理"}]);
      if(path.endsWith("/salary-overview"))return fulfill(route,[]);
      if(path.includes("/payroll/corrections/"))return fulfill(route,{entries:[],paidRuns:[]});
      if(path===root+"/payroll/month")return fulfill(route,{month:"2026-12",rows:[monthRow]});
      if(path===root+"/payroll/runs/5")return fulfill(route,{id:5,employee_id:9,month:"2026-12",pay_date:"2027-01-05",status:"draft",revision:1,result,input:{extraEarnings:monthRow.run.extraEarnings}});
      return fulfill(route,[]);
    });
    await page.goto(origin+"/scripts/visual/hr-bonus-kind.html");
    const shot=name=>page.screenshot({path:output+"/"+name+"-"+width+".png",fullPage:false});
    const dialog=page.getByRole("dialog");
    const closeDialog=async()=>{await page.keyboard.press("Escape");await page.waitForFunction(()=>!document.querySelector("dialog[open]"));};
    // 1. 人事設定 → 薪資項目
    await page.getByRole("button",{name:"人事設定"}).click();
    await dialog.getByRole("button",{name:"薪資項目"}).click();
    await dialog.getByRole("table",{name:"薪資項目"}).waitFor();
    await shot("settings-items");
    await dialog.getByRole("button",{name:"顯示已停用"}).click();
    await dialog.getByText("交通津貼").waitFor();
    await shot("settings-items-disabled-shown");
    await dialog.getByRole("button",{name:"修改伙食津貼"}).click();
    await page.getByRole("dialog").last().getByText("修改薪資項目").waitFor();
    await shot("settings-item-edit");
    await page.getByRole("dialog").last().getByRole("button",{name:"取消"}).click();
    await closeDialog();
    // 2. 獎金卡
    await page.getByText("林小安").first().click();
    const bonus=()=>page.locator("article",{has:page.getByRole("heading",{name:/^獎金/})}).first();
    await bonus().getByText("年度累計 68,000／門檻 293,200").waitFor();
    await bonus().scrollIntoViewIfNeeded();
    await bonus().screenshot({path:output+"/bonus-card-"+width+".png"});
    await bonus().getByRole("button",{name:/查看全部/}).click();
    await page.getByRole("dialog").getByText("隨 2026/10 薪資發放").waitFor();
    await shot("bonus-all");
    await closeDialog();
    // 3. 每月薪資
    if(width<600)await page.getByRole("button",{name:"人事清單"}).click();
    await page.locator("button,[role=tab],a,option",{hasText:/^薪資$/}).first().click();
    await page.getByRole("button",{name:"每月薪資"}).click();
    await page.getByText("林小安").first().click();
    const extras=page.getByRole("region",{name:"本月加給"});
    await extras.waitFor({timeout:8000}).catch(async e=>{await page.screenshot({path:output+"/debug-"+width+".png"});console.log("PAGE ERRORS",errors);throw e;});
    await extras.scrollIntoViewIfNeeded();
    await extras.screenshot({path:output+"/extras-"+width+".png"});
    const options=await extras.getByRole("combobox").first().locator("option").allTextContents();
    assert.deepEqual(options,["年終獎金","激勵獎金"],"bonus-kind enabled items only, stroke order");
    await page.locator("details.cy-pay-more > summary").first().click();
    await page.getByText("健保補充保費").first().scrollIntoViewIfNeeded();
    await shot("payroll-premium");
    // 4. 沒有獎金性質項目
    items=items.filter(i=>i.kind!=="bonus");monthRow.run.extraEarnings=[];
    await page.reload();
    await page.getByText("林小安").first().click();
    if(width<600)await page.getByRole("button",{name:"人事清單"}).click();
    await page.locator("button,[role=tab],a,option",{hasText:/^薪資$/}).first().click();
    await page.getByRole("button",{name:"每月薪資"}).click();
    await page.getByText("林小安").first().click();
    await extras.getByText("尚未設定獎金性質的薪資項目，請先到人事設定新增（例如：激勵獎金）。").waitFor({timeout:8000});
    assert.equal(await extras.getByRole("button",{name:"＋ 新增"}).isDisabled(),true);
    await extras.screenshot({path:output+"/extras-empty-"+width+".png"});
    assert.deepEqual(errors,[],"no browser errors");
    await page.close();
    items=[...itemsSeed];monthRow.run.extraEarnings=[{itemTypeId:4,amount:190000}];
  }
}finally{await browser.close();}
console.log("hr bonus-kind captures saved to "+output);

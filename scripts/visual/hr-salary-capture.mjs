import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {createRequire} from "node:module";
import {emptyHrEmployeeProfile} from "../../shared/hr-employee-profile.ts";

/** 薪資改版 (V0.33.11): 薪資卡片、新增／修改薪資異動視窗、查看全部、每月薪資的本月加給。Synthetic data only. */
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const output=process.argv[2]??"docs/handoff/hr-salary-20261211";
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
const items=[{id:1,name:"職務津貼",is_active:1},{id:2,name:"伙食津貼",is_active:1},{id:3,name:"績效加給",is_active:1}];
const line=(label,amount,kind="earning",detail="")=>({date:"",label,amount,kind,detail});
const result={employeeId:9,month:"2026-12",payDate:"2027-01-05",gross:78513,deductions:3200,net:75313,employer:9000,attendanceAmount:2000,issues:[],ruleVersions:[],
  lines:[line("本薪",70000),line("全勤",2000),line("職務津貼",3513),line("績效加給",1500,"earning","本月加給"),line("勞健保自付額補貼（福利）",1498,"earning"),line("勞保",758,"deduction"),line("健保",940,"deduction")]};
const monthRow={employeeId:9,employeeNo:"3001",name:"林小安",storeId:1,storeName:"示範門市",voidCount:0,hasSalary:true,
  run:{id:5,status:"draft",revision:1,payDate:"2027-01-05",gross:78513,deductions:3200,net:75313,issues:[],paidDays:null,reason:"2026/12 月薪",extraEarnings:[{itemTypeId:3,amount:1500}]}};
const browser=await chromium.launch(process.env.PW_CHANNEL?{channel:process.env.PW_CHANNEL}:{});
try{
  for(const width of [1440,390]){
    const page=await browser.newPage({viewport:{width,height:width===1440?980:900}});
    const errors=[];page.on("pageerror",e=>errors.push(e.stack?.split("\n").slice(0,4).join(" / ")??e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text())});
    await page.clock.setFixedTime(new Date("2026-12-11T12:00:00+08:00"));
    const fulfill=(route,data)=>route.fulfill({json:{ok:true,requestId:"synthetic",data}});
    const writes=[];
    await page.route(origin+root+"/**",async route=>{
      const request=route.request(),url=new URL(request.url()),path=url.pathname;
      if(path===root+"/employees")return fulfill(route,{items:all,nextCursor:null});
      const detail=/\/employees\/(\d+)$/.exec(path);if(detail&&request.method()==="GET")return fulfill(route,details[detail[1]]);
      if(/\/salary-records/.test(path)&&request.method()!=="GET"){writes.push({method:request.method(),path,body:request.postDataJSON()});return fulfill(route,{saved:true});}
      if(path.endsWith("/settings/salary-item-types"))return fulfill(route,items);
      if(path.endsWith("/settings/minimum-wages"))return fulfill(route,[{id:1}]);
      if(path===root+"/members")return fulfill(route,[]);
      if(path.endsWith("/annual-leave"))return fulfill(route,[]);
      if(path.endsWith("/leave"))return fulfill(route,{annual:[],pending:[],comp:{balanceMinutes:0,advances:[],credits:[]}});
      if(path.endsWith("/payroll/bonuses"))return fulfill(route,{items:[],nextCursor:null});
      if(path.endsWith("/settings/stores"))return fulfill(route,[{id:1,name:"示範門市",is_active:1}]);
      if(path.endsWith("/settings/job-titles"))return fulfill(route,[{id:1,name:"門市助理"}]);
      if(path.endsWith("/salary-overview"))return fulfill(route,[]);
      if(path.includes("/payroll/corrections/"))return fulfill(route,{entries:[],paidRuns:[]});
      if(path===root+"/payroll/month")return fulfill(route,{month:"2026-12",rows:[monthRow]});
      if(path===root+"/payroll/runs/5")return fulfill(route,{id:5,employee_id:9,month:"2026-12",pay_date:"2027-01-05",status:"draft",revision:1,result,input:{extraEarnings:[{itemTypeId:3,amount:1500}]}});
      return fulfill(route,[]);
    });
    await page.goto(origin+"/scripts/visual/hr-employee-profile.html");
    const money=async(locator,text)=>{await locator.click();await page.keyboard.press("Control+A");await page.keyboard.type(text);};
    const shot=name=>page.screenshot({path:output+"/"+name+"-"+width+".png",fullPage:false});
    const card=()=>page.locator("article",{has:page.getByRole("heading",{name:/^薪資/})}).first();
    // 1. 薪資卡片：實領員工與一般員工
    await page.getByText("林小安").first().click();
    await card().waitFor();
    await card().getByText("目前 月薪 70,000＋全勤 2,000＋津貼 3,513").waitFor();
    assert.equal(await card().getByText("實領",{exact:true}).count(),1);
    assert.equal(await card().locator(".cy-hr-salary-lock").count(),3,"three locked rows among the four records shown (cards list up to five)");
    assert.equal(await card().getByRole("button",{name:"修改",exact:true}).count(),1);
    await card().scrollIntoViewIfNeeded();await card().screenshot({path:output+"/card-net-"+width+".png"});
    if(width<600)await page.getByRole("button",{name:"人事清單"}).click();
    await page.getByText("王小明").first().click();
    await card().getByText("目前 月薪 42,000＋全勤 1,500").waitFor();
    assert.equal(await card().getByText("實領",{exact:true}).count(),0);
    await card().screenshot({path:output+"/card-normal-"+width+".png"});
    // 2. 新增（勾選實領）
    if(width<600)await page.getByRole("button",{name:"人事清單"}).click();
    await page.getByText("林小安").first().click();
    await card().getByText("目前 月薪 70,000").waitFor();
    await card().getByRole("button",{name:"＋ 新增"}).click();
    const dialog=page.getByRole("dialog");
    await dialog.getByRole("button",{name:"新增",exact:true}).waitFor();
    assert.equal(await dialog.getByRole("button",{name:"刪除此筆"}).count(),0);
    assert.equal(await dialog.getByRole("button",{name:"關閉"}).count(),0,"no header ×");
    assert.equal(await dialog.getByText("本視窗為薪資設定異動").count(),0);
    await dialog.getByLabel("異動原因").fill("合成調薪");
    await money(dialog.getByLabel("本薪（元）"),"75000");
    await money(dialog.getByLabel("全勤獎金（元），0 為不適用"),"2500");
    assert.equal(await dialog.getByRole("checkbox",{name:/約定實領/}).isChecked(),true);
    await shot("dialog-new-net");
    await dialog.getByRole("button",{name:"新增",exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector("dialog[open]"));
    assert.deepEqual(writes.at(-1).body.allowances,[{itemTypeId:1,amount:3513,isRegular:true}]);
    assert.equal(writes.at(-1).body.netGuaranteed,true);assert.equal(writes.at(-1).body.attendanceAmount,2500);
    // 3. 修改（有刪除此筆）
    await card().getByRole("button",{name:"修改",exact:true}).click();
    await dialog.getByRole("button",{name:"刪除此筆"}).waitFor();
    await money(dialog.getByLabel("本薪（元）"),"72000");
    await shot("dialog-edit");
    await dialog.getByRole("button",{name:"取消"}).click();
    await page.waitForFunction(()=>!document.querySelector("dialog[open]"));
    // 4. 查看全部
    await card().getByRole("button",{name:/查看全部/}).click();
    await page.getByRole("dialog").getByText("起薪 月薪 30,000").waitFor();
    await shot("browse-all");
    await page.keyboard.press("Escape");
    await page.waitForFunction(()=>!document.querySelector("dialog[open]"));
    // 5. 每月薪資：本月加給
    if(width<600)await page.getByRole("button",{name:"人事清單"}).click();
    await page.locator("button,[role=tab],a,option",{hasText:/^薪資$/}).first().click();
    await page.getByRole("button",{name:"每月薪資"}).click();
    await page.getByText("林小安").first().click();
    await page.getByRole("region",{name:"本月加給"}).waitFor({timeout:8000}).catch(async e=>{await page.screenshot({path:output+"/debug-"+width+".png"});console.log("PAGE ERRORS",errors);throw e;});
    await page.getByRole("region",{name:"本月加給"}).scrollIntoViewIfNeeded();
    await shot("payroll-extras");
    await page.getByRole("region",{name:"本月加給"}).screenshot({path:output+"/payroll-extras-section-"+width+".png"});
    assert.deepEqual(errors,[],"no browser errors");
    await page.close();
  }
}finally{await browser.close();}
console.log("hr salary captures saved to "+output);

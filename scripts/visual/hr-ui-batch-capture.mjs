import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {createRequire} from "node:module";
import {emptyHrEmployeeProfile} from "../../shared/hr-employee-profile.ts";

/** 人事介面整理 (V0.33.11): 選擇綁定使用者、新增狀態異動（離職）、人員清單的顯示全部。Synthetic data only. */
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const output=process.argv[2]??"docs/handoff/hr-ui-batch-20261211";
const origin=process.env.VISUAL_ORIGIN??"http://127.0.0.1:4208";
const root="/api/business/hr";
mkdirSync(output,{recursive:true});
const mk=(id,no,name,status)=>({id,employee_no:no,name,status,store_id:1,store_name:"示範門市",job_title_id:1,employment_type:"full",schedule_mode:"shift",roster_sort:0,skip_roster_checks:0});
const all=[mk(9,"3001","林小安","active"),mk(10,"3002","王小明","probation"),mk(11,"3003","陳佳儀","leave"),mk(12,"3004","張小華","terminated")];
const person={...all[0],member_id:null,nationalIdMasked:"A******000",gender:"女",birth_date:"1995-04-18",hire_date:"2024-07-01",seniority_start_date:"2024-07-01",
  mobile:"0900000000",phone:null,registered_address:"示範市示範路一號",mailing_address:"示範市示範路一號",note:"",revision:1,contacts:[],education:[],workHistory:[],
  statusChanges:[],assignmentChanges:[],salaryRecords:[],seniorityExclusions:[],deletable:false,termination_date:null,termination_reason:null,
  profileDetails:emptyHrEmployeeProfile(),files:{}};
const members=[
  {employeeId:"m1",employeeNo:"3001",name:"林小安",memberId:1,boundEmployee:null,verifiedEmail:null},
  {employeeId:"m2",employeeNo:"3002",name:"王小明",memberId:2,boundEmployee:{id:10,employeeNo:"3002",name:"王小明"},verifiedEmail:null},
  {employeeId:"m3",employeeNo:"3012",name:"陳佳儀",memberId:3,boundEmployee:{id:11,employeeNo:"3003",name:"陳佳儀"},verifiedEmail:null},
  ...Array.from({length:40},(_,i)=>({employeeId:"x"+i,employeeNo:String(4001+i),name:"示範人員"+(i+1),memberId:null,boundEmployee:null,verifiedEmail:null}))];
const browser=await chromium.launch(process.env.PW_CHANNEL?{channel:process.env.PW_CHANNEL}:{});
try{
  for(const width of [1440,390]){
    const page=await browser.newPage({viewport:{width,height:width===1440?900:844}});
    const errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text())});
    await page.clock.setFixedTime(new Date("2026-12-11T12:00:00+08:00"));
    const fulfill=(route,data)=>route.fulfill({json:{ok:true,requestId:"synthetic",data}});
    const listCalls=[];let statusBody=null,slow=false;
    await page.route(origin+root+"/**",async route=>{
      const request=route.request(),url=new URL(request.url()),path=url.pathname;
      if(path===root+"/employees"){
        const status=url.searchParams.get("status");listCalls.push(status);
        const codes=status?status.split(","):null;
        return fulfill(route,{items:all.filter(x=>!codes||codes.includes(x.status)),nextCursor:null});
      }
      if(path===root+"/members")return fulfill(route,members);
      if(path===root+"/employees/9/status-changes"){statusBody=request.postDataJSON();return fulfill(route,person);}
      if(path===root+"/employees/9"){if(slow)await new Promise(r=>setTimeout(r,1200));return fulfill(route,person);}
      if(path.endsWith("/employees/9/annual-leave"))return fulfill(route,[]);
      if(path.endsWith("/employees/9/leave"))return fulfill(route,{annual:[],pending:[],comp:{balanceMinutes:0,advances:[],credits:[]}});
      if(path.endsWith("/payroll/bonuses"))return fulfill(route,{items:[],nextCursor:null});
      if(path.endsWith("/settings/stores"))return fulfill(route,[{id:1,name:"示範門市",is_active:1}]);
      if(path.endsWith("/settings/job-titles"))return fulfill(route,[{id:1,name:"門市助理"}]);
      return fulfill(route,[]);
    });
    await page.goto(origin+"/scripts/visual/hr-employee-profile.html");
    const shot=name=>page.screenshot({path:output+"/"+name+"-"+width+".png",fullPage:false});
    await page.getByText("林小安").first().waitFor();
    assert.equal(await page.getByText("陳佳儀").count(),0,"預設不顯示留職停薪");
    assert.equal(await page.getByText("張小華").count(),0,"預設不顯示離職");
    assert.equal(await page.getByRole("button",{name:/新增員工/}).count(),1);
    await shot("list-current");
    await page.locator(".cy-list-tool").click();const menu=page.locator(".cy-filter-menu");for(const name of ["試用","在職","留職停薪","離職"])await menu.getByRole("checkbox",{name,exact:true}).check();
    await page.getByText("張小華").first().waitFor();
    assert.equal(listCalls.at(-1),"probation,active,leave,terminated");
    await shot("list-all");
    await menu.getByRole("button",{name:"清除全部"}).click();await page.keyboard.press("Escape");
    await page.getByText("張小華").first().waitFor({state:"detached"});
    assert.equal(listCalls.at(-1),"probation,active");
    await page.getByText("林小安").first().click();
    await page.waitForTimeout(1500);
    const card=page.locator(".cy-hr-status-card");
    await card.getByRole("button",{name:/新增/}).click();
    const dialog=page.getByRole("dialog",{name:/新增狀態異動/});
    await dialog.waitFor();
    await shot("status-dialog");
    await dialog.getByRole("checkbox",{name:"人事狀態"}).check();
    await dialog.getByRole("combobox",{name:"人事狀態"}).selectOption("terminated");
    assert.equal(await dialog.getByText("生效日期",{exact:true}).count(),0);
    await dialog.getByLabel("離職原因").fill("個人因素");
    await shot("status-dialog-terminated");
    slow=true;
    await dialog.getByRole("button",{name:"儲存",exact:true}).click();
    await page.waitForTimeout(400);
    // The detail is refreshed in the background: it stays on screen while the new data is on its way.
    assert.equal(await page.locator(".cy-hr-status-card").count(),1,"儲存後明細不應被清空");
    slow=false;
    assert.equal(statusBody?.terminationDate,statusBody?.effectiveDate);
    assert.equal(statusBody?.terminationReason,"個人因素");
    assert.equal(statusBody?.reason,"個人因素");
    await page.getByRole("button",{name:"修改",exact:true}).click();
    await page.locator(".cy-hr-picker").getByRole("button",{name:"選擇",exact:true}).click();
    const picker=page.getByRole("dialog",{name:"選擇綁定使用者"});
    await picker.waitFor();
    await shot("member-picker");
    assert.equal(await picker.getByRole("button",{name:/3012 陳佳儀/}).isDisabled(),true);
    assert.ok(await picker.getByText("已綁定 3003 陳佳儀").count());
    await picker.getByLabel("搜尋使用者").fill("4005");
    await picker.getByLabel("搜尋使用者").press("Enter");
    await picker.waitFor({state:"detached"});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(errors,[]);
    console.log(width+"px: 人員清單、狀態異動（離職）、綁定使用者驗收通過");
    await page.close();
  }
}finally{await browser.close();}

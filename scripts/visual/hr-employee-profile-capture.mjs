import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {createRequire} from "node:module";
import {emptyHrEmployeeProfile} from "../../shared/hr-employee-profile.ts";

const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const output=process.argv[2]??"docs/handoff/hr-employee-profile-20261210";
const origin=process.env.VISUAL_ORIGIN??"http://127.0.0.1:4208";
const fullPath="/api/business/hr";
mkdirSync(output,{recursive:true});
const person={id:9,employee_no:"9001",name:"林小安",status:"active",store_id:1,store_name:"示範門市",
  job_title_id:1,employment_type:"full",schedule_mode:"shift",roster_sort:0,skip_roster_checks:0,
  member_id:null,nationalIdMasked:"A******000",gender:"女",birth_date:"1995-04-18",hire_date:"2024-07-01",
  seniority_start_date:"2024-07-01",mobile:"0900000000",phone:null,registered_address:"示範市示範路一號",
  mailing_address:"示範市示範路一號",note:"",revision:1,contacts:[{name:"林小示",relationship:"家人",phone:"0900000001"}],
  education:[{school:"示範大學",department:"企業管理系",start_month:"2013/09",end_month:"2017/06",graduation:"畢業",note:""}],
  workHistory:[{company:"示範公司",job_title:"行政部／行政助理",start_month:"2019/03",end_month:"2024/06",salary:"",leave_reason:""}],
  statusChanges:[],assignmentChanges:[],salaryRecords:[],seniorityExclusions:[],deletable:false,
  profileDetails:{...emptyHrEmployeeProfile(),marital:"未婚",height:"162",blood:"O",category:"一般",
    email:"lin@example.invalid",expertise:"庫存整理、文書作業",certificates:"文書處理證照",
    licence:{selected:["機車"],other:""},vehicle:{selected:["機車"],other:""},language:{selected:["國語","台語"],other:""}},
  files:{portrait:{id:"11111111-1111-4111-8111-111111111111",name:"示範相片.jpg",uploadedAt:"2026-12-10T04:00:00Z"},
    "personnel-form":{id:"22222222-2222-4222-8222-222222222222",name:"人事資料表.jpg",uploadedAt:"2026-12-10T04:00:00Z"}}
};

const browser=await chromium.launch(process.env.PW_CHANNEL?{channel:process.env.PW_CHANNEL}:{});
try {
  for(const width of [1440,390]){
    const page=await browser.newPage({viewport:{width,height:width===1440?1000:844},acceptDownloads:true});
    const errors=[];
     page.on("pageerror",error=>errors.push(error.message));
    await page.clock.setFixedTime(new Date("2026-12-10T12:00:00+08:00"));
    const images=await page.evaluate(()=>{
      const drawing=(w,h,paint)=>{
        const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
        paint(canvas.getContext("2d"));
        return canvas.toDataURL("image/jpeg",.92).split(",")[1];
      };
      return {portrait:drawing(220,280,c=>{
        c.fillStyle="#dce9f2";c.fillRect(0,0,220,280);
        c.fillStyle="#617a97";c.beginPath();c.arc(110,105,48,0,Math.PI*2);c.fill();
        c.beginPath();c.ellipse(110,260,96,85,0,0,Math.PI*2);c.fill();
      }),scan:drawing(420,594,c=>{
        c.fillStyle="#fff";c.fillRect(0,0,420,594);c.fillStyle="#1f2738";c.font="bold 22px sans-serif";
        c.fillText("人事資料表（合成示範）",28,55);c.font="16px sans-serif";
        for(const [index,label] of ["員工編號　9001","姓名　林小安","出生日期　1995/04/18","通訊地址　示範地址","學歷　示範大學","工作經歷　示範公司","簽名"].entries()){
          const y=100+index*60;c.fillText(label,30,y);c.strokeStyle="#c6cedc";c.strokeRect(22,y-25,375,38);
        }
      })};
    });
    let saved=structuredClone(person),profileWrites=0,attachmentWrites=0;
    const fulfill=(route,data)=>route.fulfill({json:{ok:true,requestId:"synthetic",data}});
    await page.route(origin+"/api/business/hr/**",async route=>{
      const request=route.request(),path=new URL(request.url()).pathname;
      if(path===fullPath+"/employees")return fulfill(route,{items:[person],nextCursor:null});
      if(path===fullPath+"/employees/9"){
        if(request.method()==="PATCH"){
          const form=request.postDataJSON();
          saved={...saved,profileDetails:form.profileDetails,revision:saved.revision+1};
          profileWrites++;
        }
        return fulfill(route,saved);
      }
      if(path.includes("/files/")){
        const kind=path.split("/files/")[1].split("/")[0];
        if(request.method()==="POST"){
          assert.equal(request.headers()["content-type"],"image/jpeg");
          const old=saved.files[kind];
          assert.equal(request.headers()["x-previous-file"],old.id);
          attachmentWrites++;
          saved.files[kind]={...old,name:"替換後.jpg",id:"33333333-3333-4333-8333-333333333333"};
          return fulfill(route,saved.files[kind]);
        }
        return route.fulfill({contentType:"image/jpeg",body:Buffer.from(kind==="portrait"?images.portrait:images.scan,"base64")});
      }
      if(path.endsWith("/employees/9/leave"))return fulfill(route,{annual:[],pending:[],comp:{balanceMinutes:0,advances:[],credits:[]}});
      if(path.endsWith("/payroll/bonuses"))return fulfill(route,{items:[],nextCursor:null});
      if(path.endsWith("/settings/stores"))return fulfill(route,[{id:1,name:"示範門市",is_active:1}]);
      if(path.endsWith("/settings/job-titles"))return fulfill(route,[{id:1,name:"門市助理"}]);
      return fulfill(route,[]);
    });
    await page.goto(origin+"/scripts/visual/hr-employee-profile.html");
    await page.getByRole("button",{name:/林小安/}).first().click({timeout:10000}).catch(async error=>{
      console.error(errors,await page.locator("body").innerText());
      throw error;
    });
    await page.getByText("1995/04/18 (31歲)",{exact:true}).waitFor();
    assert.ok(await page.getByRole("columnheader",{name:"在職期間",includeHidden:true}).count() || await page.getByText("在職期間",{exact:true}).count());
    assert.equal(await page.evaluate(()=>{
      const sections=[...document.querySelectorAll(".cy-hr-profile > .cy-sheet-rows")];
      const [education,career,skills]=sections.map(section=>parseFloat(getComputedStyle(section).marginTop));
      return education>0&&education===career&&career===skills;
    }),true);
    assert.equal(await page.locator(".cy-hr-portrait img").evaluate(el=>el.decode().then(()=>true),undefined,{timeout:5000}).catch(async error=>{
      console.error("Portrait",errors,await page.evaluate(()=>document.body.innerText));throw error;
    }),true);
    const shot=async name=>{
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.screenshot({path:output+"/"+name+"-"+width+".jpg",type:"jpeg",quality:88,fullPage:true});
    };
    await shot("view");
    const header=page.locator(".cy-hr-profile-actions");
    await header.getByRole("button",{name:"檢視人事資料表",exact:true}).click();
    const dialog=page.getByRole("dialog",{name:"人事資料表",exact:true});
    await dialog.getByAltText("人事資料表掃描圖").evaluate(el=>el.decode());
    await shot("scan");
    const download=page.waitForEvent("download");
    await dialog.getByRole("link",{name:"下載",exact:true}).click();
    assert.equal((await download).suggestedFilename(),"人事資料表.jpg");
    await dialog.getByRole("button",{name:"關閉",exact:true}).click();
    await page.getByRole("button",{name:"修改",exact:true}).click();
    assert.equal(await page.getByLabel("兵役狀況",{exact:true}).isDisabled(),true);
    await page.getByLabel("身分",{exact:true}).selectOption("身心障礙");
    await page.getByLabel("身心障礙類別",{exact:true}).fill("示範類別");
    await page.getByLabel("身心障礙等級",{exact:true}).fill("示範等級");
    const otherLanguage=page.getByRole("group",{name:"語言",exact:true}).getByLabel("其他",{exact:true});
    await otherLanguage.evaluate(input=>input.scrollIntoView({block:"center"}));
    await otherLanguage.check();
    await page.getByLabel("語言其他說明",{exact:true}).fill("西班牙語");
    await shot("edit");
    await page.locator('input[aria-label="選擇人事資料表"]').setInputFiles({
      name:"替換後.jpg",mimeType:"image/jpeg",buffer:Buffer.from(images.scan,"base64"),
    });
    await page.getByText("待儲存",{exact:true}).waitFor();
    await page.getByRole("button",{name:"儲存修改",exact:true}).click();
    await page.getByText("人事資料已更新。",{exact:true}).waitFor();
    await header.getByRole("button",{name:"檢視人事資料表",exact:true}).click();
    await dialog.getByText("替換後.jpg",{exact:true}).waitFor();
    await dialog.getByRole("button",{name:"關閉",exact:true}).click();
    assert.equal(profileWrites,1);
    assert.equal(attachmentWrites,1);
    assert.equal(saved.profileDetails.language.other,"西班牙語");
    await header.locator('input[aria-label="選擇人事資料表"]').setInputFiles({
      name:"頁首換檔.jpg",mimeType:"image/jpeg",buffer:Buffer.from(images.scan,"base64"),
    });
    await page.getByText("人事資料表已上傳。",{exact:true}).waitFor();
    assert.equal(profileWrites,1);
    assert.equal(attachmentWrites,2);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(errors,[]);
    console.log(width+"px: 名單檢視、掃描預覽／下載、條件編輯與換檔驗收通過");
    await page.close();
  }
}finally{await browser.close();}

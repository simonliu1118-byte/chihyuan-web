import {mkdirSync} from "node:fs";
import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const output=process.argv[2]??"worklog-shots";
mkdirSync(output,{recursive:true});
const origin=process.env.ORIGIN??"http://127.0.0.1:4218";
const browser=await chromium.launch(process.env.PW_EXECUTABLE?{executablePath:process.env.PW_EXECUTABLE}:process.env.PW_CHANNEL?{channel:process.env.PW_CHANNEL}:{});
const people=[{id:1,name:"林小安",storeId:1,storeName:"台北門市",enabled:false},{id:2,name:"陳小文",storeId:2,storeName:"高雄門市",enabled:true},{id:3,name:"周主管",enabled:false}];
const categories=["門市作業","客服","商品上架"].map((name,i)=>({id:i+1,name,inputMode:i?"quantity":"boolean",isActive:true}));
const platforms=[["蝦皮","#ee4d2d"],["Mo店+","#d6006f"],["酷澎","#00a0e9"],["官網","#2e7d32"],["FB","#1877f2"],["IG","#8a3ab9"],["Threads","#222222"],["其他",null]].map(([name,color],i)=>({id:i+1,code:"P"+(i+1),name,color,sortOrder:i,isActive:true,updatedAt:"2026-12-22T00:00:00Z"}));
const types=["日常回報","活動支援","舊制週報"].map((name,i)=>({id:i+1,code:"T"+(i+1),name,sortOrder:i,isActive:i<2}));
const returned={returnReason:"請補上回覆顧客的件數，再重新送出。",returnedByName:"周主管",returnedAt:"2026-12-21T09:12:00Z"};
function log(id,statusCode="created",employeeId=1){
 const logDate="2026-12-"+(21-id);
 return {id,statusCode,employeeId,employeeName:people[employeeId-1].name,employee:{displayName:people[employeeId-1].name},revision:1,note:id===1?"本週門市整理":"",logDate,dateFrom:id===1?"2026-12-18":logDate,dateTo:logDate,workDays:"1",typeCode:"T1",typeName:"日常回報",scoring:employeeId===2,entries:["整理門市貨架，補齊熱銷商品","回覆顧客關於配送及取貨的問題","新增保健用品圖片與規格"].map((content,i)=>({content,id:i+1,entryTypeCode:"工作",platformIds:[[1,2],[1,2,3,4,5],[6]][i],platformId:[1,1,6][i],note:i===2?"已核對品號":"",categories:[{id:i+1,workLogCategoryId:i+1,quantity:["1","8","3"][i]}]}))};
}
try{
for(const width of [1440,390]){
 const p=await browser.newPage({viewport:{width,height:width===390?844:900}});
 p.setDefaultTimeout(6000);
 p.on("pageerror",e=>console.error(e.message));
 const rows=[log(1),log(2,"pending_review"),log(3,"reviewed")];
 let admin=false,blank=false,noCategories=false;
 const team=[log(4,"pending_review"),log(5,"pending_review",2),log(6,"pending_review",3)];
 await p.route(origin+"/api/**",route=>{
  const url=new URL(route.request().url()),path=url.pathname.split("/").at(-1);
  if(url.pathname==="/api/admin/settings")return route.fulfill({json:{ok:true,requestId:"mock",data:{departments:[],customerCategories:[],customerStatuses:[],regions:[],itemCategories:[],itemPlatforms:[],appTags:[],
   workLogCategories:categories.map(c=>({...c,code:"C"+c.id,sortOrder:c.id,unitLabel:c.id===1?null:"件",isActive:c.id!==2})),workLogPlatforms:platforms.map(x=>x.id===7?{...x,isActive:false}:x),
   workLogScoringRows:[{id:1,workLogCategoryId:3,customName:null,scoreValue:"5",description:"每件商品含圖片與規格",note:"月底加總",sortOrder:10,isActive:true},{id:2,workLogCategoryId:null,customName:"支援展場活動",scoreValue:"20",description:"以半天為單位計算",note:null,sortOrder:20,isActive:false}],workLogScoringConfig:null,workLogTypes:types}}});
  if(path==="return"){
   const body=route.request().postDataJSON();
   if(body.reason!=="請補上回覆顧客的件數")throw Error("unexpected return");
   const target=team.find(r=>r.id===+url.pathname.split("/").at(-2));
   Object.assign(target,{statusCode:"created",...returned,returnReason:body.reason});
   return route.fulfill({json:{ok:true,requestId:"mock",data:target}});
  }
  if(path==="review"){
   const body=route.request().postDataJSON();
   if(body.entries.length||body.reviewRemark!==(blank?null:"已確認補貨明細"))throw Error("unexpected confirmation");
   Object.assign(team[0],{statusCode:"reviewed",reviewedBy:3,reviewerName:"周主管",reviewedAt:"2026-12-17T08:32:00Z",reviewRemark:body.reviewRemark});
   return route.fulfill({json:{ok:true,requestId:"mock",data:team[0]}});
  }
  const employee=url.searchParams.get("employeeId");
  const items=(admin?team:rows).filter(r=>!employee||r.employeeId===Number(employee));
  const data=path==="configuration"?{actorId:admin?3:1,canReview:admin,people:admin?people:[people[0]],categories:noCategories?[]:categories,types:types.filter(t=>t.isActive),platforms,scoringRows:[{id:1,workLogCategoryId:3,scoreValue:"5",isActive:true}]}:
  path==="statistics"?{reviewedCount:1,totalWorkDays:"1",totalFinalScore:"85",weightedAverageDailyScore:"85",points:[{employeeName:"陳小文",workLogId:5,logDate:"2026-12-19",workDays:"1",finalScore:"85",averageDailyScore:"85"}]}:
  path==="worklogs"?{items,nextCursor:null,statusCounts:Object.fromEntries(["pending_review","reviewed","created"].map(code=>[code,items.filter(r=>r.statusCode===code).length]))}:
  [...team,...rows].find(r=>r.id===+path);
  return route.fulfill({json:{ok:true,requestId:"mock",data}});
 });
 async function capture(name){
  await p.waitForTimeout(300);
  if(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("overflow "+name);
  await p.screenshot({path:output+"/"+name+"-"+width+".png",fullPage:width===1440||!(["confirm","score","review","confirmed","return-dialog","edit-toggled"].includes(name)||name.startsWith("settings-"))});
 }
 const click=async name=>p.getByText(name,{exact:true}).filter({visible:true}).first().click();
 await p.goto(origin+"/scripts/visual/worklog.html");
 await p.waitForTimeout(850);
 if(await p.getByRole("tab").count())throw Error("unscored user sees tabs");
 await capture("list");if(width===390){await p.getByText(/2026.12.20/).first().click()}
 await p.getByText("修改",{exact:true}).first().waitFor();
 await capture("mine");await click("修改");
 const kind=p.getByRole("combobox",{name:"日誌類型",exact:true});
 if(await kind.locator("option").count()!==3)throw Error("log types");
 if(!await p.getByRole("combobox",{name:"工作類型",exact:true}).count())throw Error("work type dropdown");
 await capture("edit");
 {const row=p.locator(".wl-fields .cy-sheet-table tbody tr").first();
  const box=row.getByRole("checkbox",{name:"酷澎"});
  if(await box.isChecked())throw Error("unexpected checked");await box.focus();await p.keyboard.press("Space");
  if(!await box.isChecked())throw Error("keyboard toggle");await box.evaluate(el=>el.blur());
  await row.scrollIntoViewIfNeeded();await capture("edit-toggled")}
 // 主管退回後的草稿：本人看到退回理由。
 Object.assign(rows[0],returned);await p.reload();await p.waitForTimeout(850);if(width===390){await p.getByText(/2026.12.20/).first().click()}
 await p.getByText(/主管退回：/).waitFor();await capture("returned-draft");
 await click("修改");await capture("returned-edit");
 rows[0].scoring=true;await p.reload();await p.waitForTimeout(850);if(width===390){await p.getByText(/2026.12.20/).first().click()}
 await click("修改");await capture("scored-edit");rows[0].scoring=false;
 admin=true;await p.reload();await p.waitForTimeout(850);
 const date=day=>p.getByText(new RegExp("2026.12."+day)).filter({visible:true}).first().click();
 await capture("admin-list");if(width===390){await date(17)}
 const confirmButton=p.getByRole("button",{name:"確認",exact:true});
 await confirmButton.waitFor();await capture("review");
 await click("退回…");
 {const d=p.getByRole("dialog").filter({visible:true});await d.getByRole("textbox").fill("請補上回覆顧客的件數");await capture("return-dialog");
  await d.getByRole("button",{name:"退回",exact:true}).click();await p.getByText(/主管退回：請補上/).waitFor();await capture("returned-by-admin")}
 team[0]=log(4,"pending_review");await p.reload();await p.waitForTimeout(850);if(width===390){await date(17)}
 await confirmButton.click();
 const dialog=p.getByRole("dialog").filter({visible:true});
 const note=dialog.getByRole("textbox");
 if(await note.count()!==1||await note.evaluate(el=>el.required))throw Error("comment must be optional");
 await note.fill("已確認補貨明細");await capture("confirm");
 await dialog.getByRole("button",{name:"確認",exact:true}).click();
 await p.getByText("已確認補貨明細",{exact:true}).waitFor();
 if(width===390){await p.waitForTimeout(500);await p.getByText("已確認補貨明細",{exact:true}).evaluate(el=>el.scrollIntoView({block:"center"}))}
 await capture("confirmed");
 await p.evaluate(()=>window.scrollTo(0,0));
 await click("績效統計");
 const store=p.getByLabel("門市",{exact:true}), employee=p.getByLabel("員工",{exact:true});
 await capture("stats");
 if(!await employee.isDisabled())throw Error("employee before store");
 await store.selectOption("2");
 if(await employee.locator("option").count()!==2)throw Error("employee scope");
 await employee.selectOption("2");
 await capture("stats-selected");
 await p.locator(".cy-month-label").click();await capture("stats-picker");await p.keyboard.press("Escape");
 await store.selectOption("1");
 if(await employee.inputValue()!=="0")throw Error("stale employee");
 await store.selectOption("unassigned");await employee.selectOption("3");
 await click("工作日誌");await p.waitForTimeout(600);
 await date(16);await capture("scored-view");await click("確認與計分");await capture("score");
 if(!await p.getByRole("dialog").getByRole("button",{name:"確認與計分",exact:true}).count())throw Error("scored label");
 await click("取消");
 await p.reload();await p.waitForTimeout(800);await date(15);
 await p.getByRole("button",{name:"撤回",exact:true}).waitFor();
 if(await confirmButton.count())throw Error("self confirmation allowed");
 if(width===1440){
  const filter=p.getByRole("combobox",{name:"員工",exact:true});
  await filter.selectOption("2");await p.waitForTimeout(500);
  if(await p.locator(".cy-result-row").count()!==1)throw Error("employee filter");
  blank=true;team[0]=log(4,"pending_review");await filter.selectOption("1");
  await confirmButton.click();await dialog.getByRole("button",{name:"確認",exact:true}).click();
  await p.getByRole("button",{name:"取消確認",exact:true}).waitFor();
  if(team[0].reviewRemark!==null)throw Error("blank comment");
 }
 await p.goto(origin+"/scripts/visual/worklog.html?view=settings");await capture("settings");
 admin=true;noCategories=true;await p.goto(origin+"/scripts/visual/worklog.html");await p.waitForTimeout(850);
 await p.getByText("尚未設定工作類型").waitFor();await capture("no-work-types");
 await click("前往設定");const d=p.getByRole("dialog");await d.getByRole("table",{name:"工作類型"}).waitFor();
 // 每個設定清單：列表（含一列停用）、列上編輯、表尾新增列。
 for(const [tab,key,first] of [["工作類型","categories","門市作業"],["日誌類型","types","日常回報"],["日誌平台","platforms","蝦皮"]]){
  await d.getByText(tab,{exact:true}).first().click();await d.getByRole("table",{name:tab}).waitFor();await capture("settings-"+key);
  await d.getByRole("button",{name:`修改「${first}」`}).click();
  if(await d.getByRole("radio").count())throw Error("colour grid in name edit");
  if((await d.getByRole("textbox",{name:"名稱"}).boundingBox()).width<100)throw Error("name input squeezed "+key);
  await capture("settings-"+key+"-edit");await d.getByRole("button",{name:"取消",exact:true}).click();
  if(await d.getByRole("button",{name:/^(上移|下移)/}).count())throw Error("arrow buttons");
  if(key==="platforms"){
   await d.getByRole("button",{name:`修改顏色「${first}」`}).click();const picker=p.getByRole("dialog",{name:`顏色：${first}`});
   if(!await picker.getByRole("radio",{name:"橘紅"}).isChecked())throw Error("swatch");
   await capture("settings-platforms-color");
   const saved=p.waitForRequest(r=>r.method()==="PATCH"&&r.url().endsWith("/worklog-platforms/1"));
   await picker.getByRole("radio",{name:"天藍"}).click();
   if((await saved).postDataJSON().color!=="#00a0e9")throw Error("colour not saved");
   await picker.waitFor({state:"hidden"});
  }
  await d.getByRole("button",{name:"＋ 新增"+tab}).click();await d.getByRole("textbox",{name:"名稱"}).fill("新項目");await capture("settings-"+key+"-new");
  await d.getByRole("button",{name:"取消",exact:true}).click();
 }
 await d.getByText("計分設定",{exact:true}).first().click();await d.getByRole("table",{name:"計分參考列"}).waitFor();
 await d.getByRole("table",{name:"計分參考列"}).scrollIntoViewIfNeeded();await capture("settings-scoring");
 await d.getByRole("button",{name:"修改「商品上架」"}).click();await capture("settings-scoring-edit");
 await p.close();
}
}finally{await browser.close()}

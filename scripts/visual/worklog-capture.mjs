import {mkdirSync} from "node:fs";
import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const output=process.argv[2]??"worklog-shots";
mkdirSync(output,{recursive:true});
const origin="http://127.0.0.1:4218";
const browser=await chromium.launch(process.env.PW_CHANNEL?{channel:process.env.PW_CHANNEL}:{});
const people=[{id:1,name:"林小安",storeId:1,storeName:"台北門市",enabled:false},{id:2,name:"陳小文",storeId:2,storeName:"高雄門市",enabled:true},{id:3,name:"周主管",enabled:false}];
const categories=["門市作業","客服","商品上架"].map((name,i)=>({id:i+1,name,inputMode:i?"quantity":"boolean",isActive:true}));
function log(id,statusCode="created",employeeId=1){
 const logDate="2026-12-"+(21-id);
 return {id,statusCode,employeeId,employeeName:people[employeeId-1].name,employee:{displayName:people[employeeId-1].name},revision:1,note:id===1?"本週門市整理":"",logDate,dateFrom:id===1?"2026-12-18":logDate,dateTo:logDate,workDays:"1",typeCode:"日誌",scoring:employeeId===2,entries:["整理門市貨架，補齊熱銷商品","回覆顧客關於配送及取貨的問題","新增保健用品圖片與規格"].map((content,i)=>({content,id:i+1,entryTypeCode:"工作",platformId:i?1:null,note:i===2?"已核對品號":"",categories:[{id:i+1,workLogCategoryId:i+1,quantity:["1","8","3"][i]}]}))};
}
try{
for(const width of [1440,390]){
 const p=await browser.newPage({viewport:{width,height:width===390?844:900}});
 p.setDefaultTimeout(6000);
 p.on("pageerror",e=>console.error(e.message));
 const rows=[log(1),log(2,"pending_review"),log(3,"reviewed")];
 let admin=false,blank=false;
 const team=[log(4,"pending_review"),log(5,"pending_review",2),log(6,"pending_review",3)];
 await p.route(origin+"/api/**",route=>{
  const url=new URL(route.request().url()),path=url.pathname.split("/").at(-1);
  if(path==="review"){
   const body=route.request().postDataJSON();
   if(body.entries.length||body.reviewRemark!==(blank?null:"已確認補貨明細"))throw Error("unexpected confirmation");
   Object.assign(team[0],{statusCode:"reviewed",reviewedBy:3,reviewerName:"周主管",reviewedAt:"2026-12-17T08:32:00Z",reviewRemark:body.reviewRemark});
   return route.fulfill({json:{ok:true,requestId:"mock",data:team[0]}});
  }
  const employee=url.searchParams.get("employeeId");
  const items=(admin?team:rows).filter(r=>!employee||r.employeeId===Number(employee));
  const data=path==="configuration"?{actorId:admin?3:1,canReview:admin,people:admin?people:[people[0]],categories,platforms:[{id:1,name:"蝦皮",isActive:true}],scoringRows:[{id:1,workLogCategoryId:3,scoreValue:"5",isActive:true}]}:
  path==="statistics"?{reviewedCount:1,totalWorkDays:"1",totalFinalScore:"85",weightedAverageDailyScore:"85",points:[{employeeName:"陳小文",workLogId:5,logDate:"2026-12-19",workDays:"1",finalScore:"85",averageDailyScore:"85"}]}:
  path==="worklogs"?{items,nextCursor:null,statusCounts:Object.fromEntries(["pending_review","reviewed","created"].map(code=>[code,items.filter(r=>r.statusCode===code).length]))}:
  [...team,...rows].find(r=>r.id===+path);
  return route.fulfill({json:{ok:true,requestId:"mock",data}});
 });
 async function capture(name){
  if(process.env.STATS_ONLY&&!name.startsWith("stats")&&!name.endsWith("list"))return;
  await p.waitForTimeout(300);
  if(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("overflow "+name);
  await p.screenshot({path:output+"/"+name+"-"+width+".png",fullPage:width===1440||!["confirm","score","review","confirmed"].includes(name)});
 }
 const click=async name=>p.getByText(name,{exact:true}).filter({visible:true}).first().click();
 await p.goto(origin+"/scripts/visual/worklog.html");
 await p.waitForTimeout(850);
 if(await p.getByRole("tab").count())throw Error("unscored user sees tabs");
 await capture("list");if(width===390){await p.getByText(/2026.12.20/).first().click()}
 await p.getByText("修改",{exact:true}).first().waitFor();
 await capture("mine");await click("修改");await capture("edit");
 admin=true;await p.reload();await p.waitForTimeout(850);
 const date=day=>p.getByText(new RegExp("2026.12."+day)).filter({visible:true}).first().click();
 await capture("admin-list");if(width===390){await date(17)}
 const confirmButton=p.getByRole("button",{name:"確認",exact:true});
 await confirmButton.waitFor();await capture("review");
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
 await date(16);await click("確認與計分");await capture("score");await click("取消");
 await p.reload();await p.waitForTimeout(800);await date(15);
 await p.getByRole("button",{name:"撤回",exact:true}).waitFor();
 if(await confirmButton.count())throw Error("self confirmation allowed");
 if(width===1440){
  const filter=p.getByRole("combobox",{name:"員工",exact:true});
  await filter.selectOption("2");await p.waitForTimeout(500);
  if(await p.locator(".wl-row").count()!==1)throw Error("employee filter");
  blank=true;team[0]=log(4,"pending_review");await filter.selectOption("1");
  await confirmButton.click();await dialog.getByRole("button",{name:"確認",exact:true}).click();
  await p.getByRole("button",{name:"取消確認",exact:true}).waitFor();
  if(team[0].reviewRemark!==null)throw Error("blank comment");
 }
 await p.goto(origin+"/scripts/visual/worklog.html?view=settings");await capture("settings");await p.close();
}
}finally{await browser.close()}

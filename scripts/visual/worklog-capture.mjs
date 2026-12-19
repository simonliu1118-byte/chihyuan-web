import {mkdirSync} from "node:fs";
import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const output=process.argv[2]??"worklog-shots";
mkdirSync(output,{recursive:true});
const origin="http://127.0.0.1:4218";
const browser=await chromium.launch(process.env.PW_CHANNEL?{channel:process.env.PW_CHANNEL}:{});
const people=[{id:1,name:"林小安",enabled:false},{id:2,name:"陳小文",enabled:true}];
const categories=["門市作業","客服","商品上架"].map((name,i)=>({id:i+1,name,inputMode:i?"quantity":"boolean",isActive:true}));
function log(id,statusCode="created",employeeId=1){
 const logDate="2026-12-"+(21-id);
 return {id,statusCode,employeeId,employeeName:people[employeeId-1].name,employee:{displayName:people[employeeId-1].name},revision:1,logDate,dateFrom:logDate,dateTo:logDate,workDays:"1",typeCode:"日誌",scoring:employeeId===2,entries:["整理門市貨架，補齊熱銷商品","回覆顧客關於配送及取貨的問題","新增保健用品圖片與規格"].map((content,i)=>({content,id:i+1,entryTypeCode:"工作",platformId:i?1:null,note:i===2?"已核對品號":"",categories:[{id:i+1,workLogCategoryId:i+1,quantity:["1","8","3"][i]}]}))};
}
try{
for(const width of [1440,390]){
 const p=await browser.newPage({viewport:{width,height:width===390?844:900}});
 p.setDefaultTimeout(6000);
 p.on("pageerror",e=>console.error(e.message));
 const rows=[log(1),log(2,"pending_review"),log(3,"reviewed")];
 let review=false,scoring=false;
 await p.route(origin+"/api/**",route=>{
  const url=new URL(route.request().url()),path=url.pathname.split("/").at(-1);
  const data=path==="configuration"?{actorId:1,canReview:true,people,categories,platforms:[{id:1,name:"蝦皮",isActive:true}],scoringRows:[{id:1,workLogCategoryId:3,scoreValue:"5",isActive:true}]}:
  path==="statistics"?{reviewedCount:1,totalWorkDays:"1",totalFinalScore:"85",weightedAverageDailyScore:"85",points:[{employeeName:"陳小文",workLogId:5,logDate:"2026-12-19",workDays:"1",finalScore:"85",averageDailyScore:"85"}]}:
  path==="worklogs"?(review?{nextCursor:null,items:[{...log(4,"pending_review",2),scoring}],statusCounts:{pending_review:1}}:{items:rows,nextCursor:null,statusCounts:{created:1,pending_review:1,reviewed:1}}):
  path==="4"?{...log(4,"pending_review",2),scoring}:rows[+path-1];
  return route.fulfill({json:{ok:true,requestId:"mock",data}});
 });
 async function capture(name){
  await p.waitForTimeout(300);
  if(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("overflow "+name);
  await p.screenshot({path:output+"/"+name+"-"+width+".png",fullPage:width===1440||!["return","score","review"].includes(name)});
 }
 const click=async name=>p.getByText(name,{exact:true}).filter({visible:true}).first().click();
 await p.goto(origin+"/scripts/visual/worklog.html");
 await p.waitForTimeout(850);
 if(width===390){await capture("list");await p.getByText(/2026.12.20/).first().click()}
 await p.getByText("修改",{exact:true}).first().waitFor();
 await capture("mine");await click("修改");await capture("edit");
 await p.reload();await p.waitForTimeout(800);review=true;
 await click("日誌審核");await p.waitForTimeout(600);
 if(width===390)await p.getByText(/2026.12.17/).first().click();
 await p.getByText("審核通過").first().waitFor();await capture("review");
 await click("退回修改");await capture("return");await click("取消");
 await click("績效統計");await capture("stats");
 scoring=true;await click("日誌審核");await p.waitForTimeout(600);
 if(width===390)await p.getByText(/2026.12.17/).first().click();
 await click("審核計分");await capture("score");
 await p.goto(origin+"/scripts/visual/worklog.html?view=settings");await capture("settings");await p.close();
}
}finally{await browser.close()}

import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.env.AUDIT_DIR??process.argv[2]??"artifacts/bot",port=4187,base="http://127.0.0.1:"+port+"/scripts/visual/bot.html";
mkdirSync(out,{recursive:true});
const NOW="2026-11-30T02:00:00.000Z",DAY="2026-11-30";
const bots=[["bot-a","示範 BOT 甲"],["bot-b","示範 BOT 乙"],["bot-c","示範 BOT 丙"]];
const counts={pending:0,approved:0,rejected:0,external:0};
const state={
 bots:bots.map(([code,label],i)=>{const ago=h=>new Date(Date.parse(NOW)-h*3600e3).toISOString();
  return {id:i+1,code,label,status:i===2?"blocked":"working",summary:i===2?"Threads 登入失效，請重新登入":"12/15 早巡（過期摘要）",updatedAt:i===2?ago(3):ago(150),
   lastActivityAt:i===0?ago(1):i===1?ago(30):null,lastActivity:i===0?{kind:"delivery",title:"示範貼文",at:ago(1)}:i===1?{kind:"completion",title:"示範完成項目",at:ago(30)}:null}}),
 credentials:bots.map(([botCode,botLabel],i)=>({botCode,botLabel,configured:i===0,createdAt:i===0?"2026-11-20T02:00:00.000Z":null,revokedAt:null})),
 canManageCredentials:true,pushReady:true,
 pushSettings:bots.map(([botCode],i)=>({botCode,configured:i===0,enabled:i===0,updatedAt:NOW})),
 workSummary:{articles:{count:0,published:{day:DAY,items:[],more:false,nextBefore:null}},patrols:{count:0,latest:null,sentToday:0,toSend:0,reports:[],sessions:[]},pending:{count:0,posts:0,patrolDrafts:0,patrolItems:0,other:0},decisions:{count:0,items:[]}},
 botCode:null,botStats:Object.fromEntries(bots.map(([c])=>[c,{todayCompleted:0,draftCounts:counts}])),
 drafts:[],draftStatus:"pending",draftCounts:counts,draftsMore:false,draftNextBefore:null,
 reports:Array.from({length:6},(_,i)=>({id:i+1,botCode:bots[i%2][0],botLabel:bots[i%2][1],title:"示範回報 "+(i+1),body:"示範內容\n第二行",reportedAt:new Date(Date.parse(NOW)-i*3600e3).toISOString()})),
 reportsMore:false,reportNextBefore:null,timeline:[],timelineDate:DAY,timelineMore:false,timelineNextBefore:null,
};
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:width>600?900:844},deviceScaleFactor:1});
  page.on("console",m=>{if(m.type()==="error")console.log("C",m.text().slice(0,300))});page.on("pageerror",e=>console.log("E",e.message.slice(0,200)));
  await page.route(/\/api\/bot-center(\/|\?|$)/,r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:state})}));
  await page.clock.setFixedTime(new Date(NOW));
  const shot=n=>page.screenshot({path:out+"/"+n+"-"+width+".jpg",type:"jpeg",quality:85});
  await page.goto(base);await delay(1200);
  await shot("bot-header");
  await page.locator(".cy-bot-attention").nth(1).click();await delay(500);await shot("bot-blocked-dialog");
  await page.getByRole("dialog").getByRole("button",{name:"關閉"}).click();await delay(300);
  if(width>600)await page.getByRole("button",{name:"回報紀錄"}).first().click();
  else{await page.getByRole("button",{name:/更多|⋯/}).first().click();await delay(300);await page.getByRole("menuitem",{name:"回報紀錄"}).click();}
  await delay(800);await shot("bot-reports");
  await page.getByRole("button",{name:"查看內容"}).first().click();await delay(600);await shot("bot-report-content");
  await page.close();
 }
 await browser.close();
}finally{vite.kill()}

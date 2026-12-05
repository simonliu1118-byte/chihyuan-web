import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.env.AUDIT_DIR??process.argv[2]??"artifacts/bot",port=4187,base="http://127.0.0.1:"+port+"/scripts/visual/bot.html";
mkdirSync(out,{recursive:true});
const NOW="2026-11-30T02:00:00.000Z",DAY="2026-11-30";
const bots=[["bot-a","示範 BOT 甲"],["bot-b","示範 BOT 乙"]];
const counts={pending:0,approved:0,rejected:0,external:0};
const state={
 bots:bots.map(([code,label],i)=>({id:i+1,code,label,status:"idle",summary:"示範狀態",updatedAt:NOW})),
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
  if(width>600)await page.getByRole("button",{name:"回報紀錄"}).first().click();
  else{await page.getByRole("button",{name:/更多|⋯/}).first().click();await delay(300);await page.getByRole("menuitem",{name:"回報紀錄"}).click();}
  await delay(800);await shot("bot-reports");
  await page.getByRole("dialog").getByRole("button",{name:"關閉"}).click();await delay(300);
  if(width>600)await page.getByRole("button",{name:"設定",exact:true}).first().click();
  else{await page.getByRole("button",{name:/更多|⋯/}).first().click();await delay(300);await page.getByRole("menuitem",{name:"設定"}).click();}
  await delay(800);await shot("bot-settings");
  // 停用推播確認 (stacked over settings)
  await page.getByRole("dialog").getByRole("switch").first().click().catch(()=>{});await delay(600);
  await shot("bot-push-confirm");
  await page.close();
 }
 await browser.close();
}finally{vite.kill()}

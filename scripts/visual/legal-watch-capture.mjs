import {mkdirSync} from "node:fs";
import {createRequire} from "node:module";

// 人事法規 pane states and the bell line against a mocked API (no identity, no D1).
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const output=process.argv[2]??"legal-watch-shots";
const origin=process.env.VISUAL_ORIGIN??"http://127.0.0.1:4311";
mkdirSync(output,{recursive:true});
const reply=(data)=>({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data})});
const row=(key,revision,extra={})=>({key:"law:"+key,checked_at:"2026-12-14T02:00:00Z",success_at:"2026-12-14T02:00:00Z",error:"",revision,review_required:0,source_url:"",...extra});
const states=[row("labor","2024-07-31"),row("labor-detail","2024-12-31"),row("leave","2026-09-30",{review_required:1}),row("gender","2026-12-02",{review_required:1}),row("employment","2026-12-02",{review_required:1}),
 row("holidays","2023-06-14"),row("minimum","2019-12-04"),row("health","2024-05-15",{error:"無法連線官方網站"}),
 row("part-time","",{success_at:null,waiting:1}),row("disaster","",{success_at:null,error:"公司電腦未在線，尚未下載"})];
const browser=await chromium.launch(process.env.PW_CHANNEL?{channel:process.env.PW_CHANNEL}:{});
try{
 let page=await browser.newPage({viewport:{width:1440,height:900}});
 page.on("pageerror",e=>console.error("pageerror",e.message));
 await page.route(origin+"/api/**",route=>{const url=new URL(route.request().url());
  if(url.pathname.endsWith("/legal-updates"))return route.fulfill(reply(states));
  return route.fulfill(reply([]))});
 await page.goto(origin+"/scripts/visual/legal-watch.html");await page.waitForTimeout(600);
 await page.getByRole("button",{name:/人事.*設定|設定/}).first().click();await page.waitForTimeout(300);
 await page.getByRole("button",{name:"人事法規"}).click();await page.waitForTimeout(600);
 await page.screenshot({path:output+"/legal-pane-1440.png"});
 await page.evaluate(()=>{for(const e of document.querySelectorAll("*"))if(e.scrollHeight>e.clientHeight+20&&getComputedStyle(e).overflowY!=="visible")e.scrollTop=e.scrollHeight});await page.waitForTimeout(200);
 await page.screenshot({path:output+"/legal-pane-bottom-1440.png"});await page.close();
 page=await browser.newPage({viewport:{width:1440,height:420}});
 await page.route(origin+"/api/**",route=>{const url=new URL(route.request().url());
  if(url.pathname==="/api/hub/reminders")return route.fulfill(reply({items:[{tier:-1,kind:"legalWatch",id:"pending",title:"法規修正待施行 2 項",sortAt:"",subtitle:"性別平等工作法（115/12/02 修正）、就業保險法（115/12/02 修正）"}],more:false,nextCursor:null,counts:{overdue:0,today:0,personal:0,company:0,bot:0,botOverdue:0,nameTags:0,priceDesk:0,bankAccounts:0,legalWatch:3,total:3}}));
  return route.fulfill(reply({}))});
 await page.goto(origin+"/scripts/visual/legal-watch.html?view=bell");await page.waitForTimeout(700);
 await page.getByRole("button",{name:/通知提醒/}).click();await page.waitForTimeout(300);await page.screenshot({path:output+"/legal-bell-1440.png"});await page.close();
}finally{await browser.close()}

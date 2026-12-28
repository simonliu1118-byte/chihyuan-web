// 帳號與系統 › ERP 連線截圖（合成資料）。node scripts/visual/erp-connection-capture.mjs <輸出目錄>
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/erp-connection",port=4214,base=`http://127.0.0.1:${port}/scripts/visual/identity.html`;
mkdirSync(out,{recursive:true});
const at=m=>new Date(Date.now()+m*60000).toISOString();
let held=null;
const control=()=>({request:null,requestedAt:null,holdUntil:held,result:"CLOSED",resultAt:at(-95)});
const job=(id,member,queryType,target,status,done,x={})=>({id,mine:false,member,queryType,target,status,createdAt:at(-3),startedAt:status==="RUNNING"?at(-1):null,notBefore:null,progress:null,estimatedDoneAt:at(done),...x});
const jobs=[job("1","測試採購","RESTOCK","2026/12/01～2026/12/28","RUNNING",4,{progress:{stage:"STOCK",done:42,total:180}}),job("2","劉建昌","SALES","客戶 C0001　2026/10/01～2026/12/29","QUEUED",6,{mine:true}),job("3","高雄 ERP 同步","RECEIVABLE","全部","QUEUED",8)];
const answers={"/api/erp/agent-status":()=>({online:true,lastSeenAt:at(0),agentVersion:"1.4.9",erpState:"BROWSE",control:control()}),"/api/erp/queue":()=>({jobs,maxPerMember:3}),
 "/api/erp/agent-credentials":()=>({configured:true,createdAt:"2026-10-20T02:00:00Z",revokedAt:null}),"/api/erp/agent-control":()=>{held=at(30);return control()}};
const vite=spawn(process.execPath,["node_modules/vite/bin/vite.js","--config","scripts/visual/vite.config.ts","--port",String(port),"--strictPort"],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(300)}}
 const browser=await chromium.launch();
 for(const width of [1440,390]){
  held=null;
  const page=await browser.newPage({viewport:{width,height:width>600?800:900},deviceScaleFactor:2,locale:"zh-TW",timezoneId:"Asia/Taipei"});
  page.on("pageerror",e=>console.log("E",e.message.slice(0,300)));
  await page.route(u=>new URL(u).pathname.startsWith("/api/"),r=>{const make=answers[new URL(r.request().url()).pathname];return make?r.fulfill({json:{ok:true,requestId:"v",data:make()}}):undefined});
  await page.goto(base);await page.getByRole("tab",{name:"ERP 連線"}).or(page.getByRole("button",{name:"ERP 連線"})).first().click();
  await page.getByText("已連線").waitFor();await delay(400);
  const shot=async name=>{const over=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);if(over>1)console.log("橫向溢出",name,width,over);await page.screenshot({path:`${out}/${name}-${width}.png`,fullPage:true})};
  await shot("normal");
  await page.getByRole("button",{name:"指定時間"}).click();await page.locator('input[type="time"]').fill("23:30");await shot("until");
  await page.getByRole("button",{name:"30 分鐘",exact:true}).click();await page.getByRole("button",{name:"取消暫停"}).waitFor();await page.mouse.move(0,0);await delay(500);await shot("held");
  await page.close();
 }
 await browser.close();
}finally{vite.kill()}

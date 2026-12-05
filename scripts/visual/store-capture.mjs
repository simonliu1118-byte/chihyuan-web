import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.env.AUDIT_DIR??process.argv[2]??"artifacts/store",port=4186,base="http://127.0.0.1:"+port+"/scripts/visual/store.html";
mkdirSync(out,{recursive:true});
const order=(id,name,status,extra={})=>({id,customerCode:"",closedAt:null,notificationAttempts:0,lastUnreachedDate:null,orderDate:"2026-10-28",customerName:name,honorific:"",phone:"071234567",mobile:"0912345678",lineName:"",deposit:0,note:"",status,dates:{ORDERED:null,ARRIVED:null,NOTIFIED:null,PICKED_UP:null},hasEverOrdered:false,version:1,total:420,lines:[{id:id*10,itemCode:"T001",itemName:"示範品項",quantity:2,unitPrice:210}],...extra});
const orders=[order(1,"王小明","REGISTERED"),order(2,"李小華","ORDERED",{dates:{ORDERED:"2026-10-29",ARRIVED:null,NOTIFIED:null,PICKED_UP:null},hasEverOrdered:true}),order(3,"陳小美","NOTIFIED",{dates:{ORDERED:"2026-10-29",ARRIVED:"2026-10-30",NOTIFIED:"2026-10-30",PICKED_UP:null},hasEverOrdered:true})];
const entry=(id,name,active=true)=>({id,sequence:id,active,joinedDate:"2026-10-30",name,honorific:"",phone:"",mobile:"0912345678",lineName:"LINE"+id,action:"REFUSE",actionDetail:"",reason:"示範理由，拒絕交易",version:1});
const blacks=[entry(7,"王小明"),entry(8,"李小華"),entry(9,"已移出顧客",false)];
let check={matches:[],lineCandidates:[]};
function respond(url,method){const p=new URL(url).pathname.replace("/api/business/store","");
 if(method!=="GET")return orders[0];
 if(p==="/orders")return orders; if(p==="/blacklist")return blacks; if(p.startsWith("/blacklist/check"))return check; return [];}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:width>600?900:844},deviceScaleFactor:1});
  page.on("pageerror",e=>console.log("E",e.message.slice(0,200)));
  await page.route("**/api/business/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:respond(r.request().url(),r.request().method())})}));
  await page.clock.setFixedTime(new Date("2026-11-30T10:00:00+08:00"));
  const shot=async n=>page.screenshot({path:out+"/"+n+"-"+width+".jpg",type:"jpeg",quality:85,fullPage:width<600&&!(await page.locator("dialog[open]").count())});
  async function startCancel(){await page.goto(base);await delay(900);await page.getByRole("button",{name:"取消訂購"}).first().click();await delay(400);}
  async function submitCancel(){const d=page.getByRole("dialog");await d.getByLabel("理由類別").selectOption({index:1});await d.getByRole("button",{name:"儲存"}).click();await delay(700);}
  await page.goto(base);await delay(1000);await shot("store-orders");
  check={matches:[],lineCandidates:[]};
  await startCancel();await shot("order-cancel");await submitCancel();await shot("blacklist-ask");
  check={matches:[entry(7,"王小明"),entry(8,"李小華")],lineCandidates:[]};
  await startCancel();await submitCancel();await shot("blacklist-choose");
  await page.goto(base);await delay(900);await page.getByRole("button",{name:"黑名單",exact:true}).first().click();await delay(900);await shot("store-blacklist");
  await page.close();
 }
 await browser.close();
}finally{vite.kill()}

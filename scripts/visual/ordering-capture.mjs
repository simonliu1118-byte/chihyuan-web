import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/ordering",port=4184,base="http://127.0.0.1:"+port+"/scripts/visual/ordering.html";
mkdirSync(out,{recursive:true});
const S=(id,name)=>({id,name,kind:"GENERAL",conditions:"",paymentTerms:"",sortOrder:id,isActive:true,note:""});
const sources=[S(1,"台北"),S(2,"台中"),S(3,"天德")];
const order=(id,sourceId,sentAt,status)=>({id,sourceId,sourceName:sources.find(s=>s.id===sourceId).name,sourceKind:"GENERAL",status,plannedSendDate:sentAt.slice(0,10),sentAt,createdAt:sentAt});
const list=[order(11,3,"2026-11-30T02:00:00Z","SENT"),order(12,2,"2026-11-23T04:14:00Z","PARTIAL"),order(13,2,"2026-11-16T04:00:00Z","PARTIAL"),order(14,1,"2026-11-10T04:00:00Z","CLOSED")];
const L=(orderId,lineId,itemCode,itemName,quantity,received,unit)=>{const o=list.find(x=>x.id===orderId);return {orderId,lineId,itemCode,itemName,vendorItemCode:"",vendorItemName:itemName,quantity,unit,received,remaining:quantity-received,sourceId:o.sourceId,sourceName:o.sourceName,orderDate:o.plannedSendDate,orderVersion:3,sentAt:o.sentAt}};
const pending=[L(11,101,"A00201","全和舒軟紙膠15cm",6,0,"箱"),L(11,102,"A00739","全和舒軟紙膠20cm",3,0,"箱"),L(12,201,"A00473","三帆青草藥膠布(10入)",50,0,"包"),L(13,301,"A00473","三帆青草藥膠布(10入)",10,4,"包"),L(13,302,"A00121","示範品項二",5,0,"盒")];
function respond(url){const p=new URL(url).pathname.replace("/api/business/ordering","");
 if(p==="/sources")return sources; if(p==="/pending")return pending; if(p==="/orders")return list; if(p.startsWith("/drafts/open"))return {drafts:[],order:null};
 if(p==="/vendors/status")return []; if(p==="/preferences/vendors")return []; return [];}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch(),AUDIT=process.env.AUDIT_DIR;
 for(const width of AUDIT?[1440,390]:[1440]){
 const page=await browser.newPage({viewport:{width,height:width>600?900:844},deviceScaleFactor:1});
 page.on("pageerror",e=>console.log("E",e.message.slice(0,200)));
 await page.route("**/api/business/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:respond(r.request().url())})}));
 await page.clock.setFixedTime(new Date("2026-11-30T10:00:00+08:00"));
 await page.goto(base);await delay(1500);
 if(!AUDIT){
 await page.screenshot({path:out+"/board.png"});
 await page.locator(".cy-ordering-history-row").nth(1).click();await delay(800);
 await page.screenshot({path:out+"/focus.png"});
 }
 await page.getByRole("button",{name:"登記到貨"}).nth(1).click().catch(()=>page.getByRole("button",{name:"登記到貨"}).first().click());await delay(500);
 await page.screenshot({path:AUDIT?AUDIT+"/ordering-cross-receipt-"+width+".jpg":out+"/batch.png",...(AUDIT?{type:"jpeg",quality:85}:{})});
 await page.close();
 }
 await browser.close();
}finally{vite.kill()}

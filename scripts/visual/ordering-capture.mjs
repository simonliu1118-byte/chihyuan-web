import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/ordering",port=Number(process.env.PORT??4184),base="http://127.0.0.1:"+port+"/scripts/visual/ordering.html";
mkdirSync(out,{recursive:true});
const S=(id,name)=>({id,name,kind:"GENERAL",conditions:"",paymentTerms:"",sortOrder:id,isActive:true,note:""});
const sources=[S(1,"台北"),S(2,"台中"),S(3,"天德")];
const order=(id,sourceId,sentAt,status)=>({id,sourceId,sourceName:sources.find(s=>s.id===sourceId).name,sourceKind:"GENERAL",status,plannedSendDate:sentAt.slice(0,10),sentAt,createdAt:sentAt});
const list=[order(11,3,"2026-11-30T02:00:00Z","SENT"),order(12,2,"2026-11-23T04:14:00Z","PARTIAL"),order(13,2,"2026-11-16T04:00:00Z","PARTIAL"),order(14,1,"2026-11-10T04:00:00Z","CLOSED")];
const L=(orderId,lineId,itemCode,itemName,quantity,received,unit)=>{const o=list.find(x=>x.id===orderId);return {orderId,lineId,itemCode,itemName,vendorItemCode:"",vendorItemName:itemName,quantity,unit,received,remaining:quantity-received,sourceId:o.sourceId,sourceName:o.sourceName,orderDate:o.plannedSendDate,orderVersion:3,sentAt:o.sentAt}};
const pending=[L(11,101,"A00201","全和舒軟紙膠15cm",6,0,"箱"),L(11,102,"A00739","全和舒軟紙膠20cm",3,0,"箱"),L(12,201,"A00473","三帆青草藥膠布(10入)",50,0,"包"),L(13,301,"A00473","三帆青草藥膠布(10入)",10,4,"包"),L(13,302,"A00121","示範品項二",5,0,"盒")];
// 登記到貨 screenshots (RECEIPT_DIR): one sent order with three lines, two receipts (one with a note), plus the cross-order batch.
const detail=()=>({id:12,sourceId:2,sourceName:"台中",sourceKind:"GENERAL",status:"PARTIAL",storedStatus:"SENT",plannedSendDate:"2026-11-16",sentAt:"2026-11-23T04:14:00Z",note:"",version:3,revision:2,createdAt:"2026-11-16T04:00:00Z",
 lines:[[301,"A00473","三帆青草藥膠布(10入)","V-473","三帆青草藥膠布 10入裝",10,4,"包"],[302,"A00121","示範品項二（名稱很長的品項用來測試超出欄寬時是否以刪節號收斂不換行）","V-121","示範廠商品名二",5,0,"盒"],[303,"A00555","全和舒軟紙膠15cm","","",6,1,"箱"]].map(([id,itemCode,itemName,vendorItemCode,vendorItemName,quantity,received,unit],i)=>({id,section:"",sortOrder:i,itemCode,itemName,vendorItemCode,vendorItemName,vendorNameFollows:false,spec:"",publisher:"",author:"",quantityText:String(quantity),quantity,unit,note:"",closedAs:null,closedNote:"",received,originalQuantity:null,purchaseAdded:false,cnDiscontinued:false,photo:false,state:received?"PARTIAL":"OPEN"})),
 receipts:[{id:91,erpPurchaseNo:"341A-20261120001",receivedDate:"2026-11-20",note:"外箱破損，已拍照通知廠商，待補貨後再登記到貨，這是一段很長的備註用來確認刪節號",createdAt:"2026-11-20T03:00:00Z",createdBy:"測試員工",lines:[{lineId:301,quantity:4}]},{id:92,erpPurchaseNo:"341A-20261125002",receivedDate:"2026-11-25",note:"",createdAt:"2026-11-25T03:00:00Z",createdBy:"測試員工",lines:[{lineId:303,quantity:1}]}],revisions:[]});
function respond(url){const p=new URL(url).pathname.replace("/api/business/ordering","");
 if(process.env.RECEIPT_DIR&&p==="/orders/12")return detail();
 if(p==="/sources")return sources; if(p==="/pending")return pending; if(p==="/orders")return list; if(p.startsWith("/drafts/open"))return {drafts:[],order:null};
 if(p==="/vendors/status")return []; if(p==="/preferences/vendors")return []; return [];}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch(),AUDIT=process.env.AUDIT_DIR,RECEIPT=process.env.RECEIPT_DIR;
 if(RECEIPT){
  mkdirSync(RECEIPT,{recursive:true});
  const open=async(width)=>{
   const page=await browser.newPage({viewport:{width,height:width>600?900:844},deviceScaleFactor:1});
   page.on("pageerror",e=>console.log("E",String(e.stack).slice(0,600)));
   await page.route("**/api/business/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:respond(r.request().url())})}));
   await page.clock.setFixedTime(new Date("2026-11-30T10:00:00+08:00"));
   await page.goto(base);await delay(1500);
   await page.getByRole("button",{name:"開啟叫貨單"}).nth(1).click();await delay(800);
   return page;
  };
  const wide=await open(1440);
  await wide.screenshot({path:RECEIPT+"/receipts-note.png"});
  await wide.getByRole("button",{name:"登記到貨"}).last().click();await delay(500);
  await wide.screenshot({path:RECEIPT+"/single-default.png"});
  await wide.getByRole("checkbox",{name:"全選"}).click();await delay(300);
  await wide.screenshot({path:RECEIPT+"/single-all.png"});
  await wide.close();
  const phone=await open(390);
  await phone.getByRole("button",{name:"登記到貨"}).last().click();await delay(500);
  await phone.screenshot({path:RECEIPT+"/phone-single.png"});
  await phone.close();
  const batch=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
  batch.on("pageerror",e=>console.log("E",e.message.slice(0,200)));
  await batch.route("**/api/business/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:respond(r.request().url())})}));
  await batch.clock.setFixedTime(new Date("2026-11-30T10:00:00+08:00"));
  await batch.goto(base);await delay(1500);
  await batch.getByRole("button",{name:"登記到貨"}).nth(1).click();await delay(500);
  await batch.getByRole("checkbox",{name:/^選取第 \d+ 項 三帆/}).check();await delay(200);
  await batch.getByRole("button",{name:/展開 三帆.*分配/}).click();await delay(300);
  await batch.screenshot({path:RECEIPT+"/batch-expanded.png"});
  await browser.close();vite.kill();process.exit(0);
 }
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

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
const bulk=Array.from({length:18},(_,i)=>[401+i,"A0"+(1001+i),"示範大量到貨品項"+(i+1),"","",20,12,"盒"]);
const detail=()=>({id:12,sourceId:2,sourceName:"台中",sourceKind:"GENERAL",status:"PARTIAL",storedStatus:"SENT",plannedSendDate:"2026-11-16",sentAt:"2026-11-23T04:14:00Z",note:"",version:3,revision:2,createdAt:"2026-11-16T04:00:00Z",
 lines:[[301,"A00473","三帆青草藥膠布(10入)","V-473","三帆青草藥膠布 10入裝",10,4,"包"],[302,"A00121","示範品項二（名稱很長的品項用來測試超出欄寬時是否以刪節號收斂不換行）","V-121","示範廠商品名二",5,0,"盒"],[303,"A00555","全和舒軟紙膠15cm","","",6,1,"箱"],...bulk].map(([id,itemCode,itemName,vendorItemCode,vendorItemName,quantity,received,unit],i)=>({id,section:"",sortOrder:i,itemCode,itemName,vendorItemCode,vendorItemName,vendorNameFollows:false,spec:"",publisher:"",author:"",quantityText:String(quantity),quantity,unit,note:"",closedAs:null,closedNote:"",received,originalQuantity:null,purchaseAdded:false,cnDiscontinued:false,photo:false,state:received?"PARTIAL":"OPEN"})),
 receipts:[{id:91,erpPurchaseNo:"341A-20261120001",receivedDate:"2026-11-20",note:"外箱破損，已拍照通知廠商，待補貨後再登記到貨，這是一段很長的備註用來確認刪節號",createdAt:"2026-11-20T03:00:00Z",createdBy:"測試員工",lines:[{lineId:301,quantity:4}]},{id:92,erpPurchaseNo:"341A-20261125002",receivedDate:"2026-11-25",note:"",createdAt:"2026-11-25T03:00:00Z",createdBy:"測試員工",lines:[{lineId:303,quantity:1}]},{id:93,erpPurchaseNo:"341A-20261127003",receivedDate:"2026-11-27",note:"第二批到貨",createdAt:"2026-11-27T03:00:00Z",createdBy:"測試員工",lines:bulk.map(x=>({lineId:x[0],quantity:12}))}],revisions:[]});
function respond(url){const p=new URL(url).pathname.replace("/api/business/ordering","");
 if(process.env.RECEIPT_DIR&&p==="/orders/12")return detail();
 if(p==="/sources")return sources; if(p==="/pending")return pending; if(p==="/orders")return list; if(p.startsWith("/drafts/open"))return {drafts:[],order:null};
 if(p==="/vendors/status")return []; if(p==="/preferences/vendors")return []; return [];}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch(),AUDIT=process.env.AUDIT_DIR,RECEIPT=process.env.RECEIPT_DIR;
 if(process.env.FEEDBACK_DIR){
  // V0.31.5 叫貨明細回饋：品號查詢中／查無此品號／刪除處理中。lookup 與 delete 的回應都延遲 1.5 秒。
  const FB=process.env.FEEDBACK_DIR;mkdirSync(FB,{recursive:true});
  let fbLines=[[401,"A00473","三帆青草藥膠布(10入)","V-473","三帆青草藥膠布 10入裝",10,"包"],[402,"A00121","示範品項二","V-121","示範廠商品名二",5,"盒"],[403,"A00555","全和舒軟紙膠15cm","","",6,"箱"]].map(([id,itemCode,itemName,vendorItemCode,vendorItemName,quantity,unit],i)=>({id,section:"",sortOrder:i,itemCode,itemName,vendorItemCode,vendorItemName,vendorNameFollows:false,spec:"",publisher:"",author:"",quantityText:String(quantity),quantity,unit,note:"",closedAs:null,closedNote:"",received:0,originalQuantity:null,purchaseAdded:false,cnDiscontinued:false,photo:false,state:"OPEN"}));
  const draft=()=>({id:20,sourceId:1,sourceName:"台北",sourceKind:"GENERAL",status:"DRAFT",storedStatus:"DRAFT",plannedSendDate:"2026-11-30",sentAt:null,note:"",version:5,revision:0,createdAt:"2026-11-30T01:00:00Z",lines:fbLines,receipts:[],revisions:[]});
  const row=()=>({id:20,sourceId:1,sourceName:"台北",sourceKind:"GENERAL",status:"DRAFT",plannedSendDate:"2026-11-30",sentAt:null,createdAt:"2026-11-30T01:00:00Z"});
  const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
  page.on("pageerror",e=>console.log("E",e.message.slice(0,200)));
  const reply=(r,data)=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data})});
  await page.route("**/api/business/**",async r=>{
   const p=new URL(r.request().url()).pathname.replace("/api/business/ordering","");
   if(p==="/drafts/open")return reply(r,{drafts:[row()],order:draft()});
   if(p==="/orders/20"||p==="/orders/20/")return reply(r,draft());
   if(p==="/orders/20/lines"&&r.request().method()==="POST"){
    const body=r.request().postDataJSON();await delay(1500);
    if(body.operation==="delete"){fbLines=fbLines.filter(l=>l.id!==body.lineId);return reply(r,draft())}
    const code=body.line?.itemCode??"";
    let saved=fbLines.find(l=>l.id===body.lineId);
    if(!saved){saved={...fbLines[0],id:fbLines.at(-1).id+1,sortOrder:fbLines.length,itemCode:"",itemName:"",vendorItemCode:"",vendorItemName:"",quantityText:"",quantity:null,unit:""};fbLines=[...fbLines,saved]}
    Object.assign(saved,{itemCode:code||saved.itemCode},code==="A00016"?{itemName:"全和舒軟紙膠10cm",vendorItemName:"全和舒軟紙膠10cm",unit:"箱"}:code?{itemName:""}:{});
    return reply(r,{...draft(),savedLineId:saved.id});
   }
   return reply(r,respond(r.request().url()));
  });
  await page.clock.setFixedTime(new Date("2026-11-30T10:00:00+08:00"));
  await page.goto(base);await delay(1500);
  await page.getByText("台北",{exact:true}).first().click();await delay(1200);
  const codeInputs=page.locator('[data-order-field="itemCode"]');
  await page.screenshot({path:FB+"/00-open.png"});
  const mark=page.locator(".cy-ordering-dup-mark").first();if(await mark.count()){await mark.hover();await delay(300);await page.screenshot({path:FB+"/d-dup-tooltip.png"})}
  // (a) 品號 lookup loading on the new last row
  const last=codeInputs.last();await last.click();await last.fill("A00016");await last.press("Enter");await delay(500);
  await page.screenshot({path:FB+"/a-lookup-loading.png"});
  await delay(1800);await page.screenshot({path:FB+"/a2-lookup-done.png"});
  // (b) not found
  const next=codeInputs.last();await next.click();await next.fill("ZZZ99");await next.press("Enter");await delay(2200);
  await page.screenshot({path:FB+"/b-not-found.png"});
  // (c) delete pending
  await page.getByRole("button",{name:"刪除第2列"}).click();await delay(400);
  await page.screenshot({path:FB+"/c0-confirm.png"});
  await page.getByRole("button",{name:/^(確定|確認|刪除)$/}).last().click().catch(()=>{});await delay(500);
  await page.screenshot({path:FB+"/c-delete-pending.png"});
  await delay(2000);await page.screenshot({path:FB+"/c2-deleted.png"});
  await browser.close();vite.kill();process.exit(0);
 }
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
  const phone=await open(390);await phone.screenshot({path:RECEIPT+"/phone-order.png"});await phone.getByRole("button",{name:"更多操作"}).click();await delay(300);await phone.screenshot({path:RECEIPT+"/phone-order-menu.png"});await phone.keyboard.press("Escape");await delay(200);await phone.getByRole("button",{name:"顯示詳細"}).last().click();await delay(300);await phone.screenshot({path:RECEIPT+"/phone-receipt-detail.png"});await phone.keyboard.press("Escape");await delay(200);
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
  // 手機：未到貨總清單與跨單登記到貨（各單分配展開）。
  await batch.getByRole("button",{name:"取消"}).last().click();await batch.setViewportSize({width:390,height:844});await batch.reload();await delay(1200);
  const pending=batch.getByRole("button",{name:/未到貨/}).first();if(await pending.count())await pending.click();await delay(500);await batch.screenshot({path:RECEIPT+"/phone-pending.png",fullPage:true});
  await batch.getByRole("button",{name:"登記到貨"}).nth(1).click();await delay(500);await batch.getByRole("checkbox",{name:/^選取第 \d+ 項 三帆/}).check();await batch.getByRole("button",{name:"各單分配"}).first().click();await batch.locator(".cy-ct-toggle button").first().click().catch(()=>{});await delay(300);
  await batch.screenshot({path:RECEIPT+"/phone-batch.png"});
  await browser.close();vite.kill();process.exit(0);
 }
 if(process.env.SOURCES_DIR){ // 管理叫貨來源（手機緊密表格）
  const dir=process.env.SOURCES_DIR;mkdirSync(dir,{recursive:true});sources[1].conditions="滿 5,000 元免運，每週三截單";sources[2].kind="VENDOR";sources[2].paymentTerms="月結 30 天";sources.push({...S(4,"舊廠商"),isActive:false});
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:Number(process.env.SCALE??1)});page.on("pageerror",e=>console.log("E",e.message.slice(0,200)));
  await page.route("**/api/business/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:respond(r.request().url())})}));
  await page.goto(base);await delay(1200);await page.getByText("草稿",{exact:true}).first().click();await delay(300);await page.getByRole("button",{name:"管理來源"}).first().click();await delay(400);await page.locator(".cy-ct-toggle button").nth(1).click().catch(()=>{});await page.screenshot({path:dir+"/sources.png"});
  let put="";page.on("request",r=>{if(r.url().endsWith("/sources/reorder"))put=r.postData()});const grips=page.getByRole("button",{name:/，拖拉排序/}),pt=x=>[{x:x.x+x.width/2,y:x.y+x.height/2}],a=await grips.nth(0).boundingBox(),b=await grips.nth(1).boundingBox(),cdp=await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:pt(a)});await delay(80);await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:pt(b)});await delay(80);await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});await delay(300);console.log("拖曳排序送出",put||"（沒有）");
  await page.getByRole("button",{name:/隱藏/}).last().click();await delay(400);await page.screenshot({path:dir+"/sources-hidden.png"});
  const wide=await browser.newPage({viewport:{width:1440,height:900}});await wide.route("**/api/business/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:respond(r.request().url())})}));await wide.goto(base);await delay(1200);await wide.getByRole("button",{name:"管理來源"}).first().click();await delay(400);put="";wide.on("request",r=>{if(r.url().endsWith("/sources/reorder"))put=r.postData()});await wide.screenshot({path:dir+"/sources-1440.png"});await wide.getByRole("button",{name:/，拖拉排序/}).nth(0).dragTo(wide.getByRole("button",{name:/，拖拉排序/}).nth(1));await delay(300);console.log("滑鼠拖曳送出",put||"（沒有）");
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

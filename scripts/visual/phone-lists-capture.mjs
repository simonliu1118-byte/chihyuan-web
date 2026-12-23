// 手機緊湊列（CompactTable）截圖：門市訂購、黑名單、維修、出機、ERP 查詢結果。node scripts/visual/phone-lists-capture.mjs <輸出目錄>
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/phone-lists",port=4231,origin="http://127.0.0.1:"+port,base=origin+"/scripts/visual/phone-lists.html",scale=Number(process.env.SCALE??1);
mkdirSync(out,{recursive:true});
const none={ORDERED:null,ARRIVED:null,NOTIFIED:null,PICKED_UP:null};
const line=(id,itemCode,itemName,quantity,unitPrice)=>({id,itemCode,itemName,quantity,unitPrice});
const order=(id,name,status,extra={})=>({id,sequence:id,customerCode:"",closedAt:null,notificationAttempts:0,lastUnreachedDate:null,orderDate:"2026-10-28",customerName:name,honorific:"",phone:"",mobile:"0912345678",lineName:"",deposit:0,note:"",status,dates:none,hasEverOrdered:false,version:1,total:420,lines:[line(id*10,"T001","示範品項",2,210)],...extra});
const orders=[order(1,"王小明","REGISTERED"),
 order(2,"李小華","ORDERED",{phone:"071234567",lineName:"LINE小華",note:"請下午再聯絡",deposit:200,total:1650,dates:{...none,ORDERED:"2026-10-29"},hasEverOrdered:true,lines:[line(21,"T001","示範品項",2,210),line(22,"T002","名稱比較長的第二個示範品項十入裝",1,980),line(23,"T003","第三個品項",1,250)]}),
 order(3,"陳小美","NOTIFIED",{dates:{...none,ORDERED:"2026-10-29",ARRIVED:"2026-10-30",NOTIFIED:"2026-10-30"},hasEverOrdered:true}),
 order(4,"林大同","NOTIFIED",{total:0,dates:{...none,ORDERED:"2026-10-29",NOTIFIED:"2026-10-30"},hasEverOrdered:true,lines:[line(41,"T004","未定價品項",1,null)]})];
const black=(id,name,active=true)=>({id,sequence:id,active,joinedDate:"2026-10-30",name,honorific:"",phone:"",mobile:"0912345678",lineName:"LINE"+id,action:"REFUSE",actionDetail:"",reason:"示範理由，拒絕交易",version:1});
const steps={INSPECTED:null,SENT:null,REPAIRED:null,NOTIFIED:null,RETURNED:null};
const repair=(id,name,status,extra={})=>({id,sequence:id,photoCount:id,receivedDate:"2026-11-2"+id,customerCode:"C000"+id,customerName:name,honorific:"",mobile:"0912345678",phone:"",lineName:"",productKind:"OTHER",productText:"示範電療機",serialNo:"SN-00"+id,fault:"開機後沒有輸出，指示燈閃爍",purchaseDate:null,accessories:"",note:"",status,inspectResult:"",inspectProblem:"",cancelled:false,cancelReason:"",cancelledAt:null,sentAt:null,notifiedAt:null,closedAt:null,sendCarrier:"",sendTracking:"",returnMethod:"",returnCarrier:"",returnTracking:"",dates:steps,version:1,createdAt:"2026-11-20T00:00:00Z",updatedAt:"2026-11-20T00:00:00Z",...extra});
const repairs=[repair(1,"示範中醫診所","RECEIVED"),repair(2,"王小明","SENT",{inspectResult:"BAD",inspectProblem:"主機板",sentAt:"2026-11-28",dates:{...steps,INSPECTED:"2026-11-25",SENT:"2026-11-28"}})];
const equip=(id,name,months)=>({id,sequence:id,customerCode:"C000"+id,customerName:name,brand:"示範牌",category:"OTHER",categoryOther:"電療機",model:"M-"+id,saleDate:"2026-11-0"+id,quantity:1,warrantyStart:"2026-11-0"+id,warrantyEnd:"2027-10-31",machines:[{serialNo:"SN"+id,manufacturedMonth:"2026-08",assetNumber:"A-1"}],maintenance:!!months.length,months,completedMonths:months.slice(0,1),version:1,createdAt:"",updatedAt:""});
const history={rows:[{id:1,at:"2026-10-29T02:00:00Z",actorName:"測試員工",kind:"登記叫貨",before:{},after:{},reason:""}],nextCursor:null};
function data(p){
 if(p.endsWith("/history"))return history;
 if(p.endsWith("/orders"))return orders;if(p.endsWith("/blacklist"))return [black(7,"王小明"),black(8,"李小華"),black(9,"已移出顧客",false)];
 if(p.endsWith("/repairs"))return repairs;if(p.endsWith("/equipment"))return {rows:[equip(2,"名稱比較長的示範中醫診所台中分院",["2027-01","2027-07"]),equip(1,"示範診所",[])],nextBefore:null};return [];}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port),"--strictPort"],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 for(const width of [390,1440])for(const view of ["orders","blacklist","repairs","equipment","erp","receivable"]){
  const page=await browser.newPage({viewport:{width,height:844},deviceScaleFactor:scale});
  page.setDefaultTimeout(4000);page.on("pageerror",e=>console.log("E",view,e.message.slice(0,200)));
  await page.route(origin+"/api/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:data(new URL(r.request().url()).pathname)})}));
  await page.clock.setFixedTime(new Date("2026-11-30T10:00:00+08:00"));
  await page.goto(base+"?view="+(view==="blacklist"?"orders":view));await delay(900);
  if(view==="blacklist"){await page.getByRole("button",{name:"黑名單",exact:true}).first().click();await delay(500)}
  await page.screenshot({path:`${out}/${view}-${width}.png`,fullPage:true});
  const wide=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);if(wide>0)console.log("橫向溢出",view,width,wide);
  if(width===390&&view==="orders"){await page.locator(".cy-store-register").first().click();await delay(300);await page.screenshot({path:`${out}/orders-popover-390.png`,fullPage:true});
   await page.getByRole("button",{name:"展開操作紀錄"}).nth(1).click().catch(()=>{});await delay(300);await page.screenshot({path:`${out}/orders-history-390.png`,fullPage:true})}
  if(width===390&&view==="orders"){await page.getByRole("button",{name:"展開 訂購 2"}).click();await delay(200);await page.screenshot({path:`${out}/orders-open-390.png`,fullPage:true})}
  if(width===390&&view==="orders"){await page.getByRole("button",{name:/^補登單價/}).first().click();await delay(300);await page.screenshot({path:`${out}/orders-price-390.png`,fullPage:true})}
  if(width===390&&view==="repairs"){await page.getByRole("button",{name:"展開 維修 2"}).click();await page.locator(".cy-store-register").nth(1).click();await delay(300);await page.screenshot({path:`${out}/repairs-open-390.png`,fullPage:true})}
  if(width===390&&view==="receivable"){await page.getByRole("button",{name:/結帳單/}).first().click();await delay(300);await page.getByRole("button",{name:/610A/}).filter({visible:true}).first().click().catch(()=>{});await delay(200);await page.screenshot({path:`${out}/receivable-open-390.png`,fullPage:true})}
  if(width===390&&view==="equipment"){await page.getByRole("button",{name:/機身資料/}).first().click();await delay(300);await page.screenshot({path:`${out}/equipment-open-390.png`,fullPage:true})}
  await page.close();
 }
 await browser.close();
}finally{vite.kill()}

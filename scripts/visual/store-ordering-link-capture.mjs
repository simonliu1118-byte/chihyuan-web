// V0.34.3 門市訂購 → 加入叫貨單 screenshots: order list with the action, the add dialog, and the draft showing the merged line.
// Usage: PW=/path/to/playwright/index.js node scripts/visual/store-ordering-link-capture.mjs <outDir>
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/store-ordering-link",port=Number(process.env.PORT??4187),origin="http://127.0.0.1:"+port;
mkdirSync(out,{recursive:true});
const S=(id,name,kind="GENERAL")=>({id,name,kind,conditions:"",paymentTerms:"",sortOrder:id,isActive:true,note:""});
const names="永全 嘉品 其他 坤日 東昇 長生堂 興基達 知音 天德 育德 宏大 宇晶 大立信 愛民 綠薰舒 老謝 小東 三帆 全和 康得 華新 美德 立達 信義 新光 御品".split(" ");
const sources=[S(1,"台北"),S(2,"台中"),S(3,"洲美"),{...S(4,"定期中國貨"),kind:"CN_REGULAR"},{...S(5,"自訂中國貨"),kind:"CN_CUSTOM"},...names.map((n,i)=>({...S(10+i,n,"VENDOR"),sortOrder:10+i}))];
const recent=[18,12,10,14,11,17,13,15];
const line=(id,code,name,quantity,price)=>({id,itemCode:code,itemName:name,quantity,unitPrice:price,metadataMode:"",publisher:"",author:"",specification:""});
const order={id:1,sequence:1,customerCode:"",closedAt:null,notificationAttempts:0,lastUnreachedDate:null,orderDate:"2026-12-20",customerName:"王",honorific:"MS",callResult:"",phone:"071234567",mobile:"0912345678",lineName:"",deposit:0,note:"",status:"REGISTERED",dates:{ORDERED:null,NOTIFIED:null,PICKED_UP:null},hasEverOrdered:false,legacy:false,notifiedAt:null,cancelReason:"",version:1,createdAt:"2026-12-20T01:00:00Z",updatedAt:"2026-12-20T01:00:00Z",total:560,
 lines:[line(11,"A00473","三帆青草藥膠布(10入)",2,100),line(12,"A00121","示範品項二",3,50),line(13,"","手寫訂購品（無品號）",1,210)]};
const other={...order,id:2,sequence:2,customerName:"李",honorific:"",version:1,lines:[line(21,"A00473","三帆青草藥膠布(10入)",5,100)],total:500};
const links=[{lineId:11,linked:true,sourceName:"台北",orderingOrderId:20,sent:false},{lineId:12,linked:true,sourceName:"台中",orderingOrderId:21,sent:true},{lineId:13,linked:false,sourceName:"",orderingOrderId:null,sent:false}];
const dl=(id,code,name,qty,note)=>({id,section:"",sortOrder:id,itemCode:code,itemName:name,vendorItemCode:"",vendorItemName:name,vendorNameFollows:true,spec:"",publisher:"",author:"",quantityText:String(qty),quantity:qty,unit:"包",note,closedAs:null,closedNote:"",received:0,originalQuantity:null,purchaseAdded:false,cnDiscontinued:false,photo:false,state:"OPEN"});
const draft={id:20,sourceId:1,sourceName:"台北",sourceKind:"GENERAL",status:"DRAFT",storedStatus:"DRAFT",plannedSendDate:"2026-12-21",sentAt:null,note:"",version:3,revision:0,createdAt:"2026-12-21T01:00:00Z",lines:[dl(301,"A00473","三帆青草藥膠布(10入)",7,"王小姐 2、李 5"),dl(302,"A00555","全和舒軟紙膠15cm",4,"")],receipts:[],revisions:[]};
const row={id:20,sourceId:1,sourceName:"台北",sourceKind:"GENERAL",status:"DRAFT",plannedSendDate:"2026-12-21",sentAt:null,createdAt:"2026-12-21T01:00:00Z"};
function respond(url){const p=new URL(url).pathname;
 if(p==="/api/business/store/orders")return [order,other];
 if(p==="/api/business/store/blacklist")return [];
 if(p==="/api/business/store/blacklist/check")return {matches:[],lineCandidates:[]};
 if(p==="/api/business/store/orders/1/ordering-links")return {lines:links};
 if(p==="/api/business/ordering/sources")return sources;
 if(p==="/api/business/ordering/last-source")return {source_id:2};
 if(p==="/api/business/ordering/preferences/vendors")return recent;
 if(p==="/api/business/ordering/orders")return [row];
 if(p==="/api/business/ordering/drafts/open")return {drafts:[row],order:draft};
 if(p==="/api/business/ordering/orders/20")return draft;
 return [];}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(origin+"/scripts/visual/store.html");break}catch{await delay(500)}}
 const browser=await chromium.launch({executablePath:process.env.CHROME});
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:width>600?900:844},deviceScaleFactor:1});
  page.on("pageerror",e=>console.log("E",e.message.slice(0,200)));
  await page.route(origin+"/api/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:respond(r.request().url())})}));
  await page.clock.setFixedTime(new Date("2026-12-21T10:00:00+08:00"));
  const shot=async n=>page.screenshot({path:out+"/"+n+"-"+width+".png",fullPage:width<600&&!(await page.locator("dialog[open]").count())});
  await page.goto(origin+"/scripts/visual/store.html");await delay(1200);await shot("1-store-orders");
  await page.getByRole("button",{name:"加入叫貨單"}).first().click();await delay(900);await shot("2-add-dialog");
  await page.getByLabel("全部廠商").selectOption("30");await delay(400);await shot("3-add-dialog-all-vendors");
  await page.goto(origin+"/scripts/visual/ordering.html");await delay(1500);
  if(width<600){await page.getByText("草稿",{exact:true}).first().click();await delay(800)}
  await page.getByText("台北",{exact:true}).first().click({timeout:4000}).catch(()=>console.log("mobile: source tab not found at",width));await delay(1200);await shot("4-ordering-draft");
  await page.close();
 }
 await browser.close();
}finally{vite.kill()}

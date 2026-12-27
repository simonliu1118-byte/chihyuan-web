import {mkdirSync} from "node:fs";
import {createRequire} from "node:module";

// 庫存盤點 screenshots against a mocked API (no identity, no D1).
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const output=process.argv[2]??"stocktake-shots";
const origin=process.env.VISUAL_ORIGIN??"http://127.0.0.1:4219";
mkdirSync(output,{recursive:true});
const reply=(data)=>({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data})});
const STATUSES=["COUNTING","RECOUNTING","COUNTING","WRITE_FAILED","ERP_CONFIRMED","COUNTING"];
const sheets=STATUSES.map((status,i)=>({sheetNo:"90"+String(7-i).padStart(4,"0"),sheetDate:"2026-12-"+String(15-i*2).padStart(2,"0"),status,version:1,detailReadAt:"2026-12-10T01:00:00Z",
 firstConfirmedAt:null,secondConfirmedAt:null,erpConfirmedAt:null,writeQueryId:null,writeResult:null,total:2,counted:1,recountNeeded:0}));
const line=(n,code,name)=>({sheetNo:"900007",lineKey:"0000"+n,seq:"0000"+n,itemCode:code,itemName:name,spec:"",warehouseName:"一樓倉",location:"1324",unit:"本",batch:"",isAdded:false,erpSeq:null,
 firstQty:null,firstBy:null,firstAt:null,recountQty:null,recountBy:null,recountAt:null,locked:false,version:1});
const detail={sheet:sheets[0],lines:[line(1,"B0001","合成書名甲"),line(2,"B0002","合成書名乙")],
 locationCounts:[1,2].map(n=>({id:n,sheetNo:"900007",sourceLineKey:"0000"+n,warehouseName:"一樓倉",locationCode:"1324",erpLocationCode:"1324",manualVerifiedAt:null,manualVerifiedBy:null,
  firstQty:null,firstBy:null,firstAt:null,recountQty:null,recountBy:null,recountAt:null,version:1,rev:1}))};
const items=Array.from({length:24},(_,i)=>({itemCode:"B"+String(1000+i),itemName:"合成書名"+"第"+(i+1)+"集特別版"}));
const records=[
 {source:"ERP",id:2,sheetNo:"900003",sheetDate:"2026-11-20",archivedAt:"2026-11-25T00:00:00Z",sourceStatus:"ERP_CONFIRMED",firstConfirmedName:"合成人員甲",firstConfirmedAt:"2026-11-20T03:00:00Z",secondConfirmedName:null,secondConfirmedAt:null,erpConfirmedAt:null,manual:null,
  items,participants:[{memberId:1,name:"合成人員甲",firstAt:null,lastAt:null,firstCountAt:"2026-11-20T01:00:00Z",recountAt:null},{memberId:2,name:"合成人員乙",firstAt:null,lastAt:null,firstCountAt:null,recountAt:"2026-11-21T01:00:00Z"}]},
 {source:"ERP",id:1,sheetNo:"900001",sheetDate:"2026-10-02",archivedAt:"2026-10-05T00:00:00Z",sourceStatus:"ERP_CONFIRMED",firstConfirmedName:null,firstConfirmedAt:null,secondConfirmedName:null,secondConfirmedAt:null,erpConfirmedAt:null,manual:null,
  items:items.slice(0,3),participants:[]},
];
let manual=[{source:"MANUAL",id:1,sheetNo:"手寫-01",sheetDate:"2026-12-05",archivedAt:null,sourceStatus:null,firstConfirmedName:null,firstConfirmedAt:null,secondConfirmedName:null,secondConfirmedAt:null,erpConfirmedAt:null,items:[],participants:[],
 manual:{content:"一樓書櫃 A 區到 D 區\n二樓雜誌架，已確認數量與帳面相符，缺書三本已另行登記，其餘待下週補盤。",firstPerson:"小明",recountPerson:"小華",note:"紙本盤點表已歸檔",createdName:"合成人員甲",createdAt:"2026-12-05T08:00:00Z",updatedAt:"2026-12-05T08:00:00Z",canManage:true}}];
const browser=await chromium.launch(process.env.PW_CHANNEL?{channel:process.env.PW_CHANNEL}:{executablePath:process.env.CHROME??"/usr/bin/google-chrome"});
try{
 async function open(width,height=900){
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:Number(process.env.SCALE??1)});
  page.on("pageerror",e=>console.error("pageerror",e.message));
  await page.route(origin+"/api/**",async route=>{
   const req=route.request(),url=new URL(req.url()),path=url.pathname,method=req.method();
   if(path==="/api/business/store/stocktake/records"&&method==="GET")
    return route.fulfill(reply({records:[...manual,...records].sort((a,b)=>b.sheetDate.localeCompare(a.sheetDate)),nextBefore:null}));
   if(path==="/api/business/store/stocktake/records/manual"&&method==="POST"){
    const b=req.postDataJSON();manual=[{source:"MANUAL",id:manual.length+5,sheetNo:b.sheetNo||null,sheetDate:b.recordDate,archivedAt:null,sourceStatus:null,firstConfirmedName:null,firstConfirmedAt:null,secondConfirmedName:null,secondConfirmedAt:null,erpConfirmedAt:null,items:[],participants:[],
     manual:{content:b.content,firstPerson:b.firstPerson||null,recountPerson:b.recountPerson||null,note:b.note||null,createdName:"合成人員甲",createdAt:"2026-12-16T00:00:00Z",updatedAt:"2026-12-16T00:00:00Z",canManage:true}},...manual];
    return route.fulfill(reply(manual[0]));
   }
   if(path==="/api/business/store/stocktake")return route.fulfill(reply(url.searchParams.get("ignored")?[{sheetNo:"900010",createdAt:"2026-12-10T01:00:00Z"},{sheetNo:"900011",createdAt:"2026-12-11T01:00:00Z"}]:sheets));
   if(path.includes("/manual-locations"))return route.fulfill(reply([1,2,3].map(n=>({locationCountId:n,sheetNo:"900007",itemCode:"A0020"+n,batch:n===2?"L20261201":"",warehouseName:"一樓倉",erpLocationCode:n===3?null:"A-01-0"+n,locationCode:"B-02-0"+n,verifiedAt:n===3?"2026-12-12T01:00:00Z":null,version:1}))));
   if(path.startsWith("/api/business/store/stocktake/9"))return route.fulfill(reply(detail));
   if(path.includes("/erp"))return route.fulfill(reply([]));
   return route.fulfill(reply({}));
  });
  await page.goto(origin+"/scripts/visual/stocktake.html");
  await page.waitForTimeout(800);
  return page;
 }
 let p=await open(1440,820);
 await p.screenshot({path:output+"/01-list-1440.png"});
 await p.locator(".cy-result-row").first().click();await p.waitForTimeout(500);
 await p.screenshot({path:output+"/02-selected-1440.png"});
 await p.getByRole("button",{name:"盤點紀錄"}).click();await p.waitForTimeout(500);
 await p.screenshot({path:output+"/03-records-1440.png"});
 await p.getByRole("button",{name:"顯示詳細"}).nth(1).click();await p.waitForTimeout(300);
 await p.screenshot({path:output+"/04-detail-synced-1440.png"});
 await p.locator("dialog[open] .cy-dialog-close").first().click();await p.waitForTimeout(200);
 await p.getByRole("button",{name:"顯示詳細"}).nth(0).click();await p.waitForTimeout(300);
 await p.screenshot({path:output+"/05-detail-manual-1440.png"});
 await p.locator("dialog[open] .cy-dialog-close").first().click();await p.waitForTimeout(200);
 await p.getByRole("button",{name:"新增紀錄"}).click();await p.waitForTimeout(300);
 await p.screenshot({path:output+"/06-add-form-1440.png"});
 await p.close();
 p=await open(390,800);
 await p.screenshot({path:output+"/07-mobile-list-390.png"});
 await p.locator(".cy-result-row").first().click();await p.waitForTimeout(400);
 await p.screenshot({path:output+"/08-mobile-detail-390.png"});
 await p.getByRole("button",{name:"盤點紀錄"}).click().catch(()=>{});
 await p.close();
 p=await open(390,800);
 await p.getByRole("button",{name:"盤點紀錄"}).click();await p.waitForTimeout(500);
 await p.screenshot({path:output+"/09-mobile-records-390.png"});
 await p.close();
 p=await open(390,800);
 await p.getByRole("button",{name:"盤點紀錄"}).click();await p.waitForTimeout(500);await p.getByRole("button",{name:"設定忽略底稿"}).click();await p.waitForTimeout(400);
 await p.screenshot({path:output+"/10-mobile-ignored-390.png"});await p.close();
 p=await open(390,800);
 await p.locator(".cy-result-row").first().click();await p.waitForTimeout(400);
 await p.getByRole("button",{name:"ERP 儲位待手動修改"}).click();await p.waitForTimeout(400);
 await p.screenshot({path:output+"/11-mobile-manual-390.png"});await p.close();
}finally{await browser.close()}

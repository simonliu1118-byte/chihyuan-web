// 單據明細與管理設定的手機緊密表格截圖。node scripts/visual/phone-details-capture.mjs <輸出目錄>
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/phone-details",port=4233,origin="http://127.0.0.1:"+port,base=origin+"/scripts/visual/phone-details.html",scale=Number(process.env.SCALE??1);
mkdirSync(out,{recursive:true});
const at="2026-11-29T02:00:00Z";
const op={id:1,employeeNo:"9001",displayName:"測試員工"};
const line=(id,no,name,quantity,unit,price)=>({id,itemId:id,itemNoSnapshot:no,itemNameSnapshot:name,specSnapshot:null,quantity,unitSnapshot:unit,unitPrice:price,note:null,sortOrder:id});
const order={id:1,workOrderRef:"SO20261129001",customerId:1,customerNoSnapshot:"C0001",customerNameSnapshot:"示範中醫診所",orderDate:"2026-11-29",operator:op,statusCode:"pending",erpNo:null,hidePriceOnSalesDocument:false,
 invoiceTypeCode:null,receiptOptionCode:null,voidedAt:null,revision:1,updatedAt:at,note:"請下午送達",createdAt:at,lines:[line(1,"A00201","全和舒軟紙膠15cm","20","箱","1200"),line(2,"A00739","名稱比較長的第二個示範品項十入裝","1","盒","350"),line(3,"A00016","全和舒軟紙膠10cm","100","箱","900.5")]};
const event=(id,entityType,entityKey,action,before,after)=>({id,entityType,entityKey,action,actorEmployeeId:1,actor:op,occurredAt:at,statusFrom:null,statusTo:null,requestId:"req-"+id,before,after,metadata:null});
const events=[event(3,"item","1","update",{name:"示範商品",storePrice:"330"},{name:"示範商品新名稱",storePrice:"350"}),event(2,"customer","1","create",null,{name:"示範中醫診所"}),event(1,"sales_work_order","1","update",{note:"舊備註"},{note:"請下午送達"})];
const copies=[{provider:"r2",status:"verified"},{provider:"gcs",status:"verified"}];
const set=(n,status,extra={})=>({backupId:"backup-2026112"+n+"-abcdef0123456789",createdAt:"2026-11-2"+n+"T18:00:00Z",appVersion:"0.34.18",schemaVersion:"0115",dataSha256:"ab12".repeat(16),byteLength:48_200_112,recordCount:120_233,status,triggerKind:"scheduled",copies,canRetry:false,...extra});
const backups={configured:true,recoveryConfigured:true,scheduleEnabled:true,recoveryReady:true,rehearsalHistoryAvailable:true,
 sets:[set(9,"verified"),set(8,"partial",{canRetry:true,copies:[copies[0],{provider:"gcs",status:"failed"}]})],
 rehearsals:[{eventId:1,backupId:"backup-20261129-abcdef0123456789",occurredAt:at,status:"verified",provider:"r2",phase:null,errorCode:null,requestId:"req-9"}]};
const shift=(id,name,code,extra={})=>({id,name,code,is_active:1,sort_order:id,start_time:"09:00",end_time:"17:30",break_start:"12:30",break_end:"13:30",normal_minutes:450,is_flexible:0,...extra});
const shifts=[shift(1,"早班","A"),shift(2,"名稱較長的晚班","B",{start_time:"13:00",end_time:"21:30",break_start:null,break_end:null}),shift(3,"彈性","F",{is_flexible:1,normal_minutes:480,is_active:0})];
const law=(key,revision,extra={})=>({key:"law:"+key,checked_at:at,success_at:at,error:"",revision,review_required:0,source_url:"",...extra});
const laws=[law("labor","2024-07-31"),law("leave","2026-09-30",{review_required:1}),law("gender","2026-12-02",{review_required:1}),law("minimum","2019-12-04")];
const proposal=(id,status,extra={})=>({id,lawKey:"law:leave",lawName:"勞工請假規則",lawUrl:"https://law.moj.gov.tw/",title:"喪假事件額度調整",summary:"勞工請假規則修正，喪假事件額度選項增加 10 日。",legalSource:"勞工請假規則第 3 條（115/09/30 修正）",
 changes:[{target:"leave_type",code:"婚",name:"婚假",field:"quota_days",from:8,to:14}],invalid:false,proposedBy:"Claude",proposedAt:at,status,decidedBy:null,decidedAt:null,decisionNote:null,...extra});
const proposals=[proposal(2,"pending"),proposal(1,"rejected",{decidedBy:1,decidedByName:"合成管理員",decidedAt:at,decisionNote:"施行日期未到"})];
const version=(id,kind,from,to="9999-12-31")=>({id,kind,effective_date:from,valid_until:to,source_url:"https://example.test/",source_hash:"x"});
const rules={versions:["labor","pension","health","health_supplement","tax"].map((k,i)=>version(i+1,k,"2026-01-01")).concat(version(9,"labor","2027-01-01")),states:["labor","pension","health","health_supplement","tax"].map(kind=>({kind,checked_at:at,success_at:at,error:""}))};
const item={id:1,itemNo:"DEMO-001",name:"示範醫療用品",spec:"標準型",baseUnit:"盒",plannedItemNo:null,erpCategoryName:"示範分類",category:null,cost:"120",costTaxMode:"exclusive",storePrice:"330",clinicPrice:"250",isActive:true,revision:1,updatedAt:at,createdAt:at,
 erpSyncedAt:at,erpLatestSuccessfulSyncAt:at,notes:"",erpProfile:{version:1,fields:{}},unitConversions:[],platformFeeCategories:[],wholesalePrices:[],onlinePrices:[],
 erpWarehouses:[{warehouse_code:"D01",warehouse_name:"示範倉",warehouse_kind:"1:存貨倉",location:"A-01",safety_stock:"12",reorder_point:"20",economic_quantity:"24",read_at:at},{warehouse_code:"D02",warehouse_name:"門市倉",warehouse_kind:"1:存貨倉",location:"",safety_stock:"0",reorder_point:"5",economic_quantity:"0",read_at:at}]};
const app=(id,zh,extra={})=>({application_id:id,display_name:id,display_name_zh:zh,application_status:"active",enabled:1,core_access_locked:0,sso_return_url:"https://"+id.toLowerCase()+".example.test/auth/return",...extra});
const snapshot={workspaceId:"W",applicationOrder:[],actor:{employeeId:"E1",workspaceRole:"SUPER_ADMIN",isIdentityAdmin:true},testingAccountDeletionAllowed:false,employees:[],directAccess:[],
 applications:[app("CYID","帳號中心",{core_access_locked:1,sso_return_url:null}),app("CYAccountingWeb","會計網站"),app("CYPriceDesk","報價台"),app("CYInvoice","",{enabled:0,sso_return_url:null})]};
function data(p){
 if(p.endsWith("/admin/snapshot"))return snapshot;if(p.includes("application-order"))return {order:[]};if(p.includes("security"))return {policy:{otpResendCooldownSeconds:60,otpMaxAttempts:5,otpMaxSentPerEmailPurposeHour:5,emailDailyLimit:90}};if(p.includes("/module-access/admin"))return {modules:[["CUSTOMERS","客戶"],["ITEMS","商品"],["ITEMS_COST_MARGIN","商品－成本及毛利分析"],["ORDERS","銷售工單"],["ORDERING","叫貨"],["WORKLOGS","工作日誌"],["ERP_ITEM_QUERY","ERP 商品查詢"],["ERP_CUSTOMER_QUERY","ERP 客戶查詢"],["ERP_RESTOCK_ASSIST","進貨輔助"]].map(([code,label])=>({code,label,route:null})),grants:[],groups:[{id:1,name:"門市",modules:["CUSTOMERS","ITEMS"],applications:["CYPriceDesk"],revision:1,memberCount:0},{id:2,name:"倉管",modules:["ITEMS","ORDERING","ERP_ITEM_QUERY"],applications:[],revision:1,memberCount:0}],memberships:[]};
 if(p.endsWith("/items"))return {items:[item],nextCursor:null};if(p.endsWith("/items/1"))return item;if(p.endsWith("/items/lookups"))return {itemCategories:[],erpCategories:[]};
 if(p.endsWith("/photos"))return {photos:[]};if(p.endsWith("/price-history"))return [{id:2,occurredAt:at,before:{門市價:"330",診所價:"250"},after:{門市價:"350",診所價:"260"}},{id:1,occurredAt:at,before:{備註:null},after:{備註:"示範備註"}}];
 if(p.endsWith("/orders/lookups"))return {actor:op,customers:[],items:[],operators:[op]};
 if(p.endsWith("/orders"))return {items:[order],nextCursor:null,statusCounts:{pending:1}};if(p.endsWith("/orders/1"))return order;
 if(p.endsWith("/admin/audit"))return {events,nextCursor:null,actors:[op]};if(p.includes("backup"))return backups;
 if(p.endsWith("/shift-types"))return shifts;if(p.endsWith("/legal-updates"))return laws;if(p.endsWith("/legal-proposals"))return proposals;if(p.endsWith("/legal-schedules"))return [{key:"gender_maternity",effective_date:null}];
 if(p.endsWith("/payroll-rules"))return rules;if(p.includes("bank"))return {count:5832,sourceUrl:"",state:{checked_at:at,success_at:at,error:""}};return [];}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port),"--strictPort"],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 const shot=async(width,view)=>{
  const page=await browser.newPage({viewport:{width,height:844},deviceScaleFactor:scale});page.setDefaultTimeout(4000);page.setDefaultNavigationTimeout(20000);
  page.on("pageerror",e=>console.log("E",view,e.stack.slice(0,500)));
  await page.route(origin+"/api/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:data(new URL(r.request().url()).pathname)})}));
  await page.goto(base+"?view="+view);await delay(1200);
  if(view==="order"&&width===390){await page.getByText("SO20261129001").first().click();await delay(600)}
  if(view==="legal"){await page.getByRole("button",{name:/已處理/}).click().catch(()=>{});await delay(200)}
  if(view==="registry"){await page.getByText("系統與安全").first().click();await delay(400)}
  if(view==="groups"){await page.getByText("權限群組").first().click();await delay(400)}
  if(view==="item"){await page.getByText("示範醫療用品").first().click();await delay(500);await page.locator("details:has(.cy-ct,.cy-op-table)").evaluateAll(xs=>xs.forEach(x=>{x.open=true}));await delay(200)}
  await page.screenshot({path:`${out}/${view}-${width}.png`,fullPage:true});
  const wide=await page.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,...[...document.querySelectorAll(".cy-ct")].map(x=>x.scrollWidth-x.clientWidth)]);if(wide.some(x=>x>0))console.log("橫向溢出",view,width,wide);
  if(width===390){for(const b of (await page.locator(".cy-ct-toggle").all()).slice(0,3))await b.click().catch(()=>{});await delay(200);await page.screenshot({path:`${out}/${view}-open-390.png`,fullPage:true})}
  if(width===390&&view==="item"){await page.evaluate(()=>scrollTo(0,0));await page.getByRole("button",{name:"更多操作"}).first().click();await delay(300);await page.keyboard.press("ArrowDown");await page.getByRole("menuitem",{name:"修改紀錄"}).click({force:true});await delay(400);await page.screenshot({path:`${out}/item-history-390.png`})}
  if(width===390&&["shifts","registry"].includes(view)){ // 手把要能用觸控拖曳：把第 1 列拖到第 2 列
   let put="";page.on("request",r=>{if(r.method()==="PUT")put=r.postData()});
   const grips=page.getByRole("button",{name:/，拖拉排序/}),a=await grips.nth(0).boundingBox(),b=await grips.nth(1).boundingBox();
   const cdp=await page.context().newCDPSession(page),pt=x=>[{x:x.x+x.width/2,y:x.y+x.height/2}];
   await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:pt(a)});await delay(100);await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:pt(b)});await delay(100);await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});await delay(300);
   console.log("拖曳排序送出",view,put||"（沒有）");}
  await page.close();};
 const only=process.env.ONLY?.split(",");
 for(const width of [390,1440])await Promise.all(["order","audit","backup","usage","shifts","legal","brackets","bank","item","registry","groups"].filter(v=>!only||only.includes(v)).map(v=>shot(width,v)));
 await browser.close();
}finally{vite.kill()}

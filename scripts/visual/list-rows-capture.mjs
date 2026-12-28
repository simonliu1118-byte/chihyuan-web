/** 各模組左側清單截圖與量測（真正的頁面、假資料）：PW=… SCALE=2 [ONLY=customer,item] [WIDTHS=1440,390] node scripts/visual/list-rows-capture.mjs <輸出資料夾> */
import {createRequire} from "node:module";import {spawn} from "node:child_process";import {mkdirSync} from "node:fs";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright"),out=process.argv[2]??"artifacts/list-rows";mkdirSync(out,{recursive:true});
const root=new URL("../../",import.meta.url).pathname,port=Number(process.env.PORT??4431),origin="http://127.0.0.1:"+port,at="2026-12-24T02:00:00.000Z",Q=n=>n*10000;
const status=(id,name,light)=>({id,code:"S"+id,name,light,sortOrder:id,isActive:true,updatedAt:at});
const statuses=[status(1,"正常往來","GREEN"),status(2,"需預收款","ORANGE"),status(3,"已歇業","CLOSED"),status(4,"已拜訪","BLUE"),status(5,"少量叫貨","YELLOW"),status(6,"不再往來","RED"),status(7,"未拜訪","BLACK")];
const named=(id,name,more={})=>({id,code:"X"+id,name,sortOrder:id,isActive:true,updatedAt:at,...more});
const regions=["NORTH 基隆市 臺北市 新北市 桃園市 新竹市 新竹縣 宜蘭縣","CENTRAL 苗栗縣 臺中市 彰化縣 南投縣 雲林縣","SOUTH 嘉義市 嘉義縣 嘉義縣/市 臺南市 高雄市 屏東縣","EAST 花蓮縣 臺東縣","ISLANDS 澎湖縣 金門縣 連江縣","OTHER 網路 國際"]
 .flatMap(line=>{const [groupCode,...names]=line.split(" ");return names.map(name=>({name,groupCode}))}).map((r,i)=>named(i+1,r.name,{groupCode:r.groupCode}));
const kinds=["中醫診所","中醫醫院","西醫診所","獸醫診所","治療所","藥局","藥廠","器材同行","書局","學校/教學單位","民俗整復美容","網路客戶","一般客戶","其他"].map((n,i)=>named(i+1,n));
const erpCategories=Object.entries({A:"醫療儀器 醫療器材 針灸針 其他針具 拔罐器材 放血器材 其他器材 一般耗材 埋線耗材 傷科耗材 電極線/貼片 藥膏 藥布 床/椅 枕頭 護具",B:"本版書 外版書 簡體書",C:"艾條 艾絨 溫灸器",D:"身體部位穴位模型 掛圖",E:"文具 清潔用品",
 F:"拔罐槍零件 拔罐杯零件 銅人配件 噴霧架/腳架零件 整脊床/摺疊床零配件 魔可舒配件 封口機配件 薰蒸機零配件 電療機配件 粉碎機零件 其他",G:"維修 訂製"}).flatMap(([p,names])=>names.split(" ").map((name,i)=>({code:p+String(i+1).padStart(2,"0"),name})));
const tags=Object.fromEntries(Object.entries({ended:"絕版 停售 停產 無生產 無代理 無經銷",outOfStock:"缺書 缺貨 無貨 再版中 未出版",lastFew:"最後1本 最後1個 最後1片 最後2片 最後2尊 最後一批 舊價最後1本 最後1支/暫缺",changed:"改版 改款 升級8冊版 改艾功夫",special:"特訂 需確認"}).flatMap(([kind,names])=>names.split(" ").map(n=>[n,kind])));
const pick=(rows,name)=>{const row=rows.find(r=>r.name===name);return row?{id:row.id,code:row.code,name}:null};
const customer=(id,customerNo,shortName,s,region,category,more={})=>({id,customerNo,shortName,fullName:shortName,taxId:null,category:pick(kinds,category),region:pick(regions,region),ownerDepartment:null,ownerEmployee:null,erpSalesperson:"888",erpSyncedAt:at,erpMissingSince:null,status:statuses[s],revision:1,updatedAt:at,...more});
const item=(id,itemNo,name,erpCategoryName,isActive=true,plannedItemNo=null)=>({id,itemNo,name,spec:null,baseUnit:"個",category:null,erpCategoryName,cost:null,costTaxMode:null,storePrice:null,clinicPrice:null,isActive,revision:1,updatedAt:at,plannedItemNo});
const sale=(id,customerNameSnapshot,statusCode,d)=>({id,workOrderRef:"O202612"+d+"001",erpNo:null,orderDate:"2026-12-"+d,customerNameSnapshot,statusCode,revision:1,updatedAt:at});
const defect=(id,d,customerNameSnapshot,itemNoSnapshot,itemNameSnapshot,statusCode,invalidatedAt=null)=>({id,reportedDate:"2026-12-"+d,customerNameSnapshot,itemNoSnapshot,itemNameSnapshot,statusCode,invalidatedAt,ownerEmployee:{id:1,displayName:"王小明"},defectDescription:"示範",revision:1,updatedAt:at});
const log=(id,d,employeeName,typeName,from,to,statusCode)=>({id,statusCode,employeeId:id,employeeName,employee:{displayName:employeeName},revision:1,note:"",logDate:d,dateFrom:from,dateTo:to,workDays:"5",typeCode:"T1",typeName,entries:[]});
const order=(id,sourceName,sentAt,s)=>({id,sourceId:id,sourceName,sourceKind:"GENERAL",status:s,plannedSendDate:sentAt.slice(0,10),sentAt,createdAt:sentAt});
const sheet=(sheetNo,d,s)=>({sheetNo,sheetDate:"2026-12-"+d,status:s,version:1,detailReadAt:at,firstConfirmedAt:null,secondConfirmedAt:null,erpConfirmedAt:null,writeQueryId:null,writeResult:null,total:2,counted:1,recountNeeded:0});
const out1=(id,contractor_id,contractor_name_snapshot,d,statusCode,item_name)=>({id,outsourcing_ref:"M2026120100"+id,contractor_id,contractor_name_snapshot,order_date:"2026-12-"+d,statusCode,flags:[statusCode],
 products:[{id,item_no:"F001",item_name,unit:"個",planned_quantity:Q(5),stocked_quantity:0,progress:0,rework_quantity:0}]});
const bill=(id,contractor_name,period_month,statement_date,total_amount,status_code,paymentStatus)=>({id,contractor_id:id,contractor_name,period_month,statement_date,total_amount,status_code,paymentStatus,paid_amount:0,revision:1,lines:[],adjustments:[],payments:[]});
const vendor=(id,displayName,phone,billingMethod,isActive=true)=>({id,displayName,phone,phone2:null,billingMethod,isActive,entityType:"organization",revision:1,updatedAt:at});
const bom=(id,finishedItemNo,finishedItemName,isActive=true)=>({id,finishedItemId:id,finishedItemNo,finishedItemName,isActive,outputQuantity:"1",outputUnit:"個",componentCount:2,revision:1,updatedAt:at});
const person=(id,employee_no,name,s,store_name)=>({id,employee_no,name,status:s,store_name});
const LONG="示範醫療器材加工股份有限公司台中分公司";
const lists={
 "/customers":[customer(1,"AC0001","高美中醫",0,"臺中市","中醫診所"),customer(2,"AC0002","示範中醫聯合診所",3,"臺北市","中醫診所"),customer(3,"BC0012",LONG,1,"高雄市","器材同行"),customer(4,"BC0031","示範整復推拿",4,"嘉義縣/市","民俗整復美容"),
  customer(5,"CC0007","示範科技大學",3,"新北市","學校/教學單位"),customer(6,"DC0100","示範中醫診所",2,"花蓮縣","中醫診所"),customer(7,"DC0123","示範動物醫院",5,"桃園市","獸醫診所"),customer(8,"EC0009","示範診所",6,"臺南市","西醫診所",{erpMissingSince:at}),
  customer(9,"EC0010","示範治療所",0,null,"治療所"),customer(10,null,"尚未有編號的客戶",3,"網路",null)],
 "/items":[item(1,"A00001","志遠拔罐杯#1","拔罐器材"),item(2,"B012345","<停售>示範手套無粉(M)100入","一般耗材"),item(3,"C012346","示範人體骨骼模型真人比例(含支架與底座)","身體部位穴位模型"),item(4,"D012347","示範品名非常非常長一直寫到兩行都放不下的商品名稱用來檢查刪節號有沒有正常顯示","整脊床/摺疊床零配件"),item(5,"E0123456","示範已刪除商品","針灸針",false),item(6,"A00050","有預定新品號的商品","針灸針",true,"A000501")],
 "/orders":[sale(1,"高美中醫","created","24"),sale(2,LONG,"created","23")],
 "/defects":[defect(1,"24","高美中醫","A00001","志遠拔罐杯#1","created"),defect(2,"20",LONG,"C012346","示範人體骨骼模型真人比例(含支架與底座)加長版","processing"),defect(3,"18","示範中醫診所","B012345","示範手套無粉(M)100入","resolved"),defect(4,"12","示範聯合診所","D01234","示範針灸針","created",at)],
 "/worklogs":[log(1,"2026-12-24","王小明","美編","2026-12-18","2026-12-24","pending_review"),log(2,"2026-12-23","歐陽小美","網路銷售客服","2026-12-17","2026-12-23","reviewed"),log(3,"2027-01-02","陳大文","美編","2026-12-28","2027-01-02","created")],
 "/ordering/orders":[order(1,"示範供應商",at,"SENT"),order(2,LONG,"2026-12-20T02:00:00Z","PARTIAL"),order(3,"台中","2026-12-10T02:00:00Z","CLOSED")],
 "/store/stocktake":[sheet("2201-20261224001","24","COUNTING"),sheet("2201-20261220001","20","RECOUNTING"),sheet("2201-20261215001","15","WRITING"),sheet("2201-20261210001","10","WRITE_FAILED"),sheet("2201-20261205001","05","ERP_CONFIRMED")],
 "/outsourcing/orders":[out1(1,1,"示範印刷廠","24","pending_issue","示範外盒"),out1(2,2,LONG,"20","in_production","示範外盒"),out1(3,1,"示範印刷廠","12","pending_stock_in","示範說明書"),out1(4,1,"示範印刷廠","12","closed","示範外盒")],
 "/outsourcing/statements":[bill(1,"示範印刷廠","2026-12","2026-12-24",1260000,"draft","unpaid"),bill(2,LONG,"2026-11","2026-11-30",123850000,"confirmed","unpaid"),bill(3,"示範包材行",null,"2026-11-18",840000,"confirmed","partial"),bill(4,"示範印刷廠","2026-10","2026-10-31",975000,"confirmed","paid")],
 "/outsourcing/contractors":[vendor(1,"示範印刷廠","0422223333","monthly"),vendor(2,"示範包材行","0912345678","single"),vendor(3,LONG,"0223456789","monthly"),vendor(4,"示範舊廠商",null,"single",false)],
 "/outsourcing/boms":[bom(1,"A00001","示範拔罐杯組"),bom(2,"D012347","示範人體骨骼模型真人比例(含支架與底座)"),bom(3,"C012345","示範零件組",false)],
 "/hr/employees":[person(1,"E001","王小明","active","台中門市"),person(2,"E002","陳大文","active",null),person(3,"E003","歐陽小美","probation","台中門市"),person(4,"E004","林示範","leave","高雄門市"),person(5,"E005","張範例","terminated",null)],
};
const plain={"/customers/lookups":{actor:{appMemberId:1,employeeNo:"A001",displayName:"示範"},departments:[],customerCategories:kinds,customerStatuses:statuses,regions,owners:[{id:1,employeeNo:"A001",displayName:"王小明",isActive:true},{id:2,employeeNo:"A002",displayName:"陳大文",isActive:true}],employees:[],salesEmployees:[]},
 "/items/lookups":{itemCategories:[],erpCategories,erpCategoryGroups:{A:"醫療器材",B:"書籍",C:"保健用品",D:"模型掛圖",E:"其他",F:"零配件",G:"維修訂製"},nameTags:tags,nameTagsInUse:Object.keys(tags)},"/items/platforms":[],"/ordering/suppliers":[["A001","示範印刷廠","A","印刷","01","月結30天"],["A002",LONG,"A","印刷","02","貨到付款"],["B001","示範包材行","B","包材","01","月結30天"],["B002","示範舊廠商","B","包材",null,null]].map(([supplierNo,shortName,category,categoryName,paymentTerm,paymentTermName],i)=>({id:i+1,supplierNo,shortName,fullName:shortName,taxId:null,category,categoryName,paymentTerm,paymentTermName,purchaser:"E01",purchaserName:"王小明",erpMissingSince:i===3?at:null})),
 "/orders/lookups":{actor:{appMemberId:1},customers:[],items:[],employees:[]},"/defects/lookups":{actor:{appMemberId:1},customers:[],items:[],employees:[]},
 "/worklogs/configuration":{actorId:1,canReview:true,people:[{id:1,name:"王小明",enabled:true}],categories:[],types:[],platforms:[],scoringRows:[]},
 "/outsourcing/lookups":{items:[],contractors:[]},"/outsourcing/stock":{items:[],stockRevision:null},"/outsourcing/stock/groups":{items:[]},
 "/ordering/sources":[["台中","GENERAL"],["桃園","GENERAL"],["一般中國貨","CN_REGULAR"],["自訂中國貨","CN_CUSTOM"],...["示範印刷廠","示範包材行","示範醫療器材","示範拔罐器材行","示範針灸用品","示範模型公司","示範書局","示範紙器廠","示範塑膠工業","示範貿易公司","示範床業","示範五金行"].map(x=>[x,"VENDOR"])].map(([name,kind],i)=>({id:i+1,name,kind,conditions:"",paymentTerms:"",sortOrder:i,isActive:i!==15,version:1})),"/ordering/pending":[],"/ordering/drafts/open":{drafts:[],order:null},"/ordering/vendors/status":[],"/ordering/preferences/vendors":[],"/hr/lookups":{stores:[],members:[],jobTitles:[]}};
const bare=new Set(["/ordering/orders","/store/stocktake"]);
const shots=[["customer"],["item"],["sales"],["defect"],["worklog"],["ordering",/^叫貨(單|紀錄)/],["stocktake"],["outsourcing"],["outsourcing",/^對帳/,"statements"],["outsourcing",/^協力廠商/,"contractors"],["outsourcing",/^BOM/,"boms"],["hr"],["supplier"]];
const vite=spawn(process.execPath,[root+"node_modules/.bin/vite",root+"scripts/visual","--config",root+"scripts/visual/vite.config.ts","--port",String(port)],{cwd:root,stdio:"ignore"});
const browser=await chromium.launch();let bad=0;
try{
 for(let i=0;i<60;i++){try{if((await fetch(origin+"/list-rows.html")).ok)break}catch{}await new Promise(r=>setTimeout(r,250))}
 for(const width of (process.env.WIDTHS??"1440,390").split(",").map(Number))for(const [page,tab,name=page] of shots){
  if(process.env.ONLY&&!process.env.ONLY.split(",").includes(name))continue;
  const p=await browser.newPage({viewport:{width,height:width>820?760:844},deviceScaleFactor:Number(process.env.SCALE??1)});
  p.on("pageerror",e=>{bad++;console.log("頁面錯誤",name,e.message.slice(0,300))});
  const asked=[];
  await p.route(origin+"/api/**",r=>{const url=new URL(r.request().url()),path=url.pathname.replace("/api/business","");asked.push(url.searchParams);
   if(/^\/(items|customers)\/list$/.test(path))return r.fulfill({status:500,json:{ok:false,requestId:"v",error:{code:"INTERNAL",message:"走原本的伺服器搜尋"}}});
   if(path==="/hr/employees"&&url.searchParams.get("status")){const wanted=url.searchParams.get("status").split(",");return r.fulfill({json:{ok:true,requestId:"v",data:{items:lists[path].filter(x=>wanted.includes(x.status)),nextCursor:null}}})}
   if(lists[path])return r.fulfill({json:{ok:true,requestId:"v",data:bare.has(path)?lists[path]:{items:lists[path],nextCursor:null,...(path==="/orders"?{statusCounts:{created:2,issued:14,waiting_stock:3,picked:5,shipped:128,voided:4}}:{})}}});
   if(plain[path])return r.fulfill({json:{ok:true,requestId:"v",data:plain[path]}});
   if(process.env.DEBUG)console.log("未回應",path);});
  await p.goto(origin+"/list-rows.html?page="+page);await p.waitForTimeout(900);
  if(tab){const target=p.getByRole("tab",{name:tab}).or(p.getByRole("button",{name:tab})).filter({visible:true}).first();if(await target.count())await target.click();else{const s=p.locator("select").filter({visible:true}).first();const o=!await s.count()?null:await s.locator("option").evaluateAll((els,re)=>els.find(e=>new RegExp(re).test(e.textContent))?.value,tab.source);if(o)await s.selectOption(o)}await p.waitForTimeout(600)}
  // 讓清單列出全部：叫貨、代工單、協力廠商、BOM 把「未結案／使用中」換到「全部」。
  if(["ordering","outsourcing","contractors","boms"].includes(name))for(let i=0;i<2;i++){const c=p.locator(".cy-cycle-button").filter({visible:true});if((await c.innerText()).trim()==="全部")break;await c.click()}
  const rows=p.locator(".cy-result-row").filter({visible:true});
  if(!await rows.count()){bad++;console.log("沒有清單列",name,width);await p.screenshot({path:`${out}/${name}-${width}-empty.png`});await p.close();continue}
  if(width>820){await rows.first().click();await p.waitForTimeout(300);await p.mouse.move(0,0)}
  const m=await rows.evaluateAll(els=>({列高:[...new Set(els.map(e=>e.getBoundingClientRect().height))],列寬:els[0].clientWidth,右欄:[...new Set(els.map(e=>e.querySelector(".cy-result-side").getBoundingClientRect().width))],
   名稱起點:[...new Set(els.map(e=>{const n=e.querySelector(".cy-result-name");return Math.round(n.getBoundingClientRect().left-e.getBoundingClientRect().left)}))],
   溢出:els.flatMap(e=>[e,...e.querySelectorAll(".cy-result-lead,.cy-result-extra,.cy-result-extra>span,.cy-status-chip,.cy-status-pill")]).filter(e=>e.scrollWidth>e.clientWidth||e.scrollHeight>e.clientHeight+1).map(e=>e.className+"："+e.textContent),
   標籤:[...new Set(els.map(e=>e.querySelector(".cy-result-side>*")).filter(Boolean).map(e=>e.className.split(" ")[0]+" "+e.offsetWidth+"x"+e.offsetHeight))]}));
  const want=name==="defect"?(width>820?52:56):(width>820?36:44);
  if(m.列高.length!==1||m.列高[0]!==want||m.右欄[0]!==(name==="customer"?50:62)||m.溢出.length){bad++}
  console.log(name,width,JSON.stringify(m));
  await p.locator(".cy-md-list").filter({visible:true}).first().screenshot({path:`${out}/${name}-${width}.png`});
  if(name==="item"&&process.env.TOOLS){
   const menu=p.locator(".cy-filter-menu"),check=async s=>{const box=await menu.evaluate(e=>({寬:e.offsetWidth,高:e.offsetHeight,出界:e.getBoundingClientRect().right>innerWidth||e.getBoundingClientRect().bottom>innerHeight,擠出:[...e.querySelectorAll(".cy-filter-menu-body,.cy-f-check,.cy-filter-menu-tabs button")].filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>x.textContent)}));
    if(box.出界||box.擠出.length)bad++;console.log("篩選",s,width,JSON.stringify(box));await p.screenshot({path:`${out}/item-${width}-${s}.png`})};
   await p.locator(".cy-list-tool").first().click();await menu.getByRole("checkbox",{name:"針灸針"}).check();await menu.getByRole("checkbox",{name:"一般耗材"}).check();await check("醫療器材");
   await menu.getByRole("tab",{name:"零配件"}).click();await menu.getByRole("checkbox",{name:"拔罐槍零件"}).check();await check("零配件");
   await p.mouse.click(5,5);await p.locator(".cy-list-tool").nth(1).click();await menu.getByRole("checkbox",{name:"正常"}).check();await check("標籤");await p.mouse.click(5,5);
  }
  const tools=p.locator(".cy-list-tools").filter({visible:true});
  if(await tools.count()){const wrong=await tools.evaluate(e=>[...e.querySelectorAll(":scope>button,:scope>select,:scope>input")].filter(x=>x.scrollWidth>x.clientWidth+1||x.offsetHeight!==(innerWidth>820?32:40)).map(x=>`${x.textContent.slice(0,12)||x.placeholder} ${x.scrollWidth}/${x.clientWidth} 高${x.offsetHeight}`));if(wrong.length){bad++;console.log("工具區擠出或高度不同",name,width,wrong.join("；"))}}
  const search=p.locator(".cy-list-search").filter({visible:true});
  if(await search.count()){const need=await search.evaluate(e=>{const c=document.createElement("canvas").getContext("2d"),s=getComputedStyle(e),h=getComputedStyle(e,"::placeholder");c.font=h.fontSize+" "+s.fontFamily;return[Math.ceil(c.measureText(e.placeholder).width),e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)]});console.log("提示字",name,width,need.join("/"));if(need[0]>need[1])bad++}
  if(process.env.TOOLS&&["sales","defect","worklog","ordering","hr"].includes(name)){
   asked.length=0;const field=search.locator("input");await field.pressSequentially("A012",{delay:120});await p.waitForTimeout(1000);const typed=[...new Set(asked.map(q=>q.get("q")).filter(Boolean))];
   if(typed.join()!=="A012"){bad++;console.log("打字途中就查了資料庫",name,width,typed)}
   await field.fill("");await p.waitForTimeout(400);
  }
  if(name==="hr"&&process.env.TOOLS){
   const scope=tools.locator(".cy-cycle-button"),is=async(label,count,when)=>{await p.waitForTimeout(500);const got=[(await scope.innerText()).trim(),await rows.count()];if(got[0]!==label||got[1]!==count){bad++;console.log("在職按鈕不符",when,width,got)}};
   await is("僅顯示在職",3,"預設");await scope.click();await is("顯示全部",lists["/hr/employees"].length,"切到全部");await p.screenshot({path:`${out}/hr-all-${width}.png`});
   await scope.click();await is("僅顯示在職",3,"切回");await tools.locator(".cy-list-tool[aria-haspopup]").click();await p.getByRole("checkbox",{name:"離職"}).check();await p.mouse.click(5,5);await is("顯示全部",1,"勾離職");
   await scope.click();await is("僅顯示在職",3,"切回並取消離職");await p.screenshot({path:`${out}/hr-default-${width}.png`});
  }
  if(process.env.TOOLS&&!["item","customer"].includes(name)&&await tools.count()&&await tools.locator(".cy-list-tool[aria-haspopup]").count()){
   const menu=p.locator(".cy-filter-menu"),tabs=menu.getByRole("tab");await tools.locator(".cy-list-tool[aria-haspopup]").click();
   for(let i=0;i<Math.max(1,await tabs.count());i++){if(await tabs.count())await tabs.nth(i).click();
    const dates=menu.locator(".cy-filter-menu-period");
    if(await dates.count()){await menu.getByRole("textbox",{name:"起日"}).fill("20261201");await menu.getByRole("textbox",{name:"迄日"}).fill("20261224");await p.waitForTimeout(400);
     if(name==="stocktake"){if(!/共 2 筆/.test(await tools.innerText())){bad++;console.log("盤點期間沒有篩選",await tools.innerText())}}
     else if(!asked.some(q=>/2026-12-01/.test(q.toString())&&/2026-12-24/.test(q.toString()))){bad++;console.log("沒有送出期間",name)}
     await p.screenshot({path:`${out}/${name}-period-${width}.png`});await menu.getByRole("button",{name:"開啟日期選擇器"}).last().click();await p.waitForTimeout(200);
     if(await menu.locator(".cy-date-calendar").evaluate(e=>{const r=e.getBoundingClientRect();return r.right>innerWidth||r.bottom>innerHeight})){bad++;console.log("日曆出界",name,width)}
     await p.screenshot({path:`${out}/${name}-calendar-${width}.png`});await p.keyboard.press("Escape");if(!await menu.count()){bad++;console.log("按 Esc 連篩選一起關了",name)}continue}
    const boxes=menu.locator(".cy-filter-menu-body input");await boxes.nth(0).check();if(await boxes.count()>1)await boxes.nth(1).check();await p.waitForTimeout(400);
    const box=await menu.evaluate(e=>({寬:e.offsetWidth,高:e.offsetHeight,出界:e.getBoundingClientRect().right>innerWidth||e.getBoundingClientRect().bottom>innerHeight,擠出:[...e.querySelectorAll(".cy-filter-menu-body,.cy-f-check")].filter(x=>x.scrollWidth>x.clientWidth+1).length}));
    const gap=await tools.locator(".cy-list-tool[aria-haspopup]").evaluate(e=>document.querySelector(".cy-filter-menu").getBoundingClientRect().top-e.getBoundingClientRect().bottom);if(Math.abs(gap-4)>1){bad++;console.log("視窗沒有貼著按鈕",name,width,gap)}
    if(box.出界||box.擠出)bad++;console.log("篩選",name,width,JSON.stringify(box));await p.screenshot({path:`${out}/${name}-open${i||""}-${width}.png`})}
   if(name==="sales"&&!asked.some(q=>q.getAll("statusCode").join()==="created,issued")){bad++;console.log("沒有送出複選狀態")}
   await p.mouse.click(5,5);
  }
  if(name==="customer"&&process.env.TOOLS){
   const shot=suffix=>p.screenshot({path:`${out}/customer-${width}-${suffix}.png`}),menu=p.locator(".cy-filter-menu");
   for(let i=1;i<3;i++){await p.locator(".cy-cycle-button").click();await p.waitForTimeout(300);await shot("cycle"+i)}
   await p.locator(".cy-cycle-button").click();
   await p.locator(".cy-list-tool").first().click();
   for(const tab of ["分類","地區","狀態","負責人員"]){await menu.getByRole("tab",{name:tab}).click();
    if(tab==="地區")await menu.getByRole("checkbox",{name:"南部",exact:true}).check();
    const box=await menu.evaluate(e=>({寬:e.offsetWidth,高:e.offsetHeight,出界:e.getBoundingClientRect().right>innerWidth||e.getBoundingClientRect().bottom>innerHeight,擠出:[...e.querySelectorAll(".cy-filter-menu-body,.cy-f-check")].filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>x.textContent)}));
    if(box.出界||box.擠出.length)bad++;console.log("篩選",tab,width,JSON.stringify(box));await shot("filter-"+tab)}
   await p.mouse.click(5,5);
  }
  if(process.env.FULL)await p.screenshot({path:`${out}/${name}-${width}-full.png`});
  await p.close();
 }
}finally{await browser.close();vite.kill()}
console.log(bad?`有 ${bad} 項不符`:"全部相符");process.exitCode=bad?1:0;

import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
// V0.32.0／V0.33.18 委外代工截圖（五頁籤：代工單、對帳付款、代工庫存、協力廠商、BOM）：node scripts/visual/outsourcing-capture.mjs <輸出資料夾>（PW=playwright 路徑、PORT=埠）。
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/outsourcing-v2",port=Number(process.env.PORT??5011),base="http://127.0.0.1:"+port+"/scripts/visual/outsourcing.html";
mkdirSync(out,{recursive:true});
const Q=n=>Math.round(n*10000),at="2026-12-08T00:00:00Z";
const item={id:1,item_id:1,item_no:"F001",name:"拔罐杯組（大）"};
const product={id:1,item_id:1,item_no:"F001",item_name:"拔罐杯組（大）",bom_recipe_id:1,recipe_ref:"R-01",planned_quantity:Q(500),delivered_quantity:Q(300),unit:"個",progress:60,
 counted_quantity:Q(338),passed_quantity:Q(314),deducted_quantity:Q(4),rework_quantity:Q(20),stocked_quantity:Q(300),pending_stock_in_quantity:Q(18),
 current_pricing_unit:"個",current_unit_price:83333,allowed_units:["個","打"]};
const inspItem=(id,inspection,counted,passed,rework,deducted,extra={})=>({id,inspection_id:inspection,order_product_id:1,item_id:1,item_no:"F001",name:item.name,unit:"個",
 counted_qty:Q(counted),passed_qty:Q(passed),rework_qty:Q(rework),deducted_qty:Q(deducted),rework_returned_qty:0,deduction_mode:null,deduction_value:null,reason:null,
 stocked_passed_qty:0,stocked_deducted_qty:0,remaining_passed_qty:Q(passed),remaining_deducted_qty:Q(deducted),...extra});
const ref={id:21,stock_in_ref:"MI20261205001",stock_in_date:"2026-12-05"};
const order1={id:1,outsourcing_ref:"M20261201001",contractor_id:1,contractor_name_snapshot:"王小姐",order_date:"2026-12-01",note:null,closed_at:null,closed_reason:null,revision:9,
 statusCode:"reworking",flags:["in_production","reworking","pending_stock_in"],products:[product],
 issues:[{id:2,issued_date:"2026-12-03",note:null,cancelled_at:null,items:[{id:2,item_id:2,item_no:"M001",name:"矽膠圈",quantity:Q(2000),unit:"個"}]},
  {id:1,issued_date:"2026-12-02",note:null,cancelled_at:null,items:[{id:1,item_id:2,item_no:"M001",name:"矽膠圈",quantity:Q(3000),unit:"個"}]}],
 inspections:[
  {id:13,inspected_date:"2026-12-07",note:null,cancelled_at:null,stock_ins:[],items:[inspItem(103,13,18,18,0,0)]},
  {id:12,inspected_date:"2026-12-06",note:null,cancelled_at:null,stock_ins:[],items:[inspItem(102,12,20,0,20,0,{remaining_passed_qty:0})]},
  {id:11,inspected_date:"2026-12-05",note:null,cancelled_at:null,stock_ins:[ref],items:[inspItem(101,11,300,296,0,4,{deduction_mode:"per_unit",deduction_value:500,reason:"外觀瑕疵",
   stocked_passed_qty:Q(296),stocked_deducted_qty:Q(4),remaining_passed_qty:0,remaining_deducted_qty:0})]}],
 stockIns:[{...ref,erp_no:"341A-20261205-0012",note:null,cancelled_at:null,items:[{id:201,inspection_item_id:101,order_product_id:1,item_id:1,item_no:"F001",name:item.name,
  passed_qty:Q(296),deducted_qty:Q(4),unit:"個",pricing_unit:"個",unit_price:83333,deduction_amount:2000,statement_id:null,statement_status:null}]}]};
const row=(id,ref_,contractor,date,status,flags,product_name,planned,stocked,rework=0,contractorId=id)=>({id,outsourcing_ref:ref_,contractor_id:contractorId,contractor_name_snapshot:contractor,order_date:date,statusCode:status,flags,
 products:[{id:id*10,item_no:"F00"+id,item_name:product_name,unit:"個",planned_quantity:Q(planned),stocked_quantity:Q(stocked),progress:Math.round(stocked*100/planned),rework_quantity:Q(rework)}]});
const orders=[row(1,"M20261201001","王小姐","2026-12-01","reworking",["in_production","reworking","pending_stock_in"],"拔罐杯組（大）",500,300,20,1),
 row(6,"M20261201002","王小姐","2026-12-01","pending_issue",["pending_issue"],"艾灸盒",120,0,0,1),
 row(2,"M20261125002","林師傅","2026-11-25","pending_stock_in",["in_production","pending_stock_in"],"刮痧板",200,180,0,2),
 row(3,"M20261120001","陳記加工","2026-11-20","in_production",["in_production"],"艾灸盒",100,0,0,3),
 row(4,"M20261118003","王小姐","2026-11-18","delivered",["delivered"],"拔罐杯組（大）",300,300,0,1),
 row(7,"M20261020001","林師傅","2026-10-20","closed",["closed"],"刮痧板",100,100,0,2),
 row(5,"M20261210001","林師傅","2026-12-08","pending_issue",["pending_issue"],"精油瓶",150,0,0,2)];
orders[0].products[0].id=1;
const contractors=[
 {id:1,entityType:"organization",displayName:"王小姐",billingMethod:"monthly",legalName:"王小姐加工坊",taxId:"12345678",phone:"0223456780",phone2:"0912345678",isActive:true,revision:3,updatedAt:at,canDelete:false},
 {id:2,entityType:"organization",displayName:"林師傅",billingMethod:"single",legalName:null,taxId:null,phone:"0223456790",phone2:null,isActive:true,revision:1,updatedAt:at,canDelete:true},
 {id:3,entityType:"person",displayName:"陳記加工",billingMethod:"single",legalName:null,taxId:null,phone:"0223456700",phone2:null,isActive:false,revision:2,updatedAt:at,canDelete:false}];
const unitLabels={個:"個",打:"打（12 個）"};
const lookupItems=[{id:1,itemNo:"F001",name:item.name,spec:null,baseUnit:"個",allowedUnits:["個","打"],unitLabels,isActive:true},
 {id:2,itemNo:"M001",name:"矽膠圈",spec:null,baseUnit:"個",allowedUnits:["個","盒"],unitLabels:{個:"個",盒:"盒（100 個）"},isActive:true},
 {id:3,itemNo:"M002",name:"矽膠吸盤",spec:"大",baseUnit:"個",allowedUnits:["個"],unitLabels:{個:"個"},isActive:true},
 {id:4,itemNo:"M003",name:"矽膠墊片",spec:null,baseUnit:"片",allowedUnits:["片","箱"],unitLabels:{片:"片",箱:"箱（200 片）"},isActive:true},
 {id:5,itemNo:"F003",name:"艾灸盒",spec:null,baseUnit:"個",allowedUnits:["個"],unitLabels:{個:"個"},isActive:true}];
const boms=[
 {id:1,recipeRef:"F001",finishedItemId:1,finishedItemNo:"F001",finishedItemName:item.name,outputQuantity:"1",outputUnit:"個",isActive:true,revision:2,updatedAt:at,canDelete:false,
  components:[{id:1,itemId:2,itemNo:"M001",itemName:"矽膠圈",quantity:"2",unit:"個",sortOrder:0},{id:2,itemId:3,itemNo:"M002",itemName:"矽膠吸盤",quantity:"1",unit:"個",sortOrder:1}]},
 {id:2,recipeRef:"F003",finishedItemId:5,finishedItemNo:"F003",finishedItemName:"艾灸盒",outputQuantity:"1",outputUnit:"個",isActive:true,revision:1,updatedAt:at,canDelete:true,
  components:[{id:3,itemId:4,itemNo:"M003",itemName:"矽膠墊片",quantity:"4",unit:"片",sortOrder:0}]},
 {id:3,recipeRef:"F002",finishedItemId:6,finishedItemNo:"F002",finishedItemName:"刮痧板",outputQuantity:"1",outputUnit:"個",isActive:false,revision:4,updatedAt:at,canDelete:false,
  components:[{id:4,itemId:3,itemNo:"M002",itemName:"矽膠吸盤",quantity:"1",unit:"個",sortOrder:0}]}];
const pricing=[{id:1,itemId:1,itemNo:"F001",itemName:item.name,pricingUnit:"打",pricingUnitLabel:"打（12 個）",unitPrice:"100",effectiveDate:"2026-11-01",olderCount:2,upcomingCount:1,note:null,revision:3,updatedAt:at},
 {id:2,itemId:5,itemNo:"F003",itemName:"艾灸盒",pricingUnit:"個",pricingUnitLabel:"個",unitPrice:"8.5",effectiveDate:"2026-09-15",olderCount:0,upcomingCount:0,note:null,revision:1,updatedAt:at}];
const statementLine=(id,date,ref_,amount,unit_price=83333,qty=Q(296))=>({id,statement_id:7,stock_in_item_id:id,quantity:qty,pricing_unit:"個",unit_price,amount,item_no:"F001",item_name:item.name,stock_in_date:date,stock_in_ref:ref_,erp_no:null,outsourcing_ref:"M20261201001",deduction_amount:0});
const statement={id:7,contractor_id:1,contractor_name:"王小姐",billing_method:"monthly",statement_date:"2026-12-31",period_month:"2026-12",revision:3,status_code:"draft",total_amount:2609700,paid_amount:0,paymentStatus:"draft",
 lines:[statementLine(201,"2026-12-05","MI20261205001",2466700,83333,Q(300)),statementLine(202,"2026-12-07","MI20261207001",150000,83333,Q(18))],
 adjustments:[{id:1,description:"扣款：F001 拔罐杯組（大）（MI20261205001，外觀瑕疵）",amount:-2000,source_stock_in_item_id:201},{id:2,description:"運費",amount:-5000,source_stock_in_item_id:null}],payments:[]};
function respond(url,method){
 const u=new URL(url),p=u.pathname.replace("/api/business/outsourcing",""),q=u.searchParams.get("itemQ");
 if(p==="/lookups"){const ids=(u.searchParams.get("itemIds")??"").split(",").filter(Boolean).map(Number);
  const rows=ids.length?lookupItems.filter(i=>ids.includes(i.id)):q?lookupItems.filter(i=>(i.itemNo+i.name).toLowerCase().includes(q.toLowerCase())):lookupItems;
  return {actor:{},items:rows};}
 if(p==="/contractors")return {items:contractors,nextCursor:null};
 if(/^\/contractors\/\d+\/prices\/\d+\/history$/.test(p))return {items:[
  {id:5,effectiveDate:"2026-12-20",unitPrice:"110",pricingUnit:"打",pricingUnitLabel:"打（12 個）",note:"原料漲價",createdBy:"劉建昌",isCurrent:false},
  {id:3,effectiveDate:"2026-11-01",unitPrice:"100",pricingUnit:"打",pricingUnitLabel:"打（12 個）",note:null,createdBy:"劉建昌",isCurrent:true},
  {id:2,effectiveDate:"2026-06-01",unitPrice:"95",pricingUnit:"打",pricingUnitLabel:"打（12 個）",note:"年度議價",createdBy:"劉建昌",isCurrent:false},
  {id:1,effectiveDate:"2026-01-01",unitPrice:"8.3333",pricingUnit:"個",pricingUnitLabel:"個",note:null,createdBy:"王小明",isCurrent:false}]};
 if(/^\/contractors\/\d+$/.test(p)){const c=contractors[Number(p.split("/")[2])-1];return {...c,address:"台北市中山區民生東路一段 1 號",note:"月底前請款",createdAt:at,contacts:[{id:1,name:"王小姐",title:"負責人",phone:null,mobile:"0912-345-678",note:null,sortOrder:0,isActive:true}],
  pricing:c.id===1?pricing:[]};}
 if(p==="/boms")return {items:boms.map(({components,...b})=>b),nextCursor:null};
 if(/^\/boms\/\d+$/.test(p))return {...boms[Number(p.split("/")[2])-1],createdAt:at};
 if(p==="/orders")return {items:orders,nextCursor:null};
 if(/^\/orders\/\d+$/.test(p))return order1;
 if(p.endsWith("/consumption-preview"))return {items:[{itemId:2,itemNo:"M001",itemName:"矽膠圈",unit:"個",quantity:"-18"}]};
 if(p==="/statements")return {items:[statement,{...statement,id:6,period_month:"2026-11",total_amount:1800000,status_code:"confirmed",paymentStatus:"partial",paid_amount:500000}]};
 if(/^\/statements\/\d+$/.test(p))return statement;
 if(p==="/statements/unbilled")return {items:[{stock_in_item_id:201,stock_in_id:21,stock_in_ref:"MI20261205001",stock_in_date:"2026-12-05",erp_no:null,outsourcing_ref:"M20261201001",order_id:1,item_id:1,item_no:"F001",item_name:item.name,quantity:Q(300),unit:"個",pricing_unit:"個",unit_price:83333,deduction_amount:2000,reason:"外觀瑕疵",deduction_mode:"per_unit"}]};
 const st=(itemId,itemNo,itemName,quantity,baseline,percentage,tone)=>({contractorId:1,contractorName:"王小姐",billingMethod:"monthly",itemId,itemNo,itemName,unit:"個",quantity,baseline,percentage,tone});
 if(p.startsWith("/stock/groups"))return {items:[{contractorId:1,contractorName:"王小姐",billingMethod:"monthly",groups:[{title:"拔罐杯組（大）",bomName:"F001",capacity:120,outputUnit:"個",shortage:true,items:[st(2,"M001","矽膠圈","240","5000",5,"red"),st(3,"M002","名稱比較長的矽膠吸盤加大款","3200","5000",64,"green")]}]}]};
 if(p.startsWith("/stock/history"))return {items:[{id:2,occurred_at:"2026-12-05 10:20",contractor_name:"王小姐",item_no:"M001",item_name:"矽膠圈",movement_type:"consumption",quantity_delta:Q(-600),balance_after:Q(4400),reason:null,source_order_ref:"M20261201001",operator_name:"測試員工"},
  {id:1,occurred_at:"2026-12-03 09:00",contractor_name:"王小姐",item_no:"M001",item_name:"矽膠圈",movement_type:"issue",quantity_delta:Q(2000),balance_after:Q(5000),reason:"補料",source_order_ref:"M20261201001",operator_name:"測試員工"}]};
 if(p.startsWith("/stock"))return {items:[],stockRevision:1};
 return {items:[]};
}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 const open=async(width,height=900)=>{
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:Number(process.env.SCALE??1)});
  page.on("pageerror",e=>console.log("E",String(e.stack).slice(0,500)));
  page.on("console",m=>{if(m.type()==="error")console.log("C",m.text().slice(0,300))});
  await page.route("**/api/business/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:respond(r.request().url(),r.request().method())})}));
  await page.clock.setFixedTime(new Date("2026-12-08T10:00:00+08:00"));
  await page.goto(base);await delay(1200);return page;
 };
 if(process.env.PHONE){ // 只拍手機的單據明細（緊密表格）
  const P=await open(390,844),snap=n=>P.screenshot({path:out+"/p-"+n+".png",fullPage:true}),tabTo=async n=>{await tap(P.getByText(n,{exact:true}));await delay(500)};
  P.setDefaultTimeout(4000);const tap=l=>l.first().evaluate(x=>x.click());const wideCheck=async n=>{const w=await P.evaluate(()=>[...document.querySelectorAll(".cy-ct-wrap")].map(x=>x.scrollWidth-x.clientWidth).filter(x=>x>0));if(w.length)console.log("橫向溢出",n,w)};
  await P.locator(".cy-result-row").first().click();await delay(500);await tap(P.getByRole("button",{name:/展開 發料紀錄/}));
  await tap(P.getByRole("button",{name:/展開 2026\/12\/05/}));await delay(200);await snap("order");await wideCheck("order");
  await tap(P.getByRole("button",{name:/MI20261205001/}));await delay(500);await snap("stockin");await tap(P.getByRole("button",{name:"關閉"}));await delay(200);
  await tabTo("對帳付款");await P.locator(".cy-result-row").first().click();await delay(500);await snap("statement");await wideCheck("statement");
  await tap(P.getByRole("button",{name:/對帳單清單/}));await delay(300);await tap(P.getByRole("button",{name:"＋ 對帳單"}));await delay(600);await P.locator(".cy-ct input[type=checkbox]").first().click();await snap("statement-create");await tap(P.getByRole("button",{name:"取消",exact:true}));await delay(200);await P.getByRole("button",{name:/放棄/}).click({timeout:800}).catch(()=>{});
  await tabTo("代工庫存");await snap("stock");await wideCheck("stock");await tap(P.getByRole("button",{name:"異動紀錄"}));await delay(500);await P.locator(".cy-ct-toggle").first().click();await delay(200);await snap("stock-history");await tap(P.getByRole("button",{name:"關閉"}));
  await tabTo("協力廠商");await P.locator(".cy-result-row").first().click();await delay(500);await snap("contractor");await tap(P.getByRole("button",{name:/^歷史/}));await delay(500);await snap("price-history");
  await browser.close();vite.kill();process.exit(0);
 }
 const wide=await open(1440);
 await wide.screenshot({path:out+"/01-orders-empty-detail.png"});
 await wide.locator(".cy-result-row").first().click();await delay(700);
 await wide.screenshot({path:out+"/02-order-detail.png"});
 await wide.screenshot({path:out+"/02b-order-detail-full.png",fullPage:true});
 await wide.getByRole("button",{name:"＋ 代工單"}).first().click();await delay(500);
 await wide.getByRole("combobox",{name:"商品"}).first().fill("F001");await delay(1200);
 await wide.locator(".cy-entity-picker-option").first().click();await delay(500);
 await wide.screenshot({path:out+"/08-order-create-bom-auto.png"});
 await wide.getByRole("button",{name:"取消",exact:true}).first().click();await delay(400);
 await wide.locator(".cy-result-row").first().click();await delay(500);
 await wide.getByRole("button",{name:"收回驗收",exact:true}).first().click();await delay(500);
 const fill=async(label,value)=>{const box=wide.getByRole("textbox",{name:label,exact:true}).first();await box.fill(value);};
 await fill("點收","100");await fill("退回重做","10");await fill("接收扣款","5");
 await wide.getByLabel("扣款值").first().fill("5");await fill("原因","外觀瑕疵");
 await delay(300);await wide.screenshot({path:out+"/03-inspection-dialog.png"});
 await wide.getByRole("checkbox",{name:/直接入庫/}).check();await delay(300);
 await wide.screenshot({path:out+"/03b-inspection-direct.png"});
 await fill("點收","90");await delay(200);
 await wide.getByRole("textbox",{name:"合格",exact:true}).first().fill("70");await delay(300);
 await wide.screenshot({path:out+"/03c-inspection-sum-error.png"});
 await wide.getByRole("button",{name:"取消"}).last().click();await delay(300);
 await wide.getByRole("button",{name:"入庫",exact:true}).first().click();await delay(600);
 const qty=wide.getByRole("textbox",{name:"本次入庫合格",exact:true}).first();await qty.fill("10");await delay(500);
 await wide.screenshot({path:out+"/04-stockin-dialog-partial.png"});
 await wide.getByRole("button",{name:"取消"}).last().click();await delay(300);
 await wide.getByRole("button",{name:/MI20261205001/}).first().click();await delay(500);
 await wide.screenshot({path:out+"/04b-stockin-view.png"});
 await wide.getByRole("button",{name:"關閉"}).click();await delay(300);
 await wide.getByRole("button",{name:"展開 發料紀錄"}).click().catch(()=>{});await delay(300);
 await wide.screenshot({path:out+"/02c-issues-expanded.png",fullPage:true});
 await wide.getByRole("button",{name:/計價/}).first().click();await delay(800);
 await wide.locator(".cy-result-row").first().click();await delay(700);
 await wide.screenshot({path:out+"/05-statements-deduction.png"});
 await wide.getByRole("button",{name:"修改單價與費用"}).click();await delay(500);
 await wide.screenshot({path:out+"/05b-statement-edit.png"});
 await wide.getByRole("button",{name:"取消"}).last().click();await delay(300);
 await wide.getByRole("button",{name:"＋ 對帳單"}).first().click();await delay(700);
 await wide.screenshot({path:out+"/05c-statement-create.png"});
 await wide.getByRole("button",{name:"取消"}).last().click();await delay(300);
const tab=name=>wide.getByRole("tab",{name,exact:true}).first().click();
 const clickRow=async text=>{await wide.locator(".cy-result-row").filter({hasText:text}).first().click();await delay(600);};
 await tab("協力廠商");await delay(800);
 await wide.screenshot({path:out+"/10-contractor-view-used.png"});
 await wide.getByRole("button",{name:"修改",exact:true}).click();await delay(500);
 await wide.screenshot({path:out+"/11-contractor-edit.png"});
 await wide.getByRole("button",{name:"取消",exact:true}).first().click();await delay(400);
 await wide.getByRole("button",{name:"調價",exact:true}).first().click();await delay(500);
 await wide.getByRole("textbox",{name:"新單價",exact:true}).fill("110");await delay(200);
 await wide.screenshot({path:out+"/12-contractor-adjust-dialog.png"});
 await wide.getByRole("button",{name:"取消",exact:true}).last().click();await delay(300);
 await wide.getByRole("button",{name:/^歷史/}).first().click();await delay(500);
 await wide.screenshot({path:out+"/13-contractor-price-history.png"});
 await wide.getByRole("button",{name:"關閉",exact:true}).last().click();await delay(300);
 await wide.getByRole("button",{name:"停用",exact:true}).click();await delay(400);
 await wide.screenshot({path:out+"/14-contractor-disable-confirm.png"});
 await wide.getByRole("button",{name:"取消",exact:true}).last().click();await delay(300);
 await clickRow("林師傅");
 await wide.screenshot({path:out+"/15-contractor-view-unused-delete.png"});
 await wide.getByRole("button",{name:/^使用狀態：使用中/}).click();await delay(400);
 await clickRow("陳記加工");
 await wide.screenshot({path:out+"/16-contractor-disabled-show-all.png"});
 await tab("BOM");await delay(800);
 await wide.screenshot({path:out+"/20-bom-view.png"});
 await wide.getByRole("button",{name:"修改",exact:true}).click();await delay(600);
 await wide.getByRole("textbox",{name:"品名",exact:true}).nth(1).fill("矽膠");await delay(900);
 await wide.screenshot({path:out+"/21-bom-edit-name-search.png"});
 await wide.locator(".cy-out-floating-option").first().click();await delay(400);
 await wide.screenshot({path:out+"/21b-bom-edit-name-picked.png"});
 await wide.getByRole("button",{name:"選擇單位"}).nth(1).click();await delay(300);
 await wide.screenshot({path:out+"/22-bom-edit-unit-dropdown.png"});
 await wide.keyboard.press("Escape");
 await wide.getByRole("button",{name:"取消",exact:true}).first().click();await delay(400);
 await wide.getByRole("button",{name:"放棄修改"}).click();await delay(400);
 await wide.getByRole("button",{name:"複製成新 BOM"}).click();await delay(600);
 await wide.screenshot({path:out+"/23-bom-copy.png"});
 await wide.getByRole("button",{name:"取消",exact:true}).first().click();await delay(400);
 await wide.getByRole("button",{name:/^使用狀態：使用中/}).click();await delay(400);await wide.getByRole("button",{name:/^使用狀態：已停用/}).click();await delay(400);
 await wide.locator(".cy-result-row").filter({hasText:"刮痧板"}).first().click();await delay(600);
 await wide.screenshot({path:out+"/24-bom-disabled-enable.png"});
 await wide.locator(".cy-result-row").filter({hasText:"艾灸盒"}).first().click();await delay(600);
 await wide.screenshot({path:out+"/25-bom-unused-delete.png"});
 await tab("代工單");await delay(500);
 await wide.locator(".cy-op-list select, .cy-md-toolbar select").first().selectOption("all");await delay(400);
 await wide.screenshot({path:out+"/26-orders-filter-all.png"});
 await wide.close();
 const phone=await open(390,844);
await phone.screenshot({path:out+"/07-phone-list.png"});
 await phone.locator(".cy-result-row").first().click();await delay(700);
 await phone.screenshot({path:out+"/07-phone-order-detail.png",fullPage:true});
 const ptab=async name=>{await phone.getByRole("tab",{name,exact:true}).first().click().catch(async()=>{await phone.getByText(name,{exact:true}).first().click();});await delay(700);};
 await ptab("協力廠商");
 await phone.screenshot({path:out+"/17-phone-contractor-list.png"});
 await phone.locator(".cy-result-row").first().click();await delay(700);
 await phone.screenshot({path:out+"/17-phone-contractor-view.png",fullPage:true});
 await phone.getByRole("button",{name:"修改",exact:true}).click();await delay(500);
 await phone.screenshot({path:out+"/17-phone-contractor-edit.png",fullPage:true});
 await phone.getByRole("button",{name:"取消",exact:true}).first().click();await delay(400);
 await phone.getByRole("button",{name:/協力廠商清單/}).first().click().catch(()=>{});await delay(400);
 await ptab("BOM");
 await phone.screenshot({path:out+"/27-phone-bom-list.png"});
 await phone.locator(".cy-result-row").first().click();await delay(700);
 await phone.getByRole("button",{name:"修改",exact:true}).click();await delay(600);
 await phone.screenshot({path:out+"/27-phone-bom-edit.png",fullPage:true});
 await phone.close();
 await browser.close();
}finally{vite.kill()}

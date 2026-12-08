import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
// V0.32.0 委外代工流程改版截圖：node scripts/visual/outsourcing-capture.mjs <輸出資料夾>（PW=playwright 路徑、PORT=埠）。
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
const row=(id,ref_,contractor,date,status,flags,product_name,planned,stocked,rework=0)=>({id,outsourcing_ref:ref_,contractor_id:id,contractor_name_snapshot:contractor,order_date:date,statusCode:status,flags,
 products:[{id:id*10,item_no:"F00"+id,item_name:product_name,unit:"個",planned_quantity:Q(planned),stocked_quantity:Q(stocked),progress:Math.round(stocked*100/planned),rework_quantity:Q(rework)}]});
const orders=[row(1,"M20261201001","王小姐","2026-12-01","reworking",["in_production","reworking","pending_stock_in"],"拔罐杯組（大）",500,300,20),
 row(2,"M20261125002","林師傅","2026-11-25","pending_stock_in",["in_production","pending_stock_in"],"刮痧板",200,180),
 row(3,"M20261120001","陳記加工","2026-11-20","in_production",["in_production"],"艾灸盒",100,0),
 row(4,"M20261118003","王小姐","2026-11-18","delivered",["delivered"],"拔罐杯組（大）",300,300),
 row(5,"M20261210001","林師傅","2026-12-08","pending_issue",["pending_issue"],"精油瓶",150,0)];
orders[0].products[0].id=1;
const contractors=[1,2,3].map(id=>({id,entityType:"organization",displayName:["王小姐","林師傅","陳記加工"][id-1],billingMethod:id===1?"monthly":"single",legalName:null,taxId:null,phone:"02-2345-67"+id+"0",isActive:true,revision:1,updatedAt:at}));
const statementLine=(id,date,ref_,amount,unit_price=83333,qty=Q(296))=>({id,statement_id:7,stock_in_item_id:id,quantity:qty,pricing_unit:"個",unit_price,amount,item_no:"F001",item_name:item.name,stock_in_date:date,stock_in_ref:ref_,erp_no:null,outsourcing_ref:"M20261201001",deduction_amount:0});
const statement={id:7,contractor_id:1,contractor_name:"王小姐",billing_method:"monthly",statement_date:"2026-12-31",period_month:"2026-12",revision:3,status_code:"draft",total_amount:2609700,paid_amount:0,paymentStatus:"draft",
 lines:[statementLine(201,"2026-12-05","MI20261205001",2466700,83333,Q(300)),statementLine(202,"2026-12-07","MI20261207001",150000,83333,Q(18))],
 adjustments:[{id:1,description:"扣款：F001 拔罐杯組（大）（MI20261205001，外觀瑕疵）",amount:-2000,source_stock_in_item_id:201},{id:2,description:"運費",amount:-5000,source_stock_in_item_id:null}],payments:[]};
function respond(url,method){
 const u=new URL(url),p=u.pathname.replace("/api/business/outsourcing","");
 if(p==="/lookups")return {actor:{},items:[{id:1,itemNo:"F001",name:item.name,spec:null,baseUnit:"個",allowedUnits:["個","打"],isActive:true},{id:2,itemNo:"M001",name:"矽膠圈",spec:null,baseUnit:"個",allowedUnits:["個"],isActive:true}]};
 if(p==="/contractors")return {items:contractors,nextCursor:null};
 if(/^\/contractors\/\d+$/.test(p)){const c=contractors[Number(p.split("/")[2])-1];return {...c,address:"台北市中山區",note:null,createdAt:at,contacts:[{id:1,name:"王小姐",title:"負責人",phone:null,mobile:"0912-345-678",note:null,sortOrder:0,isActive:true}],
  pricing:[{id:1,itemId:1,itemNo:"F001",itemName:item.name,pricingUnit:"個",unitPrice:"8.3333",note:null,revision:1,updatedAt:at}]};}
 if(p==="/boms")return {items:[{id:1,recipeRef:"R-01",finishedItemId:1,finishedItemNo:"F001",finishedItemName:item.name,outputQuantity:"1",outputUnit:"個",isActive:true,revision:1,updatedAt:at}],nextCursor:null};
 if(p==="/orders")return {items:orders,nextCursor:null};
 if(/^\/orders\/\d+$/.test(p))return order1;
 if(p.endsWith("/consumption-preview"))return {items:[{itemId:2,itemNo:"M001",itemName:"矽膠圈",unit:"個",quantity:"-18"}]};
 if(p==="/statements")return {items:[statement,{...statement,id:6,period_month:"2026-11",total_amount:1800000,status_code:"confirmed",paymentStatus:"partial",paid_amount:500000}]};
 if(/^\/statements\/\d+$/.test(p))return statement;
 if(p==="/statements/unbilled")return {items:[{stock_in_item_id:201,stock_in_id:21,stock_in_ref:"MI20261205001",stock_in_date:"2026-12-05",erp_no:null,outsourcing_ref:"M20261201001",order_id:1,item_id:1,item_no:"F001",item_name:item.name,quantity:Q(300),unit:"個",pricing_unit:"個",unit_price:83333,deduction_amount:2000,reason:"外觀瑕疵",deduction_mode:"per_unit"}]};
 if(p.startsWith("/stock/groups"))return {items:[]};
 if(p.startsWith("/stock"))return {items:[],stockRevision:1};
 return {items:[]};
}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 const open=async(width,height=900)=>{
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
  page.on("pageerror",e=>console.log("E",String(e.stack).slice(0,500)));
  page.on("console",m=>{if(m.type()==="error")console.log("C",m.text().slice(0,300))});
  await page.route("**/api/business/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:respond(r.request().url(),r.request().method())})}));
  await page.clock.setFixedTime(new Date("2026-12-08T10:00:00+08:00"));
  await page.goto(base);await delay(1200);return page;
 };
 const wide=await open(1440);
 await wide.screenshot({path:out+"/01-orders-empty-detail.png"});
 await wide.locator(".cy-op-list-row").first().click();await delay(700);
 await wide.screenshot({path:out+"/02-order-detail.png"});
 await wide.screenshot({path:out+"/02b-order-detail-full.png",fullPage:true});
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
 await wide.locator(".cy-op-list-row").first().click();await delay(700);
 await wide.screenshot({path:out+"/05-statements-deduction.png"});
 await wide.getByRole("button",{name:"修改單價與費用"}).click();await delay(500);
 await wide.screenshot({path:out+"/05b-statement-edit.png"});
 await wide.getByRole("button",{name:"取消"}).last().click();await delay(300);
 await wide.getByRole("button",{name:/建立對帳單/}).first().click();await delay(700);
 await wide.screenshot({path:out+"/05c-statement-create.png"});
 await wide.getByRole("button",{name:"取消"}).last().click();await delay(300);
 await wide.getByRole("tab",{name:"基本資料",exact:true}).first().click();await delay(800);
 await wide.screenshot({path:out+"/06-master-data.png"});
 await wide.close();
 const phone=await open(390,844);
 await phone.screenshot({path:out+"/07-phone-list.png"});
 await phone.getByText("M20261201001").first().click();await delay(700);
 await phone.screenshot({path:out+"/07-phone-order-detail.png",fullPage:true});
 await phone.close();
 await browser.close();
}finally{vite.kill()}

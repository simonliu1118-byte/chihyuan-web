// 財務三頁截圖（合成資料）。node scripts/visual/finance-capture.mjs <輸出目錄>
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/finance",port=4211,origin="http://127.0.0.1:"+port,base=origin+"/scripts/visual/finance.html";
mkdirSync(out,{recursive:true});
const sync={fetchedAt:"2026-12-28T18:12:00.000Z",running:false,error:null};
const bill=(c,name,n,day,s,unpaid)=>({customerCode:c,customerName:name,date:day,billNo:"610A-2026120100"+n,salespersonCode:s,salespersonName:s==="S01"?"測試業務甲":"測試業務乙",invoiceNo:"AB1234567"+n,currency:"NTD",
 receivable:String(unpaid),receivableTax:String(Math.round(unpaid/21)),unpaid:String(unpaid),vouchers:[{voucherNo:"231A-2026120100"+n,date:day,amount:String(unpaid),tax:"0"}]});
const cust=(code,name,noticed,bills)=>({code,name,noticed,bills,unpaid:bills.reduce((a,b)=>a+Number(b.unpaid),0)});
const customers=[cust("C0001","示範中醫診所",1,[bill("C0001","",1,"2026-11-05","S01",12600),bill("C0001","",2,"2026-12-05","S01",4000)]),
 cust("C0002","<歇業>範例堂中醫",0,[bill("C0002","",3,"2026-09-02","S02",850)]),cust("C0003","名稱很長的示範醫療器材股份有限公司台中分公司",0,[bill("C0003","",4,"2026-12-10","S02",128400)])];
const note=(id,name,method,amount,status,x={})=>({id,customerId:id,customerNo:"C000"+id,customerName:name,method,amount,receivedDate:"2026-12-2"+id,accountTail:method==="TRANSFER"?"12345":"",checkNo:method==="CHECK"?"AB123456"+id:"",
 bank:method==="CHECK"?"第一銀行":"",dueDate:method==="CHECK"?"2027-01-15":null,bankCode:"",branchCode:"",branch:method==="CHECK"?"安和分行":"",billNo:status==="PENDING"?"":"X01A-20261201001、X02A-20261203002",receiptNo:status==="PENDING"?"":"X09A-20261215003",note:"",status,attention:null,unread:false,photoId:null,createdAt:"2026-12-2"+id+"T02:00:00Z",createdBy:2,createdByName:"測試業務",mine:id===1,revision:1,customerUnpaid:16600,bounceCount:0,replaces:null,replacedBy:null,...x});
const receipts=[note(1,"示範中醫診所","TRANSFER",3000,"PENDING",{attention:"REMINDED",note:"客戶說已扣手續費"}),note(2,"<歇業>範例堂中醫","CASH",850,"PENDING"),
 note(3,"名稱很長的示範醫療器材股份有限公司台中分公司","CHECK",128400,"AWAITING"),note(4,"測試診所","CHECK",5200,"AWAITING",{dueDate:"2026-12-28"}),note(5,"示範藥局","CHECK",9900,"BOUNCED",{dueDate:"2026-12-20",bounceCount:1}),note(6,"示範藥行","CHECK",7700,"AWAITING",{bounceCount:1,dueDate:"2027-01-10"}),
 note(7,"示範藥局","TRANSFER",9900,"PENDING",{replaces:{id:5,checkNo:"AB1234565",receiptNo:"X09A-20261215003"}})];
receipts.forEach(r=>{r.bills??=[];r.differenceAs??=null;r.unsettled??=null});
receipts.push(note(8,"示範中醫診所","TRANSFER",5000,"RECONCILED",{bills:[{no:"X01A-20261201001",unpaid:4500}],differenceAs:"OPEN",unsettled:null}),note(9,"測試診所","TRANSFER",4500,"RECONCILED",{bills:[{no:"X01A-20261201001",unpaid:4500}],differenceAs:null,unsettled:4500}),note(6,"示範藥行","TRANSFER",3200,"RECONCILED",{id:10,bills:[{no:"X01A-20261201001",unpaid:3000}],differenceAs:"REFUND",unsettled:null}));
const event=(id,action,body,by)=>({id,action,statusTo:"PENDING",body,by,at:"2026-12-21T0"+id+":00:00Z"});
const detail={...receipts[0],events:[event(1,"create","","測試業務"),event(2,"remind","少匯 1,000 元，請問診所","測試會計")]};
const pay=(n,supplier,amount,mark=null,x={})=>({payableNo:"710A-2026110100"+n,supplierNo:"B000"+n,supplierName:supplier,documentDate:"2026-11-0"+n,invoiceNo:"CD1234567"+n,amount,tax:Math.round(amount/21),vouchers:[["341X-2026110100"+n,"2026-11-0"+n,amount-Math.round(amount/21),Math.round(amount/21)]],inErp:true,mark,...x});
const marked=(mark,amount,x={})=>({mark,method:"TRANSFER",paidDate:mark==="RECONCILED"?null:"2026-12-05",note:"",amount,markedAt:"2026-12-05T02:00:00Z",markedBy:"測試會計",...x});
const payables=[pay(1,"示範供應商",12000),pay(2,"名稱很長的示範醫療器材供應股份有限公司",45800,marked("RECONCILED",45800,{method:"CHECK",note:"月底開票"})),pay(3,"範例出版社",-1200),{...pay(7,"示範供應商",5200,marked("PAID",5200)),supplierNo:"B0001"},{...pay(8,"示範供應商",31500),supplierNo:"B0001",vouchers:Array.from({length:8},(_,i)=>["341X-2026110200"+i,"2026-11-02",3750,188])},
 pay(4,"示範貿易",8800,marked("TAIPEI",8800,{note:"台北匯出"})),pay(5,"測試器材行",6400,marked("TAIPEI",6000)),pay(6,"舊供應商",3300,marked("TAIPEI",3300),{inErp:false})];
const kinds={receipt:[{code:"X09A",name:"示範門市",isActive:true},{code:"X08A",name:"",isActive:true}],revision:1};
const missing=[["ITEM","T00401","示範商品甲",false],["ITEM","T00402","名稱很長的示範商品名稱會超過欄位寬度要折行",false],["CUSTOMER","C0009","示範中醫診所",false],["SUPPLIER","B0009","舊供應商",true]].map(([entity,code,name,kept],i)=>({entity,id:i+1,code,name,missingSince:"2026-12-28T18:40:00.000Z",kept}));
function data(url){const p=url.pathname;
 if(p.includes("/receivables"))return p.endsWith("/sync")?sync:{sync,customers:p.includes("/customers/")?customers.slice(0,1):customers};
 if(p.endsWith("/payables"))return {sync,rows:payables,separate:["B0004","B0003"]};if(/receipts\/\d+$/.test(p))return p.endsWith("/7")?{...receipts[6],events:[event(1,"create","","測試業務")]}:detail;if(p.endsWith("/receipts"))return {rows:receipts,more:false};
 if(p.endsWith("/finance/banks"))return url.searchParams.get("bank")?[["0937","營業部"],["0948","安和分行"],["0959","中山分行"]].map(([code,name])=>({code,name})):[["004","臺灣銀行"],["005","土地銀行"],["006","合作金庫"],["007","第一銀行"],["008","華南銀行"],["822","中國信託"]].map(([code,name])=>({code,name}));
 if(/receipts\/\d+\/bills$/.test(p))return [["X01A-20261201001",2500,"2026-12-01"],["X01A-20261203002",1000,"2026-12-03"],["X01A-20261215003",12600,"2026-12-15"]].map(([no,unpaid,date])=>({no,unpaid,date,invoiceNo:""}));if(p.endsWith("/document-kinds"))return kinds;if(p.endsWith("/erp-missing"))return missing;if(p.endsWith("/hub/reminders"))return {counts:{total:217,erpMissing:3},items:[{tier:-1,kind:"erpMissing",id:"pending",title:"ERP 查不到 3 筆",sortAt:"",subtitle:"請決定標為已刪除或保留"}],nextCursor:null};
 if(p.endsWith("/finance/customers"))return [{id:1,customerNo:"C0001",shortName:"示範中醫診所",lastBank:{bankCode:"007",bank:"第一銀行",branchCode:"0948",branch:"安和分行"}}];return []}
const vite=spawn(process.execPath,["node_modules/vite/bin/vite.js","--config","scripts/visual/vite.config.ts","--port",String(port),"--strictPort"],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 await Promise.all([1440,390].map(async width=>{
  const page=await browser.newPage({viewport:{width,height:width===390?844:720},deviceScaleFactor:Number(process.env.SCALE??2),locale:"zh-TW"});page.setDefaultTimeout(5000);
  page.on("pageerror",e=>console.log("錯誤",width,e.message.slice(0,300)));
  await page.route(origin+"/api/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:data(new URL(r.request().url()))})}));
  await page.clock.setFixedTime(new Date("2026-12-29T10:00:00+08:00"));
  const shot=async name=>{await delay(350);await page.screenshot({path:`${out}/${name}-${width}.png`});const wide=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);if(wide>0)console.log("橫向溢出",name,width,wide)};
  await page.goto(base);await page.getByRole("tab",{name:"未收款"}).waitFor();await delay(1200);await shot("ar");
  await page.locator(".cy-result-row").first().click();await shot("ar-open");if(width===390)await page.getByRole("button",{name:"未收款清單"}).click();
  await page.getByRole("button",{name:"篩選"}).click();await shot("ar-filter");await page.keyboard.press("Escape");
  await page.getByRole("tab",{name:"收款通知"}).click();await shot("notes");
  await page.getByRole("button",{name:/^查看/}).first().click();await shot("note-detail");await page.getByRole("button",{name:"關閉",exact:true}).click();
  await page.getByRole("button",{name:/^已對帳/}).first().click();for(const box of [0,1])await page.getByRole("dialog").getByRole("checkbox").nth(box).check();await shot("note-reconcile");await page.getByRole("dialog").getByRole("checkbox").nth(1).uncheck();await shot("note-over");await page.getByRole("button",{name:"取消",exact:true}).click();
  await page.getByRole("button",{name:/^處理差額/}).scrollIntoViewIfNeeded();await shot("notes-difference");
  await page.getByRole("button",{name:/^處理差額/}).click();await shot("note-difference");await page.getByRole("button",{name:"取消",exact:true}).click();
  const settle=async(value,name)=>{await page.getByRole("button",{name:/^處理跳票/}).click();if(value)await page.getByRole("dialog").getByRole("combobox").selectOption(value);await shot(name)},cancel=()=>page.getByRole("button",{name:"取消",exact:true}).click();
  await page.getByRole("button",{name:/^查看 示範藥局/}).last().click();await shot("bounce-detail");await page.getByRole("button",{name:"關閉",exact:true}).click();
  await settle("","bounce");await cancel();await settle("TRANSFER","bounce-replace");await page.getByRole("button",{name:"填寫補收"}).click();await shot("bounce-form");await cancel();await settle("close","bounce-close");await cancel();
  await page.getByRole("button",{name:/^已對帳 示範藥局/}).click();await shot("bounce-reconcile");await cancel();
  await page.getByRole("button",{name:"新增通知"}).click();await shot("note-form-transfer");await page.getByRole("dialog").getByRole("combobox").first().fill("示範");await delay(500);await shot("note-form-picker");await page.getByRole("option").first().click();await page.getByRole("dialog").getByText("票據",{exact:true}).click();await shot("note-form");const boxes=page.getByRole("dialog").getByRole("combobox");await boxes.nth(1).fill("一銀");await delay(400);await shot("note-form-bank");await page.getByRole("option").first().click();await boxes.nth(2).click();await delay(400);await shot("note-form-branch");await page.keyboard.press("Escape");await page.getByRole("button",{name:"取消",exact:true}).click();
  await page.getByRole("tab",{name:"應付帳款"}).click();await shot("ap");
  await page.getByRole("button",{name:/^付款：/}).click();await page.getByRole("button",{name:/^付款：/}).click();
  await page.locator(".cy-result-row",{hasText:"全部一般廠商"}).click();await shot("ap-all");
  await page.getByRole("checkbox",{name:/全選/}).click();await page.getByRole("button",{name:"標記",exact:true}).click();await shot("ap-mark");
  await page.getByRole("dialog").getByText("台北代付",{exact:true}).click();await shot("ap-mark-taipei");await page.getByRole("button",{name:"取消",exact:true}).click();
  if(width===390)await page.getByRole("button",{name:"應付帳款清單"}).click();
  await page.locator(".cy-result-row",{hasText:"B0001"}).click();await shot("ap-one");
  if(width===390)await page.getByRole("button",{name:/^展開/}).last().click();await page.getByRole("button",{name:/^顯示詳細/}).first().click();await shot("ap-vouchers");await page.keyboard.press("Escape");
  if(width===390)await page.getByRole("button",{name:"應付帳款清單"}).click();
  await page.getByRole("button",{name:"篩選"}).click();await shot("ap-filter");await page.keyboard.press("Escape");
  await page.goto(base+"?view=settings");await page.getByRole("button",{name:/財務設定/}).click();await delay(400);await shot("kinds");await page.getByRole("button",{name:"＋ 新增單別"}).click();await shot("kinds-add");
  await page.goto(base+"?view=missing");await page.getByRole("button",{name:/通知提醒/}).click();await shot("bell");await page.getByText("ERP 查不到 3 筆").click();await delay(500);await page.getByRole("checkbox").nth(1).check();await shot("missing");
  await page.goto(base+"?view=dialog");await delay(600);await shot("customer-dialog");
  await page.close();
 }));
 await browser.close();
}finally{vite.kill()}

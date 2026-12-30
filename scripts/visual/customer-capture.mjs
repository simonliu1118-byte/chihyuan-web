import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.env.AUDIT_DIR??process.argv[2]??"artifacts/customer",port=4188,base="http://127.0.0.1:"+port+"/scripts/visual/customer.html";
mkdirSync(out,{recursive:true});
const T="2026-11-30T02:00:00.000Z",L=(id,code,name,sortOrder=id)=>({id,code,name,sortOrder,isActive:true,updatedAt:T});
const ref=(id,code,name)=>({id,code,name});
const lookups={erpSalespeople:{},actor:{appMemberId:1,employeeNo:"A001",displayName:"示範管理者"},departments:[L(1,"D1","業務部")],customerCategories:[L(1,"C1","診所"),L(2,"C2","醫院")],customerStatuses:[L(1,"S1","正常")],regions:[{id:1,code:"R1",name:"高雄",sortOrder:1,isActive:true,groupCode:"SOUTH"}],owners:[{id:1,employeeNo:"A001",displayName:"示範業務",isActive:true}]};
const summary={id:1,customerNo:"DE0001",shortName:"示範診所",fullName:"示範皮膚科診所",taxId:"12345675",paymentTerms:"月結",invoiceType:"外加",category:ref(1,"C1","診所"),region:ref(1,"R1","高雄"),ownerDepartment:ref(1,"D1","業務部"),ownerEmployee:{id:1,employeeNo:"A001",displayName:"示範業務"},status:ref(1,"S1","正常"),revision:1,updatedAt:T};
const erpProfile={version:1,fields:{客戶代號:"DE0001",客戶簡稱:"示範診所",客戶全名:"示範皮膚科診所",統一編號:"12345675",客戶分類:"1.自然人",型態別:"C1",型態簡稱:"診所",通路別:"34",通路簡稱:"高雄市",部門別:"D1",業務人員:"A001",
 付款條件:"R01",付款條件名稱:"月結30天",發票聯數:"1:二聯式",課稅別:"1:內含",交易幣別:"NTD",單據發送方式:"1:郵寄","預計收款日 結帳後":"30","資金實現日 收款後":"0",收入遞延天數:"0",
 交易條件:"1",交易條件簡稱:"一般",原付款條件:"示範付款",取價順序:"142",折扣率:"100.00%",總公司請款:"N",發票號碼依總公司控管:"N",分店數:"0"}};
const detail={...summary,erpProfile,erpSyncedAt:T,updatedBy:null,createdAt:T,
 phones:[{id:1,kind:"PHONE",phoneNumber:"07-1234567",extension:null,note:null,sortOrder:1},{id:2,kind:"FAX",phoneNumber:"07-7654321",extension:null,note:null,sortOrder:2}],
 contacts:[{id:1,name:"王醫師",departmentName:"皮膚科",title:"院長",phone:"07-1234567",mobile:"0912-345-678",note:null,sortOrder:1,isActive:true}],
 addresses:[{id:1,postalCode:"802",address:"高雄市苓雅區示範路 1 號",note:null,sortOrder:1}],
 notes:[{id:1,content:"示範備註",isImportant:false,sortOrder:1}],
 profileNotes:[{id:1,category:"CONDITION",content:"示範診所狀況",sortOrder:1}],
 prospectItems:[{id:1,item:null,itemName:"示範品項",stage:"RECOMMEND",brand:"示範品牌",note:null,sortOrder:1}]};
function respond(url){const u=new URL(url),p=u.pathname.replace("/api/business/customers","");
 if(p==="/lookups")return lookups; if(p==="/item-options")return [];
 if(p==="")return {items:[summary],nextCursor:null};
 if(/^\/1$/.test(p))return detail;
 return {items:[],nextCursor:null,total:0};}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:width>600?1000:844},deviceScaleFactor:1});
  page.on("pageerror",e=>console.log("E",e.message.slice(0,200)));
  await page.route(/\/api\/business\/customers/,r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:respond(r.request().url())})}));
  await page.clock.setFixedTime(new Date(T));
  await page.goto(base);await delay(1200);
  await page.getByText("示範診所").first().click();await delay(900);
  await page.getByText(/其他 ERP 欄位/).click();await delay(200);await page.screenshot({path:out+"/customer-view-"+width+".png",fullPage:true});
  await page.getByRole("button",{name:/^修改(網站欄位)?$/}).first().click();await delay(900);
  await page.screenshot({path:out+"/final-customer-edit-"+width+".jpg",type:"jpeg",quality:85,fullPage:true});
  await page.close();
 }
 await browser.close();
}finally{vite.kill()}

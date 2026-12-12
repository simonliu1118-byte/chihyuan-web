import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/identity-matrix",port=Number(process.env.PORT??4391),base="http://127.0.0.1:"+port+"/scripts/visual/identity.html";
mkdirSync(out,{recursive:true});
const MODS=[["CUSTOMERS","客戶"],["ITEMS","商品"],["ITEMS_COST_MARGIN","商品－成本及毛利分析"],["ITEMS_NAME_TAG_NOTICE","商品－品名標籤通知"],["DEFECTS","瑕疵"],["ORDERS","銷售工單"],["OUTSOURCING","委外/代工"],["WORKLOGS","工作日誌"],
 ["ERP_ITEM_QUERY","ERP 商品查詢"],["ERP_CUSTOMER_QUERY","ERP 客戶查詢"],["ERP_RECEIVABLE_QUERY","ERP 未收款查詢"],["ERP_SUPPLIER_QUERY","ERP 供應商查詢"],["ERP_RESTOCK_ASSIST","進貨輔助"],
 ["ORDERING","叫貨"],["ORDERING_CN_PURCHASE","叫貨－中國貨採購"],["STORE_CUSTOMER_ORDERS","門市顧客訂購"],["STORE_REPAIRS","門市售後維修"],["STORE_STOCKTAKE","門市庫存盤點"],["STORE_MONTHLY_TODOS","門市月度待辦"],
 ["ERP_ITEM_COST","ERP 商品成本"],["BOT_CENTER","BOT 管理中心"],["ANNOUNCEMENT_PUBLISH","公司公告－發布管理"],["PERSONAL_NOTICE_SEND","個人通知－發送管理"]];
const emp=(id,no,name,o={})=>({employee_id:id,employee_no:no,name,email_normalized:`${no}@example.test`,email_verified_at:"2026-01-01",enabled:1,role_key:"USER",workspace_role:"USER",identity_admin:0,activated_at:"2026-01-01",credential_present:1,revision:1,...o});
const state={
 employees:[emp("E1","3001","劉建昌",{role_key:"ADMIN",workspace_role:"SUPER_ADMIN",identity_admin:1}),emp("E2","3000","高雄門市"),emp("E3","3002","王麗媛",{role_key:"ADMIN"}),emp("E4","3003","吳紹瑜"),
  emp("E5","3018","許莉欣",{enabled:0}),emp("E6","3020","陳佳慧",{activated_at:null,email_verified_at:null,credential_present:0})],
 apps:["CYAccountingWeb","CYInvoice","CYPriceDesk"],
 appGrants:new Set(["E2:CYAccountingWeb","E2:CYInvoice","E3:CYAccountingWeb","E3:CYInvoice"]),
 grants:new Set(),
 groups:[{id:1,name:"門市",modules:["CUSTOMERS","ITEMS","STORE_CUSTOMER_ORDERS","STORE_REPAIRS","STORE_STOCKTAKE","STORE_MONTHLY_TODOS","ANNOUNCEMENT_PUBLISH"],applications:[],revision:1,memberCount:2}],
 memberships:[{employee_id:"E4",group_id:1},{employee_id:"E5",group_id:1}],
};
const give=(id,codes)=>codes.forEach(c=>state.grants.add(id+":"+c));
give("E2",["CUSTOMERS","ITEMS","DEFECTS","ORDERS","OUTSOURCING","WORKLOGS","ORDERING","STORE_CUSTOMER_ORDERS","ANNOUNCEMENT_PUBLISH"]);
give("E3",["CUSTOMERS","ITEMS","ITEMS_COST_MARGIN","ITEMS_NAME_TAG_NOTICE","DEFECTS","ORDERS","OUTSOURCING","WORKLOGS","ERP_ITEM_QUERY","ERP_CUSTOMER_QUERY","ERP_RESTOCK_ASSIST","ERP_RECEIVABLE_QUERY","ORDERING","ORDERING_CN_PURCHASE","BOT_CENTER","ANNOUNCEMENT_PUBLISH","PERSONAL_NOTICE_SEND"]);
give("E4",state.groups[0].modules);give("E5",state.groups[0].modules);
const log=[];
const ok=(r,data)=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data})});
function snapshot(){return {workspaceId:"W",actor:{employeeId:"E1",workspaceRole:"SUPER_ADMIN",isIdentityAdmin:true},testingAccountDeletionAllowed:false,employees:state.employees,
 applications:[{application_id:"CYID",display_name:"CYID",application_status:"active",enabled:1,core_access_locked:1},...state.apps.map(a=>({application_id:a,display_name:a,application_status:"active",enabled:1,core_access_locked:0}))],
 directAccess:[...state.appGrants].map(k=>{const [e,a]=k.split(":");return {employee_id:e,application_id:a,enabled:1}})};}
function moduleSnapshot(){return {modules:MODS.map(([code,label])=>({code,route:null,label})),grants:[...state.grants].map(k=>{const [e,m]=k.split(":");return {employee_id:e,module_code:m,enabled:1,updated_at:"2026-01-01"}}),groups:state.groups,memberships:state.memberships};}
async function route(r){
 const req=r.request(),url=new URL(req.url()),p=url.pathname,m=req.method();
 if(p==="/api/identity/admin/snapshot")return ok(r,snapshot());
 if(p==="/api/module-access/admin")return ok(r,moduleSnapshot());
 let g;
 if((g=p.match(/^\/api\/module-access\/admin\/employees\/(\w+)\/modules\/(\w+)$/))){const on=req.postDataJSON().enabled;log.push(`module ${g[1]} ${g[2]} ${on}`);const key=g[1]+":"+g[2];
  const also=[];if(on)state.grants.add(key);else{state.grants.delete(key);}return ok(r,{access:{employeeId:g[1],moduleCode:g[2],enabled:on,effectiveImmediately:true},alsoDisabled:also});}
 if((g=p.match(/^\/api\/identity\/admin\/employees\/(\w+)\/applications\/(\w+)$/))){const on=req.postDataJSON().enabled;log.push(`app ${g[1]} ${g[2]} ${on}`);const key=g[1]+":"+g[2];on?state.appGrants.add(key):state.appGrants.delete(key);return ok(r,{});}
 if((g=p.match(/^\/api\/module-access\/admin\/employees\/(\w+)\/group$/))){const gid=req.postDataJSON().groupId;log.push(`group ${g[1]} ${gid}`);state.memberships=state.memberships.filter(x=>x.employee_id!==g[1]);if(gid)state.memberships.push({employee_id:g[1],group_id:gid});return ok(r,{employeeId:g[1],groupId:gid,applicationSyncFailed:[]});}
 if((g=p.match(/^\/api\/identity\/admin\/employees\/(\w+)$/))&&m!=="GET"){const body=req.postDataJSON();log.push(`employee ${g[1]} ${JSON.stringify(body)}`);const e=state.employees.find(x=>x.employee_id===g[1]);if(body.roleKey)e.role_key=body.roleKey,e.revision++;if("enabled" in body)e.enabled=body.enabled?1:0,e.revision++;return ok(r,{employee:e});}
 console.log("UNMOCKED",m,p);return ok(r,{});
}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:width>600?900:844},deviceScaleFactor:1});
  page.on("pageerror",e=>console.log("E",e.message.slice(0,300)));
  page.on("console",m=>{if(m.type()==="error")console.log("C",m.text().slice(0,200))});
  await page.route(u=>new URL(u).pathname.startsWith("/api/"),route);
  await page.goto(base);await page.waitForSelector(width>600?"table.cy-identity-matrix":".cy-identity-mobile-users");await delay(500);
  const overflow=await page.evaluate(()=>{const s=document.querySelector(".cy-identity-matrix-scroll");return s?[s.scrollWidth,s.clientWidth]:null});
  console.log("width",width,"scroll/client",overflow);
  await page.screenshot({path:`${out}/overview-${width}.png`,fullPage:true});
  if(width>600){
   await page.locator("tbody.cy-matrix-user").nth(2).hover();await delay(200);
   await page.screenshot({path:`${out}/hover-${width}.png`,fullPage:true});await page.mouse.move(0,0);
   await page.selectOption("select[aria-label='模組篩選']","module:ITEMS_COST_MARGIN");await delay(300);
   await page.screenshot({path:`${out}/filter-${width}.png`,fullPage:true});
   await page.selectOption("select[aria-label='模組篩選']","");await delay(200);
   await page.getByRole("button",{name:/調整 高雄門市/}).click();
  }else await page.getByRole("button",{name:/高雄門市/}).first().click();
  await delay(500);
  await page.screenshot({path:`${out}/modal-${width}-top.png`});
  await page.getByRole("switch",{name:/^商品$/}).click();await delay(200);
  await page.getByRole("switch",{name:/^ERP 商品查詢$/}).click().catch(()=>{});
  await page.screenshot({path:`${out}/modal-${width}.png`});
  if(width>600){
   await page.getByRole("dialog").evaluate(d=>d.querySelector(".cy-dialog-body")?.scrollTo(0,99999));await delay(200);
   await page.screenshot({path:`${out}/modal-${width}-bottom.png`});
   // Save: role + access.
   await page.getByRole("dialog").getByRole("switch",{name:/^客戶$/}).click();
   await page.getByRole("dialog").getByRole("button",{name:"儲存"}).click();await delay(900);
   console.log("requests",JSON.stringify(log));
   await page.screenshot({path:`${out}/after-save-${width}.png`,fullPage:true});
  }
  await page.close();
 }
 await browser.close();
}finally{vite.kill()}

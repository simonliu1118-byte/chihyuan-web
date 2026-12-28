/** 完整清單的瀏覽器驗證：真正的頁面與真正的 API 程式，資料全是假的。PW=… node scripts/visual/list-snapshot-check.mjs <輸出資料夾> */
import {createRequire} from "node:module";import {spawn} from "node:child_process";import {mkdirSync} from "node:fs";import {build} from "esbuild";
import {botCenterFixture} from "../test-support/bot-center-fixture.mjs";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright"),out=process.argv[2]??"artifacts/list-snapshot";mkdirSync(out,{recursive:true});
const root=new URL("../../",import.meta.url).pathname,port=Number(process.env.PORT??4441),origin="http://127.0.0.1:"+port,old="2026-01-01T00:00:00.000Z";
const bundle=await build({stdin:{contents:`export {handleBusinessApiRoute} from "./worker/http/business-api-routes";`,resolveDir:root},bundle:true,write:false,platform:"node",format:"esm"});
const {handleBusinessApiRoute}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const f=botCenterFixture(),sql=f.sql;
const names=["志遠拔罐杯","示範手套無粉(M)100入","示範人體骨骼模型","魔可舒溫灸棒","ㄇ字枕","示範針灸針 0.25","示範中醫書籍","艾條 十年"],tags=["","","","","<停售>","<缺貨>"];
const cats=[["A01","針灸針"],["A02","拔罐器材"],["A09","一般耗材"],["B01","本版書"],["C01","艾草"],["D01","人體模型"]];
sql.exec("BEGIN");
const item=sql.prepare("INSERT INTO items(item_no,name,base_unit,erp_category_code,erp_category_name,erp_synced_at,created_at,updated_at) VALUES(?,?,'個',?,?,?,?,?)");
for(let i=1;i<=6000;i++){const c=cats[i%6];item.run("ABCD"[i%4]+String(i).padStart(5,"0"),tags[i%6]+names[i%8]+" "+i,c[0],c[1],old,old,old)}
sql.exec(`INSERT INTO customer_categories(code,name,sort_order,is_active,updated_at) VALUES('T1','中醫診所',91,1,'${old}'),('T2','器材同行',92,1,'${old}')`);
const id=t=>sql.prepare(`SELECT id FROM ${t} ORDER BY id`).all().map(r=>r.id),regions=id("regions"),kinds=id("customer_categories").slice(-2),states=id("customer_statuses");
const customer=sql.prepare("INSERT INTO customers(customer_no,short_name,full_name,region_id,customer_category_id,customer_status_id,owner_employee_id,created_at,updated_at) VALUES(?,?,?,?,?,?,1,?,?)");
for(let i=1;i<=1200;i++)customer.run(i%60?"H"+String(i).padStart(5,"0"):null,"示範診所"+i,"示範診所"+i+"有限公司",regions[i%regions.length],kinds[i%2],states[i%states.length],old,old);
sql.exec("COMMIT");
const call=async(url,method,body)=>{const u=new URL(url),r=await handleBusinessApiRoute(new Request(url,{method,body:body||undefined,headers:{cookie:"cyweb_identity_session=cyid_"+"a".repeat(64),"content-type":"application/json"}}),f.env,"visual");
 return r?{status:r.status,contentType:"application/json",body:await r.text()}:{status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:u.pathname.endsWith("s")?{items:[],nextCursor:null}:{}})}};
const vite=spawn(process.execPath,[root+"node_modules/.bin/vite",root+"scripts/visual","--config",root+"scripts/visual/vite.config.ts","--port",String(port)],{cwd:root,stdio:"ignore"}),browser=await chromium.launch();
let bad=0;const check=(ok,what)=>{console.log(ok?"✓":"✗",what);if(!ok)bad++};
async function open(kind,width){
 const p=await browser.newPage({viewport:{width,height:width>820?760:844},deviceScaleFactor:Number(process.env.SCALE??1)}),log=[];p.log=log;p.broken=false;
 p.on("pageerror",e=>check(false,"頁面錯誤 "+e.message.slice(0,200)));
 await p.route(origin+"/api/**",async r=>{const q=r.request(),u=new URL(q.url());log.push(q.method()+" "+u.pathname+u.search);if(p.broken&&/\/list($|\/|\?)/.test(u.pathname))return r.fulfill({status:500,contentType:"application/json",body:'{"ok":false,"requestId":"v","error":{"code":"INTERNAL","message":"x"}}'});await r.fulfill(await call(q.url(),q.method(),q.postData()))});
 p.setDefaultTimeout(6000);if(process.env.DEBUG){p.on("console",m=>console.log("C",m.text().slice(0,300)));p.on("response",async r=>{if(r.url().startsWith(origin+"/api/"))console.log(r.status(),r.url().slice(21,140),(await r.text()).slice(0,120))})}
 return p}
const go=(p,kind)=>p.goto(origin+"/list-rows.html?page="+kind+(kind==="customer"?"":""));
const lists=p=>p.log.filter(x=>/business\/(items|customers)\/list/.test(x)),searches=p=>p.log.filter(x=>/business\/(items|customers)(\?|$)/.test(x));
const box=p=>p.locator(".cy-list-search input"),count=p=>p.locator(".cy-list-count").innerText(),rowCount=p=>p.locator(".cy-md-list .cy-result-row").count();
try{
 for(let i=0;i<60;i++){try{if((await fetch(origin+"/list-rows.html")).ok)break}catch{}await new Promise(r=>setTimeout(r,250))}
 for(const width of [1440,390]){
  const phone=width<820,p=await open("item",width);await go(p,"item");await p.locator(".cy-result-row").first().waitFor();
  check(searches(p).length===0,`商品 ${width}：不再用原本的伺服器搜尋`);check((await count(p)).includes("6,000"),"顯示真正的總筆數："+await count(p));check(await rowCount(p)===100,"先顯示 100 筆");
  await p.screenshot({path:`${out}/item-${width}.png`});
  await p.locator(".cy-op-list").first().evaluate(e=>{e.scrollTop=e.scrollHeight});if(phone)await p.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));await p.waitForTimeout(400);check(await rowCount(p)>=200,"往下捲自動接著顯示："+await rowCount(p));
  await p.waitForTimeout(700);p.log.length=0;await box(p).pressSequentially("12",{delay:30});await box(p).fill("ㄇ字枕 5996");await p.waitForTimeout(100);
  check(await rowCount(p)===1&&lists(p).length===0,"輸入後立刻有結果，還沒問伺服器");await p.waitForTimeout(900);check(lists(p).length===1,"停下來才檢查一次變動："+lists(p).length);
  await p.screenshot({path:`${out}/item-search-${width}.png`});
  // 有人按了立即更新
  sql.prepare("UPDATE items SET name='剛由 ERP 改名的商品',erp_synced_at=? WHERE id=5996").run(new Date().toISOString());
  await box(p).fill("剛由");await p.waitForTimeout(1100);check(await rowCount(p)===1,"別人立即更新的商品，搜尋時就出現");
  sql.prepare("UPDATE items SET name='ㄇ字枕 5996',erp_synced_at=? WHERE id=5996").run(new Date().toISOString());
  await box(p).fill("");await p.waitForTimeout(700);
  await p.getByRole("button",{name:/分類/}).first().click();await p.waitForTimeout(300);await p.screenshot({path:`${out}/item-filter-${width}.png`});await p.keyboard.press("Escape");await p.close();
  const q=await open("item",width);q.broken=true;await go(q,"item");await q.locator(".cy-result-row").first().waitFor();check(searches(q).length>0&&await rowCount(q)===100,"清單拿不到時改用原本的查法");await q.close();

  const c=await open("customer",width);await go(c,"customer");await c.locator(".cy-result-row").first().waitFor();check((await count(c)).includes(phone?"1,201":"1,200")&&searches(c).length===0,`客戶 ${width}：`+await count(c));
  await c.waitForTimeout(600);await c.screenshot({path:`${out}/customer-${width}.png`});
  const made=JSON.parse((await call(origin+"/api/business/customers","POST",JSON.stringify({shortName:"別人新增"+width,fullName:"別人新增的客戶",customerNo:null,taxId:null,customerCategoryId:kinds[0],regionId:regions[0],customerStatusId:states[0],ownerDepartmentId:null,ownerEmployeeId:null,paymentTerms:null,invoiceType:null,phones:[],contacts:[],addresses:[],notes:[],profileNotes:[],prospectItems:[]}))).body);
  check(made.ok,"另一個人在網站新增客戶");
  await box(c).fill("別人新增"+width);await c.waitForTimeout(1200);check(await rowCount(c)===1,"已開著的頁面搜尋時看得到");await c.screenshot({path:`${out}/customer-new-${width}.png`});
  sql.prepare("UPDATE customers SET short_name='別人又改名'||?,updated_at=? WHERE id=?").run(String(width),new Date().toISOString(),made.data.id);
  await box(c).fill("");await c.waitForTimeout(5600);await box(c).evaluate(e=>e.blur());c.log.length=0;await c.evaluate(()=>window.dispatchEvent(new Event("focus")));await c.waitForTimeout(500);check(lists(c).length===1,"切回畫面檢查一次");
  await box(c).fill("別人又改名");await c.waitForTimeout(100);check(await rowCount(c)>=1,"切回畫面後已是新名稱");
  await box(c).fill("");const toggle=()=>c.evaluate(()=>window.dispatchEvent(new Event("cy-visual-toggle")));await toggle();await c.waitForTimeout(200);c.broken=true;await toggle();await c.waitForTimeout(1500);
  check(await rowCount(c)===100&&await c.getByRole("alert").filter({visible:true}).count()>0,"離開再進來時讀不到最新：先顯示原有清單，並出現錯誤提示");await c.screenshot({path:`${out}/customer-offline-${width}.png`});
  await c.close();
 }
}finally{await browser.close();vite.kill();sql.close()}
console.log(bad?bad+" 項不符":"全部符合");process.exit(bad?1:0);

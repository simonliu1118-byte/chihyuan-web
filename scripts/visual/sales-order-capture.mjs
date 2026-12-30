// 銷售工單截圖。畫面呼叫的後端是真正的程式，資料庫是隔離的 SQLite，內容全是合成的。node scripts/visual/sales-order-capture.mjs <輸出目錄>
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync,mkdtempSync,rmSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
import {build} from "esbuild";
import {botCenterFixture} from "../test-support/bot-center-fixture.mjs";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/sales-order",port=4231,origin="http://127.0.0.1:"+port,base=origin+"/scripts/visual/sales-order.html",NOW="2026-12-30T15:20:00+08:00";
mkdirSync(out,{recursive:true});
const folder=mkdtempSync(join(process.cwd(),".tmp-sales-visual-")),failed=[];
await build({stdin:{contents:`export {handleSalesOrderRoute} from "./worker/http/sales-order-routes";export {handleHomeHubRoute} from "./worker/http/home-hub-routes";export {handleListSnapshot} from "./worker/lists/list-snapshot";
 export {settleErpRead} from "./worker/sales-order/erp-read";`,resolveDir:resolve("."),loader:"ts"},outfile:join(folder,"api.mjs"),bundle:true,platform:"node",format:"esm",external:["cloudflare:workers"]});
const api=await import(pathToFileURL(join(folder,"api.mjs")).href),cookie="cyweb_identity_session=cyid_"+"a".repeat(64);

const ITEMS=[["T00101","示範艾條 舊款小包裝","盒",1280,[["箱",24,"盒"]]],["T00102","一次性示範針 0.25×25mm 一百支裝","盒",96,[["箱",20,"盒"]]],["T00103","示範經絡掛圖 中英對照 加大防水版","張",3,[]],["T00104","示範保健貼布（十片裝）","包",420,[]],["T00105","示範溫灸器 贈品組","組",0,[]]];
const CUSTOMERS=[["D0001","示範中醫診所","應稅外加"],["D0002","範例堂中醫診所","應稅內含"],["D0003","名稱很長的示範醫療器材股份有限公司台中分公司","應稅外加"],["D0004","測試藥局","應稅外加"],["D0005","合成診所","應稅內含"]];
/** 每種寬度各一份資料庫，操作互不影響。 */
async function backend(){
 const f=botCenterFixture("USER"),at="2026-12-01T00:00:00.000Z",run=(sql,...values)=>f.sql.prepare(sql).run(...values);
 run("UPDATE app_members SET display_name='合成同事'");
 for(const [id,name] of [[2,"陳大文"],[3,"林內勤"]])run("INSERT INTO app_members(id,identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)",id,"m"+id,"000"+id,name,at,at);
 for(const code of ["ORDERS","ORDERS_SHIPPING"])run("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at) VALUES(1,?,1,?)",code,at);
 CUSTOMERS.forEach(([no,name,tax],i)=>run("INSERT INTO customers(id,customer_no,short_name,owner_employee_id,erp_profile_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",i+1,no,name,i%2?2:1,JSON.stringify({fields:{課稅別:tax}}),at,at));
 ITEMS.forEach(([no,name,unit,stock,units],i)=>{run("INSERT INTO items(id,item_no,name,base_unit,erp_profile_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",i+1,no,name,unit,JSON.stringify({fields:{庫存數量:String(stock)}}),at,at);
  units.forEach(([from,n,to])=>run("INSERT INTO item_unit_conversions(item_id,from_unit,quantity,to_unit) VALUES(?,?,?,?)",i+1,from,n*10000,to))});
 const call=async(path,method="GET",body)=>{
  const url=new URL(origin+path),request=new Request(url,{method,headers:{cookie,"content-type":"application/json"},body});
  const list=/^\/api\/business\/(items|customers)\/list(.*)$/.exec(url.pathname);
  return await (list?api.handleListSnapshot(f.env.DB,list[1],list[2],url,"v",new Date().toISOString()):null)??await api.handleSalesOrderRoute(request,f.env,"v")??await api.handleHomeHubRoute(request,f.env,"v")??Response.json({ok:true,requestId:"v",data:[]})};
 const ok=async(path,method,json)=>{const body=await (await call("/api/business/orders"+path,method,json&&JSON.stringify(json))).json();if(!body.ok)throw new Error(path+" "+JSON.stringify(body.error));return body.data};
 await ok("/settings","PUT",{workDays:[1,2,3,4,5],start:"09:00",end:"18:00",overdueDays:{erp:2,price:2,print:2,pick:2,ship:2},documentKind:"230X",revision:0});
 const erp=(no,customer,lines)=>{const rows=lines.map(([item,quantity,gift,unit,price],i)=>({seq:i+1,itemCode:ITEMS[item][0],itemName:ITEMS[item][1],specification:"",warehouse:"W1",quantity:String(quantity),unit,unitPrice:price.toLocaleString("en-US"),amount:(price*quantity).toLocaleString("en-US"),giftType:"",giftQuantity:String(gift),batch:"L26"+(10+i)+"A",note:"",sourceOrder:""}));
  const sum=lines.reduce((n,line)=>n+line[1]*line[4],0),tax=Math.round(sum*.05);
  return {kind:"銷貨",orderNo:no,date:"2026/12/30",customerCode:CUSTOMERS[customer-1][0],customerName:CUSTOMERS[customer-1][1],salesperson:customer%2?"合成同事":"陳大文",department:"業務部",paymentTerm:"月結30天",taxType:"應稅外加",invoiceType:"三聯式",totalQuantity:"",amount:sum.toLocaleString("en-US"),tax:tax.toLocaleString("en-US"),total:(sum+tax).toLocaleString("en-US"),note:"",reason:"",lines:rows}};
 let n=0;
 const settle=async(id,outcome)=>{const query=f.sql.prepare("SELECT erp_query_id id FROM sales_work_orders WHERE id=?").get(id).id;await f.env.DB.batch(await api.settleErpRead(f.env.DB,query,{status:"DONE",order:null,error:null,...outcome},new Date().toISOString()));return ok("/"+id)};
 /** lines：[商品, 數量, 贈品, 單位, ERP 單價, 業務填的單價]；times 是各階段的台灣時間。 */
 const make=async(customer,lines,times,{typed={},...steps}={})=>{const no="230X-2026123000"+ ++n,extra={invoiceKind:"GENERAL",hidePrice:false,note:"",documentDate:null,...typed};
  let order=await ok("","POST",{...extra,customerId:customer,requestKey:"visual-"+String(n).padStart(4,"0"),lines:lines.map(([item,quantity,gift,unit,,price])=>({itemNo:ITEMS[item][0],quantity,gift,unit,price:price??null}))});
  const act=async(action,more={})=>order=await ok(`/${order.id}/actions`,"POST",{action,revision:order.revision,...more});
  if(steps.read!==undefined||steps.reading){await act("erpNo",{erpNo:no.slice(5)});if(!steps.reading)order=await settle(order.id,steps.read?.(erp(no,customer,lines))??{order:erp(no,customer,lines)})}
  for(const step of steps.then??[])if(step==="cancel")await act("cancel",{reason:"診所改買別款"});else if(step==="price")await act("requestPrice",{prices:[{line:0,price:lines[0][5]}]});else await act(step);
  const stages=JSON.parse(f.sql.prepare("SELECT stages_json j FROM sales_work_orders WHERE id=?").get(order.id).j).map((stage,i)=>({...stage,by:i&&i!==2?3:1,at:new Date(times[i]+":00+08:00").toISOString()}));
  run("UPDATE sales_work_orders SET stages_json=?,created_at=?,finished_at=CASE WHEN finished_at IS NULL THEN NULL ELSE ? END WHERE id=?",JSON.stringify(stages),stages[0].at,stages.at(-1).at,order.id);return order};
 const D="2026-12-",read=null;
 await make(1,[[0,10,1,"盒",120],[1,2,0,"箱",2600,2400],[2,5,0,"張",350]],[D+"30T09:12",D+"30T11:35"],{read,typed:{note:"下午三點前送到，走側門"}});
 await make(2,[[3,60,6,"包",45]],[D+"30T10:05"],{typed:{invoiceKind:"TAX_ID"}});
 await make(3,[[0,2,0,"箱",2760],[3,20,0,"包",45],[4,0,1,"組",0]],[D+"30T13:40"],{typed:{hidePrice:true,documentDate:"2027-01-04",note:"一月初再開單"}});
 await make(4,[[1,30,0,"盒",135,128]],[D+"29T14:00",D+"29T16:20",D+"30T09:10"],{read,then:["price"]});
 await make(5,[[2,2,0,"張",350]],[D+"30T11:00",D+"30T11:30"],{read:order=>({order:{...order,lines:order.lines.map(line=>({...line,quantity:"3"}))}})});
 await make(1,[[3,10,0,"包",45]],[D+"29T10:00",D+"29T11:00",D+"30T14:10"],{read,then:["cancel"]});
 await make(2,[[0,5,0,"盒",120]],[D+"30T14:50"],{reading:true});
 await make(1,[[0,30,3,"盒",118],[3,40,0,"包",45]],[D+"24T10:00",D+"24T11:30",D+"24T14:00"],{read,then:["confirm"],typed:{invoiceKind:"TAX_ID"}});
 await make(3,[[1,3,0,"箱",2600]],[D+"30T09:30",D+"30T11:30",D+"30T13:15"],{read,then:["confirm"],typed:{hidePrice:true,invoiceKind:"NONE",note:"附型錄"}});
 await make(4,[[2,6,0,"張",350]],[D+"30T09:00",D+"30T11:30",D+"30T11:50"],{read,then:["confirm"]});
 await make(5,[[0,12,0,"盒",120]],[D+"30T08:50",D+"30T11:30",D+"30T11:40",D+"30T13:30"],{read,then:["confirm","printed"]});
 await make(2,[[3,15,0,"包",45]],[D+"29T09:00",D+"29T11:30",D+"29T13:00",D+"29T14:00"],{read,then:["confirm","printed"]});
 await make(1,[[1,10,0,"盒",135]],[D+"29T09:20",D+"29T11:30",D+"29T13:10",D+"29T14:00",D+"30T10:30"],{read,then:["confirm","printed","ready"]});
 await make(1,[[0,8,0,"盒",120]],[D+"28T09:20",D+"28T11:30",D+"28T13:10",D+"28T14:00",D+"28T16:45"],{read,then:["confirm","printed","sent"]});
 await make(1,[[3,8,0,"包",45]],[D+"28T10:20",D+"28T11:30"],{read,then:["cancel","voided"]}).catch(()=>undefined);
 return call;
}
const vite=spawn(process.execPath,["node_modules/vite/bin/vite.js","--config","scripts/visual/vite.config.ts","--port",String(port),"--strictPort"],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 await Promise.all([1440,390].map(async width=>{
  const call=await backend(),phone=width===390,page=await browser.newPage({viewport:{width,height:phone?844:760},deviceScaleFactor:Number(process.env.SCALE??2),locale:"zh-TW"});page.setDefaultTimeout(8000);
  page.on("pageerror",e=>failed.push([width,e.message.slice(0,300)]));
  await page.route(origin+"/api/**",async route=>{const r=route.request(),url=new URL(r.url());try{const answer=await call(url.pathname+url.search,r.method(),r.postData()??undefined);await route.fulfill({status:answer.status,contentType:"application/json",body:await answer.text()})}catch(error){failed.push([width,url.pathname,String(error).slice(0,300)]);await route.fulfill({status:500,body:"{}"})}});
  await page.clock.setFixedTime(new Date(NOW));
  const shot=async name=>{await delay(400);await page.screenshot({path:`${out}/${name}-${width}.png`});const wide=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);if(wide>0)failed.push(["橫向溢出",name,width,wide])};
  const row=name=>page.locator(".cy-result-row",{hasText:name}),segment=name=>page.getByRole("radio",{name:new RegExp(name)}).or(page.getByRole("tab",{name:new RegExp(name)})).or(page.getByRole("button",{name:new RegExp("^"+name+" \\d")})).first();
  await page.goto(base);await row("示範中醫診所").first().waitFor();await shot("list");
  await page.locator(".cy-result-row",{hasText:"待核價"}).first().click();await shot("detail");
  await page.getByRole("button",{name:"價格不對"}).click();await page.getByLabel(/一次性示範針.*單價/).fill("2400");await shot("price");await page.getByRole("button",{name:"取消",exact:true}).click();
  await page.getByRole("button",{name:"查看流程紀錄"}).click();await shot("history");await page.getByRole("dialog").getByRole("button",{name:"關閉"}).click();
  if(phone)await page.getByRole("button",{name:"工單清單"}).click();
  await page.getByRole("button",{name:"篩選"}).click();await shot("filter");await page.keyboard.press("Escape");
  await page.getByRole("button",{name:/新增工單/}).click();await page.getByRole("combobox",{name:/客戶/}).fill("示範");await delay(700);await shot("form-customer");await page.getByRole("option").first().click();await delay(400);
  const items=page.getByLabel("商品",{exact:true});await items.first().click();await delay(500);await items.first().fill("示範");await shot("form-item");await page.getByRole("listbox",{name:"商品候選"}).getByRole("option").nth(1).click();await delay(400);
  await page.getByLabel("數量",{exact:true}).first().fill("200");await shot("form");
  await page.getByRole("button",{name:"取消",exact:true}).first().click();await delay(300);await shot("form-leave");await page.getByRole("button",{name:"放棄",exact:true}).click();
  await page.getByRole("tab",{name:"出貨作業"}).click();await delay(600);
  for(const [name,key] of [["待輸入","waiting"],["待處理","problem"],["待列印","printing"],["撿貨中","picking"],["可出貨","ready"]]){await segment(name).click();await shot("desk-"+key)}
  await segment("待列印").click();await page.getByRole("checkbox",{name:"全選"}).check();await shot("desk-picked");await page.getByRole("button",{name:"已列印",exact:true}).last().click();await shot("desk-printed");
  await segment("待輸入").click();await page.getByRole("button",{name:/^填銷貨單號/}).first().click();await shot("number");await page.getByRole("dialog").getByRole("button",{name:"取消",exact:true}).click();
  await segment("待處理").click();await page.getByRole("button",{name:/^查看/}).first().click();await delay(500);await shot("desk-detail");
  await page.goto(base+"?view=tools");await page.getByRole("button",{name:/銷售工單設定/}).click();await delay(400);await shot("settings");await page.getByRole("button",{name:"關閉",exact:true}).click();
  await page.getByRole("button",{name:/通知提醒/}).click();await delay(400);await shot("bell");
  await page.close();
 }));
 await browser.close();
}finally{vite.kill();rmSync(folder,{recursive:true,force:true})}
for(const row of failed)console.log("問題",...row);

import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";

const port=4179,base="http://127.0.0.1:"+port+"/scripts/visual/wo0230.html";
const output="artifacts/wo-0230",date="2026-07";
mkdirSync(output,{recursive:true});
const machines=[
 {id:101,sequence:1,brand:"示範品牌",model:"A 型",quantity:1,saleDate:"2025-06-01",completed:true,completionDate:"2026-07-05",note:"第一趟保養",active:true},
 {id:102,sequence:2,brand:"示範品牌",model:"B 型",quantity:1,saleDate:"2025-08-15",completed:false,completionDate:null,note:"",active:true},
];
const visits=[
 {id:801,customerCode:"DE0001",customerName:"示範醫院",month:date,completed:false,completionDate:"2026-07-05",note:"第一趟保養",version:2,
  completedCount:1,totalCount:2,equipment:machines}
];
const rows=[{customerCode:"DE0001",customerName:"示範醫院",activeMaintenance:true,
 equipment:machines.map(m=>({id:m.id,sequence:m.sequence,brand:m.brand,model:m.model,quantity:m.quantity,saleDate:m.saleDate})),visits}];
const equipment={
 id:102,sequence:2,customerCode:"DE0001",customerName:"示範醫院 中醫科",brand:"示範品牌",category:"STEAM",categoryOther:"",
 model:"B 型",saleDate:"2025-08-15",quantity:1,warrantyStart:"2025-04-17",warrantyEnd:"2027-04-16",
 maintenance:true,months:["2025-10","2026-04","2026-10","2027-04"],completedMonths:["2025-10","2026-04"],machines:[{serialNo:"SN-EXAMPLE",manufacturedMonth:"2024-07-15",assetNumber:""}],
 version:1,createdAt:"2025-08-15T00:00:00Z",updatedAt:"2026-07-01T00:00:00Z"
};
function respond(url,method){
 const u=new URL(url),path=u.pathname;
 if(method!=="GET")throw new Error("Visual fixture is read-only: "+method);
 if(path.endsWith("/matrix"))return {rows,nextBefore:null,centerYear:2026};
 if(path.endsWith("/month-status"))return {completedMonths:["2026-07"]};
 if(path.endsWith("/visits"))return {rows:visits,nextBefore:null};
 if(path.endsWith("/equipment/102"))return equipment;
 if(path.endsWith("/equipment"))return {rows:[{...equipment,machines:[]}],nextBefore:null};
 if(path.endsWith("/history"))return {rows:[],nextCursor:null};
 throw new Error("Unmocked visual route "+u.pathname);
}
const server=spawn(process.execPath,["node_modules/vite/bin/vite.js","--config","scripts/visual/vite.config.ts","--host","127.0.0.1","--port",String(port),"--strictPort"],{stdio:["ignore","pipe","pipe"]});
server.stdout.on("data",d=>process.stdout.write(d));
server.stderr.on("data",d=>process.stderr.write(d));
async function ready(){
 for(let i=0;i<100;i++){try{if((await fetch(base)).ok)return;}catch{}await delay(250);}
 throw new Error("WO0230 visual fixture server did not start");
}
let browser;
try{
 await ready();
 browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 for(const v of [{label:"desktop-1440",width:Number(process.env.EQ_WIDTH??1440),height:900},{label:"mobile-390",width:390,height:844}]){
  const ctx=await browser.newContext({viewport:{width:v.width,height:v.height},deviceScaleFactor:2,locale:"zh-TW"});
  const page=await ctx.newPage(),errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("response",r=>{if(r.status()>=400&&r.url().includes("/api/business/store/equipment"))errors.push("HTTP "+r.status()+" "+r.url());});
  await page.route("**/api/business/store/equipment**",route=>{
    try{return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"wo0230-visual",data:respond(route.request().url(),route.request().method())})});}
    catch(e){errors.push(String(e));return route.fulfill({status:404,contentType:"application/json",body:JSON.stringify({ok:false,error:{code:"MISSING",message:String(e)}})});}
  });
  if(process.env.EQ_LIST){await page.goto(base+"?view=equipment",{waitUntil:"networkidle"});await page.getByRole("button",{name:"＋ 新增出機"}).waitFor();
   const toggle=page.getByRole("button",{name:/展開 出機/}).first();if(await toggle.count())await toggle.click();await delay(400);
   await page.screenshot({path:process.env.EQ_LIST+"/"+v.label+"-equipment-list.png",fullPage:true});if(errors.length)console.log(errors.join("\n"));await ctx.close();continue;}
  await page.goto(base,{waitUntil:"networkidle"});
  await page.locator(".cy-matrix-partial").waitFor({timeout:10000});
  await page.screenshot({path:output+"/"+v.label+"-01-partial.png",fullPage:true,animations:"disabled"});
  // The 36-month matrix is horizontally scrollable under sticky edge columns.
  // Bring the selected month into the clear center of the viewport first.
  await page.locator(".cy-matrix-scroll").evaluate((el)=>{
    const cell=el.querySelector(".cy-matrix-partial");
    if(cell){const host=el.getBoundingClientRect(),box=cell.getBoundingClientRect();
      el.scrollLeft+=box.left-host.left-host.width/2;}
  });
  await page.locator(".cy-matrix-partial").focus();
  await page.locator(".cy-matrix-partial").press("Enter");
  await page.getByRole("dialog",{name:/逐台維護登記/}).waitFor();
  await page.getByText("第一趟保養").first().waitFor();
  await page.screenshot({path:output+"/"+v.label+"-02-per-machine-dialog.png",fullPage:true,animations:"disabled"});
  if(v.width>600){await page.getByRole("button",{name:/取消登記/}).first().hover();await delay(150);await page.screenshot({path:output+"/"+v.label+"-02b-tooltip.png",animations:"disabled"});await page.emulateMedia({colorScheme:"dark"});await page.mouse.move(0,0);await page.getByRole("button",{name:/取消登記/}).first().hover();await delay(150);await page.screenshot({path:output+"/"+v.label+"-02c-tooltip-dark.png",animations:"disabled"});await page.emulateMedia({colorScheme:"light"});}
  await page.goto(base+"?view=equipment",{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"＋ 新增出機"}).waitFor();
  await page.getByRole("button",{name:"＋ 新增出機"}).click();
  await page.getByRole("dialog",{name:"新增出機"}).waitFor();
  await page.getByText("製造日期").first().waitFor();
  await page.screenshot({path:output+"/"+v.label+"-03-manufactured-date.png",fullPage:true,animations:"disabled"});
  if(errors.length)throw new Error(v.label+" page errors: "+errors.join("\n"));
  console.log(v.label+": three real React screenshots captured");
  await ctx.close();
 }
}finally{await browser?.close();server.kill("SIGTERM");}

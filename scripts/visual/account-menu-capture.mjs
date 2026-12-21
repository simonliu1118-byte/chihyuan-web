// Header account-menu screenshots. The shared component is served by CYID in production; here the module is read
// from a CYapps checkout and fulfilled at /_cyid/ui/account-menu/v1.js (never copied into this repo).
// Usage: CYID_ACCOUNT_MENU_JS=/path/to/CYCloudIdentity/ui/account-menu/v1.js node scripts/visual/account-menu-capture.mjs <outDir> [prefix]
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync,readFileSync,existsSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/account-menu",prefix=process.argv[3]??"",port=Number(process.env.PORT??4392);
const base="http://127.0.0.1:"+port+"/scripts/visual/account-menu.html";
const modulePath=process.env.CYID_ACCOUNT_MENU_JS;
if(!modulePath||!existsSync(modulePath)){console.error("Set CYID_ACCOUNT_MENU_JS to CYapps apps/CYCloudIdentity/ui/account-menu/v1.js");process.exit(1)}
const moduleSource=readFileSync(modulePath,"utf8");
mkdirSync(out,{recursive:true});
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch({executablePath:process.env.CHROME??undefined});
 for(const dark of [false,true])for(const width of [1440,390])for(const [role,name] of [["SUPER_ADMIN","劉建昌"],["ADMIN","吳紹瑜"],["USER","高雄門市員工"],["USER","王小明"]]){
  const ctx=await browser.newContext({viewport:{width,height:width>600?420:420},deviceScaleFactor:2,colorScheme:dark?"dark":"light"});
  if(dark)await ctx.addCookies([{name:"cyweb-ui-theme",value:"dark",url:"http://127.0.0.1:"+port}]);
  const page=await ctx.newPage();
  page.on("pageerror",e=>console.log("E",e.message.slice(0,200)));
  await page.route(u=>new URL(u).pathname==="/_cyid/ui/account-menu/v1.js",r=>r.fulfill({status:200,contentType:"text/javascript; charset=utf-8",body:moduleSource}));
  await page.goto(`${base}?role=${role}&name=${encodeURIComponent(name)}`);await delay(900);
  const tag=`${prefix}${role}-${name.length}-${width}-${dark?"dark":"light"}`;
  const bar=page.locator(".cy-shell-topbar");
  await bar.screenshot({path:`${out}/${tag}-closed.png`});
  const box=await page.evaluate(()=>{const e=document.querySelector("cy-account-menu,.cy-account-menu");const r=e.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]});
  console.log(tag,"menu box",box.join("x"));
  await page.locator("cy-account-menu,.cy-account-menu").click({position:{x:12,y:12}});await delay(300);
  await page.screenshot({path:`${out}/${tag}-open.png`});
  await ctx.close();
 }
 await browser.close();
}finally{vite.kill()}

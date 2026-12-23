import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/restock",port=Number(process.env.PORT??4811),base="http://127.0.0.1:"+port+"/scripts/visual/restock.html";
mkdirSync(out,{recursive:true});
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 for(const [name,width,query] of [["totals-1440",1440,""],["daily-1440",1440,"?daily"],["mobile-390",390,""]]){
  const page=await browser.newPage({viewport:{width,height:700},deviceScaleFactor:Number(process.env.SCALE??1)});
  page.on("pageerror",e=>console.log("E",e.message.slice(0,200)));
  await page.goto(base+query);await page.locator(".cy-restock-table,.cy-ct").first().waitFor();await delay(400);
  await page.screenshot({path:out+"/"+name+".png",fullPage:true});await page.close();
 }
 await browser.close();
}finally{vite.kill()}

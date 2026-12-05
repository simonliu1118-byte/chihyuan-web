import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.env.AUDIT_DIR??process.argv[2]??"artifacts/cn",port=4189,base="http://127.0.0.1:"+port+"/scripts/visual/cn.html";
mkdirSync(out,{recursive:true});
const purchase={orderedAt:null,orderedBy:"",pieces:[],charges:[],returns:[]};
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:width>600?900:844},deviceScaleFactor:1});
  page.on("pageerror",e=>console.log("E",e.message.slice(0,200)));page.on("console",m=>{if(m.text().startsWith("ERR"))console.log(m.text())});
  await page.route(/\/api\/business\/ordering\/orders\/1\/cn-purchase/,r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:{order:{version:1},purchase}})}));
  await page.goto(base);await delay(1500);
  await page.screenshot({path:out+"/final-cn-table-"+width+".jpg",type:"jpeg",quality:85,fullPage:true});
  await page.close();
 }
 await browser.close();
}finally{vite.kill()}

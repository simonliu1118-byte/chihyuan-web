/** 用法：PW=… SCALE=2 node scripts/visual/list-rows-capture.mjs <輸出資料夾> */
import {createRequire} from "node:module";import {spawn} from "node:child_process";import {mkdirSync} from "node:fs";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright"),out=process.argv[2];mkdirSync(out,{recursive:true});
const root=new URL("../../",import.meta.url).pathname,port=4431;
const vite=spawn(process.execPath,[root+"node_modules/.bin/vite",root+"scripts/visual","--config",root+"scripts/visual/vite.config.ts","--port",String(port)],{cwd:root,stdio:"inherit"});
const browser=await chromium.launch();
try{
 for(let i=0;i<60;i++){try{if((await fetch(`http://127.0.0.1:${port}/list-rows.html`)).ok)break}catch{}await new Promise(r=>setTimeout(r,250))}
 for(const [name,width] of [["desk",1280],["phone",390]])for(const v of process.env.ONLY?.split(",")??["before","after","sizes","oneline","item","long"]){
  const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:Number(process.env.SCALE??1)});
  page.on("pageerror",e=>{throw e});await page.goto(`http://127.0.0.1:${port}/list-rows.html?v=${v}`);await page.locator("section").last().waitFor();await page.waitForTimeout(400);
  if(["customer","long","order","defect","worklog","ordering","outsourcing","hr"].includes(v))console.log(name,v,JSON.stringify(await page.locator("section").evaluateAll(els=>els.map(s=>{const R=[...s.querySelectorAll(".cy-result-row")];if(!R.length)return {"舊列高":[...new Set([...s.querySelectorAll(".cy-op-list>*")].map(r=>Math.round(r.getBoundingClientRect().height)))]};const D=s.querySelectorAll(".tw>*,.on>*,.ty>*");return {"欄位溢出":[...D].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent),"客戶寬":s.querySelector(".tw>b")?.clientWidth,"名稱寬":[...new Set(R.map(r=>Math.round((r.querySelector(".cy-result-body")??r.querySelector(".tw,.on"))?.clientWidth)))],"溢出":R.filter(r=>r.scrollWidth>r.clientWidth).length,"列高":[...new Set(R.map(r=>Math.round(r.getBoundingClientRect().height)))]}}))));
  if(v==="ordering")console.log(name,"標籤字寬",JSON.stringify(await page.locator(".c2 .cy-status-chip").evaluateAll(els=>els.map(e=>{const r=document.createRange();r.selectNodeContents(e);return [e.textContent,getComputedStyle(e).fontSize,Math.round(r.getBoundingClientRect().width*10)/10,e.getBoundingClientRect().width]}))));
  await page.locator("#root > div").screenshot({path:`${out}/${name}-${v}.png`});await page.close();
 }
}finally{await browser.close();vite.kill()}

import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/shell",port=4187,base="http://127.0.0.1:"+port+"/scripts/visual/shell.html";
mkdirSync(out,{recursive:true});
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch();
 for(const scheme of ["light","dark"]){
  const page=await browser.newPage({viewport:{width:390,height:760},deviceScaleFactor:2,colorScheme:scheme});
  page.on("pageerror",e=>console.log("E",e.message.slice(0,200)));
  await page.goto(base);await delay(1200);
  await page.screenshot({path:`${out}/${scheme}-closed.png`});
  await page.getByRole("button",{name:"開啟模組選單"}).click();await delay(90);
  await page.screenshot({path:`${out}/${scheme}-sliding.png`});
  await delay(400);
  await page.screenshot({path:`${out}/${scheme}-open.png`});
  console.log(scheme,"focused:",await page.evaluate(()=>document.activeElement?.textContent));
  await page.getByRole("link",{name:"客戶"}).click();await delay(400);
  console.log(scheme,"after nav title:",await page.locator("h1").textContent(),"focus:",await page.evaluate(()=>document.activeElement?.getAttribute("aria-label")));
  await page.getByRole("button",{name:"開啟模組選單"}).click();await delay(400);
  await page.keyboard.press("Escape");await delay(60);
  await page.screenshot({path:`${out}/${scheme}-closing.png`});
  await delay(400);
  await page.mouse.click(370,400);
  await page.getByRole("button",{name:"開啟模組選單"}).click();await delay(400);
  await page.mouse.click(370,400);await delay(400);
  console.log(scheme,"backdrop closed:",await page.locator(".cy-shell-drawer.is-open").count()===0);
  await page.close();
 }
 const desk=await browser.newPage({viewport:{width:1440,height:800}});
 await desk.goto(base);await delay(1000);await desk.screenshot({path:`${out}/desktop.png`});
 await browser.close();
}finally{vite.kill()}

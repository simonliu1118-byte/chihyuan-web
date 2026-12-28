/** 搜尋框停多久才送出（V0.34.42）：真的瀏覽器與輸入法組字。PW=… node scripts/visual/search-wait-check.mjs */
import {createRequire} from "node:module";import {spawn} from "node:child_process";
const {chromium,devices}=createRequire(import.meta.url)(process.env.PW??"playwright"),root=new URL("../../",import.meta.url).pathname,port=Number(process.env.PORT??4461),url=`http://127.0.0.1:${port}/search-wait.html`;
const vite=spawn(process.execPath,[root+"node_modules/.bin/vite",root+"scripts/visual","--config",root+"scripts/visual/vite.config.ts","--port",String(port)],{cwd:root,stdio:"ignore"}),browser=await chromium.launch();
let bad=0;const check=(ok,what)=>{console.log(ok?"✓":"✗",what);if(!ok)bad++};
/** 清單收到後另外合併 200 毫秒，所以搜尋框本身少等 200。 */const GATHER=200;
try{
 for(let i=0;i<60;i++){try{if((await fetch(url)).ok)break}catch{}await new Promise(r=>setTimeout(r,250))}
 await Promise.all([["電腦",{},500],["手機",devices["Pixel 7"],1000]].map(async([name,device,normal])=>{
  const context=await browser.newContext(device),p=await context.newPage();p.setDefaultTimeout(6000);p.on("pageerror",e=>check(false,"頁面錯誤 "+e.message));await p.goto(url);
  const cdp=await context.newCDPSession(p),box=p.getByRole("searchbox"),sent=()=>p.evaluate(()=>window.sentLog),mark=()=>p.evaluate(()=>{window.sentLog.length=0;return performance.now()});
  const compose=text=>cdp.send("Input.imeSetComposition",{text,selectionStart:text.length,selectionEnd:text.length}),commit=text=>cdp.send("Input.insertText",{text});
  const near=(ms,want)=>ms>=want-90&&ms<=want+250;
  const waits=async(what,act,text,want)=>{await act();const at=await mark();await p.waitForTimeout(want+400);const log=await sent();check(log.length===1&&log[0].text===text&&near(log[0].at-at+GATHER,want),`${name} ${what}：${want/1000} 秒後只搜一次（實測 ${log.map(x=>x.text+" "+Math.round(x.at-at+GATHER)).join("、")||"沒有送出"}）`)};
  const now=async(what,act,text)=>{await mark();await act();await p.waitForTimeout(80);const log=await sent();check(log.length===1&&log[0].text===text,`${name} ${what}：立即（${JSON.stringify(log.map(x=>x.text))}）`)};
  const clear=async()=>{await p.getByRole("button",{name:"清空搜尋"}).click();await p.waitForTimeout(50)};
  await box.focus();
  await waits("連續打英數",()=>box.pressSequentially("A0001",{delay:60}),"A0001",normal);
  await now("按 X",clear,"");check(await box.evaluate(e=>e===document.activeElement),name+" 按 X 後仍在搜尋框");
  await box.pressSequentially("B1");await now("按 Enter",()=>box.press("Enter"),"B1");
  if(name==="手機")check(await box.evaluate(e=>e!==document.activeElement),"手機按搜尋鍵後收起鍵盤");
  await box.focus();await clear();
  await waits("注音打到一半（ㄇ）",()=>compose("ㄇ"),"ㄇ",2000);await compose("");await p.waitForTimeout(normal);
  await box.fill("");await waits("「ㄇ字枕」",async()=>{await compose("ㄇ");await commit("ㄇ");await compose("ㄗˋ");await commit("字枕")},"ㄇ字枕",normal);
  await waits("ㄇ字枕後面接著打英文（Android 式組字）",()=>compose("abc"),"ㄇ字枕abc",normal);
  await commit("abc");await clear();
  await box.pressSequentially("甲乙");await mark();await box.fill("");await p.waitForTimeout(normal+200);check((await sent()).length===0,name+" 打了又刪光：不搜尋");
  await box.pressSequentially("C9");await now("點到別的地方",()=>box.blur(),"C9");
  await box.focus();await box.pressSequentially("8");await p.getByRole("button",{name:"重設"}).click();await p.waitForTimeout(normal+200);
  check(await box.inputValue()===""&&await p.locator("output").innerText()==="",name+" 頁面清空搜尋後，剛才打的字不會再冒出來");
  await context.close();
 }));
}finally{await browser.close();vite.kill()}
console.log(bad?bad+" 項不符":"全部符合");process.exit(bad?1:0);

import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/monthly",port=4183,base="http://127.0.0.1:"+port+"/scripts/visual/monthly.html";
mkdirSync(out,{recursive:true});
const names=["店租","店租扣繳","店租補充保費","(雙月)發票字軌設定-百年","(雙月)發票字軌設定-光貿","(單月)上傳空白發票","蝦皮申請退貨補助","MO店+對帳","寄上月業務對帳單","傳送上月流水帳","(單月)發票寄送記帳士","(單月)繳納營業稅","水費","電費","電信網路費","發票中獎通知"];
const stores=[{id:"S1",name:"高雄門市",periods:[{from:"2026-01"}]}];
const items=names.map((name,i)=>({id:"I"+i,name,periods:[{from:"2026-01"}],stores:{S1:[{from:"2026-01"}]},schedules:[{from:"2026-01",kind:name.startsWith("(雙月)")?"EVEN":name.startsWith("(單月)")?"ODD":"ALL"}],note:i===0?"每月 5 日前":""}));
const page={settings:{version:3,firstMonth:"2026-01",generatedThrough:"2026-12",stores,items},rows:["2026-12","2026-11"].map(month=>({id:month,month,storeId:"S1",storeName:"高雄門市",cells:items.map(it=>({itemId:it.id,completed:false,completionDate:null,version:1}))})),nextBefore:null,canManage:true,currentMonth:"2026-12"};
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch(),AUDIT=process.env.AUDIT_DIR;
 for(const width of AUDIT?[1440,390]:[1400]){
 const page_=await browser.newPage({viewport:{width,height:width>600?900:844},deviceScaleFactor:1});
 page_.on("pageerror",e=>console.log("E",e.message.slice(0,200)));
 await page_.route("**/api/business/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:page})}));
 await page_.clock.setFixedTime(new Date("2026-12-05T10:00:00+08:00"));
 await page_.goto(base);await delay(1200);
 for(const [btn,file] of AUDIT?[["設定項目","items"]]:[["設定門市","stores"],["設定項目","items"]]){
  await page_.getByRole("button",{name:btn,exact:true}).first().click();await delay(500);
  if(file==="items")await page_.getByRole("switch").nth(1).click();
  await page_.screenshot({path:AUDIT?AUDIT+"/final-monthly-items-"+width+".jpg":out+"/"+file+".png",...(AUDIT?{type:"jpeg",quality:85}:{})});
  await page_.getByRole("dialog").getByRole("button",{name:"取消"}).click();await delay(300);
 }
 await page_.close();
 }
 await browser.close();
}finally{vite.kill()}

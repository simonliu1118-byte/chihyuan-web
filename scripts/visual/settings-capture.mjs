import {createRequire} from "node:module";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const out=process.argv[2]??"artifacts/hr-settings",port=4182,base="http://127.0.0.1:"+port+"/scripts/visual/settings.html";
mkdirSync(out,{recursive:true});
const now="2026-11-30T02:00:00Z";
const rule="1.早班 09:00-17:30 (13:00-13:30休息)　晚班 12:30-21:00 (16:30-17:00休息)\n2.每周休假 2 天，請於每月 20 日前畫休。";
const data={
 stores:[{id:1,name:"高雄門市",sort_order:1,is_active:1,cycle_anchor_date:"2026-09-28",rules_template:""},{id:2,name:"台南門市",sort_order:2,is_active:1,cycle_anchor_date:"2026-09-28",rules_template:""}],
 "job-titles":["店長","門市","業務","美編","兼職","包貨"].map((name,i)=>({id:i+1,name,sort_order:i+1,is_active:1})),
 "shift-types":[["早","早班","09:00","17:30",480],["晚","晚班","12:30","21:00",480],["日","日班","10:30","19:00",480],["A","A 班","09:00","13:00",240]].map(([code,name,start_time,end_time,normal_minutes],i)=>({id:i+1,code,name,start_time,end_time,normal_minutes,break_minutes:30,break_start:i<3?"13:00":null,break_end:i<3?"13:30":null,sort_order:i+1,is_active:1})),
 holidays:[["2026-01-01","中華民國開國紀念日"],["2026-02-16","小年夜"],["2026-02-17","除夕"],["2026-04-03","兒童節"],["2026-12-25","行憲紀念日"]].map(([date,name],i)=>({date,name,note:i===4?"門市照常營業":"",source:i===4?"manual":"official"})),
 "holiday-updates":[{key:"holiday:2026",checked_at:now,success_at:now,error:"",revision:"",review_required:0,source_url:"https://www.dgpa.gov.tw/"},{key:"holiday:2027",checked_at:now,success_at:null,error:"2027 年官方年度 CSV 尚未公布或來源不唯一",revision:"",review_required:0,source_url:""}],
 "roster-text":[{id:1,kind:"note",text:"月會:",storeIds:[1]},{id:2,kind:"note",text:"盤點:",storeIds:[1,2]},{id:3,kind:"rule",text:rule,storeIds:[1]}],
 "legal-updates":[{key:"law:labor",checked_at:now,success_at:now,error:"",revision:"2024-07-31",review_required:1,source_url:""},{key:"law:leave",checked_at:now,success_at:now,error:"",revision:"2023-05-01",review_required:0,source_url:""},{key:"law:minimum",checked_at:now,success_at:null,error:"官方法規修正日期無法辨識",revision:"",review_required:0,source_url:""}],
};
function respond(url){const p=new URL(url).pathname,k=p.split("/").pop();return data[k]??[];}
const vite=spawn("npx",["vite","--config","scripts/visual/vite.config.ts","--port",String(port)],{stdio:"ignore"});
try{
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await delay(500)}}
 const browser=await chromium.launch(),AUDIT=process.env.AUDIT_DIR,names={"門市":"hr-settings-stores","班別":"hr-settings-shifts"};
 for(const width of AUDIT?[1440,390]:[1280]){
 const page=await browser.newPage({viewport:{width,height:width>600?900:844},deviceScaleFactor:1});
 page.on("pageerror",e=>console.log("E",e.message.slice(0,200)));
 await page.route("**/api/business/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data:respond(r.request().url())})}));
 await page.clock.setFixedTime(new Date(now));
 await page.goto(base);await page.locator("button[aria-label='人事設定'],button[title='人事設定']").first().click();await delay(600);
 for(const label of AUDIT?["門市","班別"]:["門市","班別","國定假日","預設文字","人事法規"]){
  const back=page.getByRole("dialog").getByRole("button",{name:/設定分類/});if(width<600&&await back.count()&&await back.first().isVisible()){await back.first().click();await delay(300)}
  await page.getByRole("dialog").getByRole("button",{name:label,exact:true}).first().click().catch(()=>page.getByRole("dialog").getByText(label,{exact:true}).first().click());
  await delay(500);
  if(AUDIT)await page.screenshot({path:AUDIT+"/"+names[label]+"-"+width+".jpg",type:"jpeg",quality:85,fullPage:width<600});
  else await page.getByRole("dialog").screenshot({path:out+"/"+label+".png"});
 }
 await page.close();
 }
 await browser.close();
}finally{vite.kill()}

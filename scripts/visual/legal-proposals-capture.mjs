import {mkdirSync} from "node:fs";
import {createRequire} from "node:module";

// 人事法規「修改提案」 and the 退回 dialog against a mocked API (no identity, no D1). Uses the legal-watch harness page.
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const output=process.argv[2]??"legal-proposals-shots";
const origin=process.env.VISUAL_ORIGIN??"http://127.0.0.1:4311";
mkdirSync(output,{recursive:true});
const reply=(data)=>({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data})});
const row=(key,revision,extra={})=>({key:"law:"+key,checked_at:"2026-12-14T02:00:00Z",success_at:"2026-12-14T02:00:00Z",error:"",revision,review_required:0,source_url:"",...extra});
const states=[row("labor","2024-07-31"),row("leave","2026-09-30",{review_required:1}),row("gender","2026-12-02",{review_required:1}),row("minimum","2019-12-04")];
const proposals=[
 {id:2,lawKey:"law:leave",lawName:"勞工請假規則",lawUrl:"https://law.moj.gov.tw/LawClass/LawAll.aspx?PCode=N0030006",title:"喪假事件額度調整",summary:"勞工請假規則修正，喪假事件額度選項增加 10 日。",legalSource:"勞工請假規則第 3 條（115/09/30 修正）",
  changes:[{target:"leave_type",code:"喪",name:"喪假",field:"event_quota_options",from:"3,6,8",to:"3,6,8,10"},{target:"leave_type",code:"婚",name:"婚假",field:"quota_days",from:8,to:14}],invalid:false,proposedBy:"Claude",proposedAt:"2026-12-14T03:00:00Z",status:"pending",decidedBy:null,decidedByName:null,decidedAt:null,decisionNote:null},
 {id:1,lawKey:"law:leave",lawName:"勞工請假規則",lawUrl:null,title:"婚假額度調整",summary:"婚假由 8 日增為 14 日。",legalSource:"勞工請假規則第 2 條",changes:[{target:"leave_type",code:"婚",name:"婚假",field:"quota_days",from:8,to:14}],invalid:false,
  proposedBy:"Claude",proposedAt:"2026-12-13T03:00:00Z",status:"rejected",decidedBy:1,decidedByName:"合成管理員",decidedAt:"2026-12-13T05:00:00Z",decisionNote:"施行日期未到"}];
const browser=await chromium.launch(process.env.PW_CHANNEL?{channel:process.env.PW_CHANNEL}:{});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.on("pageerror",e=>console.error("pageerror",e.message));
 await page.route(origin+"/api/**",route=>{const url=new URL(route.request().url());
  if(url.pathname.endsWith("/legal-updates"))return route.fulfill(reply(states));
  if(url.pathname.endsWith("/legal-proposals"))return route.fulfill(reply(proposals));
  return route.fulfill(reply([]))});
 await page.goto(origin+"/scripts/visual/legal-watch.html");await page.waitForTimeout(600);
 await page.getByRole("button",{name:/人事.*設定|設定/}).first().click();await page.waitForTimeout(300);
 await page.getByRole("button",{name:"人事法規"}).click();await page.waitForTimeout(600);
 await page.screenshot({path:output+"/proposals-pane-1440.png"});
 await page.getByRole("button",{name:/退回 喪假事件額度調整/}).click();await page.waitForTimeout(400);
 await page.screenshot({path:output+"/proposals-reject-dialog-1440.png"});
}finally{await browser.close()}

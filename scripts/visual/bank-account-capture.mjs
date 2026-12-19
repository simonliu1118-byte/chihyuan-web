import {mkdirSync} from "node:fs";
import {createRequire} from "node:module";

// 薪資匯款帳戶 screenshots against a mocked API (no identity, no D1).
const {chromium}=createRequire(import.meta.url)(process.env.PW??"playwright");
const output=process.argv[2]??"bank-account-shots";
const origin=process.env.VISUAL_ORIGIN??"http://127.0.0.1:4218";
mkdirSync(output,{recursive:true});
const account={bankCode:"004",bankName:"臺灣銀行",branchCode:"0037",branchName:"營業部",accountMasked:"****9012",accountName:"林小安",updatedAt:"2026-12-10T03:00:00Z",updatedVia:"self"};
const reply=(data)=>({status:200,contentType:"application/json",body:JSON.stringify({ok:true,requestId:"v",data})});
const browser=await chromium.launch(process.env.PW_CHANNEL?{channel:process.env.PW_CHANNEL}:{});
try{
 async function open(view,width,height=900){
  const page=await browser.newPage({viewport:{width,height}});
  page.on("pageerror",e=>console.error("pageerror",e.message));
  await page.route(origin+"/api/**",route=>{
   const url=new URL(route.request().url());
   if(url.pathname.endsWith("/bank-account"))return route.fulfill(reply({account:view==="new"?null:account,directoryCount:4991,pendingChange:view==="hr"?{changedAt:"2026-12-10T03:00:00Z"}:null}));
   if(url.pathname.endsWith("/bank-account/reveal"))return route.fulfill(reply({accountNo:"123456789012"}));
   if(url.pathname.endsWith("/bank-directory")&&url.searchParams.has("options")){
    const bank=url.searchParams.get("bank");
    return route.fulfill(reply(bank===null?[{code:"004",name:"臺灣銀行"},{code:"822",name:"中國信託商業銀行"}]:
      bank==="822"?[{code:"0015",name:"敦北分行"},{code:"0020",name:"高雄分行"}]:[{code:"0037",name:"營業部"}]));
   }
   if(url.pathname.endsWith("/bank-directory"))return route.fulfill(reply({bankName:url.searchParams.get("bank")==="822"?"中國信託商業銀行":"臺灣銀行",branchName:url.searchParams.get("branch")?"敦北分行":null,directoryCount:4991}));
   if(url.pathname==="/api/hub/reminders")return route.fulfill(reply({items:[{tier:-1,kind:"bankAccount",id:"pending",title:"薪資帳戶已變更 2 人",sortAt:"",subtitle:"林小安、陳小明"}],more:false,nextCursor:null,counts:{overdue:0,today:0,personal:0,company:0,total:2,bot:0,botOverdue:0,nameTags:0,priceDesk:0,bankAccounts:2}}));
   return route.fulfill(reply({}));
  });
  await page.goto(origin+"/scripts/visual/bank-account.html?view="+view);
  await page.waitForTimeout(700);
  return page;
 }
 let p=await open("hr",1440,500);await p.screenshot({path:output+"/hr-masked-1440.png"});
 await p.getByRole("button",{name:"修改"}).click();await p.waitForTimeout(200);
 await p.getByRole("combobox",{name:"銀行"}).fill("822");await p.waitForTimeout(500);await p.screenshot({path:output+"/hr-editing-1440.png"});await p.close();
 for(const w of [1440,390]){
  p=await open("me",w,w===390?800:500);await p.screenshot({path:output+"/me-view-"+w+".png"});
  await p.getByRole("button",{name:"顯示帳號"}).click();await p.waitForTimeout(300);await p.screenshot({path:output+"/me-revealed-"+w+".png"});
  await p.getByRole("button",{name:"修改"}).click();await p.waitForTimeout(300);await p.screenshot({path:output+"/me-edit-"+w+".png",fullPage:true});await p.close();
 }
 for(const view of ["me","hr"])for(const width of [1440,390]){
  p=await open(view,width,width===390?740:480);
  await p.getByRole("button",{name:"修改"}).click();
  const bank=p.getByRole("combobox",{name:"銀行"}),branch=p.getByRole("combobox",{name:"分行"});
  await bank.fill("台灣");
  await p.getByRole("option",{name:"004 臺灣銀行"}).waitFor();
  if(!await branch.isDisabled())throw Error("branch should be cleared");
  await bank.fill("822");
  await p.getByRole("option",{name:/822/}).click();
  if(await branch.inputValue())throw Error("stale branch");
  await branch.click();
  await p.getByRole("option",{name:/高雄/}).waitFor();
  await p.screenshot({path:output+"/"+view+"-picker-"+width+".png"});
  await branch.fill("敦北");
  await p.getByRole("option",{name:/敦北/}).click();
  if(await branch.inputValue()!=="0015 敦北分行")throw Error("selection");
  if(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("overflow");
  await p.close();
 }
 for(const width of [1440,390]){
  p=await open("new",width,width===390?740:480);
  async function gap(){
   const distance=await p.locator(".cy-bank-actions").evaluate(el=>el.parentElement.nextElementSibling.getBoundingClientRect().top-Math.max(...Array.from(el.children,b=>b.getBoundingClientRect().bottom)));
   console.log(width,distance);
   if(distance<8)throw Error("header gap");
  }
  await gap();
  await p.screenshot({path:output+"/setup-view-"+width+".png"});
  await p.getByRole("button",{name:"設定"}).click();
  await gap();
  const bank=p.getByRole("combobox",{name:"銀行"}),branch=p.getByRole("combobox",{name:"分行"});
  if(!await branch.isDisabled())throw Error("branch enabled before bank selection");
  await bank.click();
  await p.getByRole("option",{name:/臺灣/}).waitFor();
  await p.screenshot({path:output+"/setup-picker-"+width+".png"});
  await p.getByRole("option",{name:/臺灣/}).click();
  await branch.fill("0037");
  await p.getByRole("option",{name:/營業部/}).click();
  await p.getByRole("textbox",{name:/帳號/}).fill("123456789012");
  const sent=p.waitForRequest(r=>r.method()==="PUT"&&r.url().endsWith("/me/bank-account"));
  await p.getByRole("button",{name:"儲存"}).click();
  const values=(await sent).postDataJSON();
  for(const key of ["bankCode","bankName","branchCode","branchName","accountName"])
    if(values[key]!==account[key])throw Error("incorrect "+key);
  await p.close();
 }
 p=await open("payroll",1440,560);await p.screenshot({path:output+"/payroll-transfer-1440.png"});await p.close();
 p=await open("bell",1440,420);await p.getByRole("button",{name:/通知提醒/}).click();await p.waitForTimeout(300);await p.screenshot({path:output+"/bell-1440.png"});await p.close();
}finally{await browser.close()}

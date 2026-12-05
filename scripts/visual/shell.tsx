import {StrictMode,useState} from "react";
import {createRoot} from "react-dom/client";
import {AppShell} from "../../src/ui/shell/AppShell";
import type {NavigationGroup} from "../../src/ui/foundation/navigation";
import "../../src/app.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css"],{eager:true});
const it=(key:string,label:string)=>({key,label,href:"#"+key});
const nav:NavigationGroup[]=[
 {key:"erp-query",label:"",items:[it("account","我的資料"),it("announcements","公告與通知"),it("erp-item-query","ERP 查詢")]},
 {key:"business",label:"業務",items:[it("customers","客戶"),it("items","商品"),it("ordering","叫貨"),it("store","門市"),it("hr","人事")]},
 {key:"administration",label:"管理",items:[it("bot-center","BOT 管理中心"),it("identity","帳號與權限"),it("settings","系統設定")]},
] as NavigationGroup[];
function App(){const [key,setKey]=useState("hr");const title=nav.flatMap(g=>g.items).find(i=>i.key===key)?.label??"首頁";
 return <AppShell appName="志遠企業管理系統" subtitle="CY Web" pageTitle={title} navigation={nav} activeNavigationKey={key}
  onHome={()=>setKey("home")} onNavigate={i=>setKey(i.key)} account={<span className="cy-avatar" style={{width:30,height:30,borderRadius:"50%",display:"grid",placeItems:"center",background:"#fff3c4"}}>劉</span>}>
  <div style={{display:"grid",gap:10}}>{[1,2,3,4].map(n=><div key={n} style={{height:90,border:"1px solid var(--cy-border)",borderRadius:10,background:"var(--cy-surface)"}}/>)}</div>
 </AppShell>}
createRoot(document.getElementById("root")!).render(<StrictMode><App/></StrictMode>);

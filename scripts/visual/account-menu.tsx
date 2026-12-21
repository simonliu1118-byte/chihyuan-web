import {StrictMode} from "react";
import {createRoot} from "react-dom/client";
import {AppShell} from "../../src/ui/shell/AppShell";
import {AccountMenu} from "../../src/ui/shell/AccountMenu";
import {ThemeSwitch,ThemeToggle,applyStoredTheme} from "../../src/ui/foundation/ThemeToggle";
import {useCompactLayout} from "../../src/ui/foundation/useCompactLayout";
import type {NavigationGroup} from "../../src/ui/foundation/navigation";
import "../../src/app.css";
import.meta.glob(["../../src/**/*.css","!../../src/**/print*.css"],{eager:true});
applyStoredTheme();
const it=(key:string,label:string)=>({key,label,href:"#"+key});
const nav:NavigationGroup[]=[{key:"b",label:"業務",items:[it("customers","客戶"),it("items","商品"),it("hr","人事")]}] as NavigationGroup[];
const query=new URLSearchParams(location.search);
const role=query.get("role")??"SUPER_ADMIN",name=query.get("name")??"劉建昌";
const labels:Record<string,string>={SUPER_ADMIN:"超級管理員",ADMIN:"管理員",USER:"一般使用者"};
(window as unknown as {__calls:string[]}).__calls=[];
const note=(c:string)=>(window as unknown as {__calls:string[]}).__calls.push(c);
function App(){const compact=useCompactLayout();
 return <AppShell appName="志遠企業管理系統" subtitle="CY Web" pageTitle="人事" navigation={nav} activeNavigationKey="hr"
  appearance={compact?undefined:<ThemeSwitch/>}
  account={<AccountMenu displayName={name} role={role} roleLabel={labels[role]??"一般使用者"} compact={compact}
   appearance={compact?<ThemeToggle iconOnly direct/>:undefined} onAccount={()=>note("account")} onTodos={()=>note("todos")} onLogout={()=>note("logout")}/>}>
  <div style={{height:200}}/>
 </AppShell>}
createRoot(document.getElementById("root")!).render(<StrictMode><App/></StrictMode>);

import {useEffect,useState} from "react";
import {getHomeSummary,HUB_UPDATED_EVENT} from "../api/home-hub-client";
import type {HubSummary,HubNotice,PersonalTodo} from "../../../shared/home-hub";
import {formatDateTime} from "../../ui/foundation/format";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {ListRow} from "../../ui/mobile/ListRow";
import {taipeiTodayRange} from "../../../shared/bot-center";
import "./home-hub.css";

export interface HubLink {key:string;label:string;}
export interface HubNavigate{(route:string,params?:Record<string,string|number>):void;}
function noticePreview(items:HubNotice[],empty:string,onNavigate:HubNavigate,kind:"company"|"personal",compact:boolean){
 return items.length?items.map(item=>compact?<ListRow key={item.id} title={item.title}
  subtitle={item.authorName+" · "+formatDateTime(item.createdAt)} trailing={!item.readAt?"未讀":undefined}
  onClick={()=>onNavigate("announcements",{tab:kind,id:item.id})}/>
  :<button key={item.id} className="cy-hub-preview-item" type="button" onClick={()=>onNavigate("announcements",{tab:kind,id:item.id})}>
  <strong>{item.title}</strong><span>{item.authorName} · {formatDateTime(item.createdAt)}{!item.readAt?" · 未讀":""}</span>
 </button>):<p className="cy-hub-empty">{empty}</p>;
}
function todoLabel(item:PersonalTodo){
 if(!item.dueDate)return "未設定期限";
 const day=taipeiTodayRange().day;
 return item.dueDate<day?"已逾期":item.dueDate===day?"今日到期":item.dueDate.replaceAll("-","/");
}
export function HomePage({displayName,shortcuts,onNavigate}:{displayName:string;shortcuts:HubLink[];onNavigate:HubNavigate}){
 const compact=useCompactLayout();
 const [data,setData]=useState<HubSummary|null>(null),[error,setError]=useState("");
 useEffect(()=>{
  let active=true;
  const load=()=>{void getHomeSummary().then(v=>{if(active){setData(v);setError("")}}).catch(e=>{if(active)setError(e instanceof Error?e.message:"首頁資料暫時無法讀取")})};
  load();window.addEventListener(HUB_UPDATED_EVENT,load);
  return()=>{active=false;window.removeEventListener(HUB_UPDATED_EVENT,load)};
 },[]);
 const today=new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",year:"numeric",month:"long",day:"numeric",weekday:"long"}).format(new Date());
 return <section className="cy-home-page">
  <div className="cy-home-welcome"><h2>您好，{displayName}</h2><p>{today} · 從這裡開始今天的工作</p></div>
  {error?<p role="alert" className="cy-hub-error">{error}</p>:null}
  <div className="cy-home-stat-grid">
   <button className="cy-op-panel cy-home-stat" type="button" onClick={()=>onNavigate(data&&data.counts.overdue+data.counts.today===0&&(data.counts.bot??0)>0?"bot-center":"my-todos")}>
    <strong className={data&&data.counts.overdue+(data.counts.botOverdue??0)>0?"is-overdue":undefined}>{data?data.counts.overdue+data.counts.today+(data.counts.bot??0):"—"}</strong><span>待辦事項</span>
   </button>
   <button className="cy-op-panel cy-home-stat" type="button" onClick={()=>onNavigate("announcements",{tab:"personal"})}>
    <strong>{data?.counts.personal??"—"}</strong><span>未讀個人通知</span>
   </button>
   <button className="cy-op-panel cy-home-stat" type="button" onClick={()=>onNavigate("announcements",{tab:"company"})}>
    <strong>{data?.counts.company??"—"}</strong><span>未讀公司公告</span>
   </button>
  </div>
  <section className="cy-op-panel cy-home-todo" aria-label="我的個人待辦">
   <div className="cy-op-panel-header"><h2>我的個人待辦</h2><div>
    <button type="button" className="cy-op-button mini soft cy-header-action" onClick={()=>onNavigate("my-todos")}>查看全部 ›</button>
    <button type="button" className="cy-op-button mini primary cy-header-action" onClick={()=>onNavigate("my-todos",{new:1})}>＋ 新增待辦</button>
   </div></div>
   {data?.counts.bot?<ul className="cy-home-todo-list cy-home-bot-pending"><li>
    {compact?<ListRow title={"BOT 待審稿件 "+data.counts.bot+" 件"} subtitle={data.counts.botOverdue?"含 "+data.counts.botOverdue+" 件逾期":"今日送來"} onClick={()=>onNavigate("bot-center")}/>
     :<button type="button" onClick={()=>onNavigate("bot-center")}><strong>BOT 待審稿件 {data.counts.bot} 件</strong><span className={data.counts.botOverdue?"is-overdue":""}>{data.counts.botOverdue?"含 "+data.counts.botOverdue+" 件逾期":"今日送來"}</span></button>}
   </li></ul>:null}
   {data?.todos.length?<ul className="cy-home-todo-list">{data.todos.map(item=><li key={item.id}>
    {compact?<ListRow title={item.title} subtitle={todoLabel(item)} onClick={()=>onNavigate("my-todos",{id:item.id})}/>
      :<button type="button" onClick={()=>onNavigate("my-todos",{id:item.id})}><strong>{item.title}</strong><span className={item.dueDate&&item.dueDate<taipeiTodayRange().day?"is-overdue":""}>{todoLabel(item)}</span></button>}
   </li>)}</ul>:<p className="cy-hub-empty">{data?"目前沒有未完成事項":"正在讀取待辦事項…"}</p>}
  </section>
  <section className="cy-op-panel" aria-label="我的常用功能"><div className="cy-op-panel-header"><h2>我的常用功能</h2></div>
   <div className="cy-home-shortcuts">{shortcuts.length?shortcuts.slice(0,8).map(link=><button key={link.key} type="button" className="cy-home-shortcut" onClick={()=>onNavigate(link.key)}>{link.label}</button>):<p className="cy-hub-empty">目前沒有其他業務模組的使用權</p>}</div>
  </section>
  <div className="cy-home-notices">
   <section className="cy-op-panel" aria-label="公司公告">
    <div className="cy-op-panel-header"><h2>公司公告</h2><button className="cy-op-button mini soft cy-header-action" type="button" onClick={()=>onNavigate("announcements",{tab:"company"})}>查看全部 ›</button></div>
    {noticePreview(data?.company??[],"目前沒有公告",onNavigate,"company",compact)}
   </section>
   <section className="cy-op-panel" aria-label="個人通知">
    <div className="cy-op-panel-header"><h2>個人通知</h2><button className="cy-op-button mini soft cy-header-action" type="button" onClick={()=>onNavigate("announcements",{tab:"personal"})}>查看全部 ›</button></div>
    {noticePreview(data?.personal??[],"目前沒有個人通知",onNavigate,"personal",compact)}
   </section>
  </div>
 </section>;
}

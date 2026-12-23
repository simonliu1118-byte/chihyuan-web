import {CompactTable} from "../../ui/data/CompactTable";
import {useCallback,useEffect,useRef,useState} from "react";
import {ApiClientError} from "../../api/client";
import {BOT_REVIEW_LABELS,botReviewLabel,isBotSkipped,botAttention,botActivityText,taipeiTodayRange,type BotAttentionItem,type BotCenterState,type BotCompletionView,type BotDraftView,type BotPatrolSummary,type BotReviewStatus} from "../../../shared/bot-center";
import {issueBotCredential,loadBotCenter,loadBotProgress,revokeBotCredential,saveBotPush,retryBotPush,loadPublishedPosts} from "../api/bot-center-client";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {RowActions,RowActionSlot,rowActionsWidth} from "../../ui/actions/RowActions";
import {StatusToggle} from "../../ui/forms/StatusToggle";
import {ExpandToggle} from "../../ui/data/ExpandToggle";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {StatusFilter} from "../../ui/data/StatusFilter";
import {FeedbackBanner,useFeedbackMessage} from "../../ui/feedback/FeedbackProvider";
import {Loading} from "../../ui/feedback/Loading";
import {formatDateTime} from "../../ui/foundation/format";
import {Field,FormSection} from "../../ui/forms/Field";
import {Dialog} from "../../ui/overlays/Dialog";
import {useConfirmation} from "../../ui/overlays/useConfirmation";
import {StatusChip} from "../../ui/primitives/StatusChip";
import {BotPushSettingsDialog} from "./BotPushSettingsDialog";
import {BotReviewDialog} from "./BotReviewDialog";
import {BotDeliveryDialog} from "./BotDeliveryDialog";
import {ListRow} from "../../ui/mobile/ListRow";
import {BotSentPatrolDialog} from "./BotSentPatrolDialog";
import {BotDecisionDialog} from "./BotDecisionDialog";
import {BotWorkCards} from "./BotWorkCards";
import {clockText,deadlineText,deadlineUrgent,platformClass} from "./bot-decision";
import {BOT_DRAFT_KIND_LABELS} from "../../../shared/bot-center";
import "./bot-center.css";

const REVIEW_TONE:Record<BotReviewStatus,"warning"|"success"|"danger"|"neutral">={pending:"warning",approved:"success",rejected:"danger",external:"neutral"};
const messageOf=(error:unknown)=>error instanceof ApiClientError?error.message||error.code:"BOT 管理中心暫時無法使用";
const PUSH_LABELS={queued:'待送出',sending:'傳送中',accepted:'已送出',failed:'失敗'};
/** 拍板事項的狀態文字（同意／不同意／已逾期）；其餘稿件沿用審核狀態。 */
function statusOf(draft:BotDraftView):{label:string;tone:"warning"|"success"|"danger"|"neutral"}{
 if(draft.decision){
  if(draft.status==="pending")return draft.decision.expired?{label:"已逾期",tone:"danger"}:{label:BOT_REVIEW_LABELS.pending,tone:"warning"};
  if(draft.status==="approved")return {label:"同意",tone:"success"};
  if(draft.status==="rejected")return {label:"不同意",tone:"danger"};
 }
 if(isBotSkipped(draft.status,draft.reason))return {label:botReviewLabel(draft.status,draft.reason),tone:"neutral"};
 return {label:BOT_REVIEW_LABELS[draft.status],tone:REVIEW_TONE[draft.status]};
}
const versionText=(draft:BotDraftView)=>draft.revisionNumber===1?"初稿":draft.revisionNumber+"修";
const firstLine=(text:string)=>{const line=text.split("\n").find(row=>row.trim())??"";return line.length>80?line.slice(0,80)+"…":line};
/** Keep an event on one line, exposing the shared toggle only when its text overflows. */
function TimelineEvent({item}:{item:BotCompletionView}){
 const [expanded,setExpanded]=useState(false),[overflows,setOverflows]=useState(false);
 const previewRef=useRef<HTMLSpanElement>(null);
 useEffect(()=>{
  const preview=previewRef.current;
  if(!preview)return;
  const measure=()=>{if(!expanded)setOverflows(preview.scrollWidth>preview.clientWidth+1)};
  measure();
  const observer=new ResizeObserver(measure);
  observer.observe(preview);
  return ()=>observer.disconnect();
 },[expanded,item.title,item.detail]);
 return <li className="cy-bot-timeline-event"><div className="cy-bot-timeline-event-row">
  <span className="cy-bot-timeline-bot">{item.botLabel}</span>
  <span ref={previewRef} className={"cy-bot-timeline-preview"+(expanded?" is-expanded":"")}>
   <strong>{item.title}</strong>{item.detail?<span className="cy-bot-timeline-detail"> {item.detail}</span>:null}
  </span>
  {overflows?<ExpandToggle variant="text" expanded={expanded} label={item.title} className="cy-bot-timeline-toggle" onToggle={()=>setExpanded(!expanded)}/>:null}
 </div></li>;
}

/** Group consecutive completion events by local minute so each minute has one timeline marker. */
function TimelineList({items}:{items:BotCompletionView[]}){
 const groups:{minute:string;clock:string;items:BotCompletionView[]}[]=[];
 for(const item of items){
  const dateTime=formatDateTime(item.completedAt),minute=dateTime.slice(0,16);
  const last=groups.at(-1);
  if(last?.minute===minute)last.items.push(item);
  else groups.push({minute,clock:dateTime.slice(11),items:[item]});
 }
 return <ol className="cy-bot-timeline">{groups.map(group=><li key={group.minute} className="cy-bot-timeline-group">
  <time dateTime={group.items[0].completedAt}>{group.clock}</time>
  <ul className="cy-bot-timeline-events">{group.items.map(item=><TimelineEvent key={item.id} item={item}/>)}</ul>
 </li>)}</ol>;
}

export function BotCenterPage(){
 const compact=useCompactLayout();
 const [state,setState]=useState<BotCenterState|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [settingsOpen,setSettingsOpen]=useState(false),[reportsOpen,setReportsOpen]=useState(false);
 const [timelineOpen,setTimelineOpen]=useState(false);
 const [publication,setPublication]=useState<number|null>(null);
 const [patrolOpen,setPatrolOpen]=useState(false);
 const [session,setSession]=useState<BotPatrolSummary|null>(null),[allPostsOpen,setAllPostsOpen]=useState(false);
 const [attentionBot,setAttentionBot]=useState<BotAttentionItem|null>(null),[deciding,setDeciding]=useState<number|null>(null);
 const [nowMs,setNowMs]=useState(()=>Date.now()),reviewRef=useRef<HTMLElement>(null);
 const [openReport,setOpenReport]=useState<number|null>(null);
 const [token,setToken]=useState<string|null>(null);
 const [tokenOwner,setTokenOwner]=useState("");
 const [pushCode,setPushCode]=useState<string|null>(null);
 const [message,setMessage,reportError,tone]=useFeedbackMessage<string|null>(null);
 const {confirm,confirmationDialog}=useConfirmation();
 const sequence=useRef(0),actionBusy=useRef(false);
 const [reviewing,setReviewing]=useState<{ids:number[];id:number;itemSeq?:number;readOnly?:boolean}|null>(null);
 const draftStatus=state?.draftStatus??"pending";

 const refresh=useCallback(async(status:BotReviewStatus|"all")=>{
  const serial=++sequence.current;
  const next=await loadBotCenter(status);
  if(serial!==sequence.current)return;
  setState(next);setOpenReport(null);
 },[]);
 useEffect(()=>{let active=true;void refresh("pending").catch(e=>{if(active)reportError(messageOf(e))}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false;sequence.current++};},[refresh,reportError]);
 // Keep lightweight polling: statistics and historical pages are not reloaded every 30 seconds.
 useEffect(()=>{let active=true,poll=0;
  const timer = window.setInterval(()=>{
   if(document.visibilityState!=="visible"||actionBusy.current)return;
   if(state&&state.timelineDate!==taipeiTodayRange().day){
    actionBusy.current=true;setBusy(true);
    void refresh(draftStatus).catch(()=>{}).finally(()=>{actionBusy.current=false;setBusy(false)});return;
   }
   const serial=sequence.current,request=++poll;
   void loadBotProgress().then(next=>{if(active&&serial===sequence.current&&request===poll)setState(previous=>previous?{...previous,...next}:previous)}).catch(()=>{});
  },30_000);
  return()=>{active=false;window.clearInterval(timer)};
 },[state?.timelineDate,draftStatus,refresh]);

 // 只更新畫面上的時間（狀態列「N 小時最後動態」、期限紅字），不發任何請求。
 useEffect(()=>{const timer=window.setInterval(()=>{if(document.visibilityState==="visible")setNowMs(Date.now())},60_000);return()=>window.clearInterval(timer)},[]);
 async function run(action:()=>Promise<void>){
  if(actionBusy.current)return;actionBusy.current=true;setBusy(true);
  try{await action()}catch(e){reportError(messageOf(e))}finally{actionBusy.current=false;setBusy(false)}
 }
 async function filter(status:BotReviewStatus|"all"){await run(()=>refresh(status))}
 /** 卡片的「前往」：切到待審並捲到審核表。 */
 async function gotoReview(){
  if(draftStatus!=="pending")await filter("pending");
  window.requestAnimationFrame(()=>reviewRef.current?.scrollIntoView({behavior:"smooth",block:"start"}));
 }
 async function showReports(){await run(async()=>{await refresh(draftStatus);setReportsOpen(true)})}

 async function loadMore(section:"drafts"|"reports"|"timeline"){
  if(!state)return;
  const current=state,before=section==="drafts"?current.draftNextBefore:section==="reports"?current.reportNextBefore:current.timelineNextBefore;
  if(before==null)return;
  await run(async()=>{
   const page=await loadBotCenter(current.draftStatus,{
    ...(section==="drafts"?{draftBefore:Number(before)}:section==="reports"?{reportBefore:Number(before)}:{timelineBefore:String(before)})});
   setState(previous=>{
    if(!previous||previous.draftStatus!==current.draftStatus)return previous;
    if(page.timelineDate!==previous.timelineDate)return page;
    if(section==="drafts")return {...previous,drafts:[...previous.drafts,...page.drafts.filter(row=>!previous.drafts.some(old=>old.id===row.id))],draftsMore:page.draftsMore,draftNextBefore:page.draftNextBefore};
    if(section==="reports")return {...previous,reports:[...previous.reports,...page.reports.filter(row=>!previous.reports.some(old=>old.id===row.id))],reportsMore:page.reportsMore,reportNextBefore:page.reportNextBefore};
    return {...previous,timeline:[...previous.timeline,...page.timeline.filter(row=>!previous.timeline.some(old=>old.id===row.id))],timelineMore:page.timelineMore,timelineNextBefore:page.timelineNextBefore};
   });
  });
 }
 async function retryPush(id:number){await run(async()=>{await retryBotPush(id);await refresh(draftStatus);setMessage('已排入推播重送')})}
 async function togglePush(code:string){
  const setting=state?.pushSettings.find(item=>item.botCode===code);
  if(!setting?.configured||!state?.pushReady||!state.canManageCredentials)return;
  const name=state.bots.find(bot=>bot.code===code)?.label??code;
  if(setting.enabled&&!await confirm({title:"停用"+name+"推播",description:"停用後不發送新通知；已有的待送通知暫停，重新啟用後可繼續。Webhook 設定和 BOT 憑證都會保留。",confirmLabel:"停用推播",confirmTone:"danger"}))return;
  await run(async()=>{await saveBotPush(code,{enabled:!setting.enabled});await refresh(draftStatus);setMessage(name+(setting.enabled?"推播已停用":"推播已啟用"))});
 }
 async function issue(code:string){
  const current=state?.credentials.find(item=>item.botCode===code),configured=!!current?.configured,name=current?.botLabel??code;
  if(!await confirm({title:(configured?"輪換":"產生")+name+"連線憑證",description:configured?"此 BOT 的舊憑證會立即失效。":"憑證只顯示一次。",confirmLabel:configured?"輪換":"產生",confirmTone:configured?"danger":"primary"}))return;
  await run(async()=>{const issued=await issueBotCredential(code);setTokenOwner(name);setToken(issued.token);await refresh(draftStatus)});
 }
 async function revoke(code:string){
  const name=state?.bots.find(bot=>bot.code===code)?.label??code;
  if(!await confirm({title:"撤銷"+name+"連線憑證",description:"此 BOT 將無法回報或讀取審核結果。",confirmLabel:"撤銷",confirmTone:"danger"}))return;
  await run(async()=>{await revokeBotCredential(code);await refresh(draftStatus);setMessage("已撤銷"+name+"連線憑證")});
 }

 async function morePublished(){
  if(!state?.workSummary.articles.published.nextBefore)return;
  const current=state.workSummary.articles.published;
  await run(async()=>{
   let page=await loadPublishedPosts(current.nextBefore!,state.botCode??undefined);
   if(page.day!==current.day)page=await loadPublishedPosts(undefined,state.botCode??undefined);
   const incoming=page;
   setState(previous=>previous?{...previous,workSummary:{...previous.workSummary,articles:{...previous.workSummary.articles,published:{...incoming,items:incoming.day===current.day?[...current.items,...incoming.items.filter(item=>!current.items.some(old=>old.id===item.id))]:incoming.items}}}}:previous);
  });
 }
 if(loading&&!state)return <Loading/>;
 if(!state)return <section className="cy-op-panel"><h2>BOT 管理中心</h2><p>{message??"目前無法載入。"}</p></section>;
 const attention=botAttention(state.bots,nowMs),openReportRow=state.reports.find(row=>row.id===openReport)??null;
 const contentIds=state.drafts.filter(row=>!row.decision).map(row=>row.id);
 const openDraft=(draft:BotDraftView)=>draft.decision?setDeciding(draft.id):setReviewing({ids:contentIds,id:draft.id});
 const columns=draftStatus==="pending"?9:11;
 /** 桌機表格與手機緊密表格共用。 */
 type Credential=(typeof state.credentials)[number];
 const credentialState=(item:Credential)=><StatusChip tone={item.configured?"success":"neutral"}>{item.configured?"已設定":item.revokedAt?"已撤銷":"未設定"}</StatusChip>;
 const pushToggle=(item:Credential)=>{
      const push=state.pushSettings.find(setting=>setting.botCode===item.botCode);
      const offLabel=!state.pushReady?"服務未啟用":push?.configured?"已停用":"未設定";
      return <StatusToggle checked={state.pushReady&&!!push?.enabled}
        label={item.botLabel+" 推播："+(state.pushReady&&push?.enabled?"已啟用":offLabel)}
        onText="已啟用" offText={offLabel} disabled={busy||!state.canManageCredentials||!state.pushReady||!push?.configured}
        onChange={()=>void togglePush(item.botCode)}/>};
 const credentialActions=(item:Credential)=><RowActions>
        <IconButton variant="table" icon={Icons.settings} label={item.botLabel+" 推播設定"} disabled={busy||!state.pushReady} onClick={()=>setPushCode(item.botCode)}/>
        <IconButton variant="table" icon={item.configured?Icons.retry:Icons.add} label={item.botLabel+(item.configured?" 輪換憑證":" 產生憑證")} disabled={busy} onClick={()=>void issue(item.botCode)}/>
        {item.configured?<IconButton variant="table" icon={Icons.remove} tone="danger" label={item.botLabel+" 撤銷憑證"} disabled={busy} onClick={()=>void revoke(item.botCode)}/>:<RowActionSlot/>}
       </RowActions>;
 return <div className="cy-bot-center">
  <FeedbackBanner message={message} tone={tone}/>{confirmationDialog}
  {publication!==null?<BotDeliveryDialog id={publication} onClose={()=>setPublication(null)}/>:null}
  {patrolOpen?<BotSentPatrolDialog botCode={state.botCode??undefined} onClose={()=>setPatrolOpen(false)}/>:null}
  {session?<BotSentPatrolDialog botCode={state.botCode??undefined} session={session} onClose={()=>setSession(null)} onReview={ids=>{setSession(null);setReviewing({ids,id:ids[0]})}}/>:null}
  {reviewing?<BotReviewDialog drafts={state.drafts} ids={reviewing.ids} initialId={reviewing.id} onlyItemSeq={reviewing.itemSeq} canReview={!reviewing.readOnly} onClose={()=>setReviewing(null)} onChanged={()=>void refresh(draftStatus).catch(()=>{})}/>:null}
  {deciding!==null?<BotDecisionDialog id={deciding} canReview onClose={()=>setDeciding(null)} onChanged={()=>void refresh(draftStatus).catch(()=>{})}/>:null}
  {attentionBot?<Dialog open size="small" title={attentionBot.label+(attentionBot.kind==="blocked"?"・受阻":"・最後動態")} dismissible={false} showCloseButton={false} onClose={()=>setAttentionBot(null)} footer={<button type="button" className="cy-op-button" onClick={()=>setAttentionBot(null)}>關閉</button>}>
   {attentionBot.kind==="blocked"?<><div className="cy-bot-review-meta"><StatusChip tone="danger">受阻</StatusChip><time dateTime={attentionBot.at}>回報時間 {formatDateTime(attentionBot.at)}</time></div>
    <p className="cy-bot-text">{attentionBot.summary||"（BOT 沒有說明原因，請直接聯絡 BOT）"}</p></>:null}
   <div className="cy-bot-review-meta"><time dateTime={attentionBot.lastActivityAt??undefined}>最後動態</time></div>
   <p className="cy-bot-text">{botActivityText(attentionBot)}</p>
  </Dialog>:null}
  {allPostsOpen?<Dialog open size="medium" title="今日發布的貼文" dismissible={false} showCloseButton={false} onClose={()=>setAllPostsOpen(false)} footer={<button type="button" className="cy-op-button" onClick={()=>setAllPostsOpen(false)}>關閉</button>}>
   <div className="cy-bot-work-rows">{state.workSummary.articles.published.items.length?state.workSummary.articles.published.items.map(item=><button key={item.id} type="button" className="cy-bot-work-row" disabled={busy} onClick={()=>setPublication(item.id)}>
    {item.platform?<span className={platformClass(item.platform)}>{item.platform}</span>:null}<span className="cy-bot-work-row-title">{item.title}</span><small>{clockText(item.sentAt)}</small></button>):<div className="cy-bot-work-row is-empty">今日尚無發布</div>}</div>
   {state.workSummary.articles.published.more?<div className="cy-bot-more"><button type="button" className="cy-op-button compact" disabled={busy} onClick={()=>void morePublished()}>載入更多發布紀錄</button></div>:null}
  </Dialog>:null}
  <section className="cy-op-panel cy-bot-overview" aria-label="今日工作總覽">
   <div className="cy-bot-overview-toolbar">
    <div className="cy-bot-status-strip" aria-label="BOT 狀態（只列需要注意的 BOT）">
     {attention.items.map(item=><button key={item.code} type="button" className="cy-bot-attention" onClick={()=>setAttentionBot(item)}>
      <StatusChip tone={item.kind==="blocked"?"danger":"warning"}>{item.text}</StatusChip></button>)}
     <span className="cy-bot-status-ok">{attention.items.length===0?"全部 BOT 正常":attention.normal>0?`其餘 ${attention.normal} 個 BOT 正常`:""}</span>
    </div>
    <div className="cy-bot-actions">
     <button type="button" className="cy-op-button compact" disabled={busy} onClick={()=>void run(()=>refresh(draftStatus))}>重新整理</button>
     <button type="button" className="cy-op-button compact" disabled={busy} onClick={()=>void showReports()}>回報紀錄</button>
     <button type="button" className="cy-op-button compact" onClick={()=>setSettingsOpen(true)}>設定</button>
    </div>
   </div>
  </section>
  <BotWorkCards summary={state.workSummary} nowMs={nowMs} busy={busy} onAllPosts={()=>setAllPostsOpen(true)} onPost={setPublication} onAllPatrol={()=>setPatrolOpen(true)} onSession={setSession} onReviewTable={()=>void gotoReview()}/>
  <section className="cy-op-panel cy-bot-timeline-panel" aria-label="今日完成時間軸">
   <div className="cy-op-panel-header cy-bot-timeline-heading"><h2>今日完成時間軸（最新 5 筆）</h2>
    <button type="button" className="cy-op-button mini soft cy-header-action" onClick={()=>setTimelineOpen(true)}>查看全部 ›</button></div>
   {state.timeline.length?<TimelineList items={state.timeline.slice(0,5)}/>:<p className="cy-bot-empty">今天還沒有完成項目</p>}
  </section>
   <section id="bot-review" ref={reviewRef} className="cy-op-panel cy-bot-review" aria-label="審稿清單">
    <div className="cy-op-panel-header"><h2>{draftStatus==="pending"?"待審核":"審稿紀錄"}</h2></div>
    <StatusFilter label="審稿狀態" value={draftStatus==="all"?"":draftStatus} counts={state.draftCounts} options={(["pending","approved","rejected","external"] as const).map(status=>({code:status,label:BOT_REVIEW_LABELS[status],tone:REVIEW_TONE[status]}))} onChange={status=>{if(!busy)void filter((status||"all") as BotReviewStatus|"all")}}/>
    {compact?<div className="cy-bot-mobile-drafts">{state.drafts.length?state.drafts.map((draft,index)=>{
     const status=statusOf(draft),content=(draft.decision?"［"+draft.decision.category+"］":draft.itemCounts?BOT_DRAFT_KIND_LABELS[draft.kind]+draft.itemCounts.total+"則・":"")+firstLine(draft.body);
     return <div key={draft.id}>
     <ListRow disabled={busy} label={(index+1)+"，"+versionText(draft)+"，"+formatDateTime(draft.createdAt)+"，"+draft.botLabel+"，"+draft.title+"，"+(draft.decision?"拍板，":"")+status.label+"，"+draft.body}
      title={<span className="cy-bot-mobile-title"><span className="cy-bot-mobile-no">{index+1}</span><span>{versionText(draft)}</span>{draft.decision?<StatusChip tone="info">拍板</StatusChip>:null}<strong>{draft.title}</strong></span>}
      subtitle={<span className="cy-bot-mobile-summary"><time dateTime={draft.createdAt}>{formatDateTime(draft.createdAt).slice(5)}</time><span>{draft.botLabel}</span>{draft.decision?.deadline?<span className={deadlineUrgent(draft.decision.deadline,nowMs)&&draft.status==="pending"?"cy-bot-deadline-text":undefined}>期限 {deadlineText(draft.decision.deadline,nowMs)}</span>:null}<span className="cy-bot-mobile-content">{content}</span></span>}
      trailing={<StatusChip tone={status.tone}>{status.label}</StatusChip>}
      onClick={()=>openDraft(draft)}/>
     {draft.pushStatus==="failed"&&state.canManageCredentials?<IconButton variant="table" icon={Icons.retry} label="重送推播" disabled={busy} onClick={()=>void retryPush(draft.id)}/>:null}
    </div>}):<p>尚無{draftStatus==="pending"?"待審稿件":"審稿紀錄"}</p>}</div>:    <div className="cy-op-table-wrap"><table className="cy-op-table cy-rt cy-mobile-wrap-table cy-bot-review-table" aria-label="審稿清單">
     <colgroup><col style={{width:"3.5em"}}/><col style={{width:"4em"}}/><col style={{width:"11em"}}/><col style={{width:"6.5em"}}/><col style={{width:"18%"}}/><col/><col style={{width:"8em"}}/><col style={{width:"5.5em"}}/>{draftStatus!=="pending"?<><col style={{width:"14em"}}/><col style={{width:'5.5em'}}/></>:null}<col style={{width:rowActionsWidth(2)}}/></colgroup>
     <thead><tr><th className="is-center">項次</th><th>版本</th><th>送審時間</th><th>BOT</th><th>事項</th><th>內容</th><th>期限</th><th className="is-center">狀態</th>{draftStatus!=="pending"?<><th>審核資訊</th><th className="is-center">推播</th></>:null}<th className="is-center">操作</th></tr></thead>
     <tbody>{state.drafts.length?state.drafts.map((draft,index)=>{
      const status=statusOf(draft),open=draft.status==="pending"&&!(draft.decision?.expired);
      const choice=draft.decision?.chosenOption!=null?draft.decision.options?.[draft.decision.chosenOption]:undefined;
      const reviewInfo=[choice?"選擇："+choice:"",draft.reason?(draft.decision?"備註：":"理由：")+draft.reason:"",draft.reviewer?(draft.reviewer.displayName||draft.reviewer.employeeNo||"使用者")+" "+formatDateTime(draft.reviewedAt):""].filter(Boolean).join("；");
      return <tr key={draft.id}><td data-label="項次" className="is-center">{index+1}</td><td data-label="版本">{versionText(draft)}</td><td data-label="送審時間" className="cy-nowrap"><time dateTime={draft.createdAt}>{formatDateTime(draft.createdAt)}</time></td><td data-label="BOT" title={draft.botLabel}>{draft.botLabel}</td>
       <td data-label="事項" data-priority="title" title={draft.title}>{draft.title}</td><td data-label="內容" data-priority="wide"><span className="cy-bot-review-preview">{draft.decision?<><StatusChip tone="info">拍板</StatusChip><span className="cy-bot-decision-category">［{draft.decision.category}］</span></>:draft.itemCounts?<StatusChip tone="info">{BOT_DRAFT_KIND_LABELS[draft.kind]} {draft.itemCounts.total} 則</StatusChip>:null}{firstLine(draft.body)}</span></td>
       <td data-label="期限" className="cy-nowrap">{draft.decision?.deadline?<span className={draft.status==="pending"&&deadlineUrgent(draft.decision.deadline,nowMs)?"cy-bot-deadline-text":undefined}>{deadlineText(draft.decision.deadline,nowMs)}</span>:null}</td>
       <td data-label="狀態" className="is-center"><StatusChip tone={status.tone}>{status.label}</StatusChip></td>
       {draftStatus!=="pending"?<><td data-label="審核資訊" data-priority="wide" title={reviewInfo}>{reviewInfo}</td><td data-label="推播" className="is-center">{draft.pushStatus?<StatusChip tone={draft.pushStatus==='failed'?'danger':draft.pushStatus==='accepted'?'success':'warning'}>{PUSH_LABELS[draft.pushStatus]}</StatusChip>:null}</td></>:null}<td data-label="操作" data-priority="wide"><RowActions>
        <IconButton variant="table" icon={Icons.eye} label={open?(draft.decision?"決定":"審閱"):"查看"} disabled={busy} onClick={()=>openDraft(draft)}/>
        {draft.status!=="pending"&&draft.pushStatus==="failed"&&state.canManageCredentials?<IconButton variant="table" icon={Icons.retry} label="重送推播" disabled={busy} onClick={()=>void retryPush(draft.id)}/>:<RowActionSlot/>}
       </RowActions></td>
      </tr>;
     }):<tr><td colSpan={columns}>尚無{draftStatus==="pending"?"待審稿件":"審稿紀錄"}</td></tr>}</tbody>
    </table></div>}
    {state.draftsMore?<div className="cy-bot-more"><button type="button" className="cy-op-button compact" disabled={busy} onClick={()=>void loadMore("drafts")}>載入更多審稿</button></div>:null}
   </section>
   {timelineOpen?<Dialog open title="今日完成時間軸－全部" size="medium" dismissible={false} showCloseButton={false}
    onClose={()=>setTimelineOpen(false)} footer={<button type="button" className="cy-op-button" onClick={()=>setTimelineOpen(false)}>關閉</button>}>
    {state.timeline.length?<TimelineList items={state.timeline}/>:<p className="cy-bot-empty">今天還沒有完成項目</p>}
    {state.timelineMore?<div className="cy-bot-more"><button type="button" className="cy-op-button compact" disabled={busy} onClick={()=>void loadMore("timeline")}>載入更多今日完成項目</button></div>:null}
   </Dialog>:null}
{reportsOpen?<Dialog open title="BOT 回報紀錄" size="medium" dismissible={false} showCloseButton={false} onClose={()=>setReportsOpen(false)} footer={<button type="button" className="cy-op-button" onClick={()=>setReportsOpen(false)}>關閉</button>}>
   {state.reports.length?<div className="cy-op-table-wrap"><table className="cy-op-table cy-bot-report-table" aria-label="BOT 回報紀錄">
    <colgroup><col className="cy-bot-report-col-time"/><col className="cy-bot-report-col-bot"/><col/><col style={{width:rowActionsWidth(1)}}/></colgroup>
    <thead><tr><th>時間</th><th>BOT</th><th>標題</th><th className="is-center">操作</th></tr></thead>
    <tbody>{state.reports.map(report=><tr key={report.id}>
     <td><time className="cy-bot-report-time" dateTime={report.reportedAt}><span><span className="cy-bot-report-year">{formatDateTime(report.reportedAt).slice(0,5)}</span>{formatDateTime(report.reportedAt).slice(5,10)}</span> <span>{formatDateTime(report.reportedAt).slice(11)}</span></time></td><td className="cy-bot-report-bot" title={report.botLabel}>{report.botLabel}</td>
     <td className="cy-bot-report-title" title={report.title}>{report.title}</td>
     <td><RowActions><IconButton variant="table" icon={Icons.eye} label="查看內容" onClick={()=>setOpenReport(report.id)}/></RowActions></td>
    </tr>)}</tbody></table></div>:<p className="cy-bot-empty">尚無回報</p>}
   {state.reportsMore?<div className="cy-bot-more"><button type="button" className="cy-op-button compact" disabled={busy} onClick={()=>void loadMore("reports")}>載入更多回報</button></div>:null}
  </Dialog>:null}
  {reportsOpen&&openReportRow?<Dialog open title={openReportRow.title} size="small" onClose={()=>setOpenReport(null)}>
   <div className="cy-bot-review-meta"><span>{openReportRow.botLabel}</span><time dateTime={openReportRow.reportedAt}>{formatDateTime(openReportRow.reportedAt)}</time></div>
   <p className="cy-bot-text">{openReportRow.body}</p>
  </Dialog>:null}
     {settingsOpen?<Dialog open title="BOT 設定" size="medium" className="cy-bot-settings-dialog" dismissible={false} showCloseButton={false} onClose={()=>setSettingsOpen(false)}
    footer={<button type="button" className="cy-op-button" disabled={busy} onClick={()=>setSettingsOpen(false)}>關閉</button>}>
    <div className="cy-bot-settings"><div className="cy-bot-settings-heading"><h3>連線憑證</h3></div>{compact?<CompactTable label="連線憑證" columns={[{key:"bot",label:"BOT"},{key:"state",label:"連線狀態",width:70,align:"center"},{key:"push",label:"推播",width:100,align:"center"}]}
     rows={state.credentials.map(item=>({key:item.botCode,label:item.botLabel,cells:{bot:<strong>{item.botLabel}</strong>,state:credentialState(item),push:pushToggle(item)},
      actions:<><span className="cy-ct-step">產生 {item.createdAt?formatDateTime(item.createdAt):"—"}</span>{state.canManageCredentials?credentialActions(item):null}</>}))}/>
    :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt cy-mobile-wrap-table cy-bot-credential-table">
     <colgroup><col/><col style={{width:78}}/><col style={{width:128}}/><col style={{width:96}}/>{state.canManageCredentials?<col style={{width:rowActionsWidth(3)}}/>:null}</colgroup>
     <thead><tr><th>BOT</th><th>連線狀態</th><th>產生時間</th><th className="is-center">推播</th>{state.canManageCredentials?<th className="is-center">操作</th>:null}</tr></thead>
     <tbody>{state.credentials.map(item=>{
      return <tr key={item.botCode}><td data-label="BOT" data-priority="title">{item.botLabel}</td>
       <td data-label="連線狀態">{credentialState(item)}</td>
       <td data-label="產生時間" className="cy-nowrap">{item.createdAt?formatDateTime(item.createdAt):"—"}</td>
       <td data-label="推播" className="is-center">{pushToggle(item)}</td>
       {state.canManageCredentials?<td data-label="操作" data-priority="wide">{credentialActions(item)}</td>:null}</tr>;
     })}</tbody>
    </table></div>}</div>
   </Dialog>:null}
{pushCode?<BotPushSettingsDialog label={state.bots.find(bot=>bot.code===pushCode)?.label??pushCode} configured={state.pushSettings.find(item=>item.botCode===pushCode)?.configured??false} enabled={state.pushSettings.find(item=>item.botCode===pushCode)?.enabled??false}
   onClose={()=>setPushCode(null)} onSave={async value=>{await saveBotPush(pushCode,value);await refresh(draftStatus);setPushCode(null);setMessage('已儲存推播設定')}}/>:null}
  {token?<Dialog open size="small" title={tokenOwner+"連線憑證（只顯示這一次）"} dismissible={false} showCloseButton={false} onClose={()=>setToken(null)} footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" onClick={()=>void navigator.clipboard?.writeText(token)}>複製</button><button type="button" className="cy-op-button primary" onClick={()=>setToken(null)}>關閉</button></div>}>
   <FormSection><Field label="憑證" size="l"><input className="cy-op-input" readOnly value={token}/></Field></FormSection>
  </Dialog>:null}
 </div>;
}

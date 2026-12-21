import {useCallback,useEffect,useRef,useState} from "react";
import {BOT_DRAFT_KIND_LABELS,BOT_SKIP_REASON,botReviewLabel,isBotSkipped,type BotDraftDetail,type BotDraftView,type BotReviewStatus} from "../../../shared/bot-center";
import {loadDraftDetail,reviewDraft,reviewDraftItem,reviewImageUrl} from "../api/bot-center-client";
import {Dialog} from "../../ui/overlays/Dialog";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {StatusChip} from "../../ui/primitives/StatusChip";
import {Loading} from "../../ui/feedback/Loading";
import {formatDateTime} from "../../ui/foundation/format";
import {useFormPrompt} from "../../ui/overlays/useFormPrompt";

/** 下拉選單文字：英數與符號轉半形、全形空白轉半形，手機上放得下（使用者 2026-12-21）。 */
const halfwidth=(text:string)=>text.replace(/[\uFF01-\uFF5E]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0)).replace(/\u3000/g," ");

const TONE:Record<BotReviewStatus,"warning"|"success"|"danger"|"neutral">={pending:"warning",approved:"success",rejected:"danger",external:"neutral"};
const toneOf=(status:BotReviewStatus,reason:string|null)=>isBotSkipped(status,reason)?"neutral":TONE[status];

import {BotImages as Images} from "./BotImages";
import {useLatestRequest} from "../../ui/foundation/useLatestRequest";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {BotText as RichText} from "./BotText";


/**
 * 審稿視窗 (V0.15.0, user 2026-11-09). One draft at a time with previous／next across the given list.
 * A single draft is decided as a whole; a multi-item draft (貼文／海巡) is decided item by item only
 * (V0.34.4 removed the batch buttons). Every decision is 不採用｜退回…｜通過; 不採用 is stored as a rejection
 * with BOT_SKIP_REASON and needs no prompt. Read-only once reviewed (今日回報 cards). Switching drafts is a select under the title, closing is the header ×, and after each decision the dialog advances to the next pending item／draft (V0.34.4).
 */
export function BotReviewDialog({ids,initialId,canReview,onClose,onChanged,onlyItemSeq,drafts}:{ids:readonly number[];initialId:number;canReview:boolean;onClose:()=>void;onChanged:()=>void;onlyItemSeq?:number;drafts?:readonly BotDraftView[]}){
 const [id,setId]=useState(initialId),[detail,setDetail]=useState<BotDraftDetail|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[zoom,setZoom]=useState<number|null>(null);
 const compact=useCompactLayout();
 const [activeSeq,setActiveSeq]=useState(1),[showNote,setShowNote]=useState(false);
 const request=useLatestRequest(id);
 const {ask,promptDialog}=useFormPrompt();
 // Titles and pending counts of the other drafts for the switcher; kept after a draft leaves the pending list. `done` = decided in this dialog.
 const known=useRef(new Map<number,BotDraftView>()),done=useRef(new Set<number>());
 for(const row of drafts??[])known.current.set(row.id,row);
 const load=useCallback(async(target:number,initial=false):Promise<BotDraftDetail|null>=>{const current=request.begin();setBusy(true);setError(null);try{const next=await loadDraftDetail(target);if(!current.current())return null;if(next.draft.status!=="pending")done.current.add(target);setDetail(next);if(initial)setActiveSeq(next.items.find(item=>item.status==="pending")?.seq??1);return next}catch(e){if(current.current())setError(e instanceof Error?e.message:"無法載入審稿");return null}finally{if(current.current())setBusy(false)}},[request]);
 useEffect(()=>{setDetail(null);setActiveSeq(1);setShowNote(false);void load(id,true);return()=>request.invalidate()},[id,load,request]);
 const index=ids.indexOf(id);
 async function reason(){const values=await ask({title:"退回理由",fields:[{name:"reason",label:"退回理由",multiline:true,required:true}],confirmLabel:"退回",confirmTone:"danger"});return values?.reason?.trim()||null}
 /** After a decision: next pending item of this draft, else the next draft that is still pending, else stay. */
 function advance(next:BotDraftDetail,fromSeq:number){
  const pendingItems=next.items.filter(item=>item.status==="pending");
  if(next.draft.status==="pending"&&pendingItems.length){const target=pendingItems.find(item=>item.seq>fromSeq)??pendingItems[0];setActiveSeq(target.seq);window.setTimeout(()=>document.getElementById("bot-item-"+target.id)?.scrollIntoView({block:"start",behavior:"smooth"}),0);return}
  const at=ids.indexOf(id),order=[...ids.slice(at+1),...ids.slice(0,Math.max(at,0))];
  const nextId=order.find(other=>other!==id&&!done.current.has(other)&&(known.current.get(other)?.status??"pending")==="pending"&&!known.current.get(other)?.supersededById);
  if(nextId!==undefined)setId(nextId);
 }
 async function act(task:()=>Promise<unknown>,fromSeq=0){setBusy(true);setError(null);try{await task();const next=await load(id);if(next)advance(next,fromSeq);onChanged()}catch(e){setError(e instanceof Error?e.message:"審核失敗")}finally{setBusy(false)}}
 const draft=detail?.draft,pending=!!draft&&draft.status==="pending"&&!draft.supersededById&&canReview&&onlyItemSeq===undefined;
 const imagesOf=(itemId:number|null)=>detail?.images.filter(image=>image.itemId===itemId)??[];
 const decideAll=async(decision:"approved"|"rejected")=>{const r=decision==="rejected"?await reason():null;if(decision==="rejected"&&!r)return;await act(()=>reviewDraft(id,decision,r??undefined))};
 const skipAll=()=>act(()=>reviewDraft(id,"rejected",BOT_SKIP_REASON));
 const skipItem=(seq:number)=>act(()=>reviewDraftItem(id,seq,"rejected",BOT_SKIP_REASON),seq);
 const decideItem=async(seq:number,decision:"approved"|"rejected")=>{const r=decision==="rejected"?await reason():null;if(decision==="rejected"&&!r)return;await act(()=>reviewDraftItem(id,seq,decision,r??undefined),seq)};
 const visibleItems=detail?.items.filter(item=>onlyItemSeq!==undefined?item.seq===onlyItemSeq:!compact||item.seq===activeSeq)??[];
 const activeItem=detail?.items.find(item=>item.seq===activeSeq);
 const decisionButtons=(skip:()=>void,reject:()=>void,approve:()=>void,disabled:boolean)=><>
   <button type="button" className="cy-op-button" disabled={disabled} onClick={skip}>不採用</button>
   <button type="button" className="cy-op-button danger" disabled={disabled} onClick={reject}>退回…</button>
   <button type="button" className="cy-op-button primary" disabled={disabled} onClick={approve}>通過</button></>;
 const footer=pending&&detail?(detail.items.length?(compact?<div className="cy-bot-review-footer">{decisionButtons(()=>void skipItem(activeSeq),()=>void decideItem(activeSeq,"rejected"),()=>void decideItem(activeSeq,"approved"),busy||activeItem?.status!=="pending")}</div>:null)
  :<div className="cy-bot-review-footer">{decisionButtons(()=>void skipAll(),()=>void decideAll("rejected"),()=>void decideAll("approved"),busy)}</div>):null;
 const switcher=onlyItemSeq===undefined&&ids.length>1&&index>=0?<select className="cy-op-input cy-bot-review-switch" aria-label="切換審稿件" value={id} disabled={busy} onChange={e=>setId(Number(e.target.value))}>
  {ids.map((other,i)=>{const row=known.current.get(other),isCurrent=other===id&&detail;
   const title=isCurrent?detail.draft.title:row?.title??"審稿 "+other;
   const waiting=isCurrent?(detail.items.length?detail.items.filter(item=>item.status==="pending").length:null):done.current.has(other)?0:row?.itemCounts?.pending??null;
   return <option key={other} value={other}>{halfwidth(`${i+1}/${ids.length}件 ${title}${waiting===null?"":waiting===0?" (已審)":` (待審${waiting}則)`}`)}</option>})}</select>:null;
 return <Dialog open size="large" className="cy-bot-review-dialog" title={onlyItemSeq!==undefined?visibleItems[0]?.title??"發布內容":draft?.title??"審稿"} description={switcher} onClose={onClose} footer={footer}>
  {promptDialog}
  {!detail?error?<p className="cy-notice cy-notice-danger" role="alert">{error}<button type="button" className="cy-op-button compact" onClick={()=>void load(id)}>重試</button></p>:<Loading/>:<>
   <div className="cy-bot-review-meta">
    <StatusChip tone={toneOf(detail.draft.status,detail.draft.reason)}>{detail.draft.reason==="部分通過"?"部分通過":botReviewLabel(detail.draft.status,detail.draft.reason)}</StatusChip>
    <span>{detail.draft.revisionNumber===1?"初稿":detail.draft.revisionNumber+"修"}{detail.draft.supersededById?"・已有新版":""}</span>
    {detail.draft.sentAt?<StatusChip tone="info">已送出 {formatDateTime(detail.draft.sentAt)}</StatusChip>:null}
    <span>{detail.draft.botLabel}・{BOT_DRAFT_KIND_LABELS[detail.draft.kind]}・{formatDateTime(detail.draft.createdAt)} 送審</span>
    {onlyItemSeq===undefined&&detail.draft.itemCounts?<span>共 {detail.draft.itemCounts.total} 則：通過 {detail.draft.itemCounts.approved}{detail.draft.itemCounts.skipped?`・不採用 ${detail.draft.itemCounts.skipped}`:""}・退回 {detail.draft.itemCounts.rejected}・待審 {detail.draft.itemCounts.pending}{detail.draft.itemCounts.external?`・外部已處理 ${detail.draft.itemCounts.external}`:""}</span>:null}
    {onlyItemSeq===undefined&&detail.draft.previousDraftId?<button type="button" className="cy-op-button compact" disabled={busy} onClick={()=>setId(detail.draft.previousDraftId!)}>上一版</button>:null}
    {onlyItemSeq===undefined&&detail.draft.supersededById?<button type="button" className="cy-op-button compact" disabled={busy} onClick={()=>setId(detail.draft.supersededById!)}>查看新版</button>:null}
   </div>
   {error?<p className="cy-notice cy-notice-danger" role="alert">{error}</p>:null}
   {detail.items.length?<div className={"cy-bot-review-layout"+(onlyItemSeq!==undefined?" cy-bot-single-item":"")}>
    {onlyItemSeq===undefined&&compact?<section className="cy-bot-mobile-bar">
     <div className="cy-bot-mobile-bar-row"><button type="button" className="cy-bot-note-toggle" aria-expanded={showNote} onClick={()=>setShowNote(v=>!v)}><span className="cy-bot-note-chevron" aria-hidden="true">{Icons.chevronRight}</span>送審說明</button>
      <nav className="cy-bot-mobile-item-nav" aria-label="逐則切換"><IconButton variant="table" icon={Icons.chevronLeft} label="上一則" tooltip="上一則" disabled={busy||activeSeq<=1} onClick={()=>setActiveSeq(n=>n-1)}/><span>第 {activeSeq}／{detail.items.length} 則</span><IconButton variant="table" icon={Icons.chevronRight} label="下一則" tooltip="下一則" disabled={busy||activeSeq>=detail.items.length} onClick={()=>setActiveSeq(n=>n+1)}/></nav></div>
     {showNote?<div className="cy-bot-mobile-note"><RichText text={detail.draft.body}/><Images images={imagesOf(null)} onOpen={image=>setZoom(image.id)}/></div>:null}</section>:null}
    {onlyItemSeq===undefined&&!compact?<nav className="cy-bot-review-toc" aria-label="目錄">{detail.items.map(item=><a key={item.id} href={"#bot-item-"+item.id} onClick={e=>{e.preventDefault();document.getElementById("bot-item-"+item.id)?.scrollIntoView({block:"start",behavior:"smooth"})}}>
     <StatusChip tone={toneOf(item.status,item.reason)}>{item.seq}</StatusChip><span>{item.title}</span></a>)}</nav>:null}
    <div className="cy-bot-review-main">
     {onlyItemSeq===undefined&&!compact?<section className="cy-bot-review-note"><RichText text={detail.draft.body}/><Images images={imagesOf(null)} onOpen={image=>setZoom(image.id)}/></section>:null}
     {visibleItems.map(item=><article key={item.id} id={"bot-item-"+item.id} className="cy-bot-review-item">
      <header><strong>{item.seq}　{item.title}</strong><StatusChip tone={toneOf(item.status,item.reason)}>{botReviewLabel(item.status,item.reason)}</StatusChip>{item.sentAt?<StatusChip tone="info">已送出 {formatDateTime(item.sentAt)}</StatusChip>:null}</header>
      <RichText text={item.body}/>
      <Images images={onlyItemSeq!==undefined&&detail.items.length===1?[...imagesOf(null),...imagesOf(item.id)]:imagesOf(item.id)} onOpen={image=>setZoom(image.id)}/>
      {item.reason&&!isBotSkipped(item.status,item.reason)?<p className="cy-bot-review-reason">退回理由：{item.reason}</p>:null}
      {pending&&!compact&&item.status==="pending"?<div className="cy-bot-review-item-actions">
       <button type="button" className="cy-op-button compact" disabled={busy} onClick={()=>void skipItem(item.seq)}>不採用</button>
       <button type="button" className="cy-op-button compact danger" disabled={busy} onClick={()=>void decideItem(item.seq,"rejected")}>退回…</button>
       <button type="button" className="cy-op-button compact primary" disabled={busy} onClick={()=>void decideItem(item.seq,"approved")}>通過</button></div>:null}
     </article>)}
    </div>
   </div>:<div className="cy-bot-review-main">
    <RichText text={detail.draft.body}/><Images images={imagesOf(null)} onOpen={image=>setZoom(image.id)}/>
    {detail.draft.status==="rejected"&&detail.draft.reason&&!isBotSkipped(detail.draft.status,detail.draft.reason)?<p className="cy-bot-review-reason">退回理由：{detail.draft.reason}</p>:null}
   </div>}
  </>}
  {zoom!==null?<Dialog open size="large" title="圖片" dismissible={false} showCloseButton={false} onClose={()=>setZoom(null)} footer={<button type="button" className="cy-op-button" onClick={()=>setZoom(null)}>關閉</button>}><img className="cy-bot-zoom" src={reviewImageUrl(zoom)} alt="審稿圖片"/></Dialog>:null}
 </Dialog>;
}

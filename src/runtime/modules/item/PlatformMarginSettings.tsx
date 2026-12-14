import {createPortal} from "react-dom";
import {ITEM_FEE_CATEGORY_PLATFORMS,needsFeeCategory} from '../../../../shared/item-platform-fee-categories';
import { ApiClientError } from "../../../api/client";
import {useEffect,useId,useState,type FormEvent} from 'react';
import type {ItemWebPlatform} from '../../../../shared/item';
import type {PlatformMarginRules,PlatformFee,PlatformCategoryFee,QuantityDiscount,MarginCoupon,DeliveryMethod} from '../../../../shared/item-online-margin';
import {loadItemPlatforms,loadPlatformMarginRules,savePlatformMarginRules} from '../../api/item-runtime-client';
import {RecordRows,type RowColumn} from '../../../ui/forms/RecordSheet';
import {EntryFields} from '../../../ui/forms/EntryFields';
import {SegmentedControl} from '../../../ui/primitives/SegmentedControl';
import {Loading} from '../../../ui/feedback/Loading';
import {FeedbackBanner,useFeedbackMessage} from '../../../ui/feedback/FeedbackProvider';
import {enterAdvancesFields} from '../../../ui/foundation/enter-advance';
import {SETTINGS_SAVED_EVENT} from '../settings-events';

export function PlatformMarginSettings({onDirtyChange,footerHost}:{onDirtyChange:(dirty:boolean)=>void;footerHost?:HTMLElement|null}){
 const formId=useId();
 const [platforms,setPlatforms]=useState<readonly ItemWebPlatform[]>([]),[platformId,setPlatformId]=useState<number|null>(null);
 const [draft,setDraft]=useState<PlatformMarginRules|null>(null),[saved,setSaved]=useState<PlatformMarginRules|null>(null);
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[epoch,setEpoch]=useState(0);
 const [message,setMessage,reportError,tone]=useFeedbackMessage<string|null>(null);
 const dirty=JSON.stringify(draft)!==JSON.stringify(saved);
 useEffect(()=>{onDirtyChange(dirty);return()=>onDirtyChange(false)},[dirty,onDirtyChange]);
 useEffect(()=>{let active=true;void loadItemPlatforms().then(rows=>{if(active){setPlatforms(rows);setPlatformId(rows[0]?.id??null);if(!rows.length)setLoading(false)}}).catch(e=>{if(active){reportError(String(e));setLoading(false)}});return()=>{active=false}},[]);
 useEffect(()=>{if(platformId==null)return;let active=true;setLoading(true);setDraft(null);setSaved(null);void loadPlatformMarginRules(platformId).then(r=>{if(active){setDraft(r);setSaved(r)}}).catch(e=>{if(active)reportError(e instanceof ApiClientError&&e.fields?Object.values(e.fields).join('；'):e instanceof Error?e.message:String(e))}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[platformId,epoch]);
 const patch=(p:Partial<PlatformMarginRules>)=>setDraft(d=>d?{...d,...p}:d);
 const cell=(value:string,change:(s:string)=>void,label:string)=> <input className="cy-sheet-input" aria-label={label} disabled={busy} value={value} onChange={e=>change(e.target.value)}/>;
 const input=(value:string,change:(s:string)=>void,label:string)=> <input className="cy-op-input" aria-label={label} disabled={busy} value={value} onChange={e=>change(e.target.value)}/>;
 async function save(event:FormEvent){event.preventDefault();if(!draft)return;setBusy(true);setMessage(null);try{const r=await savePlatformMarginRules(draft);setDraft(r);setSaved(r);setMessage('平台費用與優惠已儲存');window.dispatchEvent(new CustomEvent(SETTINGS_SAVED_EVENT))}catch(e){reportError(e instanceof ApiClientError&&e.fields?Object.values(e.fields).join('；'):e instanceof Error?e.message:String(e))}finally{setBusy(false)}}
 const fees=(key:'basicFees'|'activityFees'|'categoryFees',title:string)=>{
  const rows=draft![key]??[];const update=(i:number,p:Partial<PlatformFee>)=>patch({[key]:rows.map((r,n)=>n===i?{...r,...p}:r)});
  const columns:RowColumn<PlatformFee>[]=[
   {label:key==='categoryFees'?'品類名稱':'費用名稱',required:true,view:r=>r.name,edit:(r,i)=>key==='categoryFees'
     ?<textarea className="cy-sheet-input cy-margin-name" rows={2} aria-label="品類名稱" disabled={busy} value={r.name} onChange={e=>update(i,{name:e.target.value})}/>
     :input(r.name,v=>update(i,{name:v}),'費用名稱')},
   {label:'計算方式',width:'8em',view:r=>r.method,edit:(r,i)=><select className="cy-sheet-input" aria-label="計算方式" value={r.method} disabled={busy} onChange={e=>update(i,{method:e.target.value as PlatformFee['method']})}><option value="percent">%</option><option value="fixed">元</option></select>},
   {label:key==='categoryFees'?'平時費率':'數值',width:'8em',required:true,view:r=>r.value,edit:(r,i)=>input(r.value,v=>update(i,{value:v}),key==='categoryFees'?'平時費率':'費用數值')},
   // 品類才有「活動時費率」：平台活動（如 momo 檔期）期間改用的品類費率；留空＝活動時也用平時費率。
   ...(key==='categoryFees'?[{label:'活動時費率',width:'9em',view:(r:PlatformFee)=>(r as PlatformCategoryFee).activityValue??'',edit:(r:PlatformFee,i:number)=>input((r as PlatformCategoryFee).activityValue??'',v=>update(i,{activityValue:v||null} as Partial<PlatformFee>),'活動時費率')}]:[]),
   {label:'最低收費',width:'8em',view:r=>r.minimum,edit:(r,i)=>input(r.minimum??'',v=>update(i,{minimum:v||null}),'最低收費')},
   {label:'最高收費',width:'8em',view:r=>r.maximum,edit:(r,i)=>input(r.maximum??'',v=>update(i,{maximum:v||null}),'最高收費')},
  ];
  return <RecordRows title={title} editing rows={rows} columns={columns} rowKey={(_,i)=>i} busy={busy}
   onInsert={i=>{const next=[...rows];next.splice(i+1,0,{name:'',method:'percent',value:'',minimum:null,maximum:null,...(key==='categoryFees'?{id:crypto.randomUUID()}:{})});patch({[key]:next})}}
   onRemove={i=>patch({[key]:rows.filter((_,n)=>n!==i)})}/>;
 };
 if(loading)return <Loading/>;
 if(!platforms.length)return <p>請先新增網路平台。</p>;
 if(!draft)return <><FeedbackBanner message={message} tone={tone}/><button className="cy-op-button compact soft" onClick={()=>setEpoch(v=>v+1)}>重新載入</button></>;
 const updateTier=(i:number,p:Partial<QuantityDiscount>)=>patch({tiers:draft.tiers.map((r,n)=>n===i?{...r,...p}:r)});
 const updateCoupon=(i:number,p:Partial<MarginCoupon>)=>patch({coupons:draft.coupons.map((r,n)=>n===i?{...r,...p}:r)});
 const deliveries=draft.deliveryMethods??[];
 const updateDelivery=(i:number,p:Partial<DeliveryMethod>)=>patch({deliveryMethods:deliveries.map((r,n)=>n===i?{...r,...p}:r)});
 const actions=<><button type="button" className="cy-op-button" disabled={busy} onClick={()=>{setDraft(saved);setEpoch(v=>v+1)}}>取消並重讀</button><button type="submit" form={formId} className="cy-op-button primary" disabled={busy||(!dirty&&draft.revision>0)}>儲存平台設定</button></>;
 return <form id={formId} className="cy-op-form cy-margin-settings" onKeyDown={enterAdvancesFields} onSubmit={event=>void save(event)}>
  <FeedbackBanner message={message} tone={tone}/>
  {/* 560px 商品設定 (user 2026-12-09): platform as a switch, no paragraphs of explanation. */}
  <SegmentedControl compact label="平台" value={String(platformId??'')} disabled={busy||dirty}
   options={platforms.map(p=>({value:String(p.id),label:p.name}))} onChange={v=>setPlatformId(Number(v))}/>
  {fees('basicFees','基本費率')}
  {needsFeeCategory(draft.platformId)?<>
    {fees('categoryFees',(ITEM_FEE_CATEGORY_PLATFORMS.find(p=>p.platformId===draft.platformId)?.label??'平台品類')+'費率')}
  </>:null}
  {fees('activityFees','活動費率')}
  <EntryFields label="賣家運費" columns={3} rows={[
   {label:'賣家負擔運費',content:<select className="cy-sheet-input" aria-label="賣家負擔運費" value={draft.shipping.enabled?'1':''} disabled={busy}
     onChange={e=>patch({shipping:{...draft.shipping,enabled:e.target.value==='1'}})}><option value="">否</option><option value="1">是</option></select>},
   ...(draft.shipping.enabled?[
    {label:'貨運別',required:true,content:cell(draft.shipping.carrier,v=>patch({shipping:{...draft.shipping,carrier:v}}),'貨運別')},
    {label:'運費金額',required:true,content:cell(draft.shipping.amount,v=>patch({shipping:{...draft.shipping,amount:v}}),'運費金額')},
   ]:[]),
  ]}/>
  {/* 出貨方式（V0.33.36）：免運計畫按出貨方式各自抽成／付運費時用，毛利顯示成區間；運費改寫在這裡時「賣家負擔運費」要選否。 */}
  <RecordRows title="出貨方式（免運計畫）" editing rows={deliveries} rowKey={(_,i)=>i} busy={busy}
   columns={[
    {label:'名稱',required:true,view:r=>r.name,edit:(r,i)=>input(r.name,v=>updateDelivery(i,{name:v}),'出貨方式名稱')},
    {label:'抽成%',view:r=>r.feePercent,edit:(r,i)=>input(r.feePercent,v=>updateDelivery(i,{feePercent:v}),'出貨方式抽成百分比')},
    {label:'運費',view:r=>r.shippingFee,edit:(r,i)=>input(r.shippingFee,v=>updateDelivery(i,{shippingFee:v}),'出貨方式運費')},
    {label:'免運門檻',view:r=>r.freeThreshold??'每單都付',edit:(r,i)=>input(r.freeThreshold??'',v=>updateDelivery(i,{freeThreshold:v||null}),'免運門檻（留空＝每單都付）')},
   ]} onInsert={i=>{const rows=[...deliveries];rows.splice(i+1,0,{name:'',feePercent:'0',shippingFee:'0',freeThreshold:null});patch({deliveryMethods:rows})}} onRemove={i=>patch({deliveryMethods:deliveries.filter((_,n)=>i!==n)})}/>
  <RecordRows title="滿件折扣" editing rows={draft.tiers} rowKey={(_,i)=>i} busy={busy}
   columns={[
    {label:'滿件數',required:true,view:r=>r.quantity,edit:(r,i)=>input(String(r.quantity),v=>updateTier(i,{quantity:Number(v)}),'滿件數')},
    {label:'折數',required:true,view:r=>r.discount,edit:(r,i)=>input(r.discount,v=>updateTier(i,{discount:v}),'滿件折數')},
   ]} onInsert={i=>{const rows=[...draft.tiers];rows.splice(i+1,0,{quantity:2,discount:''});patch({tiers:rows})}} onRemove={i=>patch({tiers:draft.tiers.filter((_,n)=>i!==n)})}/>
  <RecordRows title="優惠券" editing rows={draft.coupons} rowKey={(_,i)=>i} busy={busy}
   columns={[
    {label:'名稱',required:true,view:r=>r.name,edit:(r,i)=>input(r.name,v=>updateCoupon(i,{name:v}),'優惠券名稱')},
    {label:'方式',view:r=>r.method,edit:(r,i)=><select className="cy-sheet-input" aria-label="優惠券折扣方式" value={r.method} disabled={busy} onChange={e=>updateCoupon(i,{method:e.target.value as MarginCoupon['method']})}><option value="percent">折數</option><option value="fixed">金額</option></select>},
    {label:'折扣',required:true,view:r=>r.value,edit:(r,i)=>input(r.value,v=>updateCoupon(i,{value:v}),'優惠券折數或金額')},
    {label:'門檻',required:true,view:r=>Number(r.threshold)===0?'無門檻（0）':r.threshold,edit:(r,i)=>input(r.threshold,v=>updateCoupon(i,{threshold:v}),'滿額門檻')},
    {label:'上限',view:r=>r.cap,edit:(r,i)=>input(r.cap??'',v=>updateCoupon(i,{cap:v||null}),'折抵上限')},
   ]} onInsert={i=>{const rows=[...draft.coupons];rows.splice(i+1,0,{name:'',method:'fixed',value:'',threshold:'',cap:null});patch({coupons:rows})}} onRemove={i=>patch({coupons:draft.coupons.filter((_,n)=>i!==n)})}/>
  {footerHost?createPortal(actions,footerHost):<div className="cy-op-form-footer">{actions}</div>}
 </form>;
}

import {useCallback,useEffect,useState,type FormEvent} from "react";
import {apiRequest} from "../../api/client";
import {Dialog} from "../../ui/overlays/Dialog";
import {useConfirmation} from "../../ui/overlays/useConfirmation";
import {RowActions,RowActionSlot,rowActionsWidth} from "../../ui/actions/RowActions";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {Loading} from "../../ui/feedback/Loading";
import {CompactTable} from "../../ui/data/CompactTable";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {StatusChip} from "../../ui/primitives/StatusChip";
import {RecordSheet,type SheetRow} from "../../ui/forms/RecordSheet";
import {DateInput} from "../../ui/forms/DateInput";
import {enterAdvancesFields} from "../../ui/foundation/enter-advance";
import {formatDate} from "../../ui/foundation/format";
import {STOCKTAKE_MANUAL_LIMITS,type StocktakeRecord,type StocktakeRecordPage} from "../../../shared/stocktake";

const ROOT="/api/business/store/stocktake/records";
const keyOf=(r:Pick<StocktakeRecord,"source"|"id">)=>r.source+r.id;
const errorOf=(e:unknown)=>e instanceof Error?e.message:"盤點紀錄操作失敗";
const L=STOCKTAKE_MANUAL_LIMITS;
/** One-line list summary; the table cell truncates it with an ellipsis. */
export function recordContentSummary(r:StocktakeRecord):string{
 if(r.manual)return r.manual.content.replace(/\s+/g," ");
 return "共 "+r.items.length+" 項："+r.items.map(i=>i.itemCode+i.itemName).join("、");
}
const people=(r:StocktakeRecord,field:"firstCountAt"|"recountAt")=>r.participants.filter(p=>p[field]).map(p=>p.name).join("、");
const firstPeople=(r:StocktakeRecord)=>r.manual?r.manual.firstPerson:people(r,"firstCountAt");
const recountPeople=(r:StocktakeRecord)=>r.manual?r.manual.recountPerson:people(r,"recountAt");
type Form={id:number|null;recordDate:string;sheetNo:string;content:string;firstPerson:string;recountPerson:string;note:string};
const emptyForm=():Form=>({id:null,recordDate:"",sheetNo:"",content:"",firstPerson:"",recountPerson:"",note:""});
const formOf=(r:StocktakeRecord):Form=>({id:r.id,recordDate:r.sheetDate??"",sheetNo:r.sheetNo??"",content:r.manual?.content??"",
 firstPerson:r.manual?.firstPerson??"",recountPerson:r.manual?.recountPerson??"",note:r.manual?.note??""});

function RecordDetail({record:r}:{record:StocktakeRecord}){
 const compact=useCompactLayout();
 if(r.manual){
  const m=r.manual,pre={whiteSpace:"pre-wrap" as const,overflowWrap:"anywhere" as const};
  const rows:SheetRow[]=[
   {columns:"minmax(0,1fr) minmax(0,1fr)",cells:[{label:"盤點日期",view:r.sheetDate?formatDate(r.sheetDate):""},{label:"單號",view:r.sheetNo??""}]},
   {columns:"minmax(0,1fr) minmax(0,1fr)",cells:[{label:"初盤人員",view:m.firstPerson??""},{label:"複盤人員",view:m.recountPerson??""}]},
   {columns:"minmax(0,1fr)",cells:[{label:"盤點內容",view:<span style={pre}>{m.content}</span>}]},
   {columns:"minmax(0,1fr)",cells:[{label:"備註",view:m.note?<span style={pre}>{m.note}</span>:""}]},
  ];
  return <RecordSheet label="手動盤點紀錄" editing={false} rows={rows}/>;
 }
 if(compact)return <><p className="cy-stocktake-people">{["盤點日期 "+(r.sheetDate?formatDate(r.sheetDate):"—"),"初盤 "+(people(r,"firstCountAt")||"—"),"複盤 "+(people(r,"recountAt")||"—")].join("　")}</p>
  <CompactTable label="盤點內容" empty="沒有盤點品項。" columns={[{key:"no",label:"項次",width:40,align:"center"},{key:"code",label:"品號",width:92},{key:"name",label:"品名"}]}
   rows={r.items.map((i,n)=>({key:i.itemCode,label:i.itemCode,cells:{no:n+1,code:i.itemCode,name:i.itemName}}))}/></>;
 return <div className="cy-op-table-wrap"><table className="cy-op-table cy-stocktake-items-table">
  <colgroup><col style={{width:64}}/><col style={{width:"28%"}}/><col/></colgroup>
  <thead><tr><th scope="col">項次</th><th scope="col">品號</th><th scope="col">品名</th></tr></thead>
  <tbody>{r.items.length?r.items.map((i,n)=><tr key={i.itemCode}>
   <td data-label="項次">{n+1}</td><td data-label="品號" className="cy-mono">{i.itemCode}</td><td data-label="品名" data-priority="title">{i.itemName}</td>
  </tr>):<tr><td colSpan={3}>沒有盤點品項。</td></tr>}</tbody>
 </table></div>;
}

export function StocktakeRecordsDialog({onClose,onIgnore}:{onClose:()=>void;/** 有盤點管理權時：開啟忽略底稿管理。 */onIgnore?:()=>void}){
 const compact=useCompactLayout();
 const [data,setData]=useState<StocktakeRecordPage|null>(null);
 const [error,setError]=useState<string|null>(null),[busy,setBusy]=useState(false);
 const [detail,setDetail]=useState<string|null>(null),[form,setForm]=useState<Form|null>(null),[formError,setFormError]=useState<string|null>(null);
 const {confirm,confirmationDialog}=useConfirmation();
 const load=useCallback(async()=>{
  try{setData(await apiRequest<StocktakeRecordPage>(ROOT));setError(null)}
  catch(e){setError(errorOf(e))}
 },[]);
 useEffect(()=>{let active=true;void apiRequest<StocktakeRecordPage>(ROOT).then(d=>{if(active)setData(d)})
  .catch(e=>{if(active)setError(errorOf(e))});return()=>{active=false};},[]);
 async function more(){if(!data?.nextBefore||busy)return;setBusy(true);
  try{const next=await apiRequest<StocktakeRecordPage>(ROOT+"?before="+encodeURIComponent(data.nextBefore));
   setData(current=>current?{records:[...current.records,...next.records],nextBefore:next.nextBefore}:next);
  }catch(e){setError(errorOf(e))}finally{setBusy(false)}}
 const current=data?.records.find(r=>keyOf(r)===detail)??null;
 async function save(event:FormEvent){
  event.preventDefault();if(!form||busy)return;
  if(!form.recordDate){setFormError("請填寫盤點日期");return}
  if(!form.content.trim()){setFormError("請填寫盤點內容");return}
  setBusy(true);setFormError(null);
  try{
   const json={recordDate:form.recordDate,content:form.content,sheetNo:form.sheetNo,firstPerson:form.firstPerson,recountPerson:form.recountPerson,note:form.note};
   await apiRequest(form.id===null?ROOT+"/manual":ROOT+"/manual/"+form.id,{method:form.id===null?"POST":"PUT",json});
   setForm(null);await load();
  }catch(e){setFormError(errorOf(e))}finally{setBusy(false)}
 }
 async function remove(r:StocktakeRecord){
  if(!await confirm({title:"刪除盤點紀錄",description:"確定刪除 "+(r.sheetDate?formatDate(r.sheetDate):"")+" 的手動盤點紀錄？刪除後無法復原，異動紀錄會保留。",
   confirmLabel:"確認刪除",confirmTone:"danger"}))return;
  setBusy(true);
  try{await apiRequest(ROOT+"/manual/"+r.id,{method:"DELETE"});setDetail(null);await load()}
  catch(e){setError(errorOf(e))}finally{setBusy(false)}
 }
 const recordActions=(r:StocktakeRecord)=><RowActions>
     <IconButton variant="table" icon={Icons.eye} label="顯示詳細" tooltip="顯示詳細" onClick={()=>setDetail(keyOf(r))}/>
     {r.manual?.canManage?<IconButton variant="table" icon={Icons.edit} label="修改手動盤點紀錄" disabled={busy} onClick={()=>{setFormError(null);setForm(formOf(r))}}/>:<RowActionSlot/>}
     {r.manual?.canManage?<IconButton variant="table" icon={Icons.remove} tone="danger" label="刪除手動盤點紀錄" disabled={busy} onClick={()=>void remove(r)}/>:<RowActionSlot/>}
    </RowActions>;
 const set=(patch:Partial<Form>)=>setForm(f=>f?{...f,...patch}:f);
 const input="cy-op-input";
 const formRows:SheetRow[]=form?[
  {columns:"minmax(0,1fr) minmax(0,1fr)",cells:[
   {label:"盤點日期",required:true,view:"",edit:<DateInput density="regular" className={input} max="9999-12-31" value={form.recordDate} disabled={busy} onChange={v=>set({recordDate:v})}/>},
   {label:"單號",view:"",edit:<input className={input} maxLength={L.sheetNo} value={form.sheetNo} disabled={busy} onChange={e=>set({sheetNo:e.target.value})}/>}]},
  {columns:"minmax(0,1fr) minmax(0,1fr)",cells:[
   {label:"初盤人員",view:"",edit:<input className={input} maxLength={L.person} value={form.firstPerson} disabled={busy} onChange={e=>set({firstPerson:e.target.value})}/>},
   {label:"複盤人員",view:"",edit:<input className={input} maxLength={L.person} value={form.recountPerson} disabled={busy} onChange={e=>set({recountPerson:e.target.value})}/>}]},
  {columns:"minmax(0,1fr)",cells:[{label:"盤點內容",required:true,view:"",
   edit:<textarea className={input} rows={5} maxLength={L.content} value={form.content} disabled={busy} onChange={e=>set({content:e.target.value})}/>}]},
  {columns:"minmax(0,1fr)",cells:[{label:"備註",view:"",
   edit:<textarea className={input} rows={2} maxLength={L.note} value={form.note} disabled={busy} onChange={e=>set({note:e.target.value})}/>}]},
 ]:[];
 return <Dialog open size="large" title="盤點紀錄" showCloseButton={false} onClose={onClose}
  headerActions={<>{onIgnore?<button type="button" className="cy-op-button compact" onClick={onIgnore}>設定忽略底稿</button>:null}<button type="button" className="cy-op-button compact primary" disabled={busy||!data} onClick={()=>{setFormError(null);setForm(emptyForm())}}>新增紀錄</button></>}
  footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" onClick={onClose}>關閉</button></div>}>
  {error?<p role="alert">{error}</p>:null}
  {!data&&!error?<Loading/>:null}
  {data&&compact?<CompactTable label="盤點紀錄" empty="尚無盤點紀錄。" columns={[{key:"date",label:"盤點日期",width:94},{key:"no",label:"單號"},{key:"first",label:"初盤人員",width:66},{key:"second",label:"複盤人員",width:66}]}
   rows={data.records.map(r=>({key:keyOf(r),label:r.sheetNo??"",cells:{date:r.sheetDate?formatDate(r.sheetDate):"—",no:<>{r.sheetNo||(r.manual?"":"—")}{r.manual?<> <StatusChip tone="neutral">手動</StatusChip></>:null}</>,first:firstPeople(r)||"—",second:recountPeople(r)||"—"},
    actions:<><span className="cy-ct-note"><span className="cy-ct-clamp">{recordContentSummary(r)}</span></span>{recordActions(r)}</>}))}/>:null}
  {data&&!compact?<div className="cy-op-table-wrap"><table className="cy-op-table cy-stocktake-records-table">
   <colgroup>{[94,110,72,72].map((width,i)=><col key={i} style={{width}}/>)}<col/><col style={{width:rowActionsWidth(3)}}/></colgroup>
   <thead><tr><th>盤點日期</th><th>單號</th><th>初盤人員</th><th>複盤人員</th><th>盤點內容</th><th className="cy-stocktake-table-center">操作</th></tr></thead>
   <tbody>{data.records.length?data.records.map(r=><tr key={keyOf(r)} className="cy-stocktake-record">
    <td data-label="盤點日期" className="cy-nowrap">{r.sheetDate?formatDate(r.sheetDate):"—"}</td>
    <td data-label="單號">{r.sheetNo||"—"}{r.manual?<> <StatusChip tone="neutral">手動</StatusChip></>:null}</td>
    <td data-label="初盤人員">{firstPeople(r)||"—"}</td>
    <td data-label="複盤人員">{recountPeople(r)||"—"}</td>
    <td data-label="盤點內容" data-priority="wide" className="cy-stocktake-record-items"><span className="cy-stocktake-record-line">{recordContentSummary(r)}</span></td>
    <td data-label="操作">{recordActions(r)}</td>
   </tr>):<tr><td colSpan={6}>尚無盤點紀錄。</td></tr>}</tbody>
  </table></div>:null}
  {data?.nextBefore?<button type="button" className="cy-op-button" disabled={busy} onClick={()=>void more()}>載入更多盤點紀錄</button>:null}
  {current?<Dialog open size={current.manual?"medium":"large"} title={current.manual?"手動盤點紀錄":"盤點內容（"+(current.sheetNo??"")+"）"} onClose={()=>setDetail(null)}>
   <RecordDetail record={current}/>
  </Dialog>:null}
  {form?<Dialog open size="medium" showCloseButton={false} title={form.id===null?"新增盤點紀錄":"修改盤點紀錄"} onClose={()=>setForm(null)}
   footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={()=>setForm(null)}>取消</button>
    <button type="submit" form="cy-stocktake-record-form" className="cy-op-button primary" disabled={busy}>儲存</button></div>}>
   <form id="cy-stocktake-record-form" onKeyDown={enterAdvancesFields} onSubmit={e=>void save(e)}>
    <RecordSheet label="盤點紀錄" editing rows={formRows}/>
    {formError?<p role="alert" className="cy-stocktake-form-error">{formError}</p>:null}
   </form>
  </Dialog>:null}
  {confirmationDialog}
 </Dialog>;
}

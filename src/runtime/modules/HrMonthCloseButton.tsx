import {CompactTable} from "../../ui/data/CompactTable";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {useId,useState} from "react";
import {apiRequest} from "../../api/client";
import {EntryFields} from "../../ui/forms/EntryFields";
import {enterAdvancesThenSubmits} from "../../ui/foundation/enter-advance";
import {Dialog} from "../../ui/overlays/Dialog";
import {taipeiToday} from "../../../shared/erp-query-history";
import {monthHasEnded} from "../../../shared/hr-month-ended";

export type MonthBlocker={employeeId:number;name:string;date:string;kind:string;message:string};
type CloseState={closed:boolean;closedAt:string|null;closedBy:string|null;blockers:MonthBlocker[]};
const ROOT="/api/business/hr";
const slash=(d:string)=>d.replaceAll("-","/");

/** 月結 / 解除月結：header action + its dialogs. `closed` comes from the roster payload; onChanged reloads it. */
export function HrMonthCloseButton({storeId,month,closed,disabled,onChanged}:{storeId:number;month:string;closed:boolean;disabled?:boolean;onChanged:()=>void|Promise<void>}){
 const compact=useCompactLayout();
 const [mode,setMode]=useState<"close"|"reopen"|null>(null),[state,setState]=useState<CloseState|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[reason,setReason]=useState("");
 const formId=useId();
 const url=ROOT+"/rosters/"+storeId+"/"+month;
 async function openClose(){
  setMode("close");setState(null);setError("");setBusy(true);
  try{setState(await apiRequest<CloseState>(url+"/close"))}catch(e){setError(e instanceof Error?e.message:"月結鎖定檢查失敗")}finally{setBusy(false)}
 }
 function openReopen(){setMode("reopen");setReason("");setError("")}
 function shut(){if(!busy)setMode(null)}
 async function submit(path:"close"|"reopen"){
  if(busy)return;setBusy(true);setError("");
  try{
   await apiRequest(url+"/"+path,{method:"POST",json:path==="reopen"?{reason}:{}});
   setMode(null);await onChanged();
  }catch(e){setError(e instanceof Error?e.message:"操作失敗");if(path==="close")void apiRequest<CloseState>(url+"/close").then(setState).catch(()=>{})}
  finally{setBusy(false)}
 }
 const label=slash(month);
 // 月結鎖定 appears only after the month has ended in Taiwan time; 解除月結 shows whenever the month is closed.
 const showClose=closed||monthHasEnded(month,taipeiToday());
 return <>
  {showClose?<button type="button" className="cy-op-button" disabled={disabled||!storeId} onClick={closed?openReopen:()=>void openClose()}>{closed?"解除月結":"月結鎖定"}</button>:null}
  <Dialog open={mode==="close"} size="medium" showCloseButton={false} dismissible={!busy} title={"月結鎖定 "+label} onClose={shut}
   footer={state&&!state.blockers.length?<div className="cy-dialog-action-row">
     <button type="button" className="cy-op-button" disabled={busy} onClick={shut}>取消</button>
     <button type="button" className="cy-op-button primary" disabled={busy} aria-busy={busy||undefined} onClick={()=>void submit("close")}>{"確認月結鎖定 "+label}</button></div>
    :<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={shut}>關閉</button></div>}>
   {error?<p role="alert" className="cy-notice cy-notice-danger">{error}</p>:null}
   {state?.blockers.length?compact?<CompactTable label="月結鎖定阻擋項目" columns={[{key:"name",label:"員工",width:72},{key:"date",label:"日期",width:50},{key:"what",label:"問題"}]}
     rows={state.blockers.map((b,i)=>({key:i,label:b.name,cells:{name:b.name,date:slash(b.date).slice(5),what:b.message}}))}/>
    :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt" aria-label="月結鎖定阻擋項目"><thead><tr><th>員工</th><th>日期</th><th>問題</th></tr></thead>
    <tbody>{state.blockers.map((b,i)=><tr key={i}><td data-label="員工" data-priority="title">{b.name}</td><td data-label="日期" className="cy-nowrap">{slash(b.date)}</td><td data-label="問題">{b.message}</td></tr>)}</tbody></table></div>
    :state?<p>{label} 的班表、出勤與請假已確認無待處理事項。月結鎖定後這個月就不能再修改，列印的班表會有員工簽名欄。</p>
    :busy?<p>檢查中…</p>:null}
  </Dialog>
  <Dialog open={mode==="reopen"} size="small" showCloseButton={false} dismissible={!busy} title={"解除月結 "+label} onClose={shut}
   footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={shut}>取消</button>
    <button type="submit" form={formId} className="cy-op-button danger" disabled={busy||!reason.trim()} aria-busy={busy||undefined}>解除月結</button></div>}>
   <form id={formId} onKeyDown={enterAdvancesThenSubmits} onSubmit={e=>{e.preventDefault();if(reason.trim())void submit("reopen")}}>
    {error?<p role="alert" className="cy-notice cy-notice-danger">{error}</p>:null}
    <EntryFields label="解除月結原因" rows={[{label:"原因",required:true,content:<input className="cy-sheet-input" autoFocus maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/>}]}/>
   </form>
  </Dialog>
 </>;
}

import {useUnsavedChangesGuard} from '../../ui/foundation/useUnsavedChangesGuard';
import { DateInput } from "../../ui/forms/DateInput";
import {CheckField} from "../../ui/forms/Field";
import {EntryFields} from "../../ui/forms/EntryFields";
import {TimeInput} from "../../ui/forms/TimeInput";
import {useEffect,useId,useRef,useState,type FormEvent} from "react";
import {useConfirmation} from "../../ui/overlays/useConfirmation";
import {apiRequest} from "../../api/client";
import {enterAdvancesFields} from "../../ui/foundation/enter-advance";
import {Dialog} from "../../ui/overlays/Dialog";
import {taipeiToday} from "../../../shared/erp-query-history";
import {resizeToJpeg} from "../../ui/forms/photo-upload";
import {newRuleApplies,statutoryLeaveRule} from "../../../shared/hr-legal-schedule";
type LeaveApproval={employeeId:number;kind:"consecutive"|"over_eight";startDate:string;endDate:string;suggestion:string};
export interface LeaveTypeOption{id:number;code:string;name:string;quota_days?:number|null;requires_reason?:number;accepts_proof?:number;quota_period?:string|null;event_quota_options?:string|null;is_active?:number;legal_effective_date?:string|null}
export interface LeavePerson{id:number;name:string;employee_no:string;employment_type:"full"|"half"|"casual"}
interface CancelPlan{days:{date:string;restores:boolean;defaultLabel:string}[];shifts:{id:number;code:string;name:string}[];scheduleMode:string;employmentType:string}
export interface CompletedLeaveInfo{batchId:string;date:string;code:string;minutes:number}
/** The one leave form, opened from the leave tab, the roster and the people page. With `people` the employee can be chosen. */
export function HrLeaveDialog({person:given,people,types,initialDate,initialTypeId,completed,onClose,onSaved}:{person:LeavePerson|null;people?:LeavePerson[];types:LeaveTypeOption[];initialDate?:string;initialTypeId?:number;completed?:CompletedLeaveInfo|null;onClose:()=>void;onSaved:()=>void}){
 const formId=useId();
 const [person,setPerson]=useState<LeavePerson|null>(given);
 useEffect(()=>setPerson(given),[given]);
 const [typeId,setTypeId]=useState(0),[from,setFrom]=useState(taipeiToday()),[to,setTo]=useState(taipeiToday());
 const [wholeDay,setWholeDay]=useState(true),[manualMinutes,setManualMinutes]=useState(false),[startTime,setStartTime]=useState("09:00"),[endTime,setEndTime]=useState("17:00"),[minutes,setMinutes]=useState("120");
 const [payrollProtection,setPayrollProtection]=useState('');
 useEffect(()=>setPayrollProtection(''),[given,typeId]);
 const [reason,setReason]=useState(""),[eventDate,setEventDate]=useState(""),[eventDays,setEventDays]=useState("8"),[files,setFiles]=useState<File[]>([]),[gray,setGray]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const [cancelReason,setCancelReason]=useState(""),[plan,setPlan]=useState<CancelPlan|null>(null),[replacement,setReplacement]=useState("default");
 useEffect(()=>{setPlan(null);setReplacement("default");if(!completed)return;let live=true;
  void apiRequest<CancelPlan>("/api/business/hr/leave-requests/"+completed.batchId+"/cancel-plan?dates="+completed.date).then(x=>{if(live)setPlan(x)}).catch(e=>{if(live)setError(e instanceof Error?e.message:"讀取銷假後的排班失敗")});
  return ()=>{live=false};},[completed?.batchId,completed?.date]);
 const [approvalItems,setApprovalItems]=useState<LeaveApproval[]>([]);
 const [createdBatchId,setCreatedBatchId]=useState<string|null>(null),[uploadedCount,setUploadedCount]=useState(0);
 const [previews,setPreviews]=useState<string[]>([]);
 // 補 either spends the comp balance or is an advance on a named national holiday (BD-060 #29).
 const [holidays,setHolidays]=useState<{date:string;name:string}[]>([]),[advanceDate,setAdvanceDate]=useState("");
 const {confirm,confirmationDialog}=useConfirmation();
 const writing=useRef(false);
 useUnsavedChangesGuard({active:given!==null,blocked:busy});
 useEffect(()=>{const urls=files.map(file=>URL.createObjectURL(file));setPreviews(urls);return()=>urls.forEach(url=>URL.revokeObjectURL(url));},[files]);
 useEffect(()=>{if(given){setFrom(initialDate??taipeiToday());setTo(initialDate??taipeiToday());setWholeDay(given.employment_type==="full");setManualMinutes(false);setTypeId(types.find(x=>x.id===initialTypeId&&x.is_active!==0)?.id??types.find(x=>x.is_active!==0&&x.code!=="國")?.id??0);setError("");setApprovalItems([]);setFiles([]);setCreatedBatchId(null);setUploadedCount(0);setCancelReason("");setAdvanceDate("")}},[given,initialDate,initialTypeId,types]);
 useEffect(()=>{if(types.find(x=>x.id===typeId)?.code==='產')setWholeDay(true);},[typeId,types]);
 const type=types.find(x=>x.id===typeId),isComp=type?.code==="補";
 // 待施行的法規修正：事件日期在施行日以後才用新天數；施行日期空著照舊。育兒假施行前不列出。
 const legal=type?statutoryLeaveRule({code:type.code,quotaDays:type.quota_days??null,eventQuotaOptions:type.event_quota_options??null},eventDate,type.legal_effective_date):null;
 const quotaOptions=legal?.eventQuotaOptions?legal.eventQuotaOptions.split(","):[];
 useEffect(()=>{if(quotaOptions.length&&!quotaOptions.includes(eventDays))setEventDays(quotaOptions[0]);},[quotaOptions.join(","),eventDays]);
 const offered=(x:LeaveTypeOption)=>x.is_active!==0&&x.code!=="國"&&(x.code!=="育"||newRuleApplies(x.legal_effective_date,from));
 useEffect(()=>{if(!isComp||holidays.length)return;const year=Number(from.slice(0,4));
  void Promise.all([year,year+1].map(y=>apiRequest<{date:string;name:string}[]>("/api/business/hr/settings/holidays?year="+y)))
   .then(x=>setHolidays(x.flat().sort((a,b)=>a.date.localeCompare(b.date)))).catch(()=>setHolidays([]))},[isComp,from,holidays.length]);
 async function cancelCompleted(e:FormEvent,approve:LeaveApproval[]=[]){
  e.preventDefault();if(!completed||!cancelReason.trim()||writing.current)return;
  const day=plan?.days.find(x=>x.date===completed.date);
  const approved=approve.length||await confirm({title:"確認銷假",description:completed.date+" 的正式假單將保留銷假紀錄，這一天的排班格會"+(replacement==="default"?(day?.restores?"還原為原排（"+day.defaultLabel+"）":"清空"):replacement==="blank"?"清空":"改為你選的內容")+"。",confirmLabel:"確認銷假",confirmTone:"danger"});
  if(!approved)return;
  writing.current=true;setBusy(true);setError("");
  const picked=replacement==="default"?[]:[replacement==="blank"?{date:completed.date,kind:null}:replacement.startsWith("shift:")?{date:completed.date,kind:"shift",shiftTypeId:Number(replacement.slice(6))}:{date:completed.date,kind:"off",offMark:replacement.slice(4)}];
  try{
   const response=await fetch("/api/business/hr/leave-requests/"+completed.batchId+"/cancel",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json","accept":"application/json"},
    body:JSON.stringify({dates:[completed.date],reason:cancelReason.trim(),replacements:picked,approve})});
   const envelope=await response.json() as {ok:boolean;error?:{code:string;message:string;items?:unknown[]}};
   if(!response.ok||!envelope.ok){
    const code=envelope.error?.code,details=envelope.error?.items??[];
    if(code==="HR_ROSTER_CONSECUTIVE"){setApprovalItems(details as LeaveApproval[]);setError("改排後會形成連六或兼職超時排班，請明確核准後重送。");return}
    if(code==="HR_ROSTER_VIOLATION")throw Error("改排後違反不可核准的規則："+details.map(x=>typeof x==="object"&&x!==null&&"message" in x?String(x.message):"").filter(Boolean).join("；"));
    throw Error(envelope.error?.message??"銷假失敗");
   }
   onSaved();onClose();
  }catch(err){setError(err instanceof Error?err.message:"銷假失敗")}
  finally{writing.current=false;setBusy(false)}
 }

 async function submit(e?:FormEvent,approve:LeaveApproval[]=[]){
  e?.preventDefault();if(!person||writing.current)return;writing.current=true;setBusy(true);setError("");
  try{
   if(type?.requires_reason&&!reason.trim())throw Error("事假請填事由");
   if(!wholeDay&&manualMinutes&&(!Number.isInteger(Number(minutes))||Number(minutes)<=0||Number(minutes)%30!==0))throw Error("時數請假須填正的 30 分鐘倍數");
   let batchId=createdBatchId;
   if(!batchId){
    const response=await fetch("/api/business/hr/leave-requests",{method:"POST",credentials:"same-origin",
     headers:{"content-type":"application/json","accept":"application/json"},
     body:JSON.stringify({employeeId:person.id,leaveTypeId:typeId,from,date:from,to:wholeDay?to:from,wholeDay,
       startTime:wholeDay||manualMinutes?undefined:startTime,endTime:wholeDay||manualMinutes?undefined:endTime,
       minutes:!wholeDay&&manualMinutes?Number(minutes):undefined,
       reason,payrollProtection:payrollProtection||null,eventDate:type?.quota_period==="event"?eventDate:undefined,
       eventQuotaDays:quotaOptions.length?Number(eventDays):undefined,advanceHolidayDate:isComp&&advanceDate?advanceDate:undefined,approve})});
    const envelope=await response.json() as {ok:boolean;data?:{batchId:string};error?:{code:string;message:string;items?:unknown[]}};
    if(!response.ok||!envelope.ok){
     const details=envelope.error?.items??[],code=envelope.error?.code;
     if(code==="HR_ROSTER_CONSECUTIVE"){
      setApprovalItems(details as LeaveApproval[]);
      setError("新增假單會形成連六或兼職超時排班，請明確核准後重送。");return;
     }
     if(code==="HR_ROSTER_VIOLATION"||code==="HR_LEAVE_QUOTA"||code==="HR_COMP_INSUFFICIENT"){
      const messages=details.map(x=>typeof x==="object"&&x!==null&&"message" in x?String(x.message):"").filter(Boolean);
      throw Error((code==="HR_LEAVE_QUOTA"?"假額度超限":code==="HR_COMP_INSUFFICIENT"?"補休不足":"排班違反不可核准的規則")+"："+messages.join("；"));
     }
     throw Error(envelope.error?.message??"假單儲存失敗");
    }
    const result=envelope.data;if(!result?.batchId)throw Error("伺服器沒有回傳假單編號");
    batchId=result.batchId;
    setCreatedBatchId(batchId);
    setApprovalItems([]);
   }
   for(let i=uploadedCount;i<files.length;i++){
    const blob=await resizeToJpeg(files[i],{maxSide:1600,quality:0.8,grayscale:gray});if(blob.size>1572864)throw Error("照片縮圖後仍超過 1.5 MB");
    const response=await fetch("/api/business/hr/leave-requests/"+batchId+"/attachments",{method:"POST",credentials:"same-origin",
      headers:{"content-type":"image/jpeg","x-grayscale":gray?"1":"0"},body:blob});
    if(!response.ok){const json=await response.json().catch(()=>({error:{message:"附檔儲存未設定"}}));throw Error(json?.error?.message??"附件上傳失敗")}
    setUploadedCount(i+1);
   }
   onSaved();onClose();
  }catch(e){setError(e instanceof Error?e.message:"假單儲存失敗")}finally{writing.current=false;setBusy(false)}
 }
 function close(){if(!busy){if(createdBatchId)onSaved();onClose();}}
 return <Dialog open={given!==null} title={completed?"假單／銷假":"請假單"}
  dismissible={!busy} onClose={close} size={completed?"small":"medium"} showCloseButton={false} footer={person?<div className="cy-dialog-action-row">
   <button type="button" className="cy-op-button" disabled={busy} onClick={completed?onClose:close}>{completed?"返回":createdBatchId?"略過附件並完成":"取消"}</button>
   <button type="submit" form={formId} className="cy-op-button primary" disabled={busy||!!completed&&!cancelReason.trim()}>{completed?"銷假":createdBatchId?"重試上傳剩餘附件":"送出假單"}</button>
  </div>:null}>
  {confirmationDialog}
  {person&&completed?<form id={formId} onKeyDown={enterAdvancesFields} className="cy-op-form hr-leave-cancel-form" onSubmit={e=>void cancelCompleted(e)}>
    <EntryFields columns={2} label="銷假" rows={[
     {label:"員工",content:<span>{person.employee_no}　{person.name}</span>},
     {label:"日期／假別",content:<span>{completed.date.replaceAll("-","/")}　{completed.code}　{(completed.minutes/60).toFixed(1)} 小時</span>},
     {label:"銷假原因",required:true,content:<textarea disabled={busy||!!createdBatchId} className="cy-sheet-input" value={cancelReason} onChange={e=>setCancelReason(e.target.value)}/>}
    ]}/>
    {plan?.days.length?<EntryFields columns={2} label="銷假後的排班" rows={[
     {label:"日期",content:<span>{completed.date.replaceAll("-","/")}</span>},
     {label:"改為",content:<select disabled={busy} className="cy-sheet-input" aria-label="銷假後這一天的排班" value={replacement} onChange={e=>setReplacement(e.target.value)}>
       <option value="default">{plan.days[0].restores?"原排："+plan.days[0].defaultLabel:"空白"}</option>
       {plan.shifts.map(x=><option key={x.id} value={"shift:"+x.id}>{x.name}</option>)}
       {plan.scheduleMode!=="none"?<option value="off:slash">例休日</option>:null}
       {plan.employmentType==="casual"?<option value="off:x">不用來</option>:null}
       {plan.days[0].restores?<option value="blank">空白</option>:null}
      </select>}
    ]}/>:null}
    {approvalItems.length?<div className="cy-op-panel" role="alert"><h4>排班需要主管核准</h4>
     {approvalItems.map((x,i)=><p key={i}>{x.startDate}～{x.endDate}：{x.suggestion}</p>)}
     <button type="button" className="cy-op-button primary" disabled={busy} onClick={e=>void cancelCompleted(e as unknown as FormEvent,approvalItems)}>核准並銷假</button></div>:null}
    {error?<p role="alert" className="cy-notice cy-notice-danger">{error}</p>:null}
  </form>:person?<form id={formId} onKeyDown={enterAdvancesFields} className="cy-op-form" onSubmit={e=>void submit(e)}>
   <EntryFields columns={2} label="請假單" rows={[
    {label:"員工",content:people?<select disabled={busy||!!createdBatchId} className="cy-sheet-input" value={person.id}
       onChange={e=>{const next=people.find(x=>x.id===Number(e.target.value));if(next){setPerson(next);setWholeDay(next.employment_type==="full")}}}>
       {people.map(x=><option key={x.id} value={x.id}>{x.employee_no} {x.name}</option>)}
      </select>:<span>{person.employee_no}　{person.name}（{person.employment_type==="full"?"正職":person.employment_type==="half"?"半職":"兼職"}）</span>},
    {label:"假別",required:true,content:<select disabled={busy||!!createdBatchId} className="cy-sheet-input" value={typeId} onChange={e=>setTypeId(Number(e.target.value))}>
       {types.filter(offered).map(x=><option key={x.id} value={x.id}>{x.code} {x.name}</option>)}
      </select>},
    ...(['事','病','院'].includes(type?.code??'')?[{label:'法定全勤保護事由',content:<select disabled={busy||!!createdBatchId} className="cy-sheet-input" value={payrollProtection} onChange={e=>setPayrollProtection(e.target.value)}><option value="">一般請假</option>{type?.code==='事'?<option value="family_care">依法親自照顧家庭成員</option>:<><option value="pregnancy_loss">妊娠未滿三個月流產未請產假</option><option value="pregnancy_rest">依法安胎休養</option></>}</select>}]:[]),
    {label:"請假日期",required:true,content:<DateInput disabled={busy||!!createdBatchId} density="regular" max="9999-12-31" className="cy-sheet-input" value={from} onChange={v=>{setFrom(v);if(!wholeDay)setTo(v)}}/>},
    ...(person.employment_type==="full"&&type?.code!=="產"?[{label:"整天請假",content:<CheckField disabled={busy||!!createdBatchId} label="整天請假（8 小時）" checked={wholeDay} onChange={e=>setWholeDay(e.target.checked)}/>}]:[]),
    ...(wholeDay?[{label:"結束日期",required:true,content:<DateInput disabled={busy||!!createdBatchId} density="regular" min={from} max="9999-12-31" className="cy-sheet-input" value={to} onChange={setTo}/>}]:[
      ...(person.employment_type!=="full"?[{label:"直接填分鐘",content:<CheckField disabled={busy||!!createdBatchId} label="沒有班別，輸入分鐘數" checked={manualMinutes} onChange={e=>setManualMinutes(e.target.checked)}/>}]:[]),
      ...(manualMinutes&&person.employment_type!=="full"?[
       {label:"請假時數（分鐘）",required:true,content:<input disabled={busy||!!createdBatchId} className="cy-sheet-input" type="number" min="30" step="30" value={minutes} onChange={e=>setMinutes(e.target.value)}/>}
      ]:[
       {label:"起始時間",content:<TimeInput disabled={busy||!!createdBatchId} className="cy-sheet-input" value={startTime} onChange={setStartTime}/>},
       {label:"結束時間",content:<TimeInput disabled={busy||!!createdBatchId} className="cy-sheet-input" value={endTime} onChange={setEndTime}/>}
      ])
    ]),
    ...(isComp?[{label:"補休來源",content:<select disabled={busy||!!createdBatchId} className="cy-sheet-input" value={advanceDate} onChange={e=>setAdvanceDate(e.target.value)}>
      <option value="">使用現有補休</option>
      {holidays.map(h=><option key={h.date} value={h.date}>預支 {h.date.replaceAll("-","/")} {h.name} 的補休</option>)}
     </select>}]:[]),
    ...(type?.requires_reason?[{label:"事由",required:true,content:<textarea disabled={busy||!!createdBatchId} className="cy-sheet-input" value={reason} onChange={e=>setReason(e.target.value)}/>}]:[]),
    ...(type?.quota_period==="event"?[{label:type.code==="育"?"子女出生日":type.code==="產"?"分娩或流產日":"事件日期",required:true,content:<DateInput disabled={busy||!!createdBatchId} density="regular" max="9999-12-31" className="cy-sheet-input" value={eventDate} onChange={setEventDate}/>}]:[]),
    ...(quotaOptions.length?[{label:"本次天數",content:<select disabled={busy||!!createdBatchId} className="cy-sheet-input" value={eventDays} onChange={e=>setEventDays(e.target.value)}>
      {quotaOptions.map(x=><option key={x}>{x}</option>)}
     </select>}]:[]),
    ...(type?.accepts_proof?[
      {label:"證明照片（最多 3 張）",content:<input className="cy-sheet-input" disabled={busy||uploadedCount>0} type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={e=>setFiles(Array.from(e.target.files??[]).slice(0,3))}/>},
      {label:"黑白縮圖",content:<CheckField disabled={busy} label="轉為黑白" checked={gray} onChange={e=>setGray(e.target.checked)}/>}
    ]:[])
   ]}/>
   <p>預計請假 {(wholeDay&&to!==from?from+"～"+to:from).replaceAll("-","/")}，假別：{type?.name??"尚未選擇"}。{wholeDay?"所選有效日期的排班格會同步改為假別，例休日及國定假日依規則跳過。":manualMinutes?"無班別日期依填寫的分鐘數請假；已有班別的日期須改用起訖時間。":"部分時數的班別維持不變。"}送出會檢查假額、補休與排班規則。</p>
   {type?.accepts_proof&&previews.length?<div className="hr-cell-choices" aria-label="證明照片預覽">
    {previews.map((url,i)=><img key={url} src={url} alt={"證明照片 "+(i+1)} width={96} height={96} style={{objectFit:"cover"}}/>)}
   </div>:null}
   {createdBatchId?<p role="status">正式假單已建立。若附件上傳失敗，可以重試上傳，或略過附件完成。</p>:null}
   {approvalItems.length?<div className="cy-op-panel" role="alert"><h4>排班需要主管核准</h4>
    {approvalItems.map((x,i)=><p key={i}>{x.startDate}～{x.endDate}：{x.suggestion}</p>)}
    <button type="button" className="cy-op-button primary" disabled={busy} onClick={async()=>{
     const accepted=await confirm({title:"核准連六／兼職超時",description:"確認以主管身分核准以上排班，並建立正式假單？",confirmLabel:"核准並送出",confirmTone:"danger"});
     if(accepted)void submit(undefined,approvalItems);
    }}>核准並送出假單</button></div>:null}
   {error?<p role="alert" className="cy-notice cy-notice-danger">{error}</p>:null}
  </form>:null}
 </Dialog>;
}

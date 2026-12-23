import {CompactTable} from "../../ui/data/CompactTable";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {MonthPicker} from "../../ui/forms/MonthPicker";
import {DataViewToolbar} from '../../ui/data/DataViewToolbar';
import {StatusChip} from '../../ui/primitives/StatusChip';
import {useLatestRequest} from '../../ui/foundation/useLatestRequest';
import {useUnsavedChangesGuard} from '../../ui/foundation/useUnsavedChangesGuard';
import { DateInput } from "../../ui/forms/DateInput";
import {EntryFields} from "../../ui/forms/EntryFields";
import {useCallback,useEffect,useId,useRef,useState} from "react";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {RowActions,RowActionSlot,rowActionsWidth} from "../../ui/actions/RowActions";
import {apiRequest} from "../../api/client";
import {taipeiToday} from "../../../shared/erp-query-history";
import {HrLeaveDialog,type LeaveTypeOption,type LeavePerson,type CompletedLeaveInfo} from "./HrLeaveDialog";
import {Dialog} from "../../ui/overlays/Dialog";
import {enterAdvancesFields} from "../../ui/foundation/enter-advance";
import "./hr-phase2b.css";
type Advance={holidayDate:string;holidayName:string;outstandingMinutes:number};
type Credit={id:number;kind:"overtime"|"holiday"|"grant";minutes:number;remainingMinutes:number;issuedOn:string;expiresOn:string;expired:boolean;expiringSoon:boolean;holidayName?:string|null};
type Comp={balanceMinutes:number;advanceMinutes:number;advances:Advance[];credits:Credit[]};
type Sum={employeeNo:string;name:string;id:number;storeId:number;employmentType:"full"|"half"|"casual";annualRemainingMinutes:number;used:Record<string,number>;pending:number;comp:Comp};
type Summary={year:number;types:LeaveTypeOption[];employees:Sum[]};
type Entry={payroll_protection?:string|null;id:number;batch_id:string;work_date:string;start_time:string|null;end_time:string|null;minutes:number;whole_day:number;reason:string;cancelled_at:string|null;cancel_reason:string|null;leave_type_id:number;advance_holiday_name:string|null;attachmentCount:number;attachmentIds:number[]};
type Annual={id:number;periodStart:string;periodEnd:string;entitledMinutes:number;carriedInDays:number;remainingMinutes:number;expiredUnpaidMinutes:number;notifiedOn:string|null;partTime:boolean;overridden:boolean;basis:string|null};
type Detail={closedMonths?:string[];records:Entry[];pending:{work_date:string;leave_type_id:number}[];types:LeaveTypeOption[];annual:Annual[];comp:Comp};
const MAIN=["特","事","病","補"];
const hrs=(minutes:number)=>(Math.round(minutes/30)/2).toFixed(1);
const ymd=(x:string)=>x.replaceAll("-","/");
/** Full-time leave reads in days (8 hours); part-time in hours. */
const amount=(minutes:number,partTime:boolean)=>partTime?hrs(minutes)+" 小時":(minutes/480).toFixed(minutes%240?2:1).replace(/\.0+$/,"")+" 天";
const source=(c:Credit)=>c.kind==="overtime"?"加班 "+ymd(c.issuedOn):c.kind==="holiday"?"國定假日 "+(c.holidayName??"")+" "+ymd(c.issuedOn):"管理員給予 "+ymd(c.issuedOn);
const quota=(minutes:number,code:string,types:LeaveTypeOption[])=>{
 const type=types.find(x=>x.code===code),limit=type?.quota_days;
 const period={calendar_year:"年",month:"月",event:"次",two_years:"兩年"}[type?.quota_period??""]??"";
 return hrs(minutes)+(limit!=null?" / "+(limit*8)+(period?" "+period:""):"");
};
export function HrLeavePanel({initialEmployeeId}:{initialEmployeeId?:number|null}={}){
 const compact=useCompactLayout();
 const grantFormId=useId(),adjustFormId=useId(),protectionFormId=useId();
 const [year,setYear]=useState(Number(taipeiToday().slice(0,4))),[store,setStore]=useState(""),[stores,setStores]=useState<{id:number;name:string}[]>([]);
 const [summary,setSummary]=useState<Summary|null>(null),[person,setPerson]=useState<LeavePerson|null>(null),[detail,setDetail]=useState<Detail|null>(null);
 const [request,setRequest]=useState<{person:LeavePerson|null;choose?:boolean;date?:string;typeId?:number;completed?:CompletedLeaveInfo|null}|null>(null);
 const [viewAttachmentIds,setViewAttachmentIds]=useState<number[]|null>(null);
 const [error,setError]=useState(""),[loading,setLoading]=useState(false),[noteDate,setNoteDate]=useState(taipeiToday());
 const [grantOpen,setGrantOpen]=useState(false),[grantKind,setGrantKind]=useState<"holiday"|"grant">("holiday"),[grantHours,setGrantHours]=useState("8"),[holidayDate,setHolidayDate]=useState("");
 const [holidays,setHolidays]=useState<{date:string;name:string}[]>([]);
 const [adjust,setAdjust]=useState<Annual|null>(null),[adjustHours,setAdjustHours]=useState("");
 const [protectionEntry,setProtectionEntry]=useState<Entry|null>(null),[protection,setProtection]=useState(''),[protectionReason,setProtectionReason]=useState('');
 const [printYear,setPrintYear]=useState<Annual|null>(null);
 const [mutationBusy,setMutationBusy]=useState(false),[mutationError,setMutationError]=useState('');
 const writing=useRef(false),listRequest=useLatestRequest(year+'|'+store),detailRequest=useLatestRequest(person?.id+'|'+year);
 useUnsavedChangesGuard({active:grantOpen||adjust!==null||protectionEntry!==null,blocked:mutationBusy});

 useEffect(()=>{void apiRequest<{id:number;name:string}[]>("/api/business/hr/settings/stores").then(setStores).catch(()=>{})},[]);
 useEffect(()=>{let active=true;void Promise.all([year-1,year,year+1].map(y=>apiRequest<{date:string;name:string}[]>("/api/business/hr/settings/holidays?year="+y)))
  .then(x=>{if(active)setHolidays(x.flat().sort((a,b)=>a.date.localeCompare(b.date)))}).catch(()=>{if(active)setHolidays([])});return()=>{active=false}},[year]);
 const refresh=useCallback(async()=>{const ticket=listRequest.begin();setLoading(true);setSummary(null);try{const result=await apiRequest<Summary>("/api/business/hr/leave/summary?year="+year+(store?"&storeId="+store:""));if(ticket.current()){setSummary(result);setError("")}}
  catch(e){if(ticket.current())setError(e instanceof Error?e.message:"無法讀取請假總表")}finally{if(ticket.current())setLoading(false)}},[year,store,listRequest]);
 const detailRefresh=useCallback(async()=>{const ticket=detailRequest.begin();if(!person){setDetail(null);return}setDetail(null);try{const result=await apiRequest<Detail>("/api/business/hr/employees/"+person.id+"/leave?year="+year);if(ticket.current()){setDetail(result);setError("")}}
  catch(e){if(ticket.current())setError(e instanceof Error?e.message:"無法讀取假單")}},[person,year,detailRequest]);

 useEffect(()=>{void refresh()},[refresh]);useEffect(()=>{void detailRefresh()},[detailRefresh]);
 useEffect(()=>{if(initialEmployeeId==null||!summary)return;const match=summary.employees.find(x=>x.id===initialEmployeeId);
  if(match)setPerson({id:match.id,employee_no:match.employeeNo,name:match.name,employment_type:match.employmentType})},[initialEmployeeId,summary]);
 const people:LeavePerson[]=(summary?.employees??[]).map(x=>({id:x.id,name:x.name,employee_no:x.employeeNo,employment_type:x.employmentType}));
 const partTime=person?.employment_type!=="full";
 const act=async(work:()=>Promise<unknown>,fallback:string)=>{
  if(writing.current)return false;writing.current=true;setMutationBusy(true);setMutationError('');
  try{await work();await Promise.all([refresh(),detailRefresh()]);return true}
  catch(e){const message=e instanceof Error?e.message:fallback;setError(message);setMutationError(message);return false}
  finally{writing.current=false;setMutationBusy(false)}
 };
 async function submitGrant(){
  if(!person)return;
  const saved=await act(()=>apiRequest("/api/business/hr/employees/"+person.id+"/comp-time",{method:"POST",json:{kind:grantKind,minutes:Math.round(Number(grantHours)*60),holidayDate:grantKind==="holiday"?holidayDate:undefined}}),"給予補休失敗");
  if(saved)setGrantOpen(false);
 }
 async function submitAdjust(){
  if(!adjust)return;
  const saved=await act(()=>apiRequest("/api/business/hr/annual-leave-years/"+adjust.id+"/entitlement",{method:"PATCH",json:{minutes:adjustHours.trim()===""?null:Math.round(Number(adjustHours)*60)}}),"調整失敗");
  if(saved)setAdjust(null);
 }
 async function saveProtection(){if(!protectionEntry)return;const saved=await act(()=>apiRequest('/api/business/hr/payroll/leave-protection',{method:'POST',json:{recordId:protectionEntry.id,expectedProtection:protectionEntry.payroll_protection??null,protection:protection||null,reason:protectionReason}}),'全勤保護設定失敗');if(saved)setProtectionEntry(null);}
 function printNotice(){document.body.classList.add("hr-printing-notice");window.addEventListener("afterprint",()=>document.body.classList.remove("hr-printing-notice"),{once:true});window.print()}
 const [search,setSearch]=useState(""),[recordQuery,setRecordQuery]=useState(""),[recordStatus,setRecordStatus]=useState("active");
 const shownPeople=(summary?.employees??[]).filter(e=>!search.trim()||(e.employeeNo+" "+e.name).includes(search.trim()));
 const shownRecords=(detail?.records??[]).filter(x=>(recordStatus==="all"||(recordStatus==="cancelled"?!!x.cancelled_at:!x.cancelled_at))&&(!recordQuery.trim()||(x.work_date+" "+x.reason+" "+detail?.types.find(t=>t.id===x.leave_type_id)?.name).includes(recordQuery.trim())));
 const isClosed=(d:string)=>detail?.closedMonths?.includes(d.slice(0,7))===true;
 /** 桌機表格與手機緊密表格共用。 */
 const typeName=(x:Entry)=>detail?.types.find(t=>t.id===x.leave_type_id)?.name;
 const recordActions=(x:Entry)=>person?<RowActions>
       {x.attachmentCount?<IconButton variant="table" icon={Icons.eye} label={`查看請假證明 ${x.attachmentCount} 張`} onClick={()=>setViewAttachmentIds(x.attachmentIds)}/>:<RowActionSlot/>}
       {!x.cancelled_at&&['事','病','院'].includes(detail?.types.find(t=>t.id===x.leave_type_id)?.code??'')?<IconButton variant="table" icon={Icons.verify} label="全勤保護" disabled={mutationBusy} onClick={()=>{setMutationError('');setProtectionEntry(x);setProtection(x.payroll_protection??'');setProtectionReason('');}}/>:<RowActionSlot/>}
       {!x.cancelled_at?<IconButton variant="table" icon={Icons.cancel} tone="danger" label="銷假" tooltip="銷假" disabled={mutationBusy||isClosed(x.work_date)} onClick={()=>setRequest({person,completed:{batchId:x.batch_id,date:x.work_date,code:detail?.types.find(t=>t.id===x.leave_type_id)?.code??'',minutes:x.minutes}})}/>:<RowActionSlot/>}
      </RowActions>:null;
 const recordState=(x:Entry)=><><StatusChip tone={x.cancelled_at?'neutral':'success'}>{x.cancelled_at?'已銷假':'有效'}</StatusChip>{isClosed(x.work_date)?<> <StatusChip tone="success">已月結</StatusChip></>:null}</>;
 const creditActions=(x:Credit)=><RowActions>
       {x.remainingMinutes>0?<IconButton variant="table" icon={Icons.calendar} label="再延一個月" disabled={mutationBusy} onClick={()=>void act(()=>apiRequest('/api/business/hr/comp-time/'+(x.kind==='overtime'?'overtime/'+x.id:'grant/'+(x.id-100000000))+'/extend',{method:'POST'}),'延期失敗')}/>:<RowActionSlot/>}
       {x.kind==='overtime'&&x.expired&&x.remainingMinutes>0?<IconButton variant="table" icon={Icons.money} label="轉加班費" disabled={mutationBusy} onClick={()=>void act(()=>apiRequest('/api/business/hr/comp-time/overtime/'+x.id+'/settle',{method:'POST'}),'結清失敗')}/>:<RowActionSlot/>}
      </RowActions>;
 const creditState=(x:Credit)=><StatusChip tone={x.expired?'danger':x.expiringSoon?'warning':'neutral'}>{x.expired?'已到期':x.expiringSoon?'快到期':'可使用'}</StatusChip>;
 const adjustButton=(x:Annual)=><button type="button" className="cy-op-button compact soft" title={basisText(x)} onClick={()=>{setMutationError('');setAdjust(x);setAdjustHours(x.overridden?hrs(x.entitledMinutes):"")}}>{x.overridden?"已調整":"依工時比例"}</button>;
 const noticeButton=(x:Annual)=><button type="button" className="cy-op-button compact" onClick={()=>setPrintYear(x)}>列印通知</button>;
 const otherUsed=(e:Sum)=>hrs(Object.entries(e.used).filter(([k])=>!MAIN.includes(k)).reduce((n,[,v])=>n+v,0));
 const pick=(e:Sum)=>{if(mutationBusy)return;setPerson(people.find(x=>x.id===e.id)!);setDetail(null)};
 const shownCredits=(detail?.comp.credits??[]).filter(x=>x.remainingMinutes>0||!x.expired);
 const owed=detail?.comp.advances.filter(a=>a.outstandingMinutes>0)??[];
 return <section className="cy-op-module cy-hr-leave">
  <DataViewToolbar searchValue={search} onSearchChange={setSearch} searchLabel="搜尋請假員工" searchPlaceholder="員工編號、姓名"
   beforeSearch={<MonthPicker precision="year" value={String(year)} disabled={mutationBusy} onChange={v=>{setDetail(null);setYear(Number(v))}}/>}
   filters={<select aria-label="請假門市" disabled={mutationBusy} className="cy-op-input" value={store} onChange={e=>{setPerson(null);setDetail(null);setStore(e.target.value)}}><option value="">全部門市</option>{stores.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}
   activeFilterCount={Number(Boolean(store))} resultSummary={`顯示 ${shownPeople.length}／${summary?.employees.length??0} 人`}
   actions={<button type="button" className="cy-op-button primary" disabled={mutationBusy||!people.length} onClick={()=>setRequest({person:person??people[0],choose:true})}>＋ 請假</button>}/>

  {error?<p role="alert" className="cy-notice cy-notice-danger">{error}</p>:null}
  <div className="cy-md cy-hr-leave-md" data-pane={person?"detail":"list"}>
   <div className="cy-op-panel cy-md-list"><h3>{year} 年請假總表</h3>
    {compact?<CompactTable label="請假總表" empty="" columns={[{key:"name",label:"員工"},{key:"pending",label:"待補",width:42,align:"center"},{key:"annual",label:"特休剩餘",width:72},{key:"comp",label:"補休餘額",width:72}]}
     rows={shownPeople.map(e=>({key:e.id,label:e.name,onSelect:()=>pick(e),cells:{name:<strong>{e.name}</strong>,pending:e.pending?<strong className="hr-leave-pending">{e.pending}</strong>:"—",annual:amount(e.annualRemainingMinutes,e.employmentType!=="full"),comp:hrs(e.comp.balanceMinutes)+" 小時"},
      details:[{label:"編號",value:e.employeeNo},...MAIN.map(c=>({label:c+"（時）",value:quota(e.used[c]??0,c,summary!.types)})),{label:"其他",value:otherUsed(e)},{label:"預支補休",value:e.comp.advanceMinutes?hrs(e.comp.advanceMinutes)+" 小時":null}]}))}/>
    :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt hr-leave-summary"><thead><tr><th>員工</th>{MAIN.map(c=><th key={c}>{c}（時）</th>)}<th>其他</th><th>待補假單</th><th>特休剩餘</th><th>補休餘額</th></tr></thead><tbody>
     {shownPeople.map(e=><tr key={e.id} className={"hr-leave-row"+(person?.id===e.id?" active":"")} onClick={()=>pick(e)}>
      <td data-label="員工" data-priority="title" role="rowheader">{e.employeeNo} {e.name}</td>
      {MAIN.map(c=><td key={c} data-label={c+"（時）"}>{quota(e.used[c]??0,c,summary!.types)}</td>)}
      <td data-label="其他假別" title={summary!.types.filter(t=>!MAIN.includes(t.code)&&(e.used[t.code]??0)>0).map(t=>t.name+" "+hrs(e.used[t.code])+" 小時").join("、")}>{otherUsed(e)}</td>
      <td data-label="待補假單">{e.pending?<strong className="hr-leave-pending">{e.pending}</strong>:"—"}</td>
      <td data-label="特休剩餘">{amount(e.annualRemainingMinutes,e.employmentType!=="full")}</td>
      <td data-label="補休餘額">{hrs(e.comp.balanceMinutes)} 小時{e.comp.advanceMinutes?<small className="hr-leave-advance">預支 {hrs(e.comp.advanceMinutes)}</small>:null}</td>
     </tr>)}</tbody></table></div>}
    {loading?<p className="cy-op-empty">資料讀取中…</p>:summary&&!summary.employees.length?<p className="cy-op-empty">沒有員工。</p>:null}
   </div>
   {person?<div className="cy-op-panel cy-md-detail">
     <button type="button" className="cy-op-button quiet cy-md-back" onClick={()=>setPerson(null)}>← 請假總表</button>
     <div className="cy-record-header"><h3>{person.employee_no} {person.name}　{year} 年</h3>
      <button type="button" className="cy-op-button primary" onClick={()=>setRequest({person})}>＋ 請假</button></div>
     {detail?.pending.length?<><h4>待補假單</h4><div className="hr-cell-choices">{detail.pending.map(x=><button type="button" key={x.work_date} disabled={isClosed(x.work_date)} className="cy-op-button hr-leave-pending-title"
      onClick={()=>setRequest({person,date:x.work_date,typeId:x.leave_type_id})}>{ymd(x.work_date)} {detail.types.find(t=>t.id===x.leave_type_id)?.code} 補假單</button>)}</div></>:null}
     <h4>假單</h4>
     <DataViewToolbar searchValue={recordQuery} onSearchChange={setRecordQuery} searchLabel="搜尋假單" searchPlaceholder="日期、假別、事由"
      filters={<select aria-label="假單狀態" className="cy-op-input" value={recordStatus} onChange={e=>setRecordStatus(e.target.value)}><option value="active">有效假單</option><option value="cancelled">已銷假</option><option value="all">全部假單</option></select>}
      activeFilterCount={Number(recordStatus!=='active')} resultSummary={`${shownRecords.length} 筆`}/>
     {compact?<CompactTable label="假單" empty="" columns={[{key:"date",label:"日期",width:50},{key:"type",label:"假別"},{key:"time",label:"時段",width:94},{key:"hours",label:"時數",width:62,align:"right"}]}
      rows={shownRecords.map(x=>({key:x.id,label:ymd(x.work_date)+" "+(typeName(x)??""),cells:{date:ymd(x.work_date).slice(5),type:typeName(x),time:x.whole_day?"整天":x.start_time&&x.end_time?x.start_time+"–"+x.end_time:"依分鐘",hours:hrs(x.minutes)+" 小時"},
       actions:<>{recordState(x)}{recordActions(x)}</>,
       details:[{label:"事由",wide:true,value:x.reason},{label:"全勤",wide:true,value:x.payroll_protection?"法定全勤保護":null},{label:"預支",wide:true,value:x.advance_holiday_name},{label:"銷假原因",wide:true,value:x.cancelled_at?x.cancel_reason:null}]}))}/>
    :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt" aria-label="假單"><colgroup><col span={6}/><col style={{width:rowActionsWidth(3)}}/></colgroup><thead><tr><th>日期</th><th>時段</th><th>假別</th><th>時數</th><th>事由／預支</th><th>狀態</th><th className="cy-status-head">操作</th></tr></thead><tbody>
     {shownRecords.map(x=><tr key={x.id}>
      <td data-label="日期" data-priority="title" className="cy-nowrap">{ymd(x.work_date)}</td><td data-label="時段">{x.whole_day?'整天':x.start_time&&x.end_time?x.start_time+'–'+x.end_time:'依分鐘請假'}</td>
      <td data-label="假別">{typeName(x)}</td><td data-label="時數">{hrs(x.minutes)} 小時</td>
      <td data-label="事由／預支">{x.reason||'—'}{x.payroll_protection?<small>法定全勤保護</small>:null}{x.advance_holiday_name?<div>預支 {x.advance_holiday_name}</div>:null}</td>
      <td data-label="狀態">{recordState(x)}{x.cancelled_at?<small>{x.cancel_reason}</small>:null}</td>
      <td data-label="操作" data-priority="wide">{recordActions(x)}</td>
     </tr>)}</tbody></table></div>}
     {detail&&!shownRecords.length?<p className="cy-op-empty">沒有符合條件的假單。</p>:null}
     <h4>特休年度</h4>
     {compact?<CompactTable label="特休年度" columns={[{key:"year",label:"特休年度"},{key:"given",label:"應給",width:70,align:"right"},{key:"left",label:"剩餘",width:70,align:"right"},{key:"unused",label:"到期未休",width:70,align:"right"}]}
      rows={(detail?.annual??[]).map(x=>({key:x.periodStart,label:ymd(x.periodStart),cells:{year:<>{ymd(x.periodStart)}～<br/>{ymd(x.periodEnd)}</>,given:amount(x.entitledMinutes,partTime),left:amount(x.remainingMinutes,partTime),unused:x.expiredUnpaidMinutes?amount(x.expiredUnpaidMinutes,partTime):"—"},
       actions:<><span className="cy-ct-step">書面通知 {x.notifiedOn?ymd(x.notifiedOn):"未通知"}</span><span className="cy-ct-ops">{x.partTime?adjustButton(x):null}{noticeButton(x)}</span></>,details:[{label:"遞延進來",value:x.carriedInDays?amount(x.carriedInDays*480,partTime):null}]}))}/>
    :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt"><thead><tr><th>特休年度</th><th>應給</th><th>遞延進來</th><th>剩餘</th><th>到期未休</th><th>書面通知</th></tr></thead><tbody>
      {detail?.annual.map(x=><tr key={x.periodStart}><td data-label="特休年度" data-priority="title">{ymd(x.periodStart)}～{ymd(x.periodEnd)}</td>
       <td data-label="應給">{amount(x.entitledMinutes,partTime)}{x.partTime?adjustButton(x):null}</td>
       <td data-label="遞延進來">{amount(x.carriedInDays*480,partTime)}</td><td data-label="剩餘">{amount(x.remainingMinutes,partTime)}</td><td data-label="到期未休">{x.expiredUnpaidMinutes?amount(x.expiredUnpaidMinutes,partTime):"—"}</td>
       <td data-label="書面通知">{noticeButton(x)} <small>{x.notifiedOn?ymd(x.notifiedOn):"未通知"}</small></td></tr>)}</tbody></table></div>}
     <div className="cy-hr-leave-comp-head">
      <h4>補休帳戶</h4>
      <button type="button" className="cy-op-button" onClick={()=>{setGrantKind("holiday");setHolidayDate(owed[0]?.holidayDate??"");setGrantHours(partTime?"4":"8");setMutationError('');setGrantOpen(true)}}>＋ 給予補休</button>
     </div>
     <p>餘額 <strong>{hrs(detail?.comp.balanceMinutes??0)} 小時</strong></p>
     {owed.length?compact?<CompactTable label="預支國定假日" columns={[{key:"name",label:"預支國定假日"},{key:"date",label:"日期",width:94},{key:"left",label:"待抵銷",width:70,align:"right"}]}
      rows={owed.map(a=>({key:a.holidayDate,label:a.holidayName,cells:{name:a.holidayName,date:ymd(a.holidayDate),left:hrs(a.outstandingMinutes)+" 小時"}}))}/>
    :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt"><thead><tr><th>預支國定假日</th><th>日期</th><th>待抵銷時數</th></tr></thead><tbody>{owed.map(a=><tr key={a.holidayDate}><td data-label="預支來源" data-priority="title">{a.holidayName}</td><td data-label="日期" className="cy-nowrap">{ymd(a.holidayDate)}</td><td data-label="待抵銷">{hrs(a.outstandingMinutes)} 小時</td></tr>)}</tbody></table></div>:null}
     {compact?<CompactTable label="補休帳戶" empty="" columns={[{key:"from",label:"來源"},{key:"until",label:"到期日期",width:94},{key:"given",label:"原始",width:44,align:"right"},{key:"left",label:"剩餘",width:44,align:"right"}]}
      rows={shownCredits.map(x=>({key:x.kind+x.id,label:source(x),cells:{from:source(x),until:ymd(x.expiresOn),given:hrs(x.minutes),left:hrs(x.remainingMinutes)},actions:<>{creditState(x)}{creditActions(x)}</>}))}/>
    :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt" aria-label="補休帳戶"><colgroup><col span={6}/><col style={{width:rowActionsWidth(2)}}/></colgroup><thead><tr><th>來源</th><th>給予日期</th><th>到期日期</th><th>原始時數</th><th>剩餘時數</th><th>狀態</th><th className="cy-status-head">操作</th></tr></thead><tbody>
     {shownCredits.map(x=><tr key={x.kind+x.id}>
      <td data-label="來源" data-priority="title">{source(x)}</td><td data-label="給予日期" className="cy-nowrap">{ymd(x.issuedOn)}</td><td data-label="到期日期" className="cy-nowrap">{ymd(x.expiresOn)}</td>
      <td data-label="原始時數">{hrs(x.minutes)}</td><td data-label="剩餘時數">{hrs(x.remainingMinutes)}</td>
      <td data-label="狀態">{creditState(x)}</td>
      <td data-label="操作">{creditActions(x)}</td>
     </tr>)}</tbody></table></div>}
     {detail&&!detail.comp.credits.some(x=>x.remainingMinutes>0||!x.expired)?<p className="cy-op-empty">目前沒有補休時數。</p>:null}
   </div>:null}
  </div>
  <Dialog showCloseButton={false} dismissible={!mutationBusy} open={grantOpen} title="給予補休" onClose={()=>setGrantOpen(false)} size="small"
   footer={<div className="cy-dialog-action-row"><button disabled={mutationBusy} type="button" className="cy-op-button" onClick={()=>setGrantOpen(false)}>取消</button>
    <button type="submit" form={grantFormId} disabled={mutationBusy} className="cy-op-button primary">給予</button></div>}>
   <form id={grantFormId} onKeyDown={enterAdvancesFields} className="cy-op-form" onSubmit={e=>{e.preventDefault();void submitGrant()}}>
    <EntryFields columns={2} label="給予補休" rows={[
      {label:"來源",content:<select disabled={mutationBusy} className="cy-sheet-input" value={grantKind} onChange={e=>setGrantKind(e.target.value as "holiday"|"grant")}>
        <option value="holiday">國定假日</option><option value="grant">管理員給予</option></select>},
      ...(grantKind==="holiday"?[{label:"國定假日",required:true,content:<select disabled={mutationBusy} className="cy-sheet-input" value={holidayDate} onChange={e=>setHolidayDate(e.target.value)}>
        <option value="">請選擇</option>{holidays.map(h=><option key={h.date} value={h.date}>{ymd(h.date)} {h.name}{owed.some(a=>a.holidayDate===h.date)?"（有預支）":""}</option>)}
       </select>}]:[]),
      {label:"時數（0.5 小時為單位）",required:true,content:<input disabled={mutationBusy} className="cy-sheet-input" type="number" min=".5" step=".5" value={grantHours} onChange={e=>setGrantHours(e.target.value)}/>}
    ]}/>
    <p>補休在{grantKind==="holiday"?"國定假日當月":"給予當月"}的下個月底到期。</p>
    {mutationError?<p role="alert" className="cy-notice cy-notice-danger">{mutationError}</p>:null}
   </form>
  </Dialog>
  <Dialog showCloseButton={false} dismissible={!mutationBusy} open={adjust!==null} title="調整特休應給時數" onClose={()=>setAdjust(null)} size="small"
   footer={<div className="cy-dialog-action-row"><button disabled={mutationBusy} type="button" className="cy-op-button" onClick={()=>setAdjust(null)}>取消</button>
    <button type="submit" form={adjustFormId} disabled={mutationBusy} className="cy-op-button primary">儲存</button></div>}>
   <form id={adjustFormId} onKeyDown={enterAdvancesFields} className="cy-op-form" onSubmit={e=>{e.preventDefault();void submitAdjust()}}>
    <EntryFields columns={2} label="特休應給時數" rows={[
      {label:"特休年度",content:<span>{adjust?ymd(adjust.periodStart)+"～"+ymd(adjust.periodEnd)+"。"+basisText(adjust):""}</span>},
      {label:"應給時數",content:<input disabled={mutationBusy} className="cy-sheet-input" type="number" min="0" step=".5" value={adjustHours} onChange={e=>setAdjustHours(e.target.value)} placeholder="空白＝依出勤工時比例計算"/>}
    ]}/>
    {mutationError?<p role="alert" className="cy-notice cy-notice-danger">{mutationError}</p>:null}
   </form>
  </Dialog>
  <Dialog open={printYear!==null} title="特休書面通知" onClose={()=>setPrintYear(null)} size="large" showCloseButton={false}
   footer={<div className="cy-dialog-action-row no-print">
    <button type="button" className="cy-op-button" onClick={()=>setPrintYear(null)}>關閉</button>
    <button type="button" className="cy-op-button" onClick={printNotice}>列印</button>
    <button type="button" className="cy-op-button primary" onClick={()=>{const id=printYear?.id;setPrintYear(null);void act(()=>apiRequest("/api/business/hr/annual-leave-years/"+id+"/notice",{method:"PATCH",json:{notifiedOn:noteDate}}),"記錄失敗")}}>記錄已通知</button>
   </div>}>
   {printYear&&person?<div className="hr-leave-notice"><h1>特別休假書面通知</h1>
     <p>員工：{person.employee_no}　{person.name}</p>
     <p>特休年度：{ymd(printYear.periodStart)} 至 {ymd(printYear.periodEnd)}</p>
     <p>本年度特休：{amount(printYear.entitledMinutes,partTime)}　上年度遞延：{amount(printYear.carriedInDays*480,partTime)}</p>
     <p>合計可休：{amount(printYear.entitledMinutes+printYear.carriedInDays*480,partTime)}</p>
     <p>請於特休年度內排定休假；年度終結未休完的天數依勞動基準法第 38 條遞延或發給工資。</p>
     <p>通知日期：{ymd(noteDate)}</p><p className="hr-leave-signature">雇主（蓋章）：___________________</p><p>員工簽收：___________________　日期：___________________</p>
    </div>:null}
   <div className="no-print">
    <EntryFields columns={1} label="書面通知日期" rows={[{label:"通知日期",required:true,content:<DateInput max="9999-12-31" className="cy-sheet-input" value={noteDate} onChange={setNoteDate}/>}]}/>
   </div>
  </Dialog>
  <Dialog open={viewAttachmentIds!==null} title="請假證明" size="large" onClose={()=>setViewAttachmentIds(null)}>
   <div className="hr-leave-attachments">{viewAttachmentIds?.map((id,index)=><img src={"/api/business/hr/leave-attachments/"+id} alt={"請假證明 "+(index+1)} key={id} loading="lazy"/>)}</div>
  </Dialog>
  {protectionEntry?<Dialog open size="small" title="假單法定全勤保護" dismissible={!mutationBusy} showCloseButton={false} onClose={()=>setProtectionEntry(null)}
   footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={mutationBusy} onClick={()=>setProtectionEntry(null)}>取消</button>
    <button type="submit" form={protectionFormId} className="cy-op-button primary" disabled={mutationBusy||!protectionReason.trim()}>保存全勤保護</button></div>}>
   {mutationError?<p role="alert" className="cy-op-notice danger">{mutationError}</p>:null}
   <p>僅依已核對的法定事由設定，不變更請假時數。儲存後請重新計算尚未確認的薪資。</p>
   <form id={protectionFormId} className="cy-op-form" onKeyDown={enterAdvancesFields} onSubmit={e=>{e.preventDefault();void saveProtection();}}><EntryFields columns={2} label="全勤保護設定" rows={[
    {label:'法定事由',content:<select className="cy-sheet-input" disabled={mutationBusy} value={protection} onChange={e=>setProtection(e.target.value)}><option value="">一般假別規則</option>{detail?.types.find(t=>t.id===protectionEntry.leave_type_id)?.code==='事'?<option value="family_care">依法親自照顧家庭成員</option>:<><option value="pregnancy_loss">妊娠未滿三個月流產未請產假</option><option value="pregnancy_rest">安胎休養</option></>}</select>},
    {label:'核對原因',required:true,content:<input className="cy-sheet-input" disabled={mutationBusy} value={protectionReason} onChange={e=>setProtectionReason(e.target.value)}/>},
   ]}/></form>
  </Dialog>:null}
  <HrLeaveDialog person={request?.person??null} people={request?.choose?people:undefined} types={summary?.types??[]} initialDate={request?.date} initialTypeId={request?.typeId} completed={request?.completed}
   onClose={()=>setRequest(null)} onSaved={()=>{void refresh();void detailRefresh()}}/>
 </section>;
}
function basisText(x:Annual){
 if(x.overridden)return "已由超級管理員調整。";
 if(!x.basis)return "";
 const b=JSON.parse(x.basis) as {from:string;to:string;workedMinutes:number;fullMinutes:number};
 return "依 "+ymd(b.from)+"～"+ymd(b.to)+" 出勤 "+hrs(b.workedMinutes)+" 小時，占全時 "+hrs(b.fullMinutes)+" 小時的 "+Math.round(b.workedMinutes/b.fullMinutes*100)+"%。";
}

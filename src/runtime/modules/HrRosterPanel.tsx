import {formatDate} from "../../ui/foundation/format";
import {MAX_ROSTER_NOTES,MAX_ROSTER_NOTE_LENGTH,type RosterNoteItem} from "../../../shared/hr-roster-text";
import {MonthPicker} from "../../ui/forms/MonthPicker";
import {HrSettingsButton} from "./HrSettingsButton";
import {useSettingsSaved} from "./settings-events";
import {DataViewToolbar} from '../../ui/data/DataViewToolbar';
import {EntryTable} from '../../ui/forms/EntryTable';
import {Field,CheckField} from '../../ui/forms/Field';
import {useLatestRequest} from '../../ui/foundation/useLatestRequest';
import {useCallback,useEffect,useMemo,useRef,useState,type KeyboardEvent} from "react";
import {apiRequest} from "../../api/client";
import {taipeiToday} from "../../../shared/erp-query-history";
import {useUnsavedChangesGuard} from "../../ui/foundation/useUnsavedChangesGuard";
import {Dialog} from "../../ui/overlays/Dialog";
import {Stepper} from "../../ui/actions/Stepper";
import {IconButton} from "../../ui/actions/IconButton";
import {Icons} from "../../ui/actions/icons";
import {OverflowMenu} from "../../ui/mobile/OverflowMenu";
import {ReorderHandle} from "../../ui/actions/ReorderHandle";
import {enterAdvancesFields,enterAdvancesThenSubmits} from "../../ui/foundation/enter-advance";
import {EntryFields} from "../../ui/forms/EntryFields";
import {changedCellKeys,describeCell,cellKey,type ConfirmCell} from "../../../shared/hr-roster-confirm";
import {useConfirmation} from "../../ui/overlays/useConfirmation";
import {HrLeaveDialog,type LeavePerson,type LeaveTypeOption,type CompletedLeaveInfo} from "./HrLeaveDialog";
import {classifyRoster,type RosterDay,type RosterResult,type RosterViolation} from "../../../shared/hr-roster";
import {createRosterPrintSheet,rosterPrintTitle} from "./hr-roster-print";
import {StatusChip} from "../../ui/primitives/StatusChip";
import {HrMonthCloseButton} from "./HrMonthCloseButton";
import {rosterWeekdays,isRosterWeekend,rosterMonthDates,rosterDayClass} from "./hr-roster-view";
import "./hr-phase2a.css";
type Store={id:number;name:string;cycle_anchor_date:string;rules_template:string};
/** 每日門市人力 counts only the people who staff the store floor (user 2026-12-11). */
const STORE_STAFF_TITLES=new Set(["店長","門市"]);
type Staff={id:number;employee_no:string;name:string;job_title_id:number|null;job_title_name:string|null;roster_sort:number;employment_type:"full"|"half"|"casual";schedule_mode:"shift"|"hours"|"none";skip_roster_checks:number;hire_date?:string|null;termination_date?:string|null};
type Shift={id:number;code:string;name:string;is_active:number;normal_minutes:number};
type Leave={id:number;code:string;name:string;is_active:number};
type Cell={employee_id:number;work_date:string;kind:"shift"|"hours"|"off"|"leave";rest_label?:string|null;shift_type_id:number|null;leave_type_id:number|null;off_mark:string|null;hours:number|null;marker:string|null;note:string;store_support?:number};
type Change={employeeId:number;date:string;kind:"shift"|"hours"|"off"|"leave"|null;offMark?:string;shiftTypeId?:number;leaveTypeId?:number;hours?:number;startTime?:string;endTime?:string;marker?:string;note?:string;storeSupport?:boolean};
type Approval={employeeId:number;kind:"consecutive"|"over_eight";startDate:string;endDate:string;suggestion:string};
type Ro={classificationContext:{start:string;end:string;asOf:string;previousRegular:Record<string,string>};leaveForms:{employee_id:number;work_date:string;whole_day:number;minutes:number;code:string;batch_id:string}[];store:Store;month:string;bounds:{start:string;finish:string;first:string;end:string};employees:Staff[];shifts:Shift[];leaveTypes:Leave[];
 holidays:{date:string;name:string}[];days:Cell[];classification:Record<string,RosterResult>;staffing:Record<string,Record<string,number>>;actualHours:Record<string,Record<string,number>>;notes:string;rules:string;noteItems:RosterNoteItem[];legacyNotes:string;ruleDefault:string;employeeNotes:Record<string,string>;approvals:unknown[];open?:{violations:(RosterViolation&{employeeId:number})[];approvals:Approval[]};monthClose:{closed:boolean;closedAt:string|null;closedBy:string|null};confirmation:{confirmed:boolean;confirmedAt:string|null;confirmedBy:string|null};snapshot:ConfirmCell[]};
const ROOT="/api/business/hr",dayMs=86400000,weekdays=rosterWeekdays,monthDates=rosterMonthDates;
export function HrRosterPanel() {
 const [stores,setStores]=useState<Store[]>([]),[storeId,setStoreId]=useState(0),[month,setMonth]=useState(taipeiToday().slice(0,7));
 const thisMonth=taipeiToday().slice(0,7);
 const [data,setData]=useState<Ro|null>(null),[changes,setChanges]=useState<Record<string,Change>>({});
 const [rules,setRules]=useState("");
 const [noteItems,setNoteItems]=useState<RosterNoteItem[]>([]),[employeeNotes,setEmployeeNotes]=useState<Record<string,string>>({}),[loading,setLoading]=useState(false);
 const [error,setError]=useState(""),[notice,setNotice]=useState(""),[violations,setViolations]=useState<(RosterViolation&{employeeId:number})[]>([]);
 const [pending,setPending]=useState<Approval[]>([]);
 const [cell,setCell]=useState<{employeeId:number;date:string}|null>(null),[hours,setHours]=useState(""),[note,setNote]=useState(""),[showAllLeave,setShowAllLeave]=useState(false);
 const [staff,setStaff]=useState<Staff[]|null>(null);
 const [staffError,setStaffError]=useState("");
 const [choice,setChoice]=useState<(Pick<Change,"kind"> & Partial<Change>)|null>(null);
 const draggingStaff=useRef<number|null>(null);
 const [leaveDialogPerson,setLeaveDialogPerson]=useState<LeavePerson|null>(null);
 const [formalLeaveTypes,setFormalLeaveTypes]=useState<LeaveTypeOption[]>([]);
 const [leaveInitialDate,setLeaveInitialDate]=useState<string|undefined>(undefined);
 const [completedLeave,setCompletedLeave]=useState<CompletedLeaveInfo|null>(null);
 const {confirm,confirmationDialog}=useConfirmation();
 const [search,setSearch]=useState("");
 // 班表確認後：鎖定檢視 → 班表異動（編輯，不自動儲存）→ 填異動原因儲存或取消。
 const [amending,setAmending]=useState(false),[reasonOpen,setReasonOpen]=useState(false),[reason,setReason]=useState("");
 const amendMode=useRef(false),amendReason=useRef<string|null>(null);
 const setAmend=(on:boolean)=>{amendMode.current=on;setAmending(on)};
 const shownEmployees=(data?.employees??[]).filter(e=>!search.trim()||(e.employee_no+" "+e.name+" "+e.job_title_name).includes(search.trim()));
 const printTitle=useRef<HTMLHeadingElement>(null),printTable=useRef<HTMLTableElement>(null);
 useEffect(()=>{
  let sheet:HTMLElement|undefined;
  const clear=()=>{sheet?.remove();sheet=undefined};
  const prepare=()=>{
   clear();
   if(printTitle.current&&printTable.current&&!document.body.matches(".hr-printing-notice,.cy-cn-printing")){
    sheet=createRosterPrintSheet(printTitle.current,printTable.current);
   }
  };
  window.addEventListener("beforeprint",prepare);
  window.addEventListener("afterprint",clear);
  return ()=>{window.removeEventListener("beforeprint",prepare);window.removeEventListener("afterprint",clear);clear()};
 },[]);
 const rosterRequest=useLatestRequest(storeId+"|"+month),alertRequest=useLatestRequest(storeId+"|"+month);
 const saving=useRef(false);
 const [autoBusy,setAutoBusy]=useState(false);
 const live=useRef({data,changes,noteItems,employeeNotes,rules});
 const saveLane=useRef<Promise<boolean>|null>(null),saveAgain=useRef(false);
 const updateChanges=(next:Record<string,Change>)=>{live.current.changes=next;setChanges(next)};
 const updateNotes=(next:RosterNoteItem[])=>{live.current.noteItems=next;setNoteItems(next)};
 const updateRules=(next:string)=>{live.current.rules=next;setRules(next)};
 const updatePersonNotes=(next:Record<string,string>)=>{live.current.employeeNotes=next;setEmployeeNotes(next)};
 const updateData=(next:Ro|null)=>{live.current.data=next;setData(next)};
 const hasEdits=()=>{const x=live.current;return !!x.data&&(Object.keys(x.changes).length>0||x.rules!==x.data.rules||JSON.stringify(x.noteItems)!==JSON.stringify(x.data.noteItems)||JSON.stringify(x.employeeNotes)!==JSON.stringify(x.data.employeeNotes))};
 const dirty=Object.keys(changes).length>0||!!data&&(rules!==data.rules||JSON.stringify(noteItems)!==JSON.stringify(data.noteItems)||JSON.stringify(employeeNotes)!==JSON.stringify(data.employeeNotes));
 useUnsavedChangesGuard({active:dirty||staff!==null||cell!==null,blocked:loading||autoBusy,message:"排班尚未儲存，確定離開？"});
 const discard=async()=>{if(saveLane.current)await saveLane.current;if(hasEdits())await submit();return !hasEdits()||await confirm({title:"放棄未儲存的排班",description:"切換後，尚未儲存的排班會遺失。",confirmLabel:"放棄",cancelLabel:"繼續編輯",confirmTone:"danger"})};
 // Saved-roster violations show on load; a rejected save replaces them with what the server found in the edit.
 const saved=useMemo(()=>Object.entries(data?.classification??{}).flatMap(([id,r])=>r.violations.map(v=>({...v,employeeId:Number(id)}))),[data]);
 const shown=violations.length?violations:dirty?[]:saved;
 // 未確認的班表一定能存；要先處理的事項（可能跨月連過來）列在班表上方，只擋「班表確認」。
 const rejected=pending.length+violations.length>0;
 const todo=rejected?{violations,approvals:pending}:data?.open??{violations:[],approvals:[]};
 const past=saved.filter(v=>!todo.violations.some(x=>x.employeeId===v.employeeId&&x.code===v.code&&x.from===v.from));
 const nameOf=(id:number)=>data?.employees.find(e=>e.id===id)?.name??String(id);
 useEffect(()=>{void apiRequest<LeaveTypeOption[]>(ROOT+"/settings/leave-types").then(setFormalLeaveTypes).catch(()=>{});},[]);
 // Comp time reminders (BD-060 #27): credits about to expire or expired with hours left, and advances still owed.
 const [compAlerts,setCompAlerts]=useState<string[]>([]);
 useEffect(()=>{if(!storeId)return;const ticket=alertRequest.begin();void apiRequest<{employees:{name:string;comp:{advances:{holidayName:string;outstandingMinutes:number}[];credits:{remainingMinutes:number;expiresOn:string;expired:boolean;expiringSoon:boolean}[]}}[]}>(ROOT+"/leave/summary?year="+month.slice(0,4)+"&storeId="+storeId)
  .then(x=>{if(ticket.current())setCompAlerts(x.employees.flatMap(e=>[
   ...e.comp.credits.filter(c=>c.remainingMinutes>0&&(c.expired||c.expiringSoon)).map(c=>e.name+"：補休 "+(c.remainingMinutes/60).toFixed(1)+" 小時"+(c.expired?"已於 ":"將於 ")+c.expiresOn.replaceAll("-","/")+" 到期"),
   ...e.comp.advances.filter(a=>a.outstandingMinutes>0).map(a=>e.name+"：預支 "+a.holidayName+" 補休 "+(a.outstandingMinutes/60).toFixed(1)+" 小時，尚未抵銷")
  ]))}).catch(()=>{if(ticket.current())setCompAlerts([])})},[storeId,month,alertRequest]);
 useEffect(()=>{void apiRequest<Store[]>(ROOT+"/settings/stores").then(x=>{setStores(x);setStoreId(x[0]?.id??0)}).catch(e=>setError(String(e)))},[]);
 const reload=useCallback(async()=>{
  const ticket=rosterRequest.begin();if(!storeId)return;setLoading(true);updateData(null);
  try{const d=await apiRequest<Ro>(ROOT+"/rosters/"+storeId+"/"+month);if(!ticket.current())return;updateData(d);updateNotes(d.noteItems);updateRules(d.rules);updatePersonNotes(d.employeeNotes);updateChanges({});setViolations([]);setPending([]);setError("");setAmend(false);setReasonOpen(false)}
  catch(e){if(ticket.current())setError(e instanceof Error?e.message:"排班查詢失敗")}finally{if(ticket.current())setLoading(false)}
 },[storeId,month,rosterRequest]);
 useEffect(()=>{void reload()},[reload]);
 const dates=useMemo(()=>monthDates(month),[month]);
 const originals=useMemo(()=>new Map((data?.days??[]).map(x=>[x.employee_id+"|"+x.work_date,x])),[data]);
 const staged=useMemo(()=>{const result=new Map(originals);for(const [key,change] of Object.entries(changes)){
  if(change.kind===null)result.delete(key);
  else result.set(key,{employee_id:change.employeeId,work_date:change.date,kind:change.kind,rest_label:change.kind==="off"&&originals.get(key)?.off_mark===change.offMark?originals.get(key)?.rest_label:null,shift_type_id:change.shiftTypeId??null,leave_type_id:change.leaveTypeId??null,off_mark:change.offMark??null,hours:change.hours??null,marker:change.marker??null,note:change.note??"",store_support:change.kind==="shift"&&change.storeSupport?1:0});
 }return result},[originals,changes]);
 const closed=data?.monthClose?.closed===true,confirmed=data?.confirmation?.confirmed===true;
 const locked=closed||(confirmed&&!amending);
 // Red cells: current value (including unsaved 異動) differs from the confirm snapshot. Nothing is red before confirmation.
 const redKeys=useMemo(()=>data&&confirmed?changedCellKeys(data.snapshot,[...staged.values()] as ConfirmCell[],data.bounds.first,data.bounds.end):new Set<string>(),[data,confirmed,staged]);
 const snapshotOf=useMemo(()=>new Map((data?.snapshot??[]).map(x=>[cellKey(x.employee_id,x.work_date),x])),[data]);
 const formedAt=(id:number,d:string)=>data?.leaveForms.find(x=>x.employee_id===id&&x.work_date===d&&x.whole_day===1);
 // Use the same classification core and look-around inputs as the Worker, only for changed employees.
 const draftClassification=useMemo(()=>{
  if(!data)return {};
  const context=data.classificationContext;
  const result={...data.classification};
  if(!context)return result;
  const ids=new Set(Object.values(changes).map(x=>x.employeeId));
  const allDates=Array.from({length:Math.round((Date.parse(context.end)-Date.parse(context.start))/dayMs)+1},(_,i)=>new Date(Date.parse(context.start)+i*dayMs).toISOString().slice(0,10));
  for(const e of data.employees){
   if(!ids.has(e.id))continue;
   const fixedRegularOff=new Set<string>();
   const input:RosterDay[]=allDates.map(date=>{
    const row=staged.get(e.id+"|"+date);
    if(!row)return {date,kind:"unscheduled"};
    if(row.rest_label==="regular"&&date<context.asOf)fixedRegularOff.add(date);
    if(row.kind==="off")return {date,kind:"off",offMark:row.off_mark==="x"?"x":"slash",restLabel:row.rest_label==="regular"||row.rest_label==="rest"?row.rest_label:null,minutes:0};
    if(row.kind==="shift")return {date,kind:"shift",minutes:data.shifts.find(s=>s.id===row.shift_type_id)?.normal_minutes??0};
    if(row.kind==="hours")return {date,kind:"hours",minutes:Math.round((row.hours??0)*60)};
    return {date,kind:"leave",minutes:0};
   });
   result[String(e.id)]=classifyRoster(input,context.previousRegular[String(e.id)]??null,{anchorMonday:data.store.cycle_anchor_date,employmentType:e.employment_type,skipChecks:e.skip_roster_checks===1,scheduleMode:e.schedule_mode,fixedRegularOff,classificationMonth:data.month,employedFrom:e.hire_date??null,employedTo:e.termination_date??null});
  }
  return result;
 },[data,changes,staged]);
 const emp=data?.employees.find(x=>x.id===cell?.employeeId);
 function edit(x:Change){const cur=live.current.data;if(!cur||cur.monthClose?.closed||cur.confirmation?.confirmed&&!amendMode.current)return;
  // A cell from a completed whole-day leave form changes only through 銷假.
  if(cur.leaveForms.some(f=>f.employee_id===x.employeeId&&f.work_date===x.date&&f.whole_day===1))return;
  updateChanges({...live.current.changes,[x.employeeId+"|"+x.date]:x});setCell(null);setPending([]);setViolations([]);void submit();}
 function open(id:number,d:string){if(locked)return;const x=staged.get(id+"|"+d);setCell({employeeId:id,date:d});setHours(String(x?.hours??""));setNote(x?.note??"");setShowAllLeave(false);
  setChoice(x?{kind:x.kind as Change["kind"],shiftTypeId:x.shift_type_id??undefined,leaveTypeId:x.leave_type_id??undefined,offMark:x.off_mark??undefined,storeSupport:x.kind==="shift"&&x.store_support===1}:null);
 }
 const canSupport=!!emp&&!STORE_STAFF_TITLES.has(emp.job_title_name??"");
 const formedCell=cell?formedAt(cell.employeeId,cell.date):undefined;
 const cellRed=!!cell&&redKeys.has(cellKey(cell.employeeId,cell.date));
 const validChoice=!formedCell&&!!choice&&(choice.kind!=="hours"||(Number(hours)>0&&Number(hours)<=24&&Number(hours)*4===Math.trunc(Number(hours)*4)));
 const cellIndex=cell?dates.indexOf(cell.date):-1;
 function navigateCell(target:string){if(cell&&dates.includes(target))open(cell.employeeId,target)}
 function applyCell(next=false){
  if(!cell||!choice||!validChoice)return;
  const current=staged.get(cell.employeeId+"|"+cell.date);
  edit({employeeId:cell.employeeId,date:cell.date,...choice,kind:choice.kind,storeSupport:choice.kind==="shift"&&canSupport&&!!choice.storeSupport,note:choice.kind===null?"":note,marker:choice.kind==="off"||choice.kind===null?undefined:current?.marker??undefined,...(choice.kind==="hours"?{hours:Number(hours)}:{})});
  if(next&&dates[cellIndex+1]){
   const target=dates[cellIndex+1],existing=staged.get(cell.employeeId+"|"+target);
   open(cell.employeeId,target);
   if(!existing){setChoice(choice);if(choice.kind==="hours")setHours(hours);}
  }
 }
 function clearCell(){if(cell)edit({employeeId:cell.employeeId,date:cell.date,kind:null})}
 const commonLeaveLabels:Record<string,string>={"特":"特休","事":"事假","病":"病假","補":"補休","國":"國定假日"};
 const holidayLeaves=["國"].flatMap(code=>{const item=data?.leaveTypes.find(x=>x.is_active&&x.code===code);return item?[item]:[]});
 const commonLeaves=["特","事","病","補"].flatMap(code=>{const item=data?.leaveTypes.find(x=>x.is_active&&x.code===code);return item?[item]:[]});
 const otherLeaves=(data?.leaveTypes??[]).filter(x=>x.is_active&&!commonLeaveLabels[x.code]);
 function leaveButton(x:Leave,short=false){const selected=choice?.kind==="leave"&&choice.leaveTypeId===x.id;
  return <button type="button" key={x.id} aria-pressed={selected} className={"cy-op-button compact"+(selected?" primary":"")} onClick={()=>setChoice({kind:"leave",leaveTypeId:x.id})}>{short?commonLeaveLabels[x.code]:x.name}</button>
 }
 function moveStaff(id:number,target:number){
  setStaff(old=>{if(!old||id===target)return old;const from=old.findIndex(x=>x.id===id),to=old.findIndex(x=>x.id===target);
   if(from<0||to<0)return old;
   const next=[...old];const [person]=next.splice(from,1);next.splice(to,0,person);return next;
  });
 }
 function closeStaff(){if(!loading){setStaff(null);setStaffError("");draggingStaff.current=null}}
 async function saveStaff(){
  if(!staff||!data||loading||saving.current||saveLane.current)return;
  const reordered=staff.some((x,i)=>x.id!==data.employees[i]?.id);
  const updates=staff.flatMap((x,i)=>{const before=data.employees.find(e=>e.id===x.id);const rosterSort=reordered?i:x.roster_sort;
   return before&&(before.roster_sort!==rosterSort||before.skip_roster_checks!==x.skip_roster_checks)?[{employeeId:x.id,rosterSort,skipRosterChecks:x.skip_roster_checks===1}]:[];
  });
  if(!updates.length){closeStaff();return}
  saving.current=true;setLoading(true);setStaffError("");
  try{await apiRequest(ROOT+"/rosters/"+storeId+"/"+month+"/staff",{method:"PATCH",json:{staff:updates}});
   const next=await apiRequest<Ro>(ROOT+"/rosters/"+storeId+"/"+month);
   updateData(next);setViolations([]);setPending([]);setStaff(null);setNotice("已儲存門市人員設定");
  }catch(e){setStaffError(e instanceof Error?e.message:"儲存失敗")}finally{saving.current=false;setLoading(false)}
 }
 function keyDown(e:KeyboardEvent<HTMLButtonElement>,staff:Staff,date:string){
  if(!data)return;
  const pos=dates.indexOf(date),row=shownEmployees.findIndex(x=>x.id===staff.id);
  if(["ArrowRight","ArrowLeft","ArrowUp","ArrowDown"].includes(e.key)){
   e.preventDefault();const offset=e.key==="ArrowRight"?1:e.key==="ArrowLeft"?-1:0,vertical=e.key==="ArrowDown"?1:e.key==="ArrowUp"?-1:0;
   const d=dates[Math.max(0,Math.min(dates.length-1,pos+offset))],person=shownEmployees[Math.max(0,Math.min(shownEmployees.length-1,row+vertical))];
   document.getElementById("hr-roster-"+person.id+"-"+d)?.focus();return;
  }
  if(e.key==="Delete"||e.key==="Backspace"){e.preventDefault();edit({employeeId:staff.id,date,kind:null});return}
  if(e.key==="/"||e.key.toLowerCase()==="x"&&staff.employment_type==="casual"){
   e.preventDefault();edit({employeeId:staff.id,date,kind:"off",offMark:e.key==="/"?"slash":"x"});return;
  }
  const shift=data.shifts.find(x=>x.code===e.key&&x.is_active===1),leave=data.leaveTypes.find(x=>x.code===e.key&&x.is_active===1);
  if(shift&&staff.schedule_mode==="shift"){e.preventDefault();edit({employeeId:staff.id,date,kind:"shift",shiftTypeId:shift.id})}
  else if(leave){e.preventDefault();edit({employeeId:staff.id,date,kind:"leave",leaveTypeId:leave.id})}
 }
 function label(cellData:Cell|undefined,staff:Staff,date:string){
  if(!cellData)return "";
  if(cellData.kind==="off"){if(cellData.off_mark==="x")return "X";if(staff.skip_roster_checks===1)return "";const classified=draftClassification[String(staff.id)]?.labels[date];return classified==="regular_off"?"例":classified==="rest_day"?"休":"";}
  if(cellData.kind==="shift")return data?.shifts.find(x=>x.id===cellData.shift_type_id)?.code??"";
  if(cellData.kind==="leave")return data?.leaveTypes.find(x=>x.id===cellData.leave_type_id)?.code??"";
  return typeof cellData.hours==="number"?String(cellData.hours):"";
 }
 async function saveSnapshot(approve:Approval[]):Promise<boolean>{
  const snapshot=live.current,base=snapshot.data;
  if(!base)return false;
  const sentChanges=snapshot.changes,sentNotes=snapshot.noteItems,sentPersons=snapshot.employeeNotes,sentRules=snapshot.rules;
  const employeePatch=Object.fromEntries(base.employees.filter(e=>(sentPersons[String(e.id)]??"")!==(base.employeeNotes[String(e.id)]??"")).map(e=>[String(e.id),sentPersons[String(e.id)]??""]));
  const body={changes:Object.values(sentChanges),noteItems:sentNotes,employeeNotes:employeePatch,approve,...(amendReason.current!==null?{amend:{reason:amendReason.current}}:{}),...(sentRules!==base.rules?{rules:sentRules}:{})};
  try{
   const response=await fetch(ROOT+"/rosters/"+base.store.id+"/"+base.month,{method:"PUT",credentials:"same-origin",headers:{"content-type":"application/json","accept":"application/json"},body:JSON.stringify(body)});
   const json=await response.json() as {ok:boolean;data?:{changedDays:number;roster:Ro};error?:{code:string;message:string;items?:unknown[]}};
   if(!response.ok||!json.ok||!json.data?.roster){
    setNotice("");
    if(json.error?.code==="HR_ROSTER_CONSECUTIVE"){setPending(json.error.items as Approval[]??[]);setReasonOpen(false)}
    else if(json.error?.code==="HR_ROSTER_VIOLATION"){setViolations(json.error.items as (RosterViolation&{employeeId:number})[]??[]);setReasonOpen(false)}
    else setError(json.error?.message??"儲存失敗，修改仍保留");return false;
   }
   const next=json.data.roster,current=live.current;
   if(current.data?.store.id!==base.store.id||current.data?.month!==base.month)return false;
   // Identical object references identify exactly the edits that were sent, including
   // a clear followed by another edit of the same cell while the request was pending.
   const remaining=Object.fromEntries(Object.entries(current.changes).filter(([key,value])=>sentChanges[key]!==value));
   const persons={...next.employeeNotes};
   for(const key of new Set([...Object.keys(current.employeeNotes),...Object.keys(sentPersons)])){
    if((current.employeeNotes[key]??"")!==(sentPersons[key]??"")){if(current.employeeNotes[key])persons[key]=current.employeeNotes[key];else delete persons[key]}
   }
   const notes=current.noteItems===sentNotes?next.noteItems:current.noteItems;
   updateData(next);updateChanges(remaining);updateNotes(notes);updateRules(current.rules===sentRules?next.rules:current.rules);updatePersonNotes(persons);
   setPending([]);setViolations([]);setNotice("已自動儲存");return true;
  }catch(e){setNotice("");setError(e instanceof Error?e.message:"儲存失敗，修改仍保留");return false}
 }
 function submit(approve:Approval[]=[]):Promise<boolean>{
  if(!live.current.data||loading||saving.current)return Promise.resolve(false);
  if(amendMode.current&&amendReason.current===null)return Promise.resolve(true);
  if(saveLane.current){saveAgain.current=true;return saveLane.current}
  if(!hasEdits()&&!approve.length)return Promise.resolve(true);
  setAutoBusy(true);setError("");setNotice("自動儲存中…");
  // Start asynchronously so the lane is registered before any completion.
  const job=Promise.resolve().then(async()=>{
   let approval=approve;
   do{saveAgain.current=false;if(!hasEdits()&&!approval.length)return true;
    const ok=await saveSnapshot(approval);approval=[];if(!ok)return false;
   }while(saveAgain.current);
   return true;
  }).finally(()=>{saveLane.current=null;setAutoBusy(false)});
  saveLane.current=job;return job;
 }
 async function chooseMonth(target:string){if(!loading&&target!==month&&await discard()){updateData(null);setMonth(target)}}
 async function chooseStore(target:number){if(!loading&&target!==storeId&&await discard()){updateData(null);setStoreId(target)}}
 async function confirmRoster(){
  if(!data||dirty||autoBusy||loading)return;
  const label=month.replace("-","/");
  if(!await confirm({title:"班表確認 "+label,description:"確認後這個月的班表會鎖定，且不能取消確認。之後要修改必須按「班表異動」並填寫異動原因，異動過的格子會以紅字標示。",confirmLabel:"確認班表",cancelLabel:"取消"}))return;
  try{await apiRequest(ROOT+"/rosters/"+storeId+"/"+month+"/confirm",{method:"POST",json:{}});await reload();setNotice("已確認 "+label+" 班表")}
  catch(e){setError(e instanceof Error?e.message:"班表確認失敗")}
 }
 /** Runs the save lane with the 異動 reason attached; the reason is cleared once the request settles. */
 async function submitAmended(approve:Approval[]=[]){
  const text=reason.trim();if(!text||autoBusy)return false;
  amendReason.current=text;
  try{
   const ok=await submit(approve);
   if(ok&&!hasEdits()){setReasonOpen(false);setReason("");setAmend(false);setNotice("已儲存班表異動")}
   return ok;
  }finally{amendReason.current=null}
 }
 function finishAmend(){
  if(!hasEdits()){setAmend(false);return}
  setReason("");setReasonOpen(true);
 }
 async function cancelAmend(){
  if(hasEdits()&&!await confirm({title:"取消班表異動",description:"尚未儲存的異動會全部放棄，班表維持確認時的狀態。",confirmLabel:"放棄異動",cancelLabel:"繼續編輯",confirmTone:"danger"}))return;
  setAmend(false);setReasonOpen(false);void reload();
 }
 const holidayRequest=useLatestRequest(storeId+"|"+month);
 const refreshHolidays=useCallback(()=>{const ticket=holidayRequest.begin();void apiRequest<Ro["holidays"]>(ROOT+"/settings/holidays?year="+month.slice(0,4)).then(holidays=>{if(ticket.current())(()=>{const old=live.current.data;if(old&&old.month===month&&old.store.id===storeId)updateData({...old,holidays:holidays.filter(h=>h.date.startsWith(month+"-"))})})()}).catch(e=>{if(ticket.current())setError(e instanceof Error?e.message:"國定假日更新失敗")})},[holidayRequest,month,storeId]);
 useSettingsSaved(refreshHolidays);
 const holidays=new Map(data?.holidays.map(x=>[x.date,x.name])??[]);
 // One class set per date, used by the header, every employee row and 每日人力, so shading and the 雙週 line run through the whole column.
 const dayClass=(d:string)=>rosterDayClass(d,holidays,data?.store.cycle_anchor_date??null);
 const storeName=stores.find(store=>store.id===storeId)?.name??"無門市";
 return <section className="cy-op-module cy-hr-phase2a cy-hr-roster" aria-label="月排班表">
  <div className="no-print hr-roster-bar"><DataViewToolbar searchValue={search} onSearchChange={setSearch} searchLabel="搜尋排班員工" searchPlaceholder="員工編號、姓名或職稱"
   beforeSearch={<div className="hr-roster-heading">
    <MonthPicker variant="title" value={month} disabled={loading} label="班表月份" onChange={target=>void chooseMonth(target)}
     before={stores.length?<OverflowMenu label={"排班門市："+storeName} triggerText={storeName} disabled={loading}
      items={stores.map(store=>({label:store.name,selected:store.id===storeId,onClick:()=>void chooseStore(store.id)}))}/>:<span className="hr-roster-heading-text">{storeName}</span>}
     after={<><span className="hr-roster-heading-text">班表</span>{closed?<StatusChip tone="success">已月結</StatusChip>:confirmed?<StatusChip tone="success">{amending?"異動中":"已確認"}</StatusChip>:null}</>}/>
   </div>}
   actions={<>
    <span role="status" className="hr-roster-save-status">{notice}</span>
    <button type="button" disabled={loading||autoBusy||!data||amending} className="cy-op-button" onClick={()=>{setStaff((data?.employees??[]).map(x=>({...x})));setStaffError("")}}>人員設定</button>
    {!closed&&data?(!confirmed
      ?<button type="button" className="cy-op-button primary" disabled={loading||autoBusy||dirty||todo.violations.length+todo.approvals.length>0} onClick={()=>void confirmRoster()}>班表確認</button>
      :amending?<><button type="button" className="cy-op-button primary" disabled={loading||autoBusy} onClick={finishAmend}>儲存異動</button><button type="button" className="cy-op-button" disabled={loading||autoBusy} onClick={()=>void cancelAmend()}>取消異動</button></>
      :<button type="button" className="cy-op-button" disabled={loading||autoBusy} onClick={()=>setAmend(true)}>班表異動</button>):null}
    <HrMonthCloseButton storeId={storeId} month={month} closed={closed} disabled={loading||autoBusy||!data||dirty||amending} onChanged={()=>reload()}/>
    <HrSettingsButton holidayYear={Number(month.slice(0,4))} disabled={loading}/>
    <button type="button" disabled={loading||!data} className="cy-op-button" onClick={()=>window.print()}>列印目前顯示</button>
    {dirty&&!amending?<><button type="button" className="cy-op-button primary" disabled={loading||autoBusy} onClick={()=>void submit()}>重試儲存</button><button type="button" className="cy-op-button" disabled={loading||autoBusy} onClick={()=>void confirm({title:"放棄未儲存修改？",description:"已自動儲存的內容不會復原。",confirmLabel:"放棄",confirmTone:"danger"}).then(ok=>{if(ok&&!saveLane.current)void reload()})}>取消未存修改</button></>:null}
   </>}/></div>

  {error?<p role="alert" className="cy-notice cy-notice-danger no-print">{error}</p>:null}
  {data&&(todo.violations.length||todo.approvals.length)?<div role={rejected?"alert":undefined} className="cy-notice cy-notice-warning no-print hr-roster-todo">
   <strong>{rejected?"尚未儲存，請先處理：":"班表已儲存。班表確認前，請先處理："}</strong>
   {todo.violations.map((x,i)=><p key={"v"+i}>{nameOf(x.employeeId)}　{x.from===x.to?formatDate(x.from):formatDate(x.from)+"～"+formatDate(x.to)}　{x.message}</p>)}
   {todo.approvals.map((x,i)=><p key={"a"+i}><span>{nameOf(x.employeeId)}　{x.kind==="over_eight"?formatDate(x.startDate)+"　兼職排班超過 8 小時，需主管核准":formatDate(x.startDate)+"～"+formatDate(x.endDate)+"　連續上班 6 天（國、補、特等整天假也算上班日），需主管核准"}</span>
    {rejected?null:<button type="button" className="cy-op-button" disabled={loading||autoBusy} onClick={()=>void submit([x])}>核准</button>}</p>)}
   {pending.length?<button type="button" className="cy-op-button primary" disabled={loading||autoBusy} onClick={()=>void submitAmended(pending)}>核准並儲存</button>:null}
  </div>:null}
  {data?<><h2 ref={printTitle} className="hr-roster-print-title cy-visually-hidden">{rosterPrintTitle(data.store.name,month,!closed&&!confirmed)}</h2>
   <div className="hr-roster-scroll cy-mobile-matrix" role="region" aria-label="月排班表，可左右捲動" tabIndex={0}><table ref={printTable} className="hr-roster-table"><colgroup><col className="hr-col-title"/><col className="hr-col-name"/>{dates.map(d=><col key={d}/>)}<col className="hr-col-note"/></colgroup><thead><tr><th rowSpan={2}>職稱</th><th rowSpan={2}>人員姓名</th>
    {dates.map(d=><th key={d} title={holidays.get(d)??""} className={dayClass(d)}>{Number(d.slice(-2))}</th>)}
    <th rowSpan={2} className="hr-note-head">備註</th></tr><tr>{dates.map(d=><th key={d} className={dayClass(d)}>{weekdays[new Date(d+"T00:00:00Z").getUTCDay()]}</th>)}</tr></thead>
    <tbody>{shownEmployees.map(staff=><tr className="hr-roster-employee" key={staff.id}>
     <td>{staff.job_title_name??"未設定"}</td><th scope="row">{staff.name}</th>
     {dates.map(d=>{const value=staged.get(staff.id+"|"+d),form=data.leaveForms.find(x=>x.employee_id===staff.id&&x.work_date===d&&x.whole_day===1),partial=data.leaveForms.filter(x=>x.employee_id===staff.id&&x.work_date===d&&x.whole_day===0),bad=shown.some(x=>x.employeeId===staff.id&&x.dates.includes(d)),sixth=data.classification[String(staff.id)]?.sixthDays.includes(d);
      const key=staff.id+"|"+d,red=redKeys.has(key),original=red?describeCell(snapshotOf.get(key),data):"";
      const pendingLeave=value?.kind==="leave"&&!form&&data.leaveTypes.find(x=>x.id===value.leave_type_id)?.code!=="國";
      const cellLabel=red&&!value?"－":staff.schedule_mode==="none"&&value?.kind!=="off"?(data.actualHours[String(staff.id)]?.[d]?.toFixed(1)??""):label(value,staff,d);
      return <td key={d} className={dayClass(d)+(bad?"hr-invalid ":"")+(sixth?"hr-sixth ":"")+(pendingLeave?"hr-roster-leave-pending ":"")+(red?"hr-roster-changed ":"")+(value?.kind==="leave"?"hr-roster-leave ":"")+(value?.kind==="leave"||value?.kind==="off"&&value.off_mark!=="x"?"hr-roster-off":"")}>
       <button type="button" title={red?"原排："+original:pendingLeave?"尚未補假單":form?"已完成假單":""} id={"hr-roster-"+staff.id+"-"+d} disabled={loading} className={"hr-roster-cell no-print "+(locked?"is-closed ":"")+(pendingLeave?"hr-leave-pending":"")} onClick={()=>open(staff.id,d)} onKeyDown={e=>keyDown(e,staff,d)} aria-label={staff.name+" "+d}><span className="hr-roster-cell-label">{cellLabel}</span>{value?.marker?<small>{value.marker==="home"?"居":"擺攤"}</small>:null}{value?.kind==="shift"&&value.store_support===1?<small className="hr-store-support">門</small>:null}{partial.map(x=><small key={x.batch_id}>{x.code+(x.minutes/60)}</small>)}</button>
       <span className="print-only">{partial.map(x=>x.code+(x.minutes/60)).join(" ")}<span className="hr-roster-cell-label">{cellLabel}</span>{value?.kind==="shift"&&value.store_support===1?<small className="hr-store-support">門</small>:null}</span></td>})}
     {(()=>{const note=employeeNotes[String(staff.id)]??"",total=staff.schedule_mode==="hours"||staff.schedule_mode==="none"?"合計 "+dates.reduce((sum,d)=>sum+(staff.schedule_mode==="none"?(data.actualHours[String(staff.id)]?.[d]??0):(staged.get(staff.id+"|"+d)?.hours??0)),0).toFixed(1)+"h":"";
      return <td className={"hr-person-note"+(note?"":" is-empty")} onClick={e=>e.currentTarget.querySelector("input")?.focus()}><div className="hr-person-note-content">
      {total?<span className="hr-person-total">{total}</span>:null}
      <input className="hr-person-note-input no-print" aria-label={staff.name+"本月備註"} disabled={loading} readOnly={locked} maxLength={500} value={note} onChange={e=>{const next={...live.current.employeeNotes},key=String(staff.id);if(e.target.value)next[key]=e.target.value;else delete next[key];updatePersonNotes(next)}} onBlur={()=>void submit()}/>
      {note?<span className="print-only hr-person-note-text">{note}</span>:null}
     </div></td>})()}
    </tr>)}
    <tr className="hr-staffing"><th colSpan={2}>每日門市人力</th>{dates.map(d=><td key={d} className={dayClass(d)}>{data.shifts.map(s=>({code:s.code,count:data.employees.filter(e=>{const x=staged.get(e.id+"|"+d);return x?.kind==="shift"&&x.shift_type_id===s.id&&(STORE_STAFF_TITLES.has(e.job_title_name??"")||x.store_support===1)}).length})).filter(s=>s.count>0).map(s=><div className="hr-staffing-line" key={s.code}>{s.code}{s.count}</div>)}</td>)}<td className="hr-person-note"/></tr>
    <tr className="hr-roster-text"><td colSpan={dates.length+3} className="hr-sheet-cell"><div className="hr-roster-text-grid">
     <section className="hr-roster-text-block" aria-label="本月備註"><div className="hr-roster-text-head"><h3>備註</h3>{noteItems.length<MAX_ROSTER_NOTES&&!locked?<button type="button" className="hr-roster-text-link no-print" disabled={loading} onClick={()=>{if(live.current.noteItems.length<MAX_ROSTER_NOTES)updateNotes([...live.current.noteItems,{prefix:null,text:""}]);void submit()}}>＋ 新增備註</button>:null}</div>
      <ol className="hr-roster-note-list">{noteItems.map((item,i)=><li className="hr-roster-note-item" key={i}>
       <span className="hr-roster-note-no">{i+1}.</span>
       <span className="hr-roster-note-body">{item.prefix!==null?<b>{item.prefix}</b>:null}
        <input className="hr-roster-note-input no-print" disabled={loading} readOnly={locked} aria-label={"備註 "+(i+1)} maxLength={MAX_ROSTER_NOTE_LENGTH} value={item.text} onChange={e=>updateNotes(live.current.noteItems.map((x,j)=>j===i?{...x,text:e.target.value}:x))} onBlur={()=>void submit()}/>
        <span className="print-only">{item.text}</span></span>
       {item.prefix===null&&!locked?<span className="no-print hr-roster-note-del"><IconButton variant="table" tone="danger" icon={Icons.remove} label={"刪除備註 "+(i+1)} disabled={loading} onClick={()=>{updateNotes(live.current.noteItems.filter((_,j)=>j!==i));void submit()}}/></span>:<span/>}
      </li>)}{Array.from({length:Math.max(0,MAX_ROSTER_NOTES-noteItems.length)},(_,i)=><li className="hr-roster-note-item is-empty" key={"empty-"+i} aria-hidden="true"><span className="hr-roster-note-no">{noteItems.length+i+1}.</span></li>)}</ol>
      {data.legacyNotes?<div className="hr-legacy-notes">{data.legacyNotes}</div>:null}
     </section>
     <section className="hr-roster-text-block" aria-label="本月注意事項"><div className="hr-roster-text-head"><h3>注意事項</h3>
      {data.ruleDefault!==rules&&month>=thisMonth&&!locked?<button type="button" className="hr-roster-text-link no-print" disabled={loading} title="人事設定的注意事項已變更，套用到這個月" onClick={()=>{updateRules(data.ruleDefault);void submit()}}>更新預設</button>:null}</div>
      <div className="hr-roster-rules">{rules}</div>
     </section>
     {/* 列印版才有：已月結才印，員工在上面簽名認可（使用者 2026-12-28）。 */}
     {closed?<section className="hr-roster-text-block hr-roster-sign-block print-only" aria-label="員工簽名"><div className="hr-roster-text-head"><h3>員工簽名</h3></div>
      <div className="hr-roster-sign-grid">{shownEmployees.map(e=><div className="hr-roster-sign-item" key={e.id}><span>{e.name}</span><span className="hr-roster-sign-line"/></div>)}</div>
     </section>:null}
    </div></td></tr></tbody></table></div>
   {compAlerts.length?<div className="cy-op-panel no-print hr-comp-alerts"><h3>補休提醒</h3>{compAlerts.map(x=><p key={x}>{x}</p>)}</div>:null}
   {!rejected&&!dirty&&past.length?<div className="cy-op-panel no-print"><h3>違規清單</h3>{past.map((x,i)=><p key={i}>{nameOf(x.employeeId)}　{formatDate(x.from)}～{formatDate(x.to)}：{x.message}</p>)}</div>:null}
  </>:<p>正在讀取排班…</p>}
  <Dialog open={cell!==null} title={emp&&cell?<span className="hr-cell-title"><span className="hr-cell-name">{emp.name}</span><span className="hr-cell-date"><Stepper className="hr-cell-stepper" label="切換日期" previousLabel="前一天" nextLabel="後一天" previousDisabled={cellIndex<=0} nextDisabled={cellIndex<0||cellIndex>=dates.length-1} onPrevious={()=>navigateCell(dates[cellIndex-1])} onNext={()=>navigateCell(dates[cellIndex+1])}><span className="hr-cell-date-text">{cell.date.slice(5,7)+"/"+cell.date.slice(8)+"("+weekdays[new Date(cell.date+"T00:00:00Z").getUTCDay()]+")"}</span></Stepper></span></span>:"排班格"} size="small" className="hr-cell-dialog" showCloseButton={!formedCell} onClose={()=>setCell(null)}
   footer={formedCell?<div className="hr-cell-actions"><button type="button" className="cy-op-button primary" onClick={()=>setCell(null)}>關閉</button></div>:<div className="hr-cell-actions"><button type="button" className="cy-op-button" onClick={clearCell}>清除</button><button type="submit" form="hr-roster-cell-form" className="cy-op-button" disabled={!validChoice}>套用</button><button type="button" className="cy-op-button primary" disabled={!validChoice||cellIndex>=dates.length-1} onClick={()=>applyCell(true)}>套用並下一格</button></div>}>
   {cell&&emp&&data?<form id="hr-roster-cell-form" onKeyDown={enterAdvancesFields} className="cy-op-form hr-cell-form" onSubmit={e=>{e.preventDefault();applyCell()}}>
    {cellRed?<p className="hr-cell-original">{"原排："+describeCell(snapshotOf.get(cellKey(cell.employeeId,cell.date)),data)}</p>:null}
    {formedCell?<p className="hr-cell-form-note">此格來自已送出的請假單，不能在班表修改，請透過銷假變更。</p>:null}
    {formedCell?null:emp.schedule_mode==="shift"||emp.schedule_mode==="hours"?<section aria-label="上班"><h3>上班</h3>
     {emp.schedule_mode==="shift"?<div className="hr-cell-grid">{data.shifts.filter(x=>x.is_active).map(x=>{const selected=choice?.kind==="shift"&&choice.shiftTypeId===x.id;return <button type="button" key={x.id} aria-pressed={selected} className={"cy-op-button compact"+(selected?" primary":"")} onClick={()=>setChoice({kind:"shift",shiftTypeId:x.id,storeSupport:choice?.kind==="shift"?choice.storeSupport:false})}>{x.name}</button>})}</div>:null}
     {emp.schedule_mode==="shift"&&canSupport&&choice?.kind==="shift"?<CheckField size="l" label="支援門市" checked={!!choice.storeSupport} onChange={e=>setChoice({...choice,storeSupport:e.target.checked})}/>:null}
     {emp.schedule_mode==="hours"?<Field label="排定時數" size="s"><input className="cy-op-input" type="number" step=".25" min=".25" max="24" value={hours} onChange={e=>{setHours(e.target.value);setChoice({kind:"hours"})}}/></Field>:null}
    </section>:null}
    {formedCell?null:<section aria-label="休假"><h3>休假</h3><div className="hr-cell-grid">
     {emp.schedule_mode!=="none"?<button type="button" aria-pressed={choice?.kind==="off"&&choice.offMark==="slash"} className={"cy-op-button compact"+(choice?.kind==="off"&&choice.offMark==="slash"?" primary":"")} onClick={()=>setChoice({kind:"off",offMark:"slash"})}>例休日</button>:null}
     {emp.employment_type==="casual"?<button type="button" aria-pressed={choice?.kind==="off"&&choice.offMark==="x"} className={"cy-op-button compact"+(choice?.kind==="off"&&choice.offMark==="x"?" primary":"")} onClick={()=>setChoice({kind:"off",offMark:"x"})}>不用來</button>:null}
     {emp.schedule_mode!=="none"?holidayLeaves.map(x=>leaveButton(x,true)):null}
    </div></section>}
    {formedCell?null:emp.schedule_mode!=="none"?<section aria-label="請假"><h3>請假</h3><div className="hr-cell-grid">
     {commonLeaves.map(x=>leaveButton(x,true))}
     {otherLeaves.length>0?<button type="button" aria-pressed={showAllLeave} className={"cy-op-button compact"+(showAllLeave?" primary":"")} onClick={()=>setShowAllLeave(v=>!v)}>其他假別</button>:null}
     {showAllLeave?otherLeaves.map(x=>leaveButton(x)):choice?.kind==="leave"?otherLeaves.filter(x=>x.id===choice.leaveTypeId).map(x=>leaveButton(x)):null}
    </div></section>:null}
    {formedCell?null:emp.schedule_mode!=="none"?<section aria-label="備註"><h3>備註</h3><input className="cy-op-input hr-cell-note-input" aria-label="備註" value={note} maxLength={500} onChange={e=>setNote(e.target.value)}/></section>:null}
    {staged.get(cell.employeeId+"|"+cell.date)?.kind==="leave"?<button type="button" className="cy-op-button soft compact" onClick={async()=>{
     if(amendMode.current&&hasEdits()){setNotice("請先儲存或取消班表異動，再處理假單");return}
     if(!await submit()||hasEdits())return;
     setLeaveInitialDate(cell.date);
     const existing=data.leaveForms.find(x=>x.employee_id===cell.employeeId&&x.work_date===cell.date&&x.whole_day===1);
     setCompletedLeave(existing?{batchId:existing.batch_id,date:existing.work_date,code:existing.code,minutes:existing.minutes}:null);
     setLeaveDialogPerson({id:emp.id,name:emp.name,employee_no:emp.employee_no,employment_type:emp.employment_type});setCell(null);
    }}>{data.leaveForms.some(x=>x.employee_id===cell.employeeId&&x.work_date===cell.date)?"查看／補填假單":"補假單"}</button>:null}
   </form>:null}
  </Dialog>
  <Dialog dismissible={false} showCloseButton={false} open={staff!==null} title="門市人員設定" size="medium" onClose={closeStaff}
   footer={<><button type="button" className="cy-op-button" disabled={loading} onClick={closeStaff}>取消</button><button type="submit" form="hr-roster-staff-form" className="cy-op-button primary" disabled={loading}>儲存</button></>}>
   {staff?<form id="hr-roster-staff-form" className="cy-op-form cy-hr-staff-form" onKeyDown={enterAdvancesFields} onSubmit={e=>{e.preventDefault();void saveStaff()}}>
    {staffError?<p role="alert" className="cy-notice cy-notice-danger">{staffError}</p>:null}
    <EntryTable label="門市人員設定"><colgroup><col className="hr-staff-grip"/><col className="hr-staff-sequence"/><col className="hr-staff-number"/><col/><col className="hr-staff-role"/><col className="hr-staff-rule"/></colgroup>
     <thead><tr><th aria-label="拖拉排序"></th><th className="hr-staff-center">項次</th><th className="hr-staff-center">員工編號</th><th>姓名</th><th>職稱</th><th>排班規則</th></tr></thead><tbody>{staff.map((x,i)=>{
      const movable=staff.length>1;
      return <tr key={x.id} data-roster-staff-id={x.id} onDragOver={e=>{if(!loading&&draggingStaff.current!==null){e.preventDefault();e.dataTransfer.dropEffect="move"}}}
       onDrop={e=>{e.preventDefault();if(!loading&&draggingStaff.current!==null)moveStaff(draggingStaff.current,x.id);draggingStaff.current=null}}>
       <td className="hr-staff-center hr-staff-handle"><ReorderHandle label={x.name+"，拖拉排序（上下方向鍵亦可）"} disabled={loading||!movable} draggable={!loading&&movable}
        onDragStart={e=>{draggingStaff.current=x.id;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",String(x.id))}} onDragEnd={()=>{draggingStaff.current=null}}
        onPointerDown={e=>{if(e.pointerType!=="mouse"&&!loading)e.currentTarget.setPointerCapture(e.pointerId)}}
        onPointerUp={e=>{if(e.pointerType==="mouse"||loading)return;const target=document.elementFromPoint(e.clientX,e.clientY)?.closest("[data-roster-staff-id]");if(target)moveStaff(x.id,Number(target.getAttribute("data-roster-staff-id")))}}
        onKeyDown={e=>{if(e.key!=="ArrowUp"&&e.key!=="ArrowDown")return;e.preventDefault();const j=i+(e.key==="ArrowUp"?-1:1);if(staff[j])moveStaff(x.id,staff[j].id)}}/></td>
       <td className="hr-staff-center">{i+1}</td>
       <td className="hr-staff-center">{x.employee_no}</td><td>{x.name}</td><td>{x.job_title_name??"未設定"}</td>
       <td className="hr-staff-select"><Field label={x.name+"排班規則"} presentation="cell"><select className="cy-sheet-input" disabled={loading} value={x.skip_roster_checks} onChange={e=>setStaff(old=>old?.map(y=>y.id===x.id?{...y,skip_roster_checks:Number(e.target.value)}:y)??null)}><option value={0}>檢查</option><option value={1}>不檢查</option></select></Field></td>
      </tr>
    })}</tbody></EntryTable>
   </form>:null}
  </Dialog>
  <Dialog open={reasonOpen} size="small" showCloseButton={false} dismissible={!autoBusy} title={"班表異動原因 "+month.replace("-","/")} onClose={()=>setReasonOpen(false)}
   footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={autoBusy} onClick={()=>setReasonOpen(false)}>取消</button>
    <button type="submit" form="hr-roster-amend-form" className="cy-op-button primary" disabled={autoBusy||!reason.trim()} aria-busy={autoBusy||undefined}>儲存異動</button></div>}>
   <form id="hr-roster-amend-form" onKeyDown={enterAdvancesThenSubmits} onSubmit={e=>{e.preventDefault();void submitAmended()}}>
    {error?<p role="alert" className="cy-notice cy-notice-danger">{error}</p>:null}
    <EntryFields label="班表異動原因" rows={[{label:"異動原因",required:true,content:<input className="cy-sheet-input" autoFocus maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/>}]}/>
   </form>
  </Dialog>
  <HrLeaveDialog person={leaveDialogPerson} types={formalLeaveTypes.length?formalLeaveTypes:data?.leaveTypes??[]} initialDate={leaveInitialDate} initialTypeId={leaveDialogPerson&&leaveInitialDate?data?.days.find(x=>x.employee_id===leaveDialogPerson.id&&x.work_date===leaveInitialDate)?.leave_type_id??undefined:undefined} completed={completedLeave} onClose={()=>{setLeaveDialogPerson(null);setCompletedLeave(null)}} onSaved={()=>{const base=live.current.data;if(base)void apiRequest<Ro>(ROOT+"/rosters/"+base.store.id+"/"+base.month).then(next=>{if(live.current.data?.month===base.month&&live.current.data?.store.id===base.store.id)updateData(next)}).catch(e=>setError(String(e)))}}/>
  {confirmationDialog}
 </section>;
}

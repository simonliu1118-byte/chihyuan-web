import {CompactTable} from "../../ui/data/CompactTable";
import {useCompactLayout} from "../../ui/foundation/useCompactLayout";
import {StatusChip} from "../../ui/primitives/StatusChip";
import {MonthPicker} from "../../ui/forms/MonthPicker";
import {DataViewToolbar} from '../../ui/data/DataViewToolbar';
import {EntryFields} from '../../ui/forms/EntryFields';
import {useLatestRequest} from '../../ui/foundation/useLatestRequest';
import {useCallback,useEffect,useRef,useState,type KeyboardEvent} from "react";
import {apiRequest} from "../../api/client";
import {taipeiToday} from "../../../shared/erp-query-history";
import {normalizePunchTime,formatWorkedMinutes} from "../../../shared/hr-attendance";
import {useUnsavedChangesGuard} from "../../ui/foundation/useUnsavedChangesGuard";
import {Dialog} from "../../ui/overlays/Dialog";
import {useConfirmation} from "../../ui/overlays/useConfirmation";
import "./hr-phase2a.css";
import "./hr-phase2b.css";
type Employee={id:number;employee_no:string;name:string;store_id:number|null};
type Punch={in1:string|null;out1:string|null;in2:string|null;out2:string|null;revision:number;note:string};
type Day={overtimeSuggestion:{minutes:number;reason:string};overtime:{minutes:number;settlement:"pay"|"comp";revision:number}|null;date:string;schedule:{kind:string;code:string|null;off_mark:string|null;rest_label:string|null;hours:number|null}|null;punches:Punch|null;workedMinutes:number;lateMinutes:number;earlyMinutes:number;anomalies:string[]};
type Report={employeeId:number;storeId:number|null;monthClosed?:boolean;days:Day[];totals:{workedMinutes:number;lateCount:number;lateMinutes:number;missingCard:number;absent:number;overtimeMinutes:number};overtimeWarnings:string[]};
type Change=Punch&{date:string};
type OvertimeEdit={date:string;minutes:number;settlement:"pay"|"comp";revision:number};
type Exception={employeeId:number;employeeNo:string;name:string;date:string;anomalies:string[]};
const ROOT="/api/business/hr",punchFields=["in1","out1","in2","out2"] as const,weekdays=["日","一","二","三","四","五","六"];
const punchLabels={in1:"上班1",out1:"下班1",in2:"上班2",out2:"下班2"} as const;
const hrs=(v:number)=>(Math.round(v/30)/2).toFixed(1);
/** initialEmployeeId／initialMonth／initialDate：從每月薪資的待補事項「到出勤補正」進入時，定位到該員工與月份，並捲動到該日期列短暫標示。 */
export function HrAttendancePanel({initialEmployeeId,initialMonth,initialDate}:{initialEmployeeId?:number|null;initialMonth?:string;initialDate?:string|null}={}){
 const compact=useCompactLayout();
 const [employees,setEmployees]=useState<Employee[]>([]),[selected,setSelected]=useState(initialEmployeeId??0),[month,setMonth]=useState(initialMonth??taipeiToday().slice(0,7));
 const [data,setData]=useState<Report|null>(null),[changes,setChanges]=useState<Record<string,Change>>({}),[otChanges,setOtChanges]=useState<Record<string,OvertimeEdit>>({});
 const [error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const [exceptions,setExceptions]=useState<Exception[]|null>(null),[filter,setFilter]=useState("");
 const [search,setSearch]=useState("");
 const shownDays=(data?.days??[]).filter(day=>!search.trim()||(day.date+" "+day.schedule?.code+" "+day.anomalies.join(" " )).includes(search.trim()));
 const [flashDate,setFlashDate]=useState<string|null>(null),focusDone=useRef<string|null>(null);
 const request=useLatestRequest(selected+"|"+month),saving=useRef(false);
 const dirty=Object.keys(changes).length>0||Object.keys(otChanges).length>0;
 const {confirm,confirmationDialog}=useConfirmation();
 const discard=async()=>!dirty||await confirm({title:"放棄未儲存的打卡",description:"切換後，尚未儲存的打卡輸入會遺失。",confirmLabel:"放棄",cancelLabel:"繼續編輯",confirmTone:"danger"});
 useUnsavedChangesGuard({active:dirty,blocked:busy,message:"出勤輸入尚未儲存，確定離開？"});
 const [employeeCursor,setEmployeeCursor]=useState<number|null>(null),[employeeLoading,setEmployeeLoading]=useState(false);
 const employeeRequest=useLatestRequest('attendance-employees');
 const loadEmployees=useCallback(async(cursor?:number)=>{
  const ticket=employeeRequest.begin();setEmployeeLoading(true);
  try{const page=await apiRequest<{items:Employee[];nextCursor:number|null}>(ROOT+'/employees?limit=100'+(cursor?'&cursor='+cursor:''));
   if(!ticket.current())return;setEmployees(old=>cursor?[...old,...page.items]:page.items);setEmployeeCursor(page.nextCursor);
   if(!cursor)setSelected(current=>current||(page.items[0]?.id??0));
  }catch(e){if(ticket.current())setError(e instanceof Error?e.message:'員工查詢失敗')}finally{if(ticket.current())setEmployeeLoading(false)}
 },[employeeRequest]);
 useEffect(()=>{void loadEmployees()},[loadEmployees]);
 const reload=useCallback(async()=>{
  const ticket=request.begin();if(!selected)return;setBusy(true);setData(null);
  try{const x=await apiRequest<Report>(ROOT+"/employees/"+selected+"/attendance?month="+month);if(!ticket.current())return;setData(x);setChanges({});setOtChanges({});setError("");}
  catch(e){if(ticket.current())setError(e instanceof Error?e.message:"出勤查詢失敗")}finally{if(ticket.current())setBusy(false)}
 },[selected,month,request]);
 useEffect(()=>{void reload()},[reload]);
 useEffect(()=>{
  if(!initialDate||!data||data.employeeId!==selected||!data.days.some(d=>d.date===initialDate)||focusDone.current===initialDate+'|'+selected)return;
  focusDone.current=initialDate+'|'+selected;setFlashDate(initialDate);
  const raf=typeof requestAnimationFrame==='function'?requestAnimationFrame(()=>document.querySelector('.hr-attendance-table tr[data-date="'+initialDate+'"]')?.scrollIntoView?.({block:'center'})):0;
  const timer=setTimeout(()=>setFlashDate(null),2500);
  return()=>{if(raf&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(raf);clearTimeout(timer)};
 },[initialDate,data,selected]);

 function change(day:Day,key:keyof Punch,value:string){
  const before=changes[day.date]??{date:day.date,in1:day.punches?.in1??null,out1:day.punches?.out1??null,in2:day.punches?.in2??null,out2:day.punches?.out2??null,revision:day.punches?.revision??0,note:day.punches?.note??""};
  setChanges(old=>({...old,[day.date]:{...before,[key]:value}}));
 }
 function changeOvertime(day:Day,patch:Partial<OvertimeEdit>){setOtChanges(prev=>{const original:OvertimeEdit=prev[day.date]??{date:day.date,minutes:day.overtime?.minutes??0,settlement:day.overtime?.settlement??"pay",revision:day.overtime?.revision??0};return {...prev,[day.date]:{...original,...patch}}})}
 function enter(e:KeyboardEvent<HTMLInputElement>){if(e.key!=="Enter")return;e.preventDefault();const inputs=[...document.querySelectorAll<HTMLInputElement>(".hr-attendance-table input[data-clock]")];inputs[inputs.indexOf(e.currentTarget)+1]?.focus()}
 async function save(){
  if(saving.current||busy||!data||data.employeeId!==selected)return;saving.current=true;
  setBusy(true);setError("");
  try{const entries=Object.values(changes).map(x=>({...x,...Object.fromEntries(punchFields.map(key=>[key,x[key]?normalizePunchTime(x[key]!):null]))}));
   const response=await apiRequest<{changedDays:number;attendance:Report}>(ROOT+"/employees/"+selected+"/attendance?month="+month,{method:"PUT",json:{days:entries,overtime:Object.values(otChanges)}});
   setData(response.attendance);setChanges({});setOtChanges({});setNotice("已儲存 "+response.changedDays+" 天出勤");
  }catch(e){setError(e instanceof Error?e.message:"儲存失敗")}finally{saving.current=false;setBusy(false)}
 }
 async function anomalyList(){
  if(busy||saving.current)return;const ticket=request.begin();
  const storeId=employees.find(x=>x.id===selected)?.store_id;
  if(!storeId){setError("請選擇已設定門市的員工");return}
  setBusy(true);try{const result=await apiRequest<Exception[]>(ROOT+"/attendance/anomalies?storeId="+storeId+"&month="+month);if(ticket.current())setExceptions(result)}
  catch(e){if(ticket.current())setError(e instanceof Error?e.message:"無法取得異常清單")}finally{if(ticket.current())setBusy(false)}
 }
 async function switchMonth(target:string){if(!busy&&!saving.current&&target!==month&&await discard()){setData(null);setChanges({});setOtChanges({});setNotice("");setMonth(target)}}
 async function switchEmployee(id:number){if(!busy&&!saving.current&&await discard()){setData(null);setChanges({});setOtChanges({});setNotice("");setSelected(id)}}
 const closed=data?.monthClosed===true;
 /** 桌機表格與手機輸入區塊共用。 */
 const punchOf=(row:Day)=>changes[row.date]??row.punches,weekday=(row:Day)=>weekdays[new Date(row.date+"T00:00:00Z").getUTCDay()];
 const scheduleText=(row:Day)=>row.schedule?.kind==="off"?row.schedule.off_mark==="x"?"X":row.schedule.rest_label==="regular"?"例":"/":row.schedule?.kind==="shift"?row.schedule.code??"班":row.schedule?.kind==="hours"?String(row.schedule.hours)+"h":row.schedule?.kind==="leave"?row.schedule.code??"假":"—";
 const clockInput=(row:Day,k:typeof punchFields[number])=><input disabled={busy} readOnly={closed} data-clock={k} className="cy-sheet-input hr-attendance-clock" placeholder={compact?punchLabels[k]:"HH:mm"} aria-label={row.date+" "+k} value={punchOf(row)?.[k]??""}
      onChange={e=>change(row,k,e.target.value)} onBlur={e=>{if(e.target.value.trim())try{change(row,k,normalizePunchTime(e.target.value))}catch{/* Preserve invalid entry for correction */}}} onKeyDown={enter}/>;
 const overtimeControls=(row:Day)=>{const minutes=otChanges[row.date]?.minutes??row.overtime?.minutes??0;return <>
     <select disabled={busy||closed} className="cy-sheet-input" aria-label={row.date+" 加班時數"} value={minutes} onChange={e=>changeOvertime(row,{minutes:Number(e.target.value)})}>
      {Array.from({length:25},(_,i)=><option value={i*30} key={i}>{i?hrs(i*30)+"h":"—"}</option>)}</select>
     {minutes>0?<select disabled={busy||closed} className="cy-sheet-input" aria-label={row.date+" 加班結算"} value={otChanges[row.date]?.settlement??row.overtime?.settlement??"pay"} onChange={e=>changeOvertime(row,{settlement:e.target.value as "pay"|"comp"})}><option value="pay">加班費</option><option value="comp">補休</option></select>:null}
     {!closed&&row.overtimeSuggestion.minutes>0&&minutes!==row.overtimeSuggestion.minutes?<button type="button" title={row.overtimeSuggestion.reason} className="cy-op-button compact soft" onClick={()=>changeOvertime(row,{minutes:row.overtimeSuggestion.minutes})}>建議 {hrs(row.overtimeSuggestion.minutes)}h</button>:null}
    </>};
 const noteInput=(row:Day)=><input disabled={busy} readOnly={closed} className="cy-sheet-input" placeholder={compact?"備註":undefined} aria-label={row.date+" 備註"} value={punchOf(row)?.note??""} onChange={e=>change(row,"note",e.target.value)}/>;
 return <section className="cy-op-module cy-hr-phase2a" aria-label="出勤輸入">
  <DataViewToolbar searchValue={search} onSearchChange={setSearch} searchLabel="搜尋出勤日期或異常" searchPlaceholder="日期、排定或異常"
   beforeSearch={<><MonthPicker value={month} disabled={busy} onChange={target=>void switchMonth(target)}/>{closed?<StatusChip tone="success">已月結</StatusChip>:null}</>}
   filters={<select aria-label="出勤員工" disabled={busy} className="cy-op-input" value={selected} onChange={e=>void switchEmployee(Number(e.target.value))}>{employees.length?employees.map(e=><option key={e.id} value={e.id}>{e.employee_no} {e.name}</option>):<option value="">無員工</option>}</select>}
   actions={<>
    {employeeCursor?<button type="button" className="cy-op-button" disabled={employeeLoading||busy} onClick={()=>void loadEmployees(employeeCursor)}>載入更多員工</button>:null}
    <button type="button" disabled={busy||!data} className="cy-op-button" onClick={()=>void anomalyList()}>異常清單</button>
    {dirty?<><button type="button" className="cy-op-button primary" disabled={busy} onClick={()=>void save()}>儲存本月</button><button type="button" className="cy-op-button" disabled={busy} onClick={()=>void reload()}>取消修改</button></>:null}
   </>}/>

  {error?<p role="alert" className="cy-notice cy-notice-danger">{error}</p>:null}{notice?<p role="status" className="cy-notice">{notice}</p>:null}
  {compact?<div className="cy-ct-wrap"><table className="cy-ct hr-attendance-table hr-attendance-phone" aria-label="出勤輸入">
    <thead><tr><th>日期</th><th>排定</th><th>工時</th><th>異常</th></tr><tr>{punchFields.map(k=><th key={k}>{punchLabels[k]}</th>)}</tr><tr><th colSpan={2}>加班</th><th colSpan={2}>備註</th></tr></thead>
    {shownDays.map(row=>{const flash=flashDate===row.date?"hr-attendance-flash":undefined;return <tbody key={row.date}>
     <tr data-date={row.date} className={"hr-attendance-day"+(flash?" "+flash:"")}><td><strong>{row.date.slice(5).replace("-","/")}（{weekday(row)}）</strong></td><td>{scheduleText(row)}</td><td>{row.workedMinutes?Math.floor(row.workedMinutes/60)+" 時"+(row.workedMinutes%60?" "+row.workedMinutes%60+" 分":""):"—"}</td>
      <td>{[row.lateMinutes?"遲到 "+row.lateMinutes+" 分":"",row.earlyMinutes?"早退 "+row.earlyMinutes+" 分":"",...row.anomalies.filter(x=>!(row.lateMinutes&&x==="遲到")&&!(row.earlyMinutes&&x==="早退"))].filter(Boolean).join("、")||"—"}</td></tr>
     <tr className={flash}>{punchFields.map(k=><td key={k} className="hr-sheet-cell">{clockInput(row,k)}</td>)}</tr>
     <tr className={flash}><td colSpan={2} className="hr-overtime-cell">{overtimeControls(row)}</td><td colSpan={2} className="hr-sheet-cell">{noteInput(row)}</td></tr>
    </tbody>})}</table></div>
    :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt hr-attendance-table"><thead><tr><th>日期</th><th>星期</th><th>排定</th><th>上班 1</th><th>下班 1</th><th>上班 2</th><th>下班 2</th><th>工時</th><th>加班／結算</th><th>遲到</th><th>早退</th><th>異常</th><th>備註</th></tr></thead>
   <tbody>{shownDays.map(row=><tr key={row.date} data-date={row.date} className={flashDate===row.date?'hr-attendance-flash':undefined}>
    <td role="rowheader" data-label="日期" data-priority="title" className="cy-nowrap">{row.date.replaceAll("-","/")}</td><td data-label="星期">{weekday(row)}</td>
    <td data-label="排定">{scheduleText(row)}</td>
    {punchFields.map(k=><td key={k} className="hr-sheet-cell" data-label={punchLabels[k]}>{clockInput(row,k)}</td>)}
    <td data-label="實際工時" className="hr-worked-cell">{formatWorkedMinutes(row.workedMinutes)}</td>
    <td data-label="加班／結算" className="hr-overtime-cell">{overtimeControls(row)}</td>
    <td data-label="遲到分鐘">{row.lateMinutes||"—"}</td><td data-label="早退分鐘">{row.earlyMinutes||"—"}</td><td data-label="異常">{row.anomalies.join("、")||"—"}</td>
    <td data-label="備註" className="hr-sheet-cell">{noteInput(row)}</td>
   </tr>)}</tbody></table></div>}
  {!shownDays.length?<p className="cy-op-empty">{employees.length?"沒有符合的日期。":"沒有員工，無出勤資料。"}</p>:null}
  {data?<div className="cy-op-panel hr-attendance-totals"><strong>當月合計</strong><span>工時 {formatWorkedMinutes(data.totals.workedMinutes)}</span><span>遲到 {data.totals.lateCount} 次／{data.totals.lateMinutes} 分鐘</span><span>缺卡 {data.totals.missingCard}</span><span>曠職 {data.totals.absent}</span><span>延長工時 {hrs(data.totals.overtimeMinutes)}h</span>{data.overtimeWarnings.map(x=><span key={x} className="cy-notice cy-notice-warning">{x}（僅警示）</span>)}</div>:null}
  <Dialog open={exceptions!==null} title="出勤異常清單" onClose={()=>setExceptions(null)} size="medium" dismissible={false} showCloseButton={false}
   footer={<button type="button" className="cy-op-button" onClick={()=>setExceptions(null)}>關閉</button>}>
   <EntryFields columns={2} label="異常清單篩選" rows={[{label:'員工',content:<select className="cy-sheet-input" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">全部</option>{employees.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}]}/>
   {compact?<CompactTable label="出勤異常清單" empty="沒有符合的異常紀錄。" columns={[{key:"date",label:"日期",width:50},{key:"no",label:"編號",width:62},{key:"name",label:"姓名",width:72},{key:"what",label:"異常"}]}
    rows={(exceptions??[]).filter(x=>!filter||String(x.employeeId)===filter).map((x,i)=>({key:i,label:x.name,cells:{date:x.date.slice(5).replace("-","/"),no:x.employeeNo,name:x.name,what:x.anomalies.join("、")}}))}/>
    :<div className="cy-op-table-wrap"><table className="cy-op-table cy-rt"><thead><tr><th>日期</th><th>員工編號</th><th>姓名</th><th>異常</th></tr></thead><tbody>
   {exceptions?.filter(x=>!filter||String(x.employeeId)===filter).map((x,i)=><tr key={i}><td data-label="日期" className="cy-nowrap">{x.date.replaceAll('-','/')}</td><td data-label="員工編號">{x.employeeNo}</td><td data-label="姓名" data-priority="title">{x.name}</td><td data-label="異常">{x.anomalies.join('、')}</td></tr>)}
   </tbody></table></div>}

   {!compact&&exceptions?.length===0?<p>目前沒有異常紀錄</p>:null}
  </Dialog>
  {confirmationDialog}
 </section>;
}

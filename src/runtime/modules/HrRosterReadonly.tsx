import {rosterWeekdays,rosterMonthDates,rosterDayClass} from "./hr-roster-view";
import "./hr-phase2a.css";

/** 我的資料 → 班表：一個門市一個月、已確認班表的唯讀表格，版型與主管的月排班表相同（紅字＝確認後的異動）。 */
export interface SelfRosterData {
 month:string;storeName:string|null;confirmed:true;confirmedAt:string|null;anchorDate:string;
 employees:{id:number;name:string;jobTitle:string|null;scheduleMode:string;skipChecks:number}[];
 days:{employee_id:number;work_date:string;kind:"shift"|"hours"|"off"|"leave";off_mark:string|null;shift_type_id:number|null;leave_type_id:number|null;hours:number|null;marker:string|null;store_support:number}[];
 shifts:{id:number;code:string;name:string}[];leaveTypes:{id:number;code:string;name:string}[];holidays:{date:string;name:string}[];
 labels:Record<string,Record<string,string>>;rules:string;noteItems:{prefix:string|null;text:string}[];changed:string[];
}
export function HrRosterReadonly({data}:{data:SelfRosterData}){
 const dates=rosterMonthDates(data.month),holidays=new Map(data.holidays.map(x=>[x.date,x.name]));
 const cells=new Map(data.days.map(x=>[x.employee_id+"|"+x.work_date,x])),changed=new Set(data.changed);
 const dayClass=(d:string)=>rosterDayClass(d,holidays,data.anchorDate);
 function label(person:SelfRosterData["employees"][number],d:string){
  const c=cells.get(person.id+"|"+d);
  if(!c)return changed.has(person.id+"|"+d)?"－":"";
  if(c.kind==="off"){if(c.off_mark==="x")return "X";if(person.skipChecks===1)return "";const l=data.labels[String(person.id)]?.[d];return l==="regular_off"?"例":l==="rest_day"?"休":""}
  if(person.scheduleMode==="none")return "";
  if(c.kind==="shift")return data.shifts.find(x=>x.id===c.shift_type_id)?.code??"";
  if(c.kind==="leave")return data.leaveTypes.find(x=>x.id===c.leave_type_id)?.code??"";
  return typeof c.hours==="number"?String(c.hours):"";
 }
 return <>
  <div className="hr-roster-scroll cy-mobile-matrix" role="region" aria-label="班表，可左右捲動" tabIndex={0}>
   <table className="hr-roster-table hr-roster-readonly"><colgroup><col className="hr-col-title"/><col className="hr-col-name"/>{dates.map(d=><col key={d}/>)}</colgroup>
    <thead><tr><th rowSpan={2}>職稱</th><th rowSpan={2}>人員姓名</th>{dates.map(d=><th key={d} title={holidays.get(d)??""} className={dayClass(d)}>{Number(d.slice(-2))}</th>)}</tr>
     <tr>{dates.map(d=><th key={d} className={dayClass(d)}>{rosterWeekdays[new Date(d+"T00:00:00Z").getUTCDay()]}</th>)}</tr></thead>
    <tbody>{data.employees.map(p=><tr className="hr-roster-employee" key={p.id}><td>{p.jobTitle??"未設定"}</td><th scope="row">{p.name}</th>
     {dates.map(d=>{const c=cells.get(p.id+"|"+d),red=changed.has(p.id+"|"+d);
      return <td key={d} className={dayClass(d)+(red?"hr-roster-changed ":"")+(c?.kind==="leave"||c?.kind==="off"&&c.off_mark!=="x"?"hr-roster-off":"")+(c?.kind==="leave"?" hr-roster-leave":"")}>
       <span className="hr-roster-cell hr-roster-cell-static"><span className="hr-roster-cell-label">{label(p,d)}</span>{c?.marker?<small>{c.marker==="home"?"居":"擺攤"}</small>:null}{c?.kind==="shift"&&c.store_support===1?<small className="hr-store-support">門</small>:null}</span></td>})}
    </tr>)}</tbody></table>
  </div>
  {data.noteItems.length||data.rules?<div className="hr-roster-readonly-text">
   {data.noteItems.length?<section aria-label="備註"><h3>備註</h3><ol>{data.noteItems.map((x,i)=><li key={i}>{x.prefix?<b>{x.prefix}</b>:null}{x.text}</li>)}</ol></section>:null}
   {data.rules?<section aria-label="注意事項"><h3>注意事項</h3><div className="hr-roster-rules">{data.rules}</div></section>:null}
  </div>:null}
 </>;
}

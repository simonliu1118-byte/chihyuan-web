/** Shared by the manager roster and the read-only 我的資料 → 班表 table, so both draw the same grid. */
export const rosterWeekdays=["日","一","二","三","四","五","六"];
const dayMs=86400000;
export const isRosterWeekend=(d:string)=>[0,6].includes(new Date(d+"T00:00:00Z").getUTCDay());
export const rosterMonthDates=(m:string)=>{const [y,n]=m.split("-").map(Number);return Array.from({length:new Date(Date.UTC(y,n,0)).getUTCDate()},(_,i)=>m+"-"+String(i+1).padStart(2,"0"))};
/** One class set per date: weekend or national-holiday shading and the 雙週 line. */
export function rosterDayClass(d:string,holidays:ReadonlyMap<string,string>,anchor:string|null):string{
 return (holidays.has(d)?"hr-national-holiday ":isRosterWeekend(d)?"hr-holiday ":"")+(anchor&&new Date(d+"T00:00:00Z").getUTCDay()===1&&(Date.parse(d+"T00:00:00Z")-Date.parse(anchor+"T00:00:00Z"))%(14*dayMs)===0?"hr-cycle ":"");
}

import {HrValidationError} from "./hr-validation";

/**
 * 人事月結：(門市, 月份) 一列即已月結。月結後該門市員工在該月的班表、出勤、請假、加班補休不可異動。
 * 鎖定檢查有兩層：寫入前先查（回傳清楚訊息），寫入時再把同樣條件放進同一個 D1 batch（避免同時月結穿過）。
 */
const MONTH=/^20\d\d-(0[1-9]|1[0-2])$/;
export const monthLabel=(month:string)=>month.replace("-","/");
export const closedMessage=(month:string)=>monthLabel(month)+" 已月結，請先解除月結";
export function closeMonth(value:string):string{
 if(!MONTH.test(value))throw new HrValidationError("month","月份須 YYYY-MM");
 return value;
}
export const monthsOf=(dates:Iterable<string>)=>[...new Set([...dates].map(x=>x.slice(0,7)))].sort();
export interface CloseScope {storeId?:number;employeeId?:number}
const closedSql=(scope:CloseScope)=>scope.storeId!==undefined
 ?{sql:"SELECT month FROM hr_month_closes WHERE store_id=? AND month=?",args:(m:string)=>[scope.storeId,m]}
 :{sql:"SELECT c.month FROM hr_month_closes c WHERE c.month=? AND c.store_id=(SELECT store_id FROM hr_employee_current WHERE id=?)",args:(m:string)=>[m,scope.employeeId]};
/** Pre-write check with a readable message. */
export async function assertMonthsOpen(db:D1Database,scope:CloseScope,months:readonly string[]){
 const q=closedSql(scope);
 for(const month of months){
  if(await db.prepare(q.sql).bind(...q.args(month)).first())throw new HrValidationError("month",closedMessage(month),409);
 }
}
/** Conditional statement for the write's own batch: aborts the whole batch when the month is closed. */
export function monthOpenGuards(db:D1Database,scope:CloseScope,months:readonly string[]):D1PreparedStatement[]{
 return months.map(month=>scope.storeId!==undefined
  ?db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM hr_month_closes WHERE store_id=? AND month=?) THEN json('') ELSE 1 END AS month_open").bind(scope.storeId,month)
  :db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM hr_month_closes c WHERE c.month=? AND c.store_id=(SELECT store_id FROM hr_employee_current WHERE id=?)) THEN json('') ELSE 1 END AS month_open").bind(month,scope.employeeId));
}
/** Runs the write batch behind the month guards; a closed month always reports 409 with the standard message. */
export async function guardedBatch(db:D1Database,scope:CloseScope,months:readonly string[],statements:D1PreparedStatement[]){
 const uniq=[...new Set(months)];
 await assertMonthsOpen(db,scope,uniq);
 try{return await db.batch([...monthOpenGuards(db,scope,uniq),...statements])}
 catch(error){await assertMonthsOpen(db,scope,uniq);throw error}
}
export async function isMonthClosed(db:D1Database,storeId:number|null,month:string){
 if(storeId==null)return false;
 return !!(await db.prepare("SELECT 1 FROM hr_month_closes WHERE store_id=? AND month=?").bind(storeId,month).first());
}
export async function closedMonthsInYear(db:D1Database,storeId:number|null,year:number):Promise<string[]>{
 if(storeId==null)return [];
 return ((await db.prepare("SELECT month FROM hr_month_closes WHERE store_id=? AND month LIKE ? ORDER BY month LIMIT 13").bind(storeId,year+"-%").all<{month:string}>()).results??[]).map(x=>x.month);
}


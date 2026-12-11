import type {HrPaymentType} from '../../../shared/hr';
/** The parts of a salary record the card and dialogs describe. Older payloads may lack the 實領／全勤 columns. */
export interface SalaryDescribed {
 effective_date:string;payment_type:HrPaymentType;base_amount:number;net_guaranteed?:number;attendance_amount?:number;
 allowances:readonly {item_type_id?:number;item_name:string;amount:number;is_regular:number}[];
}
export const grouped=(value:number)=>(value||0).toLocaleString('zh-TW');
const yuan=(value:number)=>grouped(value)+' 元';
const typeLabel=(type:HrPaymentType)=>type==='hourly'?'時薪':'月薪';
const keyOf=(a:SalaryDescribed['allowances'][number])=>a.item_type_id!==undefined?'#'+a.item_type_id:a.item_name;
const isNet=(r:SalaryDescribed)=>!!r.net_guaranteed&&r.payment_type==='monthly';
/** 目前 月薪 70,000 元＋全勤 2,000 元＋經常性津貼 3,513 元（零的部分省略；實領另以標籤顯示）。 */
export function salarySummary(record:SalaryDescribed):string{
 const regular=record.allowances.filter(a=>a.is_regular).reduce((n,a)=>n+a.amount,0),attendance=record.attendance_amount??0;
 return typeLabel(record.payment_type)+' '+yuan(record.base_amount)+(attendance?'＋全勤 '+yuan(attendance):'')+(regular?'＋經常性津貼 '+yuan(regular):'');
}
/** 卡片摘要：月薪 70,000＋全勤 2,000＋津貼 3,513（無「元」，時薪為「時薪 200」）。 */
export function salaryHeadline(record:SalaryDescribed):string{
 const regular=record.allowances.filter(a=>a.is_regular).reduce((n,a)=>n+a.amount,0),attendance=record.attendance_amount??0;
 return typeLabel(record.payment_type)+' '+grouped(record.base_amount)+(attendance?'＋全勤 '+grouped(attendance):'')+(regular?'＋津貼 '+grouped(regular):'');
}
/** 瀏覽表的「薪資內容」：完整內容，含非經常性津貼與實領。 */
export function salaryContent(record:SalaryDescribed):string{
 const other=record.allowances.filter(a=>!a.is_regular).reduce((n,a)=>n+a.amount,0);
 return salarySummary(record)+(other?'＋非經常性津貼 '+yuan(other):'')+(isNet(record)?'・實領':'');
}
/** 與前一筆（較舊）比較的異動內容；第一筆為起薪。 */
export function salaryDiff(previous:SalaryDescribed|null,current:SalaryDescribed):string{
 if(!previous)return '起薪 '+typeLabel(current.payment_type)+' '+grouped(current.base_amount);
 const parts:string[]=[];
 if(previous.payment_type!==current.payment_type)parts.push('改為'+typeLabel(current.payment_type)+' '+grouped(current.base_amount));
 else if(previous.base_amount!==current.base_amount)parts.push((current.payment_type==='hourly'?'時薪 ':'本薪 ')+grouped(previous.base_amount)+' → '+grouped(current.base_amount));
 const before=previous.attendance_amount??0,after=current.attendance_amount??0;
 if(before!==after)parts.push(!before?'全勤 新增 '+grouped(after):!after?'全勤 取消':'全勤 '+grouped(before)+' → '+grouped(after));
 const old=new Map(previous.allowances.map(a=>[keyOf(a),a])),seen=new Set<string>();
 for(const a of current.allowances){
  const key=keyOf(a),was=old.get(key);seen.add(key);
  if(!was)parts.push(a.item_name+' 新增 '+grouped(a.amount));
  else if(was.amount!==a.amount)parts.push(a.item_name+' '+grouped(was.amount)+' → '+grouped(a.amount));
  else if(!!was.is_regular!==!!a.is_regular)parts.push(a.item_name+(a.is_regular?' 改為經常性':' 改為非經常性'));
 }
 for(const a of previous.allowances)if(!seen.has(keyOf(a)))parts.push(a.item_name+' 取消');
 if(isNet(previous)!==isNet(current))parts.push(isNet(current)?'改為實領':'取消實領');
 return parts.length?parts.join('、'):'無變動';
}
/** Records come newest first; the previous record of rows[i] is the next older one. */
export function salaryDiffs<T extends SalaryDescribed>(rows:readonly T[]):string[]{
 return rows.map((row,i)=>salaryDiff(rows[i+1]??null,row));
}
/** A record as the employee detail API returns it (with the edit lock). */
export interface SalaryRecordFull extends SalaryDescribed {
 id:number;reason:string;locked?:boolean;lockedMonth?:string|null;
 allowances:{item_type_id:number;item_name:string;amount:number;is_regular:number}[];
}
export const lockText=(month:string|null|undefined)=>'此薪資設定已用於 '+(month??'').replace('-','/')+' 薪資，無法修改';
/** 每月合計 = 本薪＋全勤＋經常性津貼；時薪沒有每月合計。 */
export const monthlyTotal=(r:SalaryDescribed|null)=>!r||r.payment_type==='hourly'?null:r.base_amount+(r.attendance_amount??0)+r.allowances.filter(a=>a.is_regular).reduce((n,a)=>n+a.amount,0);

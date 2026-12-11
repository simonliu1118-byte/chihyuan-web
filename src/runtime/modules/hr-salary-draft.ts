import type {HrPaymentType} from '../../../shared/hr';
interface SalarySnapshot {effective_date:string;payment_type:HrPaymentType;base_amount:number;net_guaranteed?:number;attendance_amount?:number;allowances:readonly {item_type_id:number;amount:number;is_regular:number}[]}
/** Copy an effective saved salary into a new amendment; future records never become today's defaults. */
export function salaryAmendmentDraft<T extends SalarySnapshot>(records:readonly T[],today:string){
 const current=records.find(row=>row.effective_date<=today)??null;
 return {current,form:current?{effectiveDate:today,paymentType:current.payment_type,baseAmount:String(current.base_amount),attendanceAmount:String(current.attendance_amount??0),netGuaranteed:current.payment_type==='monthly'&&current.net_guaranteed===1}
   :{effectiveDate:today,paymentType:'monthly' as HrPaymentType,baseAmount:'',attendanceAmount:'0',netGuaranteed:false},
  allowances:current?.allowances.map(row=>({itemTypeId:String(row.item_type_id),amount:String(row.amount),isRegular:!!row.is_regular}))??[]};
}
/** The same copy for an existing record being edited (the form keeps that record's own effective date). */
export function salaryEditDraft<T extends SalarySnapshot>(record:T){
 return {form:{effectiveDate:record.effective_date,paymentType:record.payment_type,baseAmount:String(record.base_amount),attendanceAmount:String(record.attendance_amount??0),netGuaranteed:record.payment_type==='monthly'&&record.net_guaranteed===1},
  allowances:record.allowances.map(row=>({itemTypeId:String(row.item_type_id),amount:String(row.amount),isRegular:!!row.is_regular}))};
}

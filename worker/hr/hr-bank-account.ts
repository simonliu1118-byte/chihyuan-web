import {maskAccountNo,type BankAccountInput,type BankAccountResponse,type BankAccountView,type BankTransferRow} from "../../shared/hr-bank";
import {AuditService} from "../audit/audit-service";
import {directoryCount} from "./hr-bank-directory";
import {HrValidationError,object} from "./hr-validation";

/**
 * 薪資匯款帳戶 (V0.33.31). Same visibility as 身分證字號: the account number is masked everywhere except the audited reveal calls.
 * 本人可改自己的帳戶（立即生效、寫稽核、鈴鐺通知人事）；人事也可改（寫稽核）。每次變更另記一列 hr_bank_account_changes。
 */
type Ctx={actor:number;requestId:string;now:string};
type Row={bank_code:string;bank_name:string;branch_code:string;branch_name:string;account_no:string;account_name:string;updated_at:string;updated_via:"self"|"hr"};
const text=(v:unknown,field:string,label:string)=>{
 if(typeof v!=="string"||!v.trim()||v.trim().length>60)throw new HrValidationError(field,label+"必填，且不可超過 60 字");
 return v.trim();
};
/** Hyphens and spaces typed for readability are dropped; what is stored is 1–16 digits. */
export function normalizeAccountNo(v:unknown):string{
 if(typeof v!=="string")throw new HrValidationError("accountNo","帳號必填");
 const digits=v.replace(/[\s-]/g,"");
 if(!/^\d{1,16}$/.test(digits))throw new HrValidationError("accountNo","帳號須為 1 至 16 位數字（可含連字號）");
 return digits;
}
export function parseBankAccount(raw:unknown):BankAccountInput{
 const v=object(raw);
 const bankCode=typeof v.bankCode==="string"?v.bankCode.trim():"",branchCode=typeof v.branchCode==="string"?v.branchCode.trim():"";
 if(!/^\d{3}$/.test(bankCode))throw new HrValidationError("bankCode","銀行代碼須為 3 碼數字");
 if(!/^\d{4}$/.test(branchCode))throw new HrValidationError("branchCode","分行代碼須為 4 碼數字");
 return {bankCode,bankName:text(v.bankName,"bankName","銀行名稱"),branchCode,branchName:text(v.branchName,"branchName","分行名稱"),
  accountNo:normalizeAccountNo(v.accountNo),accountName:text(v.accountName,"accountName","戶名")};
}
const view=(r:Row):BankAccountView=>({bankCode:r.bank_code,bankName:r.bank_name,branchCode:r.branch_code,branchName:r.branch_name,accountMasked:maskAccountNo(r.account_no),accountName:r.account_name,updatedAt:r.updated_at,updatedVia:r.updated_via});
const auditShape=(r:Row|BankAccountInput|null)=>{
 if(!r)return null;
 const a=r as Row&BankAccountInput;
 return {bankCode:a.bank_code??a.bankCode,branchCode:a.branch_code??a.branchCode,accountMasked:maskAccountNo(a.account_no??a.accountNo),accountName:a.account_name??a.accountName};
};

export class HrBankAccountService{
 constructor(private db:D1Database){}
 private async employee(id:number){
  const e=await this.db.prepare("SELECT id,employee_no FROM hr_employees WHERE id=?").bind(id).first<{id:number;employee_no:string}>();
  if(!e)throw new HrValidationError("id","員工不存在",404);
  return e;
 }
 private async row(id:number){return this.db.prepare("SELECT bank_code,bank_name,branch_code,branch_name,account_no,account_name,updated_at,updated_via FROM hr_bank_accounts WHERE employee_id=?").bind(id).first<Row>()}
 async get(id:number,forHr=false):Promise<BankAccountResponse>{
  await this.employee(id);
  const r=await this.row(id);
  const out:BankAccountResponse={account:r?view(r):null,directoryCount:await directoryCount(this.db)};
  if(forHr)out.pendingChange=await this.db.prepare("SELECT MAX(changed_at) AS changedAt FROM hr_bank_account_changes WHERE employee_id=? AND via='self' AND acknowledged_at IS NULL").bind(id)
   .first<{changedAt:string|null}>().then(x=>x?.changedAt?{changedAt:x.changedAt}:null);
  return out;
 }
 /** Effective immediately. The new row, its change record and the audit entry commit together. */
 async save(id:number,raw:unknown,ctx:Ctx,via:"self"|"hr"):Promise<BankAccountResponse>{
  const e=await this.employee(id),input=parseBankAccount(raw),before=await this.row(id);
  const match=await this.db.prepare(`SELECT EXISTS(SELECT 1 FROM hr_bank_directory) AS populated,
    EXISTS(SELECT 1 FROM hr_bank_directory WHERE bank_code=? AND bank_name=? AND branch_code=? AND branch_name=?) AS valid`)
    .bind(input.bankCode,input.bankName,input.branchCode,input.branchName).first<{populated:number;valid:number}>();
  if(match?.populated&&!match.valid)throw new HrValidationError("branchCode","銀行或分行與官方清單不符，請重新選擇");
  await this.db.batch([
   this.db.prepare("INSERT INTO hr_bank_accounts(employee_id,bank_code,bank_name,branch_code,branch_name,account_no,account_name,updated_at,updated_by,updated_via) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(employee_id) DO UPDATE SET bank_code=excluded.bank_code,bank_name=excluded.bank_name,branch_code=excluded.branch_code,branch_name=excluded.branch_name,account_no=excluded.account_no,account_name=excluded.account_name,updated_at=excluded.updated_at,updated_by=excluded.updated_by,updated_via=excluded.updated_via")
    .bind(id,input.bankCode,input.bankName,input.branchCode,input.branchName,input.accountNo,input.accountName,ctx.now,ctx.actor,via),
   this.db.prepare("INSERT INTO hr_bank_account_changes(employee_id,changed_at,changed_by,via) VALUES(?,?,?,?)").bind(id,ctx.now,ctx.actor,via),
   new AuditService(this.db).prepareRecord({entityType:"hr_bank_account",entityKey:e.employee_no,action:via==="self"?"hr_bank_account.self_updated":"hr_bank_account.updated",actorEmployeeId:ctx.actor,requestId:ctx.requestId,before:auditShape(before),after:auditShape(input)}),
  ]);
  return this.get(id,via==="hr");
 }
 /** Audited reveal. HR passes `self=false`; the person reading their own record is still logged (cheap, and the account is money). */
 async reveal(id:number,ctx:Ctx,self:boolean):Promise<{accountNo:string|null}>{
  const e=await this.employee(id),r=await this.db.prepare("SELECT account_no FROM hr_bank_accounts WHERE employee_id=?").bind(id).first<{account_no:string}>();
  await new AuditService(this.db).record({entityType:"hr_bank_account",entityKey:e.employee_no,action:self?"hr_bank_account.self_viewed":"hr_bank_account.viewed",actorEmployeeId:ctx.actor,requestId:ctx.requestId,after:{accountMasked:maskAccountNo(r?.account_no)}});
  return {accountNo:r?.account_no??null};
 }
 /** HR has seen the employee's own changes: they stop appearing in the bell. */
 async acknowledge(id:number,ctx:Ctx){
  const e=await this.employee(id);
  const r=await this.db.prepare("UPDATE hr_bank_account_changes SET acknowledged_at=?,acknowledged_by=? WHERE employee_id=? AND via='self' AND acknowledged_at IS NULL").bind(ctx.now,ctx.actor,id).run();
  if(r.meta.changes)await new AuditService(this.db).record({entityType:"hr_bank_account",entityKey:e.employee_no,action:"hr_bank_account.acknowledged",actorEmployeeId:ctx.actor,requestId:ctx.requestId,after:{acknowledged:r.meta.changes}});
  return {acknowledged:r.meta.changes};
 }
 /**
  * 薪資匯款資料: only for a month that has confirmed (not yet paid) payroll, and only those confirmed rows.
  * Every call is audited. An account counts as "changed" if it changed after the employee's previous paid payroll, or within this month.
  */
 async payrollTransfer(month:string,ctx:Ctx):Promise<{month:string;rows:BankTransferRow[]}>{
  if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month))throw new HrValidationError("month","薪資月份不正確");
  const runs=(await this.db.prepare(`SELECT r.employee_id,e.employee_no,e.name,json_extract(r.result_json,'$.net') AS net,
    (SELECT MAX(p.paid_at) FROM hr_payroll_runs p WHERE p.employee_id=r.employee_id AND p.status='paid' AND p.month<r.month) AS prev_paid
   FROM hr_payroll_runs r JOIN hr_employees e ON e.id=r.employee_id WHERE r.month=? AND r.status='confirmed' ORDER BY e.employee_no,e.id LIMIT 501`).bind(month)
   .all<{employee_id:number;employee_no:string;name:string;net:number|null;prev_paid:string|null}>()).results??[];
  if(!runs.length)throw new HrValidationError("month","此月份沒有已確認、尚未發放的薪資，無法顯示匯款資料",409);
  if(runs.length>500)throw new HrValidationError("limit","本月人數超過500人，請縮小範圍");
  const monthStart=new Date(month+"-01T00:00:00+08:00").toISOString();
  const rows:BankTransferRow[]=[];
  for(const r of runs){
   const a=await this.db.prepare("SELECT bank_code,bank_name,branch_code,branch_name,account_no,account_name FROM hr_bank_accounts WHERE employee_id=?").bind(r.employee_id).first<Row>();
   const since=r.prev_paid&&r.prev_paid<monthStart?r.prev_paid:monthStart;
   const changed=!!a&&!!(await this.db.prepare("SELECT 1 FROM hr_bank_account_changes WHERE employee_id=? AND changed_at>?").bind(r.employee_id,since).first());
   rows.push({employeeId:r.employee_id,employeeNo:r.employee_no,name:r.name,net:Number(r.net??0),changed,
    account:a?{bankCode:a.bank_code,bankName:a.bank_name,branchCode:a.branch_code,branchName:a.branch_name,accountNo:a.account_no,accountName:a.account_name}:null});
  }
  await new AuditService(this.db).record({entityType:"hr_payroll_transfer",entityKey:month,action:"hr_payroll_transfer.viewed",actorEmployeeId:ctx.actor,requestId:ctx.requestId,after:{month,employees:rows.length,withoutAccount:rows.filter(x=>!x.account).length,changed:rows.filter(x=>x.changed).length}});
  return {month,rows};
 }
}
/** Bell: employees who changed their own account and HR has not acknowledged yet. */
export async function bankChangePending(db:D1Database,allowed:boolean):Promise<{count:number;names:string[]}>{
 if(!allowed)return {count:0,names:[]};
 const rows=(await db.prepare("SELECT e.name FROM hr_employees e WHERE EXISTS(SELECT 1 FROM hr_bank_account_changes c WHERE c.employee_id=e.id AND c.via='self' AND c.acknowledged_at IS NULL) ORDER BY e.employee_no LIMIT 100").all<{name:string}>()).results??[];
 return {count:rows.length,names:rows.map(r=>r.name)};
}

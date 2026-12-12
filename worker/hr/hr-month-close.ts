import {AuditService} from "../audit/audit-service";
import {HrAttendanceService} from "./hr-attendance-service";
import {HrRosterService} from "./hr-roster-service";
import {HrValidationError,object,required} from "./hr-validation";
import {closeMonth,monthLabel} from "./hr-month-lock";
import {monthHasEnded} from "../../shared/hr-month-ended";
import type {HrContext} from "./hr-service";

export interface MonthBlocker {employeeId:number;name:string;date:string;kind:"absent"|"missing_punch"|"roster_approval";message:string}
export class HrMonthCloseBlockedError extends Error{constructor(readonly blockers:MonthBlocker[]){super("HR_MONTH_CLOSE_BLOCKED")}}
export class HrMonthCloseService{
 constructor(private db:D1Database){}
 private async store(storeId:number){
  if(!Number.isSafeInteger(storeId)||storeId<=0||!(await this.db.prepare("SELECT id FROM hr_stores WHERE id=?").bind(storeId).first()))throw new HrValidationError("storeId","門市不存在",404);
 }
 async state(storeId:number,month:string){
  const row=await this.db.prepare("SELECT c.closed_at,c.closed_by,c.revision,m.display_name FROM hr_month_closes c LEFT JOIN app_members m ON m.id=c.closed_by WHERE c.store_id=? AND c.month=?").bind(storeId,month).first<{closed_at:string;closed_by:number;revision:number;display_name:string|null}>();
  return row?{closed:true,closedAt:row.closed_at,closedBy:row.display_name??String(row.closed_by),closedById:row.closed_by,revision:row.revision}:{closed:false,closedAt:null,closedBy:null,closedById:null,revision:0};
 }
 /**
  * 阻擋項目：未打卡且無請假的排班日（曠職）、缺卡、須核准但尚未核准的班表。
  * 曠職沿用「薪資特殊出勤確認」(hr_payroll_day_reviews kind=absence) 當作已確認；遲到、早退為已計算的扣款事實，沒有待確認狀態，不列入阻擋。
  */
 async blockers(storeId:number,month:string):Promise<MonthBlocker[]>{
  const list:MonthBlocker[]=[];
  const [anomalies,reviews]=await Promise.all([
   new HrAttendanceService(this.db).anomalies(storeId,month),
   this.db.prepare("SELECT r.employee_id,r.work_date,r.kind FROM hr_payroll_day_reviews r WHERE r.work_date BETWEEN ? AND ? AND r.employee_id IN (SELECT id FROM hr_employee_current WHERE store_id=?) LIMIT 3101").bind(month+"-01",month+"-31",storeId).all<{employee_id:number;work_date:string;kind:string}>()
  ]);
  const confirmedAbsence=new Set((reviews.results??[]).filter(r=>r.kind==="absence").map(r=>r.employee_id+"|"+r.work_date));
  for(const a of anomalies){
   if(a.anomalies.includes("曠職")&&!confirmedAbsence.has(a.employeeId+"|"+a.date))
    list.push({employeeId:a.employeeId,name:a.name,date:a.date,kind:"absent",message:"排班日未打卡且無請假，請補打卡、補假單或確認曠班"});
   if(a.anomalies.includes("缺卡"))
    list.push({employeeId:a.employeeId,name:a.name,date:a.date,kind:"missing_punch",message:"缺卡，請補正打卡"});
  }
  for(const p of await new HrRosterService(this.db).pendingApprovals(storeId,month))
   list.push({employeeId:p.employeeId,name:p.name,date:p.startDate,kind:"roster_approval",message:p.kind==="consecutive"?"連續上班 6 天（"+p.startDate.slice(5).replace("-","/")+"–"+p.endDate.slice(5).replace("-","/")+"）須主管核准":"兼職單日排班超過 8 小時須核准"});
  return list.sort((a,b)=>a.date.localeCompare(b.date)||a.employeeId-b.employeeId);
 }
 async get(storeId:number,month:string){
  closeMonth(month);await this.store(storeId);
  const state=await this.state(storeId,month);
  return {...state,blockers:state.closed?[]:await this.blockers(storeId,month)};
 }
 async close(storeId:number,month:string,ctx:HrContext){
  closeMonth(month);await this.store(storeId);
  if((await this.state(storeId,month)).closed)throw new HrValidationError("month",monthLabel(month)+" 已月結",409);
  // 月結鎖定只能在該月結束之後（臺灣時間）；該月最後一天當天或之前一律拒絕。
  if(!monthHasEnded(month,new Date(Date.parse(ctx.now)+8*3600000).toISOString().slice(0,10)))throw new HrValidationError("month","這個月還沒結束，不能月結鎖定",409);
  const blockers=await this.blockers(storeId,month);
  if(blockers.length)throw new HrMonthCloseBlockedError(blockers);
  await this.db.batch([
   this.db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM hr_month_closes WHERE store_id=? AND month=?) THEN json('') ELSE 1 END").bind(storeId,month),
   this.db.prepare("INSERT INTO hr_month_closes(store_id,month,closed_at,closed_by) VALUES(?,?,?,?)").bind(storeId,month,ctx.now,ctx.actor),
   new AuditService(this.db).prepareRecord({entityType:"hr_month_close",entityKey:storeId+"|"+month,action:"hr_month_close.closed",actorEmployeeId:ctx.actor,requestId:ctx.requestId,after:{storeId,month}})
  ]);
  return this.get(storeId,month);
 }
 async reopen(storeId:number,month:string,raw:unknown,ctx:HrContext){
  closeMonth(month);await this.store(storeId);
  const reason=required(object(raw).reason,"reason",1000);
  const before=await this.state(storeId,month);
  if(!before.closed)throw new HrValidationError("month",monthLabel(month)+" 尚未月結",409);
  await this.db.batch([
   this.db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM hr_month_closes WHERE store_id=? AND month=? AND revision=?) THEN 1 ELSE json('') END").bind(storeId,month,before.revision),
   this.db.prepare("DELETE FROM hr_month_closes WHERE store_id=? AND month=? AND revision=?").bind(storeId,month,before.revision),
   new AuditService(this.db).prepareRecord({entityType:"hr_month_close",entityKey:storeId+"|"+month,action:"hr_month_close.reopened",actorEmployeeId:ctx.actor,requestId:ctx.requestId,before:{closedAt:before.closedAt,closedBy:before.closedById},after:{storeId,month,reason}})
  ]);
  return this.get(storeId,month);
 }
}

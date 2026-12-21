import {GENDER_EQUALITY_2026,LEGAL_SCHEDULES,type LegalScheduleState} from "../../shared/hr-legal-schedule";
import {AuditService} from "../audit/audit-service";
import {HrValidationError,nullableDate} from "./hr-validation";
import type {HrContext} from "./hr-service";

/** 待施行的法規修正：施行日期（NULL＝照舊規定）。找不到列也當作尚未施行。 */
export async function legalSchedules(db:D1Database):Promise<LegalScheduleState[]>{
 const rows=(await db.prepare("SELECT key,effective_date,updated_at FROM hr_legal_schedules ORDER BY key LIMIT 50").all<LegalScheduleState>()).results??[];
 return LEGAL_SCHEDULES.map(d=>rows.find(r=>r.key===d.key)??{key:d.key,effective_date:null,updated_at:null});
}
/** 鈴鐺：法規修正待施行（施行日期未填，或只是提醒的 waiting 項）；已填施行日期的視為處理完畢。只有超級管理員查。 */
export async function legalSchedulePending(db:D1Database,allowed:boolean):Promise<{count:number;names:string[]}>{
 if(!allowed)return {count:0,names:[]};
 const states=await legalSchedules(db);
 const names=LEGAL_SCHEDULES.filter(d=>d.waiting||!states.find(r=>r.key===d.key)?.effective_date).map(d=>d.title);
 return {count:names.length,names};
}
export async function genderEqualityEffective(db:D1Database):Promise<string|null>{
 return (await db.prepare("SELECT effective_date FROM hr_legal_schedules WHERE key=?").bind(GENDER_EQUALITY_2026).first<{effective_date:string|null}>())?.effective_date??null;
}
/** 超級管理員填上（或清除）施行日期；每次留稽核紀錄。 */
export async function saveLegalSchedule(db:D1Database,raw:unknown,ctx:HrContext){
 const v=(raw&&typeof raw==="object"?raw:{}) as Record<string,unknown>;
 const definition=LEGAL_SCHEDULES.find(d=>d.key===v.key);
 if(!definition)throw new HrValidationError("key","待施行項目不正確");
 if(definition.waiting)throw new HrValidationError("key","此項新規定尚未寫入系統，不能填施行日期");
 const effective=nullableDate(v.effectiveDate,"effectiveDate");
 const before=(await legalSchedules(db)).find(r=>r.key===definition.key)?.effective_date??null;
 if(before===effective)return {saved:true};
 await db.batch([
  db.prepare("INSERT INTO hr_legal_schedules(key,law_key,effective_date,updated_at,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET effective_date=excluded.effective_date,updated_at=excluded.updated_at,updated_by=excluded.updated_by")
   .bind(definition.key,definition.lawKey,effective,ctx.now,ctx.actor),
  new AuditService(db).prepareRecord({entityType:"hr_setting",entityKey:"legal-schedule:"+definition.key,action:"hr_setting.updated",actorEmployeeId:ctx.actor,requestId:ctx.requestId,before:{effectiveDate:before},after:{effectiveDate:effective,title:definition.title}}),
 ]);
 return {saved:true};
}

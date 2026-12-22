import { AuditService } from "../audit/audit-service";
import { HrValidationError,date,integer,object,optional,required } from "./hr-validation";
import {MAX_ROSTER_NOTES,MAX_ROSTER_NOTE_LENGTH,readRosterJson,type RosterTextDefault,type RosterTextKind} from "../../shared/hr-roster-text";
import type { HrContext } from "./hr-service";
export type HrSettingName="stores"|"job-titles"|"shift-types";
const tables:Record<HrSettingName,string>={"stores":"hr_stores","job-titles":"hr_job_titles","shift-types":"hr_shift_types"};
function clock(value:unknown,key:string):string {
 const s=required(value,key,5);
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(s))throw new HrValidationError(key,"時間格式須為 HH:mm");
 return s;
}
const mins=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3));
/** 彈性班別沒有固定時間：存名義值（資料表欄位不可空白），程式不會使用；正常工時固定 8 小時。 */
export const FLEXIBLE_SHIFT={start:"09:00",end:"18:00",breakStart:"12:00",breakEnd:"13:00",normalMinutes:480};
export function shiftPayload(raw:unknown) {
 const v=object(raw);
 if(v.isFlexible===true)return {...FLEXIBLE_SHIFT,flexible:true};
 const start=clock(v.startTime,"startTime"),end=clock(v.endTime,"endTime");
 const a=mins(start),b=mins(end);
 const breakStart=v.breakStart?clock(v.breakStart,"breakStart"):null,breakEnd=v.breakEnd?clock(v.breakEnd,"breakEnd"):null;
 if(b<=a||(breakStart===null)!==(breakEnd===null))throw new HrValidationError("startTime","班別時段錯誤");
 let rest=0;
 if(breakStart&&breakEnd){const c=mins(breakStart),d=mins(breakEnd);
  if(c<a||d>b||c>=d)throw new HrValidationError("breakStart","休息必須位於班別內");rest=d-c;
 }
 const normalMinutes=b-a-rest;
 if(normalMinutes<0||normalMinutes>600)throw new HrValidationError("normalMinutes","正常工時超過 10 小時");
 if(v.normalMinutes!==undefined&&Number(v.normalMinutes)!==normalMinutes)
   throw new HrValidationError("normalMinutes","正常工時應等於班別長度減休息");
 return {start,end,breakStart,breakEnd,normalMinutes,flexible:false};
}
export function mondayAnchor(input:unknown):string {
 const d=date(input,"cycleAnchorDate");
 if(new Date(d+"T00:00:00Z").getUTCDay()!==1)throw new HrValidationError("cycleAnchorDate","起算日須為星期一");
 return d;
}
function config(type:HrSettingName,raw:unknown) {
 const v=object(raw),name=required(v.name,"name",100);
 const sort=integer(v.sortOrder??0,"sortOrder"),active=v.isActive===false?0:1;
 if(type==="stores")return {fields:["name","sort_order","is_active","cycle_anchor_date","rules_template"],
  args:[name,sort,active,mondayAnchor(v.cycleAnchorDate),optional(v.rulesTemplate,"rulesTemplate",3000)??""]};
 if(type==="job-titles")return {fields:["name","sort_order","is_active"],args:[name,sort,active]};
 const t=shiftPayload(v),code=required(v.code,"code",2);
 return {fields:["code","name","start_time","end_time","break_start","break_end","normal_minutes","is_flexible","sort_order","is_active"],
  args:[code,name,t.start,t.end,t.breakStart,t.breakEnd,t.normalMinutes,t.flexible?1:0,sort,active]};
}
export class HrSettingsService {
 constructor(private db:D1Database){}
 private audit(ctx:HrContext,key:string,before:Record<string,unknown>|null,after:Record<string,unknown>|null) {
  return new AuditService(this.db).prepareRecord({entityType:"hr_setting",entityKey:key,action:"hr_setting.updated",actorEmployeeId:ctx.actor,requestId:ctx.requestId,before,after});
 }
 async list(type:HrSettingName) {return (await this.db.prepare("SELECT * FROM "+tables[type]+" ORDER BY sort_order,id LIMIT 100").all()).results??[];}
 async write(type:HrSettingName,body:unknown,ctx:HrContext,id?:number) {
  const table=tables[type];if(!table)throw new HrValidationError("type","設定項目不正確");
  const v=config(type,body),previous=id?await this.db.prepare("SELECT * FROM "+table+" WHERE id=?").bind(id).first<Record<string,unknown>>():null;
  if(id&&!previous)throw new HrValidationError("id","設定項目不存在",404);
  const args=[...v.args,ctx.now];
  const sql=id?"UPDATE "+table+" SET "+v.fields.map(x=>x+"=?").join(",")+",updated_at=? WHERE id=?":
   "INSERT INTO "+table+" ("+v.fields.join(",")+",updated_at"+(type==="stores"?",created_at":"")+") VALUES ("+
    v.fields.map(()=>"?").join(",")+",?"+(type==="stores"?",?":"")+")";
  if(id)args.push(id);else if(type==="stores")args.push(ctx.now);
  await this.db.batch([this.db.prepare(sql).bind(...args),
   this.audit(ctx,type+(id?":"+id:""),previous,Object.fromEntries(v.fields.map((key,i)=>[key,v.args[i]])))]);
  return {saved:true};
 }
 /** 拖拉排序：整份 id 清單依序編號。假別用 10、20、30…（step=10），其他沿用 1、2、3…。 */
 async reorder(type:HrSettingName|"leave-types",raw:unknown,ctx:HrContext,step=1){
  const table=type==="leave-types"?"hr_leave_types":tables[type];if(!table)throw new HrValidationError("type","設定項目不正確");
  const v=object(raw);
  if(!Array.isArray(v.ids)||v.ids.length>100)throw new HrValidationError("ids","排序資料不正確");
  const ids=v.ids.map(x=>integer(x,"id",true));
  const rows=(await this.db.prepare("SELECT id,sort_order FROM "+table+" ORDER BY sort_order,id LIMIT 101").all<{id:number;sort_order:number}>()).results??[];
  const known=new Set(rows.map(x=>x.id));
  if(ids.length!==rows.length||new Set(ids).size!==ids.length||ids.some(id=>!known.has(id)))throw new HrValidationError("ids","設定清單已變更，請重新讀取",409);
  if(ids.every((id,i)=>id===rows[i]?.id))return {saved:true};
  await this.db.batch([...ids.map((id,i)=>this.db.prepare("UPDATE "+table+" SET sort_order=?,updated_at=? WHERE id=?").bind((i+1)*step,ctx.now,id)),this.audit(ctx,type+":order",{ids:rows.map(x=>x.id)},{ids})]);
  return {saved:true};
 }
 async rosterTextDefaults():Promise<RosterTextDefault[]>{
  const rows=(await this.db.prepare("SELECT id,kind,text,store_ids_json FROM hr_roster_text_defaults ORDER BY id LIMIT 1001").all<{id:number;kind:RosterTextKind;text:string;store_ids_json:string}>()).results??[];
  if(rows.length>1000)throw new HrValidationError("limit","預設文字超出上限");
  return rows.map(x=>({id:x.id,kind:x.kind,text:x.text,storeIds:readRosterJson<number[]>(x.store_ids_json,[])}));
 }
 async saveRosterText(raw:unknown,ctx:HrContext,id?:number){
  const v=object(raw),kind=v.kind;
  if(kind!=="note"&&kind!=="rule")throw new HrValidationError("kind","文字類型錯誤");
  const text=required(v.text,"text",kind==="note"?MAX_ROSTER_NOTE_LENGTH:3000);
  if(kind==="note"&&/[\r\n]/.test(text))throw new HrValidationError("text","備註限單列");
  if(!Array.isArray(v.storeIds)||!v.storeIds.length||v.storeIds.length>100)throw new HrValidationError("storeIds","請選擇適用門市");
  const storeIds=v.storeIds.map(x=>integer(x,"storeIds",true));
  const stores=new Set((await this.list("stores")).map(x=>x.id));
  if(new Set(storeIds).size!==storeIds.length||storeIds.some(x=>!stores.has(x)))throw new HrValidationError("storeIds","門市重複或不存在");
  const rows=await this.rosterTextDefaults(),before=id?rows.find(x=>x.id===id):undefined;
  if(id&&(!before||before.kind!==kind))throw new HrValidationError("id","預設文字不存在",404);
  if(!id&&rows.length>=1000)throw new HrValidationError("limit","預設文字超出上限");
  if(kind==="note"&&storeIds.some(s=>rows.filter(x=>x.id!==id&&x.kind==="note"&&x.storeIds.includes(s)).length>=MAX_ROSTER_NOTES))throw new HrValidationError("storeIds","每間門市預設備註最多六項");
  const sql=id?"UPDATE hr_roster_text_defaults SET text=?,store_ids_json=?,updated_at=? WHERE id=?":"INSERT INTO hr_roster_text_defaults(text,store_ids_json,updated_at,kind) VALUES(?,?,?,?)";
  const guard=kind==="note"?this.db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM json_each(?) s WHERE (SELECT COUNT(*) FROM hr_roster_text_defaults d WHERE d.kind='note' AND d.id<>? AND EXISTS(SELECT 1 FROM json_each(d.store_ids_json) j WHERE j.value=s.value))>=6) THEN json('') ELSE 1 END").bind(JSON.stringify(storeIds),id??0):null;
  const affected=[...new Set([...storeIds,...(before?.storeIds??[])])];
  try{await this.db.batch([...(guard?[guard]:[]),this.db.prepare(sql).bind(text,JSON.stringify(storeIds),ctx.now,id??kind),...(kind==="rule"?[this.futureRules(affected,ctx)]:[]),this.audit(ctx,"roster-text:"+(id??"new"),before??null,{kind,text,storeIds})])}
  catch(e){if(e instanceof Error&&/malformed JSON/i.test(e.message))throw new HrValidationError("storeIds","每間門市預設備註最多六項",409);throw e}
  return {saved:true};
 }
 /** A changed 注意事項 default applies from next month: months after the current Taipei month that were
  *  already saved take the new text; this month and earlier keep theirs (the roster offers 更新預設). */
 private futureRules(storeIds:number[],ctx:HrContext){
  const thisMonth=new Date(Date.parse(ctx.now)+8*3600000).toISOString().slice(0,7);
  return this.db.prepare("UPDATE hr_schedule_months SET rules=COALESCE((SELECT group_concat(text,char(10)) FROM (SELECT d.text FROM hr_roster_text_defaults d WHERE d.kind='rule' AND EXISTS(SELECT 1 FROM json_each(d.store_ids_json) j WHERE j.value=hr_schedule_months.store_id) ORDER BY d.id)),''),updated_at=?,updated_by=? WHERE month>? AND store_id IN (SELECT value FROM json_each(?))")
   .bind(ctx.now,ctx.actor,thisMonth,JSON.stringify(storeIds));
 }
 async deleteRosterText(id:number,ctx:HrContext){
  const before=(await this.rosterTextDefaults()).find(x=>x.id===id);
  if(!before)throw new HrValidationError("id","預設文字不存在",404);
  await this.db.batch([this.db.prepare("DELETE FROM hr_roster_text_defaults WHERE id=?").bind(id),...(before.kind==="rule"?[this.futureRules(before.storeIds,ctx)]:[]),this.audit(ctx,"roster-text:"+id,before,null)]);
  return {deleted:true};
 }
 async holidays(year:number) {
  if(!Number.isInteger(year)||year<2000||year>2200)throw new HrValidationError("year","年度超出範圍");
  return (await this.db.prepare("SELECT date,name,note FROM hr_holidays WHERE date>=? AND date<? ORDER BY date LIMIT 400")
    .bind(year+"-01-01",(year+1)+"-01-01").all()).results??[];
 }
 async saveHoliday(raw:unknown,ctx:HrContext) {
  const v=object(raw),day=date(v.date,"date"),name=required(v.name,"name",100),note=optional(v.note,"note",500)??"";
  const before=await this.db.prepare("SELECT * FROM hr_holidays WHERE date=?").bind(day).first<Record<string,unknown>>();
  await this.db.batch([this.db.prepare("INSERT INTO hr_holidays(date,name,note,source) VALUES(?,?,?,'manual') ON CONFLICT(date) DO UPDATE SET name=excluded.name,note=excluded.note,source='manual'").bind(day,name,note),
   this.db.prepare("DELETE FROM hr_holiday_exclusions WHERE date=?").bind(day),this.audit(ctx,"holidays:"+day,before,{date:day,name,note})]);
  return {saved:true};
 }
 async deleteHoliday(input:string,ctx:HrContext) {
  const day=date(input,"date"),before=await this.db.prepare("SELECT * FROM hr_holidays WHERE date=?").bind(day).first<Record<string,unknown>>();
  if(!before)throw new HrValidationError("date","假日不存在",404);
  await this.db.batch([this.db.prepare("DELETE FROM hr_holidays WHERE date=?").bind(day),this.db.prepare("INSERT INTO hr_holiday_exclusions(date,updated_at) VALUES(?,?) ON CONFLICT(date) DO UPDATE SET updated_at=excluded.updated_at").bind(day,ctx.now),this.audit(ctx,"holidays:"+day,before,null)]);
  return {deleted:true};
 }
}

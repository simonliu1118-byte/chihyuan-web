import {HrLeaveService,HrLeaveError} from "../hr/hr-leave-service";
import {HrRosterError} from "../hr/hr-roster-service";
import {HrCompService} from "../hr/hr-comp-service";
import {AuditService} from "../audit/audit-service";
import {HrSettingsService} from "../hr/hr-settings-service";
import {HrValidationError,date,integer,object,required} from "../hr/hr-validation";
import type {HrContext} from "../hr/hr-service";
import {success,failure,json} from "./response";
import {inspectJpeg,putJpegWithRecords,JpegUploadError} from "../files/jpeg-upload";
export interface HrFilesEnv { HR_FILES?: R2Bucket }
export async function handleHrPhase2bRoute(request:Request,db:D1Database,ctx:HrContext,env:HrFilesEnv):Promise<Response|null>{
 const url=new URL(request.url),path=url.pathname,id=ctx.requestId;
 const mLeave=/^\/api\/business\/hr\/employees\/(\d+)\/leave$/.exec(path);
 const mCancelPlan=/^\/api\/business\/hr\/leave-requests\/([0-9a-f-]{36})\/cancel-plan$/.exec(path);
 const mCancel=/^\/api\/business\/hr\/leave-requests\/([0-9a-f-]{36})\/cancel$/.exec(path);
 const mUpload=/^\/api\/business\/hr\/leave-requests\/([0-9a-f-]{36})\/attachments$/.exec(path);
 const mAttachment=/^\/api\/business\/hr\/leave-attachments\/(\d+)$/.exec(path);
 const mNotice=/^\/api\/business\/hr\/annual-leave-years\/(\d+)\/notice$/.exec(path);
 const mEntitlement=/^\/api\/business\/hr\/annual-leave-years\/(\d+)\/entitlement$/.exec(path);
 const mGrant=/^\/api\/business\/hr\/employees\/(\d+)\/comp-time$/.exec(path);
 const mExtend=/^\/api\/business\/hr\/comp-time\/(overtime|grant)\/(\d+)\/extend$/.exec(path);
 const mSettle=/^\/api\/business\/hr\/comp-time\/overtime\/(\d+)\/settle$/.exec(path);
 const isSummary=path==="/api/business/hr/leave/summary",isCreate=path==="/api/business/hr/leave-requests";
 const setting=path==="/api/business/hr/settings/leave-types";
 if(!mLeave&&!mCancel&&!mCancelPlan&&!mUpload&&!mAttachment&&!mNotice&&!mEntitlement&&!mGrant&&!mExtend&&!mSettle&&!isSummary&&!isCreate&&!setting)return null;
 const body=async()=>object(await request.json().catch(()=>null));
 const leave=new HrLeaveService(db);
 try {
  if(setting){
   if(request.method==="GET")return success(await leave.types(),id);
   if(request.method==="PUT")return success(await new HrSettingsService(db).reorder("leave-types",await body(),ctx,10),id);
   if(request.method==="POST"||request.method==="PATCH"){
    const v=await body(),itemId=request.method==="PATCH"?integer(v.id,"id",true):null;
    const existing=itemId?await db.prepare("SELECT * FROM hr_leave_types WHERE id=?").bind(itemId).first<Record<string,unknown>>():null;
    if(itemId&&!existing)throw new HrValidationError("id","假別不存在",404);
    // 順序只由拖拉排序決定：修改保留原順序，新增排在最後（畫面不送 sortOrder）。
    const sort=v.sortOrder!=null?integer(v.sortOrder,"sortOrder"):existing?Number(existing.sort_order)
     :Number((await db.prepare("SELECT COALESCE(MAX(sort_order),0)+10 AS next FROM hr_leave_types").first<{next:number}>())?.next??10);
    const name=required(v.name,"name",100),active=v.isActive===false?0:1;
    if(v.payRatio!=null&&(typeof v.payRatio!=='number'||!Number.isFinite(v.payRatio)||v.payRatio<0||v.payRatio>1))throw new HrValidationError('payRatio','公司假給薪比例須介於0至1');
    const statements:D1PreparedStatement[]=[];
    if(existing?.is_statutory===1)statements.push(db.prepare("UPDATE hr_leave_types SET name=name,sort_order=?,is_active=?,updated_at=? WHERE id=?").bind(sort,active,ctx.now,itemId));
    else if(itemId)statements.push(db.prepare("UPDATE hr_leave_types SET name=?,sort_order=?,is_active=?,quota_days=?,quota_period=?,merge_into_type_id=?,merge_after_days=?,counts_calendar_days=?,event_quota_options=?,requires_reason=?,accepts_proof=?,needs_form=?,comp_kind=?,pay_ratio=?,legal_basis=?,updated_at=? WHERE id=?").bind(name,sort,active,v.quotaDays??null,v.quotaPeriod??null,v.mergeIntoTypeId??null,v.mergeAfterDays??0,v.countsCalendarDays?1:0,v.eventQuotaOptions??null,v.requiresReason?1:0,v.acceptsProof?1:0,v.needsForm===false?0:1,v.compKind??null,v.payRatio??null,v.legalBasis??null,ctx.now,itemId));
    else statements.push(db.prepare("INSERT INTO hr_leave_types(code,name,sort_order,is_statutory,is_active,quota_days,quota_period,merge_into_type_id,merge_after_days,counts_calendar_days,event_quota_options,requires_reason,accepts_proof,needs_form,comp_kind,pay_ratio,legal_basis,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
     .bind(required(v.code,"code",2),name,sort,0,active,v.quotaDays??null,v.quotaPeriod??null,v.mergeIntoTypeId??null,v.mergeAfterDays??0,v.countsCalendarDays?1:0,v.eventQuotaOptions??null,v.requiresReason?1:0,v.acceptsProof?1:0,v.needsForm===false?0:1,v.compKind??null,v.payRatio??null,v.legalBasis??null,ctx.now));
    statements.push(new AuditService(db).prepareRecord({entityType:"hr_setting",entityKey:"leave-types",action:"hr_setting.updated",actorEmployeeId:ctx.actor,requestId:id,after:{id:itemId,name,sort,active}}));
    await db.batch(statements);return success({saved:true},id);
   }
  }
  if(isSummary&&request.method==="GET")return success(await leave.summary(Number(url.searchParams.get("year")),url.searchParams.has("storeId")?integer(Number(url.searchParams.get("storeId")),"storeId",true):undefined,ctx.now.slice(0,10)),id);
  if(mLeave&&request.method==="GET")return success(await leave.detail(Number(mLeave[1]),Number(url.searchParams.get("year")),ctx.now.slice(0,10)),id);
  if(isCreate&&request.method==="POST")return success(await leave.create(await body(),ctx),id);
  if(mCancelPlan&&request.method==="GET")return success(await leave.cancelPlan(mCancelPlan[1],url.searchParams.get("dates")?.split(",")),id);
  if(mCancel&&request.method==="POST")return success(await leave.cancel(mCancel[1],await body(),ctx),id);
  if(mNotice&&request.method==="PATCH"){
   const v=await body(),notifiedOn=date(v.notifiedOn,"notifiedOn"),rowId=Number(mNotice[1]);
   const row=await db.prepare("SELECT * FROM hr_annual_leave_years WHERE id=?").bind(rowId).first<Record<string,unknown>>();
   if(!row)throw new HrValidationError("id","找不到特休年度",404);
   await db.batch([db.prepare("UPDATE hr_annual_leave_years SET notified_on=?,notified_by=? WHERE id=?").bind(notifiedOn,ctx.actor,rowId),
    new AuditService(db).prepareRecord({entityType:"hr_annual_leave",entityKey:String(rowId),action:"hr_annual_leave.notified",actorEmployeeId:ctx.actor,requestId:id,after:{notifiedOn}})]);
   return success({saved:true},id);
  }
  if(mEntitlement&&request.method==="PATCH"){
   // Super admin correction of a part-time entitlement (e.g. hours worked before CY Web); null returns to the computed value.
   const v=await body(),rowId=Number(mEntitlement[1]);
   const minutes=v.minutes===null?null:integer(v.minutes,"minutes",true);
   if(minutes!==null&&(minutes%30||minutes>30*480))throw new HrValidationError("minutes","應給時數須為 30 分鐘倍數，且不超過 30 天");
   const row=await db.prepare("SELECT id,entitled_minutes_override FROM hr_annual_leave_years WHERE id=?").bind(rowId).first<{id:number;entitled_minutes_override:number|null}>();
   if(!row)throw new HrValidationError("id","找不到特休年度",404);
   await db.batch([db.prepare("UPDATE hr_annual_leave_years SET entitled_minutes_override=? WHERE id=?").bind(minutes,rowId),
    new AuditService(db).prepareRecord({entityType:"hr_annual_leave",entityKey:String(rowId),action:"hr_annual_leave.adjusted",actorEmployeeId:ctx.actor,requestId:id,before:{minutes:row.entitled_minutes_override},after:{minutes}})]);
   return success({saved:true},id);
  }
  const comp=new HrCompService(db);
  if(mGrant&&request.method==="POST")return success(await comp.grant(Number(mGrant[1]),await body(),ctx),id);
  if(mExtend&&request.method==="POST")return success(await comp.extend(mExtend[1] as "overtime"|"grant",Number(mExtend[2]),ctx),id);
  if(mSettle&&request.method==="POST")return success(await comp.settle(Number(mSettle[1]),ctx),id);
  if(mUpload&&request.method==="POST"){
   if(!env.HR_FILES)return failure({code:"HR_FILES_UNAVAILABLE",message:"附檔儲存尚未設定"},id,503);
   const batch=mUpload[1],records=await db.prepare("SELECT r.employee_id,t.accepts_proof FROM hr_leave_records r JOIN hr_leave_types t ON t.id=r.leave_type_id WHERE r.batch_id=? LIMIT 1").bind(batch).first<{employee_id:number;accepts_proof:number}>();
   if(!records||records.accepts_proof!==1)throw new HrValidationError("batchId","此假單不接受附件");
   const count=(await db.prepare("SELECT COUNT(*) AS n FROM hr_leave_attachments WHERE batch_id=?").bind(batch).first<{n:number}>())?.n??0;
   if(count>=3)throw new HrValidationError("files","每次最多三張");
   const bytes=new Uint8Array(await request.arrayBuffer());
   let size:{width:number;height:number};
   try{size=inspectJpeg(bytes,request.headers.get("content-type"),1572864)}catch(e){if(e instanceof JpegUploadError)throw new HrValidationError("file",e.message);throw e}
   const key="hr-leave/"+batch+"/"+crypto.randomUUID()+".jpg";
   await putJpegWithRecords(env.HR_FILES,db,key,bytes,[
    db.prepare("INSERT INTO hr_leave_attachments(batch_id,object_key,content_type,bytes,width,height,grayscale,created_at,created_by) VALUES(?,?,?,?,?,?,?,?,?)").bind(batch,key,"image/jpeg",bytes.length,size.width,size.height,request.headers.get("x-grayscale")==="1"?1:0,ctx.now,ctx.actor),
    new AuditService(db).prepareRecord({entityType:"hr_leave_attachment",entityKey:batch,action:"hr_leave_attachment.uploaded",actorEmployeeId:ctx.actor,requestId:id,after:{batchId:batch,bytes:bytes.length,width:size.width,height:size.height}})
   ]);
   return success({uploaded:true},id);
  }
  if(mAttachment&&request.method==="GET"){
   if(!env.HR_FILES)return failure({code:"HR_FILES_UNAVAILABLE",message:"附檔儲存尚未設定"},id,503);
   const row=await db.prepare("SELECT object_key FROM hr_leave_attachments WHERE id=?").bind(Number(mAttachment[1])).first<{object_key:string}>();
   if(!row)throw new HrValidationError("id","附件不存在",404);
   const blob=await env.HR_FILES.get(row.object_key);
   if(!blob)return failure({code:"HR_FILE_MISSING",message:"附件不存在"},id,404);
   return new Response(blob.body,{headers:{"content-type":"image/jpeg","cache-control":"private, no-store","x-content-type-options":"nosniff"}});
  }
  return failure({code:"METHOD_NOT_ALLOWED",message:"不支援此方法"},id,405);
 }catch(e){
  if(e instanceof HrRosterError)return json({ok:false,error:{code:e.code,message:e.code==="HR_ROSTER_VIOLATION"?"新增請假後的排班違反規則":"排班需主管核准",items:e.items},requestId:id},{status:409});
  if(e instanceof HrLeaveError)return json({ok:false,error:{code:e.code,message:"額度不足或班表需要調整",items:e.items},requestId:id},{status:409});
  if(e instanceof HrValidationError)return failure({code:e.status===409?"HR_CONFLICT":"HR_VALIDATION_ERROR",message:e.message,fields:{[e.field]:e.message}},id,e.status);
  return failure({code:"HR_UNAVAILABLE",message:"人事資料處理失敗"},id,500);
 }
}

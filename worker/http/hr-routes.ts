import { requireIdentity } from "../auth/guard";
import { checkModuleAccess, ensureAppMemberProjection, resolveAppMember } from "../auth/app-access";
import { identitySnapshot, identityTarget } from "./module-access-routes";
import { identityClient, type IdentityRuntimeEnv } from "./auth-routes";
import { handleEmployeeFile } from "../hr/hr-employee-files";
import { HrService } from "../hr/hr-service";
import { HrSelfService, selfYear } from "../hr/hr-self-service";
import { HrBankAccountService } from "../hr/hr-bank-account";
import { bankDirectoryStatus, lookupBank, startBankDirectoryUpdate } from "../hr/hr-bank-directory";
import { handleHrPhase2aRoute } from "./hr-phase2a-routes";
import {handleHrPhase2bRoute,type HrFilesEnv} from "./hr-phase2b-routes";
import { confirmProposal, listProposals, rejectProposal } from "../hr/hr-legal-proposals";
import { officialUpdateStatus } from "../hr/hr-official-updates";
import { LEGAL_PROPOSAL_ROOT } from "../../shared/hr-legal-proposals";
import { HrValidationError, date, integer, itemKind, object, required } from "../hr/hr-validation";
import { AuditService } from "../audit/audit-service";
import { failure, success } from "./response";
import {handleHrPayrollRoute,handleHrCorrectionRoute} from './hr-payroll-routes';

function bad(message:string,requestId:string,status=422,code="HR_VALIDATION_ERROR"):Response {
 return failure({code,message},requestId,status);
}
/** 薪資項目（?1）是否已被薪資異動的津貼或薪資單的本月加給使用。 */
const USED_BODY="EXISTS(SELECT 1 FROM hr_salary_allowances WHERE item_type_id=?1) OR EXISTS(SELECT 1 FROM hr_payroll_runs r,json_each(r.input_json,'$.extraEarnings') x WHERE json_extract(x.value,'$.itemTypeId')=?1)";
const USED_SQL="SELECT ("+USED_BODY+") AS n";
export async function handleHrRoute(request:Request,env:IdentityRuntimeEnv & HrFilesEnv,requestId:string,exec?:ExecutionContext):Promise<Response|null>{
 const url=new URL(request.url);
 if(!url.pathname.startsWith("/api/business/hr/"))return null;
 // The identity gate is authoritative. HR never participates in CYWEB_MODULES or role-projected UI permissions.
 const provider=identityClient(env);
 if(!provider)return failure({code:"IDENTITY_UNAVAILABLE",message:"身分服務暫時不可用"},requestId,503);
 const gate=await requireIdentity(provider,request);
 if(!gate.ok)return failure({code:gate.code,message:"請先登入"},requestId,gate.status);
 if(['/api/business/hr/attendance-corrections','/api/business/hr/attendance-corrections/capabilities'].includes(url.pathname)){
  const member=await resolveAppMember(env.DB,gate.principal);
  if(!member.isActive)return failure({code:'ACCESS_DENIED',message:'使用者已停用'},requestId,403);
  return handleHrCorrectionRoute(request,env.DB,{actor:member.id,requestId,now:new Date().toISOString()},gate.principal.workspaceRole);
 }
 if(url.pathname==="/api/business/hr/me"||url.pathname.startsWith("/api/business/hr/me/")){
  // 我的資料: any signed-in account, scoped to the HR row bound to that account only.
  // The only write-shaped call is the self-only ID reveal (POST); everything else is read-only.
  const selfReveal=url.pathname==="/api/business/hr/me/national-id/reveal";
  const bankPath=url.pathname==="/api/business/hr/me/bank-account",bankReveal=url.pathname==="/api/business/hr/me/bank-account/reveal";
  const allowedMethod=request.method==="GET"||(request.method==="POST"&&(selfReveal||bankReveal))||(request.method==="PUT"&&bankPath);
  if(!allowedMethod)return failure({code:"METHOD_NOT_ALLOWED",message:"不支援此操作"},requestId,405);
  const member=await resolveAppMember(env.DB,gate.principal);
  if(!member.isActive)return failure({code:"ACCESS_DENIED",message:"使用者已停用"},requestId,403);
  const self=new HrSelfService(env.DB),employee=await self.employeeOf(member.id);
  const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  try{
   if(url.pathname==="/api/business/hr/me")return success(employee?{bound:true,...await self.profile(employee,today)}:{bound:false},requestId);
   if(!employee)return failure({code:"HR_NOT_BOUND",message:"帳號尚未綁定人事資料"},requestId,404);
   // 本人身分證字號：只依登入帳號綁定的那一列回傳，不接受任何員工參數，也不留存取紀錄（本人看自己的資料）。
   if(selfReveal)return success(await self.nationalId(employee),requestId);
   // 薪資匯款帳戶：只依登入帳號綁定的那一列；本人修改立即生效並寫稽核，顯示完整帳號也寫稽核。
   const bank=new HrBankAccountService(env.DB),bankCtx={actor:member.id,requestId,now:new Date().toISOString()};
   if(bankPath&&request.method==="GET")return success(await bank.get(employee),requestId);
   if(bankPath&&request.method==="PUT")return success(await bank.save(employee,await request.json().catch(()=>null),bankCtx,"self"),requestId);
   if(bankReveal)return success(await bank.reveal(employee,bankCtx,true),requestId);
   if(url.pathname==="/api/business/hr/me/bank-directory"){const q=url.searchParams;return success(await lookupBank(env.DB,q.get("bank"),q.get("branch")),requestId);}
   if(url.pathname==="/api/business/hr/me/leave")return success(await self.leave(employee,selfYear(url.searchParams.get("year"),today),today),requestId);
   if(url.pathname==="/api/business/hr/me/attendance")return success(await self.attendance(employee,url.searchParams.get("month")??today.slice(0,7)),requestId);
   if(url.pathname==="/api/business/hr/me/roster")return success(await self.roster(employee,url.searchParams.get("month")??today.slice(0,7)),requestId);
   return failure({code:"NOT_FOUND",message:"找不到資料"},requestId,404);
  }catch(e){
   if(e instanceof HrValidationError)return bad(e.message,requestId,e.status);
   return failure({code:"HR_UNAVAILABLE",message:"人事資料讀取失敗，請稍後重試"},requestId,500);
  }
 }
 // 法規修改提案：超級管理員，或有「人事－法規更新確認」權限的人（可為 ADMIN／USER）；只開提案與法規狀態唯讀，不開其他人事功能。
 const proposalPath=url.pathname.startsWith(LEGAL_PROPOSAL_ROOT),legalStatusRead=url.pathname==="/api/business/hr/settings/legal-updates"&&request.method==="GET";
 if(proposalPath||(legalStatusRead&&gate.principal.workspaceRole!=="SUPER_ADMIN")){
  if(!(await checkModuleAccess(env.DB,gate.principal,"HR_LEGAL_CONFIRM")).allowed)return failure({code:"SUPER_ADMIN_REQUIRED",message:"沒有確認法規更新的權限"},requestId,403);
  const member=await resolveAppMember(env.DB,gate.principal);
  if(!member.isActive)return failure({code:"ACCESS_DENIED",message:"使用者已停用"},requestId,403);
  const pctx={actor:member.id,requestId,now:new Date().toISOString()};
  try{
   if(legalStatusRead)return success(await officialUpdateStatus(env.DB,"legal"),requestId);
   const sub=/^\/api\/business\/hr\/settings\/legal-proposals(?:\/(\d+)\/(confirm|reject))?$/.exec(url.pathname);
   if(!sub)return failure({code:"NOT_FOUND",message:"找不到資料"},requestId,404);
   if(!sub[1]&&request.method==="GET")return success(await listProposals(env.DB),requestId);
   if(sub[1]&&request.method==="POST"){
    const body=object(await request.json().catch(()=>null)).valueOf() as Record<string,unknown>;
    return success(sub[2]==="confirm"?await confirmProposal(env.DB,Number(sub[1]),pctx):await rejectProposal(env.DB,Number(sub[1]),body.note,pctx),requestId);
   }
   return failure({code:"METHOD_NOT_ALLOWED",message:"不支援此操作"},requestId,405);
  }catch(e){
   if(e instanceof HrValidationError)return bad(e.message,requestId,e.status);
   return failure({code:"HR_UNAVAILABLE",message:"法規更新資料讀取失敗，請稍後重試"},requestId,500);
  }
 }
 if(gate.principal.workspaceRole!=="SUPER_ADMIN")
   return failure({code:"SUPER_ADMIN_REQUIRED",message:"此功能僅限超級管理員"},requestId,403);
 const member=await resolveAppMember(env.DB,gate.principal);
 if(!member.isActive)return failure({code:"ACCESS_DENIED",message:"使用者已停用"},requestId,403);
 const service=new HrService(env.DB);
 const ctx={actor:member.id,requestId,now:new Date().toISOString()};
 const payroll=await handleHrPayrollRoute(request,env.DB,ctx,exec);
 if(payroll)return payroll;
 const phase2b=await handleHrPhase2bRoute(request,env.DB,ctx,env);
 if(phase2b)return phase2b;
 const phase2a=await handleHrPhase2aRoute(request,env.DB,ctx,exec);
 if(phase2a)return phase2a;
 const body=async()=>object(await request.json().catch(()=>null));
 // memberIdentityId (a CYID employee id, or null to unbind) is turned into the local member the HR row stores.
 const withMember=async(v:Record<string,unknown>)=>{
   if(!("memberIdentityId" in v))return v;
   const {memberIdentityId,...rest}=v;
   if(memberIdentityId===null||memberIdentityId==="")return {...rest,memberId:null};
   if(typeof memberIdentityId!=="string"||memberIdentityId.length>128)throw new HrValidationError("memberIdentityId","綁定使用者不正確");
   const target=await identityTarget(request,env,memberIdentityId);
   if(target.status==="missing")throw new HrValidationError("memberIdentityId","找不到這個使用者，可能已被刪除或停用");
   if(target.status!=="ok")throw new HrValidationError("memberIdentityId","帳號服務暫時無法使用",503);
   const name=(target.employee as unknown as {name?:unknown}).name;
   const bound=await ensureAppMemberProjection(env.DB,target.employee.employee_id,target.employee.employee_no,ctx.now,typeof name==="string"?name:null);
   return {...rest,memberId:bound.id};
 };
 const idPath=/^\/api\/business\/hr\/employees\/(\d+)(?:\/(.*))?$/.exec(url.pathname);
 const employeeId=idPath?Number(idPath[1]):null;
 try{
  if(url.pathname==="/api/business/hr/members" && request.method==="GET") {
    // Live CYID accounts only: deleted or disabled accounts never appear, even if CY Web kept a local record of them.
    const snapshot=await identitySnapshot(request,env);
    if(snapshot.status==="unauthorized")return failure({code:"ACCESS_DENIED",message:"帳號服務授權失敗"},requestId,403);
    if(snapshot.status!=="ok")return failure({code:"IDENTITY_UNAVAILABLE",message:"帳號服務暫時無法使用"},requestId,503);
    const local=new Map(((await env.DB.prepare("SELECT id,identity_employee_id FROM app_members").all<{id:number;identity_employee_id:string}>()).results??[]).map(x=>[x.identity_employee_id,x.id]));
    // Which 人事資料 each local account is already bound to (hr_employees.member_id is unique), so the picker can lock those accounts.
    const bound=new Map(((await env.DB.prepare("SELECT member_id,id,employee_no,name FROM hr_employees WHERE member_id IS NOT NULL").all<{member_id:number;id:number;employee_no:string;name:string}>()).results??[]).map(x=>[x.member_id,{id:x.id,employeeNo:x.employee_no,name:x.name}]));
    const items=(snapshot.employees as Record<string,unknown>[])
      .filter(x=>x&&typeof x.employee_id==="string"&&typeof x.employee_no==="string"&&x.enabled!==0)
      .map(x=>({employeeId:x.employee_id as string,employeeNo:x.employee_no as string,name:typeof x.name==="string"?x.name:"",memberId:local.get(x.employee_id as string)??null,
        boundEmployee:bound.get(local.get(x.employee_id as string)??-1)??null,
        // Only a verified account Email fills 人事資料 (user 2026-12-10).
        verifiedEmail:x.email_verified_at&&typeof x.email_normalized==="string"?x.email_normalized:null}))
      .sort((a,b)=>a.employeeNo.localeCompare(b.employeeNo));
    return success(items,requestId);
  }
  if(url.pathname==="/api/business/hr/salary-overview" && request.method==="GET")return success(await service.salaryOverview(),requestId);
  if(url.pathname==="/api/business/hr/employees"){
    if(request.method==="GET"){
      const q=url.searchParams.get("q")?.trim()??"";
      // status may list several codes, e.g. status=probation,active (人員 default view).
      const status=url.searchParams.get("status")??undefined;
      const cursor=Number(url.searchParams.get("cursor")??0);
      const limit=Number(url.searchParams.get("limit")??40);
      if(!Number.isSafeInteger(cursor)||cursor<0||!Number.isSafeInteger(limit)||limit<1||limit>100)return bad("分頁參數錯誤",requestId);
      const storeText=url.searchParams.get("storeId"),typeText=url.searchParams.get("employmentType");
      if(storeText!==null&&!/^[1-9]\d{0,9}$/.test(storeText))return bad("門市篩選錯誤",requestId);
      if(typeText!==null&&!["full","half","casual"].includes(typeText))return bad("僱用型態篩選錯誤",requestId);
      return success(await service.list(q,status,cursor,limit,{storeId:storeText===null?undefined:Number(storeText),employmentType:typeText??undefined}),requestId);
    }
    if(request.method==="POST")return success(await service.create(await withMember(await body()),ctx),requestId);
  }
  if(employeeId && Number.isSafeInteger(employeeId)){
    const path=idPath?.[2]??"";
    const file = await handleEmployeeFile(request,env.DB,env.HR_FILES,employeeId,path??"",ctx);
    if(file)return file;
    if(!path && request.method==="GET")return success(await service.get(employeeId),requestId);
    if(!path && request.method==="DELETE"){await service.remove(employeeId,await body(),ctx,env.HR_FILES);return success({deleted:true},requestId);}
    if(!path && request.method==="PATCH")return success(await service.update(employeeId,await withMember(await body()),ctx),requestId);
    if(path==="status-changes" && request.method==="POST")return success(await service.statusChange(employeeId,await body(),ctx),requestId);
    if(path==="seniority-exclusions" && request.method==="POST")return success(await service.addExclusion(employeeId,await body(),ctx),requestId);
    const exclusion=/^seniority-exclusions\/(\d+)$/.exec(path);
    if(exclusion && request.method==="DELETE"){await service.removeExclusion(employeeId,Number(exclusion[1]),ctx);return success({deleted:true},requestId);}
    if(path==="salary-records" && request.method==="POST")return success(await service.salary(employeeId,await body(),ctx),requestId);
    const salaryRecord=/^salary-records\/(\d+)$/.exec(path);
    if(salaryRecord && request.method==="PATCH")return success(await service.updateSalary(employeeId,Number(salaryRecord[1]),await body(),ctx),requestId);
    if(salaryRecord && request.method==="DELETE")return success(await service.deleteSalary(employeeId,Number(salaryRecord[1]),ctx),requestId);
    if(path==="annual-leave" && request.method==="GET"){
      const asOf=url.searchParams.get("asOf")??ctx.now.slice(0,10);
      return success(await service.leave(employeeId,date(asOf,"asOf")),requestId);
    }
    if(path==="national-id/reveal" && request.method==="POST")
      return success(await service.reveal(employeeId,ctx),requestId);
    if(path==="bank-account" || path==="bank-account/reveal" || path==="bank-account/acknowledge"){
      const bank=new HrBankAccountService(env.DB);
      if(path==="bank-account" && request.method==="GET")return success(await bank.get(employeeId,true),requestId);
      if(path==="bank-account" && request.method==="PUT")return success(await bank.save(employeeId,await request.json().catch(()=>null),ctx,"hr"),requestId);
      if(path==="bank-account/reveal" && request.method==="POST")return success(await bank.reveal(employeeId,ctx,false),requestId);
      if(path==="bank-account/acknowledge" && request.method==="POST")return success(await bank.acknowledge(employeeId,ctx),requestId);
    }
  }
  if(url.pathname==="/api/business/hr/bank-directory" && request.method==="GET")
    return success(await lookupBank(env.DB,url.searchParams.get("bank"),url.searchParams.get("branch")),requestId);
  if(url.pathname==="/api/business/hr/settings/bank-directory"){
    if(request.method==="GET")return success(await bankDirectoryStatus(env.DB,ctx.now),requestId);
    if(request.method==="POST")return success(await startBankDirectoryUpdate(env.DB,exec,ctx.now,ctx.actor),requestId);
  }
  if(url.pathname==="/api/business/hr/settings/salary-item-types"){
    if(request.method==="GET"){
      const items=(await env.DB.prepare("SELECT id,name,is_active,kind FROM hr_salary_item_types ORDER BY id").all<{id:number}>()).results??[];
      const used=new Set<number>([
        ...((await env.DB.prepare("SELECT DISTINCT item_type_id AS id FROM hr_salary_allowances").all<{id:number}>()).results??[]).map(r=>Number(r.id)),
        ...((await env.DB.prepare("SELECT DISTINCT json_extract(x.value,'$.itemTypeId') AS id FROM hr_payroll_runs r,json_each(r.input_json,'$.extraEarnings') x").all<{id:number}>()).results??[]).map(r=>Number(r.id)),
      ]);
      // used：已被薪資紀錄或薪資單使用；已使用的項目只能停用／啟用，不可修改或刪除。
      return success(items.map(x=>({...x,used:used.has(Number(x.id))})),requestId);
    }
    if(request.method==="POST"){
      const v=await body(),name=required(v.name,"name",100),kind=itemKind(v.kind);
      const now=ctx.now;
      await env.DB.batch([
        env.DB.prepare("INSERT INTO hr_salary_item_types(name,kind,created_at,updated_at) VALUES(?,?,?,?)").bind(name,kind,now,now),
        new AuditService(env.DB).prepareRecord({entityType:"hr_setting",entityKey:"salary_item_types",action:"hr_setting.updated",actorEmployeeId:ctx.actor,requestId,after:{name,kind}})
      ]);return success({saved:true},requestId);
    }
    if(request.method==="PATCH"){
      const v=await body(),id=integer(v.id,"id",true),name=required(v.name,"name",100),active=v.isActive===true?1:0;
      const current=await env.DB.prepare("SELECT name,kind FROM hr_salary_item_types WHERE id=?").bind(id).first<{name:string;kind:string}>();
      if(!current)throw new HrValidationError("id","薪資項目不存在",404);
      const kind=v.kind===undefined?current.kind:itemKind(v.kind);
      if(kind!==current.kind||name!==current.name){
        // 已被使用的項目不可改名稱或性質，否則既有薪資異動／薪資單會與新設定矛盾；仍可停用／啟用。
        const used=await env.DB.prepare(USED_SQL).bind(id).first<{n:number}>();
        if(used?.n)throw new HrValidationError("kind","此項目已被薪資紀錄或薪資單使用，無法修改，可改為停用",409);
      }
      await env.DB.batch([
        env.DB.prepare("UPDATE hr_salary_item_types SET name=?,is_active=?,kind=?,updated_at=? WHERE id=?").bind(name,active,kind,ctx.now,id),
        new AuditService(env.DB).prepareRecord({entityType:"hr_setting",entityKey:"salary_item_types",action:"hr_setting.updated",actorEmployeeId:ctx.actor,requestId,before:{kind:current.kind},after:{itemTypeId:id,name,kind,isActive:!!active}})
      ]);return success({saved:true},requestId);
    }
    if(request.method==="DELETE"){
      const id=integer(Number(url.searchParams.get("id")),"id",true);
      const current=await env.DB.prepare("SELECT name,kind FROM hr_salary_item_types WHERE id=?").bind(id).first<{name:string;kind:string}>();
      if(!current)throw new HrValidationError("id","薪資項目不存在",404);
      const used=await env.DB.prepare(USED_SQL).bind(id).first<{n:number}>();
      if(used?.n)throw new HrValidationError("id","此項目已被薪資紀錄或薪資單使用，無法刪除，可改為停用",409);
      await env.DB.batch([
        // 刪除與使用檢查在同一筆寫入內再確認一次，避免檢查後才被使用。
        env.DB.prepare("DELETE FROM hr_salary_item_types WHERE id=?1 AND NOT ("+USED_BODY+")").bind(id),
        new AuditService(env.DB).prepareRecord({entityType:"hr_setting",entityKey:"salary_item_types",action:"hr_setting.deleted",actorEmployeeId:ctx.actor,requestId,before:{itemTypeId:id,name:current.name,kind:current.kind}})
      ]);return success({deleted:true},requestId);
    }
  }
  if(url.pathname==="/api/business/hr/settings/minimum-wages"){
    if(request.method==="GET")return success((await env.DB.prepare("SELECT * FROM hr_minimum_wages ORDER BY effective_date DESC").all()).results??[],requestId);
    if(request.method==="POST"){
      const v=await body(),effective=date(v.effectiveDate,"effectiveDate"),monthly=integer(v.monthlyAmount,"monthlyAmount"),hourly=integer(v.hourlyAmount,"hourlyAmount");
      await env.DB.batch([
        env.DB.prepare("INSERT INTO hr_minimum_wages(effective_date,monthly_amount,hourly_amount,created_at,created_by) VALUES(?,?,?,?,?)").bind(effective,monthly,hourly,ctx.now,ctx.actor),
        new AuditService(env.DB).prepareRecord({entityType:"hr_setting",entityKey:"minimum_wages",action:"hr_setting.updated",actorEmployeeId:ctx.actor,requestId,after:{effectiveDate:effective,monthlyAmount:monthly,hourlyAmount:hourly}})
      ]);return success({saved:true},requestId);
    }
  }
  return failure({code:"METHOD_NOT_ALLOWED",message:"不支援此操作"},requestId,405);
 }catch(e){
   if(e instanceof HrValidationError)return e.extra?failure({code:e.extra.code,message:e.message,details:e.extra.details},requestId,e.status):bad(e.message,requestId,e.status);
   if(e instanceof Error && /UNIQUE constraint failed/.test(e.message))return bad("員工編號、使用者綁定或設定生效日已存在",requestId,409,"HR_DUPLICATE");
   // Never return SQL, names, IDs or other HR details in unexpected errors.
   return failure({code:"HR_UNAVAILABLE",message:"人事資料處理失敗，請稍後重試"},requestId,500);
 }
}

import {AuditService} from "../audit/audit-service";
import {HrValidationError} from "./hr-validation";
import {HR_LAW_SOURCES} from "../../shared/hr-official-updates";
import {LEGAL_CHANGE_FIELDS,LEGAL_CHANGE_TARGET,LEGAL_QUOTA_PERIODS,type LegalChange,type LegalChangeField,type LegalProposal} from "../../shared/hr-legal-proposals";
type Ctx={actor:number;requestId:string;now:string};
type Row={id:number;law_key:string|null;title:string;summary:string;legal_source:string;changes_json:string;proposed_by:string;proposed_at:string;status:"pending"|"applied"|"rejected";decided_by:number|null;decided_at:string|null;decision_note:string|null};
const fail=(message:string,status=422)=>new HrValidationError("changes",message,status);
const scalar=(v:unknown)=>v===null||typeof v==="string"||(typeof v==="number"&&Number.isFinite(v));
/** The whitelist lives here: only these four fields of an existing 假別 can ever change through a proposal. */
function checkTo(field:LegalChangeField,to:unknown):string|number|null{
 if(field==="quota_days"){
  if(to===null)return null;
  if(typeof to!=="number"||!Number.isInteger(to)||to<1||to>3650)throw fail("額度天數須為 1 至 3650 的整數");
  return to;
 }
 if(field==="quota_period"){
  if(to===null)return null;
  if(typeof to!=="string"||!(LEGAL_QUOTA_PERIODS as readonly string[]).includes(to))throw fail("期間不正確");
  return to;
 }
 if(field==="event_quota_options"){
  if(to===null)return null;
  if(typeof to!=="string"||!/^[1-9]\d{0,3}(,[1-9]\d{0,3})*$/.test(to)||to.split(",").length>10||to.split(",").some(n=>Number(n)>3650))throw fail("事件額度選項格式不正確，例如 3,6,8");
  return to;
 }
 if(typeof to!=="string"||!to.trim()||to.length>500)throw fail("法定依據須為 500 字以內的文字");
 return to;
}
export function parseChanges(raw:unknown):LegalChange[]{
 if(!Array.isArray(raw)||!raw.length||raw.length>20)throw fail("變更內容須為 1 至 20 項");
 const seen=new Set<string>();
 return raw.map(item=>{
  if(!item||typeof item!=="object"||Array.isArray(item))throw fail("變更內容格式不正確");
  const c=item as Record<string,unknown>;
  if(c.target!==LEGAL_CHANGE_TARGET)throw fail("不允許變更此項目");
  if(typeof c.code!=="string"||!c.code||c.code.length>4)throw fail("假別代號不正確");
  if(typeof c.field!=="string"||!(LEGAL_CHANGE_FIELDS as readonly string[]).includes(c.field))throw fail("不允許變更此欄位");
  const field=c.field as LegalChangeField;
  if(!scalar(c.from))throw fail("原值格式不正確");
  const to=checkTo(field,c.to),key=c.code+"|"+field;
  if(seen.has(key))throw fail("同一假別的同一欄位只能提案一次");
  seen.add(key);
  if(c.from===to)throw fail("新值與原值相同");
  return {target:LEGAL_CHANGE_TARGET,code:c.code,field,from:c.from as string|number|null,to};
 });
}
const lenient=(json:string):{changes:LegalChange[];invalid:boolean}=>{try{return {changes:parseChanges(JSON.parse(json)),invalid:false}}catch{return {changes:[],invalid:true}}};
export async function listProposals(db:D1Database):Promise<LegalProposal[]>{
 const rows=(await db.prepare("SELECT * FROM hr_legal_change_proposals ORDER BY (status='pending') DESC,COALESCE(decided_at,proposed_at) DESC,id DESC LIMIT 100").all<Row>()).results??[];
 const names=new Map(((await db.prepare("SELECT code,name FROM hr_leave_types LIMIT 100").all<{code:string;name:string}>()).results??[]).map(r=>[r.code,r.name]));
 const members=new Map(((await db.prepare("SELECT id,display_name FROM app_members WHERE id IN (SELECT decided_by FROM hr_legal_change_proposals WHERE decided_by IS NOT NULL) LIMIT 100").all<{id:number;display_name:string|null}>()).results??[]).map(r=>[r.id,r.display_name]));
 return rows.map(r=>{
  const {changes,invalid}=lenient(r.changes_json),law=HR_LAW_SOURCES.find(x=>"law:"+x.key===r.law_key);
  return {id:r.id,lawKey:r.law_key,lawName:law?.name??null,lawUrl:law?.url??null,title:r.title,summary:r.summary,legalSource:r.legal_source,
   changes:changes.map(c=>({...c,name:names.get(c.code)??c.code})),invalid,proposedBy:r.proposed_by,proposedAt:r.proposed_at,status:r.status,
   decidedBy:r.decided_by,decidedByName:r.decided_by==null?null:members.get(r.decided_by)??null,decidedAt:r.decided_at,decisionNote:r.decision_note};
 });
}
async function pending(db:D1Database,id:unknown):Promise<Row>{
 if(typeof id!=="number"||!Number.isInteger(id)||id<1)throw new HrValidationError("id","提案編號不正確",404);
 const row=await db.prepare("SELECT * FROM hr_legal_change_proposals WHERE id=?").bind(id).first<Row>();
 if(!row)throw new HrValidationError("id","找不到這個提案",404);
 if(row.status!=="pending")throw new HrValidationError("id","此提案已處理",409);
 return row;
}
export async function confirmProposal(db:D1Database,id:number,ctx:Ctx){
 const row=await pending(db,id);
 let changes:LegalChange[];
 try{changes=parseChanges(JSON.parse(row.changes_json))}catch(e){if(e instanceof HrValidationError)throw e;throw fail("提案內容不是有效的 JSON")}
 const audit=new AuditService(db),statements:D1PreparedStatement[]=[];
 for(const c of changes){
  const type=await db.prepare("SELECT "+c.field+" AS v FROM hr_leave_types WHERE code=?").bind(c.code).first<{v:string|number|null}>();
  if(!type)throw fail("找不到假別 "+c.code,404);
  if((type.v??null)!==c.from)throw new HrValidationError("changes","目前設定已變更，請重新提案",409);
 }
 for(const c of changes){
  // c.field is one of the four whitelisted column names (parseChanges), never caller text.
  statements.push(db.prepare("UPDATE hr_leave_types SET "+c.field+"=?,updated_at=? WHERE code=?").bind(c.to,ctx.now,c.code));
  statements.push(audit.prepareRecord({entityType:"hr_setting",entityKey:"leave-types",action:"hr_setting.updated",actorEmployeeId:ctx.actor,requestId:ctx.requestId,
   before:{code:c.code,field:c.field,value:c.from},after:{code:c.code,field:c.field,value:c.to,legalSource:row.legal_source,proposalId:row.id}}));
 }
 if(row.law_key){
  const law=await db.prepare("SELECT revision,review_required FROM hr_official_update_state WHERE key=?").bind(row.law_key).first<{revision:string;review_required:number}>();
  if(law?.review_required){
   statements.push(db.prepare("UPDATE hr_official_update_state SET review_required=0 WHERE key=? AND revision=?").bind(row.law_key,law.revision));
   statements.push(audit.prepareRecord({entityType:"hr_setting",entityKey:row.law_key,action:"hr_setting.updated",actorEmployeeId:ctx.actor,requestId:ctx.requestId,
    before:{reviewRequired:true,revision:law.revision},after:{reviewRequired:false,revision:law.revision,proposalId:row.id}}));
  }
 }
 statements.push(db.prepare("UPDATE hr_legal_change_proposals SET status='applied',decided_by=?,decided_at=? WHERE id=? AND status='pending'").bind(ctx.actor,ctx.now,row.id));
 await db.batch(statements);
 return {applied:changes.length};
}
export async function rejectProposal(db:D1Database,id:number,note:unknown,ctx:Ctx){
 const text=typeof note==="string"?note.trim():"";
 if(!text)throw new HrValidationError("note","退回須填原因");
 if(text.length>500)throw new HrValidationError("note","退回原因最多 500 字");
 const row=await pending(db,id);
 await db.batch([db.prepare("UPDATE hr_legal_change_proposals SET status='rejected',decided_by=?,decided_at=?,decision_note=? WHERE id=? AND status='pending'").bind(ctx.actor,ctx.now,text,row.id),
  new AuditService(db).prepareRecord({entityType:"hr_legal_proposal",entityKey:String(row.id),action:"hr_legal_proposal.rejected",actorEmployeeId:ctx.actor,requestId:ctx.requestId,before:{status:"pending"},after:{status:"rejected",note:text,legalSource:row.legal_source}})]);
 return {rejected:true};
}
/** 鈴鐺：待確認的提案數；只有可確認的人才查。 */
export async function legalProposalPending(db:D1Database,allowed:boolean):Promise<{count:number;names:string[]}>{
 if(!allowed)return {count:0,names:[]};
 const rows=(await db.prepare("SELECT title FROM hr_legal_change_proposals WHERE status='pending' ORDER BY proposed_at,id LIMIT 100").all<{title:string}>()).results??[];
 return {count:rows.length,names:rows.map(r=>r.title)};
}

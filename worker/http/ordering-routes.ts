import { itemByCode, itemUnits } from "../item/item-by-code";
import {requireModuleAccess} from "../auth/guard";
import {identityClient,type IdentityRuntimeEnv} from "./auth-routes";
import {success,failure} from "./response";
import {AuditService} from "../audit/audit-service";
import {checkModuleAccess} from "../auth/app-access";
import {autoOrderedCandidates,autoOrderedStatements} from "../store/ordering-link";
import {cnPurchasedLineIds,handleCnPurchase} from "./ordering-cn-routes";
import {inspectJpeg,JpegUploadError,putJpegWithRecords} from "../files/jpeg-upload";
import {CLOSED_AS_LABELS,defaultSection,orderingSections,sectionLabel,lineIsOpen,lineState,orderStatus,orderingLineHasName,parseErpPurchaseNo,parseQuantity,pickDraft,receiptItemSummary,vendorItemKey,type OrderingClosedAs,type OrderingStoredStatus} from "../../shared/ordering";

type Context={db:D1Database;actor:number;name:string;now:string;requestId:string;files?:R2Bucket};
type OrderingEnv=IdentityRuntimeEnv&{HR_FILES?:R2Bucket};
type Source={id:number;name:string;kind:"GENERAL"|"VENDOR"|"CN_REGULAR"|"CN_CUSTOM";conditions:string;payment_terms:string;note:string;sort_order:number;is_active:number};
type Ord={id:number;source_id:number;status:OrderingStoredStatus;planned_send_date:string|null;sent_at:string|null;note:string;version:number;revision:number;created_at:string;updated_at:string};
type Line={id:number;order_id:number;section:string;sort_order:number;item_code:string;item_name:string;vendor_item_code:string;vendor_item_name:string;vendor_name_follows:number;spec:string;publisher?:string;author?:string;quantity_text:string;quantity:number|null;unit:string;note:string;closed_as:"SHORTAGE"|"CANCELLED"|"OTHER"|null;closed_note:string;received:number;original_quantity?:number|null;purchase_added?:number;cn_discontinued?:number;has_photo?:number};
const defaults:[string,Source["kind"],string][]=[
 ["台北","GENERAL",""],["台中","GENERAL",""],["洲美","GENERAL",""],
 ["定期中國貨","CN_REGULAR",""],["自訂中國貨","CN_CUSTOM",""],
 ["永全","VENDOR",""],["嘉品","VENDOR",""],["其他","VENDOR",""],
 ["坤日","VENDOR","網套最少30包／彈繃最少20包"],["東昇","VENDOR","滿$5000免運費"],
 ["長生堂","VENDOR","最低訂貨12罐"],["興基達","VENDOR","滿$5000免運費"],
 ["知音","VENDOR","滿$2000免運費"],["天德","VENDOR","舒軟最少3箱"],
 ["育德","VENDOR","滿$4000免運費"],["宏大","VENDOR","滿$3000/自取免運費"],
 ["宇晶","VENDOR","最少一件"],["大立信","VENDOR","最少10000支"],
 ["愛民","VENDOR","滿$3500免運"],["綠薰舒","VENDOR","20罐大罐出貨"],
 ["老謝","VENDOR",""],["小東","VENDOR","要提醒發票"]
];
class Bad extends Error{constructor(public code:string,message:string,public status=422){super(message)}}
/** Optional 到貨備註: absent means empty (or "keep" on edit), at most 200 characters. */
const receiptNote=(v:unknown)=>v===undefined||v===null?"":must(v,"備註",200);
const must=(v:unknown,n:string,max=200)=>{if(typeof v!=="string"||v.trim().length>max)throw new Bad("ORDERING_INVALID",n+"不正確");return v.trim()};
const int=(v:unknown,n:string)=>{if(!Number.isSafeInteger(v)||Number(v)<1)throw new Bad("ORDERING_INVALID",n+"不正確");return Number(v)};
const date=(v:unknown)=>{const d=must(v,"日期",10),t=new Date(d+"T00:00:00Z");if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(t.getTime())||t.toISOString().slice(0,10)!==d)throw new Bad("ORDERING_INVALID","日期無效");return d};
const body=async(req:Request)=>{const b=await req.json().catch(()=>null);if(!b||typeof b!=="object"||Array.isArray(b))throw new Bad("ORDERING_INVALID","請提供有效資料");return b as Record<string,unknown>};
const audit=(ctx:Context,id:number,action:string,after:Record<string,unknown>)=>new AuditService(ctx.db).prepareRecord({entityType:"ordering",entityKey:String(id),action:"ordering."+action,actorEmployeeId:ctx.actor,requestId:ctx.requestId,after});
const rows=async<T>(db:D1Database,sql:string,...args:unknown[])=>((await db.prepare(sql).bind(...args).all<T>()).results??[]) as T[];
const one=async<T>(db:D1Database,sql:string,...args:unknown[])=>db.prepare(sql).bind(...args).first<T>();
const run=async(ctx:Context,stmts:D1PreparedStatement[])=>{await ctx.db.batch(stmts)};
async function init(ctx:Context){
 const n=await one<{n:number}>(ctx.db,"SELECT COUNT(*) AS n FROM ordering_sources");
 if(n?.n)return;
 // INSERT OR IGNORE preserves concurrent first-open and is idempotent.
 await run(ctx,defaults.map(([name,kind,conditions],i)=>ctx.db.prepare("INSERT OR IGNORE INTO ordering_sources(name,kind,conditions,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?)").bind(name,kind,conditions,i,ctx.now,ctx.now)));
}
async function getOrder(ctx:Context,id:number,knownOrder?:Ord){
 const o=knownOrder??await one<Ord>(ctx.db,"SELECT * FROM ordering_orders WHERE id=?",id);if(!o)throw new Bad("ORDERING_NOT_FOUND","叫貨單不存在",404);
 const draft=o.status==="DRAFT";
 const [source,lines,receipts,changes]=await Promise.all([
  one<Source>(ctx.db,"SELECT * FROM ordering_sources WHERE id=?",o.source_id),
  rows<Line>(ctx.db,"SELECT l.*,EXISTS(SELECT 1 FROM ordering_line_photos p WHERE p.line_id=l.id) has_photo,"+(draft?"0":"COALESCE((SELECT SUM(quantity) FROM ordering_receipt_lines WHERE line_id=l.id),0)")+" received FROM ordering_lines l WHERE order_id=? ORDER BY section,sort_order,id LIMIT 501",id),
  draft?Promise.resolve([]):rows<{id:number;erp_purchase_no:string;received_date:string;note:string;created_at:string;actor_name:string|null}>(ctx.db,"SELECT r.id,r.erp_purchase_no,r.received_date,r.note,r.created_at,COALESCE(m.display_name,m.employee_no) actor_name FROM ordering_receipts r LEFT JOIN app_members m ON m.id=r.created_by WHERE r.order_id=? ORDER BY r.received_date DESC,r.created_at DESC,r.id DESC LIMIT 101",id),
  draft?Promise.resolve([]):rows<{revision:number;changed_at:string;changed_by:number;actor_name:string|null;summary:string}>(ctx.db,"SELECT r.revision,r.changed_at,r.changed_by,COALESCE(m.display_name,m.employee_no) AS actor_name,r.summary FROM ordering_revisions r LEFT JOIN app_members m ON m.id=r.changed_by WHERE r.order_id=? ORDER BY r.revision DESC LIMIT 501",id),
 ]);
 if(lines.length>500)throw new Bad("ORDERING_LIMIT","單據超過 500 列",409);
 if(receipts.length>100)throw new Bad("ORDERING_LIMIT","到貨記錄超過上限",409);
 if(changes.length>500)throw new Bad("ORDERING_LIMIT","修改紀錄超過單次查詢安全上限",409);
 const receiptIds=receipts.map(x=>x.id);
 const receiptLines=receiptIds.length?await rows<{receipt_id:number;line_id:number;quantity:number}>(ctx.db,"SELECT receipt_id,line_id,quantity FROM ordering_receipt_lines WHERE receipt_id IN ("+receiptIds.map(()=>"?").join(",")+") ORDER BY receipt_id,line_id LIMIT 5001",...receiptIds):[];
 if(receiptLines.length>5000)throw new Bad("ORDERING_LIMIT","到貨明細超過單次查詢安全上限",409);
 return {id:o.id,sourceId:o.source_id,sourceName:source?.name??"",sourceKind:source?.kind??"GENERAL",status:orderStatus(o.status,lines.map(x=>({quantity:x.quantity,received:x.received,closedAs:x.closed_as}))),
  storedStatus:o.status,plannedSendDate:o.planned_send_date,sentAt:o.sent_at,note:o.note,version:o.version,revision:o.revision,createdAt:o.created_at,
  lines:lines.map(x=>({id:x.id,section:x.section,sortOrder:x.sort_order,itemCode:x.item_code,itemName:x.item_name,vendorItemCode:x.vendor_item_code,vendorItemName:x.vendor_item_name,vendorNameFollows:!!x.vendor_name_follows,spec:x.spec,publisher:x.publisher??"",author:x.author??"",quantityText:x.quantity_text,quantity:x.quantity,unit:x.unit,note:x.note,closedAs:x.closed_as,closedNote:x.closed_note,received:x.received,originalQuantity:x.original_quantity??null,purchaseAdded:!!x.purchase_added,cnDiscontinued:!!x.cn_discontinued,photo:!!x.has_photo,state:lineState({quantity:x.quantity,received:x.received,closedAs:x.closed_as})})),receipts:receipts.map(x=>({id:x.id,erpPurchaseNo:x.erp_purchase_no,receivedDate:x.received_date,note:x.note??"",createdAt:x.created_at,createdBy:x.actor_name??"",lines:receiptLines.filter(l=>l.receipt_id===x.id).map(l=>({lineId:l.line_id,quantity:l.quantity}))})),
  revisions:changes.map(x=>({revision:x.revision,at:x.changed_at,by:x.actor_name??String(x.changed_by),summary:x.summary}))};
}
/** The guarded statements of one order change: version check, the change itself, version bump, revision and audit. */
function mutationStatements(ctx:Context,o:Ord,expected:number,stmts:D1PreparedStatement[],summary:string,action:string):D1PreparedStatement[]{
 if(o.version!==expected)throw new Bad("ORDERING_VERSION_CONFLICT","已被其他人修改，請重新載入",409);
 const sent=o.status==="SENT",revision=o.revision+(sent?1:0);
 const guard=ctx.db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM ordering_orders WHERE id=? AND version=? AND status=?) THEN 1 ELSE json('') END AS match").bind(o.id,expected,o.status);
 const bump=ctx.db.prepare("UPDATE ordering_orders SET version=version+1,revision=?,updated_at=?,updated_by=? WHERE id=? AND version=?").bind(revision,ctx.now,ctx.actor,o.id,expected);
 const stm=[guard,...stmts,bump];
 if(sent)stm.push(ctx.db.prepare("INSERT INTO ordering_revisions(order_id,revision,changed_at,changed_by,summary) VALUES(?,?,?,?,?)").bind(o.id,revision,ctx.now,ctx.actor,summary.slice(0,500)));
 stm.push(audit(ctx,o.id,action,{summary,revision,version:expected+1}));
 return stm;
}
async function mutate(ctx:Context,o:Ord,expected:number,stmts:D1PreparedStatement[],summary:string,action:string,onBatchSuccess?:()=>void){
 const stm=mutationStatements(ctx,o,expected,stmts,summary,action);
 try{await run(ctx,stm)}catch(e){if(o.version!==expected||String(e).includes("UNIQUE")||String(e).includes("malformed JSON"))throw new Bad("ORDERING_VERSION_CONFLICT","已被其他人修改，請重新載入",409);throw e}
 onBatchSuccess?.(); // The D1 batch committed: distinguish subsequent readback failure from failed persistence.
 const result=await getOrder(ctx,o.id);
 // 自訂中國貨照片 are only for ordering: gone once the order is 結案 or 作廢, or its line is deleted.
 const swept=await sweepPhotos(ctx,o.id,result.status==="CLOSED"||result.status==="VOID").catch(e=>{console.error("[ordering_photo_sweep]",{requestId:ctx.requestId,error:String(e).slice(0,300)});return 0});
 return swept?getOrder(ctx,o.id):result;
}
/** One receipt (header + lines) for one order, validated against that order's remaining quantities. */
async function receiptStatements(ctx:Context,orderId:number,no:string,at:string,items:unknown[],note=""):Promise<D1PreparedStatement[]>{
 const all=await rows<Line>(ctx.db,"SELECT l.*,COALESCE((SELECT SUM(quantity) FROM ordering_receipt_lines WHERE line_id=l.id),0) received FROM ordering_lines l WHERE order_id=? LIMIT 501",orderId);
 const seen=new Set<number>(),stmts:D1PreparedStatement[]=[];
 // A 52-bit UUID-derived INTEGER key is unique per receipt even across concurrent transactions.
 // All master/detail records are still inserted in the same atomic D1 batch.
 const receiptId=Number.parseInt(crypto.randomUUID().replaceAll("-","").slice(0,13),16);
 stmts.push(ctx.db.prepare("INSERT INTO ordering_receipts(id,order_id,erp_purchase_no,received_date,note,created_at,created_by) VALUES(?,?,?,?,?,?,?)").bind(receiptId,orderId,no,at,note,ctx.now,ctx.actor));
 for(const raw of items){const x=raw as Record<string,unknown>,lineId=int(x.lineId,"明細"),qty=Number(x.quantity),line=all.find(a=>a.id===lineId);
  if(seen.has(lineId)||!line||line.closed_as||line.quantity===null||!Number.isFinite(qty)||qty<=0||qty>line.quantity-line.received)throw new Bad("ORDERING_INVALID","到貨數量超過剩餘或明細不正確");
  seen.add(lineId);
  stmts.push(ctx.db.prepare("INSERT INTO ordering_receipt_lines(receipt_id,line_id,quantity) VALUES(?,?,?)").bind(receiptId,lineId,qty));
 }
 return stmts;
}
/** Deletes the photos of deleted lines (and every photo when <paramref name="all"/>): file first, then its row. */
async function sweepPhotos(ctx:Context,orderId:number,all:boolean):Promise<number>{
 const stale=await rows<{line_id:number;object_key:string}>(ctx.db,"SELECT line_id,object_key FROM ordering_line_photos p WHERE order_id=? AND (?=1 OR NOT EXISTS(SELECT 1 FROM ordering_lines l WHERE l.id=p.line_id AND l.order_id=p.order_id)) LIMIT 501",orderId,all?1:0);
 if(!stale.length)return 0;
 if(ctx.files)await ctx.files.delete(stale.map(x=>x.object_key));
 await run(ctx,[ctx.db.prepare("DELETE FROM ordering_line_photos WHERE order_id=? AND line_id IN (SELECT value FROM json_each(?))").bind(orderId,JSON.stringify(stale.map(x=>x.line_id))),
  audit(ctx,orderId,"line_photos_removed",{count:stale.length,reason:all?"closed":"line_deleted"})]);
 return stale.length;
}
const currentStatusSql=`CASE WHEN o.status<>'SENT' THEN o.status
 WHEN EXISTS(SELECT 1 FROM ordering_lines l WHERE l.order_id=o.id)
  AND NOT EXISTS(SELECT 1 FROM ordering_lines l WHERE l.order_id=o.id AND l.closed_as IS NULL
   AND (l.quantity IS NULL OR COALESCE((SELECT SUM(rl.quantity) FROM ordering_receipt_lines rl WHERE rl.line_id=l.id),0)<l.quantity))
 THEN 'CLOSED'
 WHEN EXISTS(SELECT 1 FROM ordering_lines l WHERE l.order_id=o.id AND
  (l.closed_as IS NOT NULL OR EXISTS(SELECT 1 FROM ordering_receipt_lines rl WHERE rl.line_id=l.id)))
 THEN 'PARTIAL' ELSE 'SENT' END`;
/**
 * Server-Timing on every 叫貨 response (user 2026-11-03: the first tab switch waits ~3 s): `auth` is the
 * login check and module grant, `total` the whole request, so the browser's Network panel shows where
 * the time goes. Durations only; no identifiers or data.
 */
export async function handleOrderingRoute(request:Request,env:OrderingEnv,requestId:string):Promise<Response|null>{
 const started=Date.now(),timing={auth:0};
 const response=await orderingRoute(request,env,requestId,timing);
 if(!response)return null;
 const headers=new Headers(response.headers);
 headers.set("Server-Timing",`auth;dur=${timing.auth}, total;dur=${Date.now()-started}`);
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
async function orderingRoute(request:Request,env:OrderingEnv,requestId:string,timing:{auth:number}):Promise<Response|null>{
 const url=new URL(request.url);if(!url.pathname.startsWith("/api/business/ordering"))return null;
 const provider=identityClient(env);if(!provider)return failure({code:"IDENTITY_UNAVAILABLE",message:"身分服務無法使用"},requestId,503);
 const authStarted=Date.now();
 const gate=await requireModuleAccess(provider,env.DB,request,"ORDERING");
 timing.auth=Date.now()-authStarted;
 if(!gate.ok)return failure({code:gate.code,message:"沒有叫貨權限"},requestId,gate.status);
 const ctx:Context={db:env.DB,actor:gate.member.id,name:gate.member.displayName??gate.member.employeeNo??"使用者",now:new Date().toISOString(),requestId,files:env.HR_FILES};
 const path=url.pathname.replace(/^\/api\/business\/ordering\/?/,""),method=request.method;
 // Receipt requests track the commit/readback boundary; no retry or extra database query is introduced.
 const receiptPhase:{value:"preflight"|"persist"|"readback"|null}={value:/^orders\/\d+\/receipts$/.test(path)&&method==="POST"?"preflight":null};
 try{
  if(path==="draft-items"&&method==="GET"){
   const values=(url.searchParams.get("itemCodes")??"").split(",").map(x=>x.trim()).filter(Boolean);
   if(values.length>500||values.some(x=>x.length>40))throw new Bad("ORDERING_INVALID","品號最多500筆，每筆不超過40字");
   if(!values.length)return success([],requestId);
   // Drafts holding the item, and sent orders still waiting for part of it (user 2026-11-03: avoid ordering twice).
   const matches=await rows<{item_code:string;order_id:number;status:string;source_id:number;source_name:string;planned_send_date:string|null;sent_at:string|null;quantity_text:string;unit:string;section:string;remaining:number|null}>(ctx.db,
     "SELECT * FROM (SELECT l.item_code,o.id order_id,o.status,o.source_id,s.name source_name,o.planned_send_date,o.sent_at,l.quantity_text,l.unit,l.section,o.created_at,l.sort_order,l.id line_id,"+
     " CASE WHEN o.status='SENT' THEN l.quantity-COALESCE((SELECT SUM(r.quantity) FROM ordering_receipt_lines r WHERE r.line_id=l.id),0) END remaining"+
     " FROM ordering_lines l JOIN ordering_orders o ON o.id=l.order_id JOIN ordering_sources s ON s.id=o.source_id"+
     " WHERE l.item_code IN (SELECT value FROM json_each(?)) AND o.status IN ('DRAFT','SENT') AND l.closed_as IS NULL)"+
     " WHERE status='DRAFT' OR remaining>0 ORDER BY status,created_at DESC,order_id DESC,sort_order,line_id",JSON.stringify([...new Set(values)]));
   return success(matches.map(x=>({itemCode:x.item_code,orderId:x.order_id,status:x.status,sourceId:x.source_id,sourceName:x.source_name,plannedSendDate:x.planned_send_date,sentAt:x.sent_at,quantityText:x.quantity_text,unit:x.unit,section:x.section,remaining:x.remaining})),requestId);
  }
  if(path==="sources"&&method==="GET"){await init(ctx);const items=await rows<Source&{supplier_id:number|null;supplier_no:string|null;contact:string|null;phone:string|null;erp_payment:string|null;site_note:string|null;erp_missing_since:string|null}>(ctx.db,
    `SELECT o.*,s.supplier_no,s.site_note,s.erp_missing_since,s.erp_profile_json->>'$.fields."聯絡人"' contact,
      COALESCE(s.erp_profile_json->>'$.fields."TEL"',s.erp_profile_json->>'$.fields."行動電話"') phone,
      COALESCE(s.erp_profile_json->>'$.fields."付款條件名稱"',s.erp_profile_json->>'$.fields."付款條件"') erp_payment
     FROM ordering_sources o LEFT JOIN suppliers s ON s.id=o.supplier_id ORDER BY o.sort_order,o.id LIMIT 101`);if(items.length>100)throw new Bad("ORDERING_LIMIT","來源超過100筆",409);return success(items.map(x=>({id:x.id,name:x.name,kind:x.kind,conditions:x.conditions,paymentTerms:x.supplier_id?x.erp_payment??"":x.payment_terms,note:x.supplier_id?x.site_note??"":x.note,sortOrder:x.sort_order,isActive:!!x.is_active,
    supplier:x.supplier_id?{id:x.supplier_id,supplierNo:x.supplier_no??"",contact:x.contact??"",phone:x.phone??"",erpMissing:!!x.erp_missing_since}:null})),requestId)}
  if(path==="sources"&&method==="POST"){
   const v=await body(request),name=must(v.name,"來源",40),kind="GENERAL";
   if(v.kind==="VENDOR")throw new Bad("ORDERING_INVALID","廠商請到「供應商」頁加入叫貨廠商");
   const result=await ctx.db.prepare("INSERT INTO ordering_sources(name,kind,conditions,payment_terms,note,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").bind(name,kind,must(v.conditions??"","條件",500),must(v.paymentTerms??"","付款條件",200),must(v.note??"","註記",300),Number(v.sortOrder??100),ctx.now,ctx.now).run();
   await run(ctx,[audit(ctx,Number(result.meta.last_row_id),"source_created",{name,kind})]);
   return success({id:Number(result.meta.last_row_id)},requestId);
  }
  if(path==="sources/reorder"&&method==="POST"){
    const v=await body(request),ids=v.sourceIds;
    if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(x=>!Number.isSafeInteger(x)||Number(x)<1)||new Set(ids).size!==ids.length)
      throw new Bad("ORDERING_INVALID","來源排序資料不正確");
    const active=await rows<{id:number}>(ctx.db,"SELECT id FROM ordering_sources WHERE is_active=1 AND kind<>'VENDOR' ORDER BY sort_order,id LIMIT 101");
    if(active.length!==ids.length||active.some(x=>!ids.includes(x.id)))throw new Bad("ORDERING_VERSION_CONFLICT","來源清單已變動，請重新載入",409);
    const statements=(ids as number[]).map((id,i)=>ctx.db.prepare("UPDATE ordering_sources SET sort_order=?,updated_at=? WHERE id=? AND is_active=1").bind(i*10,ctx.now,id));
    statements.push(audit(ctx,0,"source_reordered",{count:ids.length}));
    await run(ctx,statements);
    return success({saved:true},requestId);
   }
  let m=/^sources\/(\d+)$/.exec(path);
  if(m&&method==="PATCH"){const v=await body(request),id=int(Number(m[1]),"來源");const stm:string[]=[],args:unknown[]=[],changes:Record<string,unknown>={};
   if(await one(ctx.db,"SELECT 1 FROM ordering_sources WHERE id=? AND supplier_id IS NOT NULL",id))throw new Bad("ORDERING_INVALID","這個廠商請到「供應商」頁修改");
   for(const [key,col,max] of [["name","name",40],["conditions","conditions",500],["paymentTerms","payment_terms",200],["note","note",300]] as const)if(key in v){stm.push(col+"=?");const text=must(v[key],col,max);args.push(text);changes[key]=text}
   if("sortOrder" in v){const order=Number(v.sortOrder);if(!Number.isSafeInteger(order)||order<0)throw new Bad("ORDERING_INVALID","排序不正確");stm.push("sort_order=?");args.push(order);changes.sortOrder=order}
   let hiding=false;
   if("isActive" in v){
    if(typeof v.isActive!=="boolean")throw new Bad("ORDERING_INVALID","顯示狀態不正確");
    hiding=!v.isActive;stm.push("is_active=?");args.push(v.isActive?1:0);changes.isActive=v.isActive
   }
   if(!stm.length)throw new Bad("ORDERING_INVALID","沒有變更");
   // Hidden sources cannot be reached from the draft tabs; retain access to meaningful unsent work.
   // The check sits in the UPDATE itself so a draft written at the same moment cannot slip past it.
   const unsent="EXISTS(SELECT 1 FROM ordering_orders o WHERE o.source_id=ordering_sources.id AND o.status='DRAFT' AND (length(trim(o.note))>0 OR EXISTS(SELECT 1 FROM ordering_lines l WHERE l.order_id=o.id)))";
   const changed=await ctx.db.prepare("UPDATE ordering_sources SET "+stm.join(",")+",updated_at=? WHERE id=?"+(hiding?" AND NOT "+unsent:"")).bind(...args,ctx.now,id).run();
   if(!changed.meta.changes){
    if(hiding&&await one(ctx.db,"SELECT 1 FROM ordering_sources WHERE id=?",id))throw new Bad("ORDERING_INVALID","此來源仍有未送出的草稿內容，請先送出或清除草稿再隱藏");
    throw new Bad("ORDERING_NOT_FOUND","來源不存在",404);
   }
   await run(ctx,[audit(ctx,id,"source_updated",changes)]);return success({saved:true},requestId);
  }
  if(path==="preferences/vendors"&&method==="GET"){
    const pref=await one<{vendor_order_json:string}>(ctx.db,"SELECT vendor_order_json FROM ordering_user_preferences WHERE member_id=?",ctx.actor);
    const ids=pref?JSON.parse(pref.vendor_order_json) as unknown:[];
    return success(Array.isArray(ids)?ids.filter((x):x is number=>Number.isSafeInteger(x)&&x>0):[],requestId);
   }
   if(path==="preferences/vendors"&&method==="PUT"){
    const v=await body(request);
    if(!Array.isArray(v.sourceIds)||v.sourceIds.length>100||v.sourceIds.some(x=>!Number.isSafeInteger(x)||Number(x)<1)||new Set(v.sourceIds).size!==v.sourceIds.length)
     throw new Bad("ORDERING_INVALID","廠商頁籤順序不正確");
    const ids=v.sourceIds as number[];
    if(ids.length){
     const count=await one<{n:number}>(ctx.db,"SELECT COUNT(*) AS n FROM ordering_sources WHERE kind='VENDOR' AND is_active=1 AND id IN ("+ids.map(()=>"?").join(",")+")",...ids);
     if(count?.n!==ids.length)throw new Bad("ORDERING_INVALID","廠商頁籤包含無效或已隱藏的來源");
    }
    await ctx.db.prepare("INSERT INTO ordering_user_preferences(member_id,vendor_order_json,updated_at) VALUES(?,?,?) ON CONFLICT(member_id) DO UPDATE SET vendor_order_json=excluded.vendor_order_json,updated_at=excluded.updated_at")
     .bind(ctx.actor,JSON.stringify(ids),ctx.now).run();
    return success({saved:true},requestId);
   }
  if(path==="vendors/status"&&method==="GET"){
   // Per vendor tab: a draft with content, a sent order still waiting, a partly received order.
   const found=await rows<{source_id:number;state:string}>(ctx.db,`SELECT o.source_id,${currentStatusSql} AS state FROM ordering_orders o JOIN ordering_sources s ON s.id=o.source_id
    WHERE s.kind='VENDOR' AND s.is_active=1 AND (o.status='SENT' OR (o.status='DRAFT' AND (length(trim(o.note))>0 OR EXISTS(SELECT 1 FROM ordering_lines l WHERE l.order_id=o.id)))) LIMIT 5001`);
   if(found.length>5000)throw new Bad("ORDERING_LIMIT","廠商狀態超過單次查詢安全上限",409);
   const byVendor=new Map<number,{sourceId:number;draft:boolean;sent:boolean;partial:boolean}>();
   for(const x of found){const v=byVendor.get(x.source_id)??{sourceId:x.source_id,draft:false,sent:false,partial:false};
    if(x.state==="DRAFT")v.draft=true;else if(x.state==="SENT")v.sent=true;else if(x.state==="PARTIAL")v.partial=true;byVendor.set(x.source_id,v)}
   return success([...byVendor.values()].filter(v=>v.draft||v.sent||v.partial),requestId);
  }
  if(path==="vendors/overview"&&method==="GET"){
   await init(ctx);
   const sources=await rows<Source>(ctx.db,"SELECT * FROM ordering_sources WHERE kind='VENDOR' AND is_active=1 ORDER BY sort_order,id LIMIT 101");
   if(sources.length>100)throw new Bad("ORDERING_LIMIT","廠商數量超過上限",409);
   const orders=await rows<{id:number;source_id:number;planned_send_date:string|null;created_at:string;version:number}>(ctx.db,
    "SELECT o.id,o.source_id,o.planned_send_date,o.created_at,o.version FROM ordering_orders o JOIN ordering_sources s ON s.id=o.source_id WHERE o.status='DRAFT' AND s.kind='VENDOR' AND s.is_active=1 ORDER BY o.id DESC LIMIT 501");
   if(orders.length>500)throw new Bad("ORDERING_LIMIT","廠商草稿超過500張",409);
   const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
   const selection=sources.map(s=>({source:s,order:pickDraft(orders.filter(o=>o.source_id===s.id).map(o=>({id:o.id,plannedSendDate:o.planned_send_date,createdAt:o.created_at})),today)}));
   const ids=selection.map(x=>x.order?.id).filter((x):x is number=>typeof x==="number");
   const lines=ids.length?await rows<Line>(ctx.db,
    "SELECT l.*,0 received FROM ordering_lines l WHERE l.order_id IN ("+ids.map(()=>"?").join(",")+") ORDER BY l.order_id,l.section,l.sort_order,l.id LIMIT 2501",...ids):[];
   if(lines.length>2500)throw new Bad("ORDERING_LIMIT","廠商合併明細超過2500列",409);
   return success(selection.map(x=>({sourceId:x.source.id,sourceName:x.source.name,conditions:x.source.conditions,paymentTerms:x.source.payment_terms,orderId:x.order?.id??null,orderVersion:orders.find(o=>o.id===x.order?.id)?.version??null,
    lines:lines.filter(l=>l.order_id===x.order?.id).map(l=>({id:l.id,section:l.section,sortOrder:l.sort_order,itemCode:l.item_code,itemName:l.item_name,vendorItemCode:l.vendor_item_code,vendorItemName:l.vendor_item_name,spec:l.spec,quantityText:l.quantity_text,quantity:l.quantity,unit:l.unit,note:l.note}))})),requestId);
  }
  // Opening a source tab: its drafts and the draft to show, in ONE request (user 2026-11-03: two requests
  // in a row, each with its own login check, made the switch slow). The same draft the client picked.
  if(path==="drafts/open"&&method==="GET"){
   const sourceId=int(Number(url.searchParams.get("sourceId")),"來源");
   const list=await rows<Ord&{source_name:string;source_kind:Source["kind"]}>(ctx.db,"SELECT o.*,s.name AS source_name,s.kind AS source_kind FROM ordering_orders o JOIN ordering_sources s ON s.id=o.source_id WHERE o.source_id=? AND o.status='DRAFT' ORDER BY o.created_at DESC,o.id DESC LIMIT 201",sourceId);
   if(list.length>200)throw new Bad("ORDERING_LIMIT","請縮小搜尋條件",409);
   const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
   const chosen=pickDraft(list.map(o=>({id:o.id,plannedSendDate:o.planned_send_date,createdAt:o.created_at})),today);
   const known=chosen?list.find(o=>o.id===chosen.id):undefined;
   return success({drafts:list.map(x=>({id:x.id,sourceId:x.source_id,sourceName:x.source_name,sourceKind:x.source_kind,status:"DRAFT",plannedSendDate:x.planned_send_date,sentAt:x.sent_at,createdAt:x.created_at,version:x.version})),
    order:known?await getOrder(ctx,known.id,known):null},requestId);
  }
  if(path==="orders"&&method==="GET"){
   const clauses:string[]=[],args:unknown[]=[];
   if(url.searchParams.has("sourceId")){clauses.push("o.source_id IN (SELECT value FROM json_each(?))");args.push(JSON.stringify(url.searchParams.getAll("sourceId").map(id=>int(Number(id),"來源"))))}
   if(url.searchParams.has("status")){const status=must(url.searchParams.get("status"),"狀態",20);if(!["DRAFT","SENT","PARTIAL","CLOSED","VOID"].includes(status))throw new Bad("ORDERING_INVALID","狀態錯誤");clauses.push("("+currentStatusSql+")=?");args.push(status)}
   // history=1: the 叫貨紀錄 list, which shows sent and voided orders only (drafts live on the source tabs).
   const history=url.searchParams.get("history")==="1";
   if(history)clauses.push("o.status<>'DRAFT'");
   if(url.searchParams.has("from")){clauses.push("COALESCE(o.planned_send_date,substr(o.created_at,1,10))>=?");args.push(date(url.searchParams.get("from")))}
   if(url.searchParams.has("to")){clauses.push("COALESCE(o.planned_send_date,substr(o.created_at,1,10))<=?");args.push(date(url.searchParams.get("to")))}
   const q=must(url.searchParams.get("q")??"","搜尋",100);if(q){clauses.push("(s.name LIKE ? OR EXISTS(SELECT 1 FROM ordering_lines l WHERE l.order_id=o.id AND (l.item_name LIKE ? OR l.item_code LIKE ? OR l.vendor_item_name LIKE ? OR l.vendor_item_code LIKE ?)) OR EXISTS(SELECT 1 FROM ordering_receipts r WHERE r.order_id=o.id AND r.erp_purchase_no LIKE ?))");for(let i=0;i<6;i++)args.push("%"+q+"%")}
   const result=await rows<Ord&{source_name:string;source_kind:Source["kind"];current_status:string}>(ctx.db,"SELECT o.*,s.name AS source_name,s.kind AS source_kind,("+currentStatusSql+") AS current_status FROM ordering_orders o JOIN ordering_sources s ON s.id=o.source_id "+(clauses.length?"WHERE "+clauses.join(" AND "):"")+(history?" ORDER BY o.sent_at DESC,o.created_at DESC,o.id DESC":" ORDER BY o.created_at DESC,o.id DESC")+" LIMIT 201",...args);
   if(result.length>200)throw new Bad("ORDERING_LIMIT","請縮小搜尋條件",409);
   return success(result.map(x=>({id:x.id,sourceId:x.source_id,sourceName:x.source_name,sourceKind:x.source_kind,status:x.current_status,plannedSendDate:x.planned_send_date,sentAt:x.sent_at,createdAt:x.created_at,version:x.version})),requestId);
  }
  if(path==="orders"&&method==="POST"){
   const v=await body(request),sourceId=int(v.sourceId,"來源");
   const source=await one<Source>(ctx.db,"SELECT * FROM ordering_sources WHERE id=? AND is_active=1",sourceId);if(!source)throw new Bad("ORDERING_INVALID","來源不存在或已停用");
   const planned=v.plannedSendDate?date(v.plannedSendDate):null;
   const row=await ctx.db.prepare("INSERT INTO ordering_orders(source_id,planned_send_date,created_at,created_by,updated_at,updated_by) VALUES(?,?,?,?,?,?)").bind(sourceId,planned,ctx.now,ctx.actor,ctx.now,ctx.actor).run();
   await run(ctx,[audit(ctx,Number(row.meta.last_row_id),"created",{sourceId})]);return success(await getOrder(ctx,Number(row.meta.last_row_id)),requestId);
  }
  if(path==="receipts/batch"&&method==="POST"){
   // One ERP 進貨單 across several open orders of the same source: every order gets its own receipt
   // (same 進貨單號), version bump and revision, all in one atomic D1 batch — all saved or none.
   const v=await body(request);
   const no=parseErpPurchaseNo(String(v.erpPurchaseNo??""));if(!no)throw new Bad("ORDERING_INVALID","進貨單號須為11碼，前8碼須為合法日期");
   const at=date(v.receivedDate),note=receiptNote(v.note),list=v.orders;
   if(!Array.isArray(list)||!list.length||list.length>20)throw new Bad("ORDERING_INVALID","登記的叫貨單數不正確");
   const ids=new Set<number>(),stm:D1PreparedStatement[]=[];let sourceId:number|null=null;
   for(const raw of list){
    const x=raw as Record<string,unknown>,id=int(x.orderId,"單據"),expected=int(x.expectedVersion,"版本");
    if(ids.has(id))throw new Bad("ORDERING_INVALID","叫貨單重複");ids.add(id);
    const o=await one<Ord>(ctx.db,"SELECT * FROM ordering_orders WHERE id=?",id);if(!o)throw new Bad("ORDERING_NOT_FOUND","叫貨單不存在",404);
    if(o.status!=="SENT")throw new Bad("ORDERING_INVALID","尚未送出或已結案的叫貨單不能登記到貨");
    if(sourceId!==null&&o.source_id!==sourceId)throw new Bad("ORDERING_INVALID","一次只能登記同一個叫貨來源");sourceId=o.source_id;
    const items=x.lines;if(!Array.isArray(items)||!items.length||items.length>100)throw new Bad("ORDERING_INVALID","本次到貨列數不正確");
    stm.push(...mutationStatements(ctx,o,expected,await receiptStatements(ctx,id,no,at,items,note),"到貨 "+no,"received"));
   }
   try{await run(ctx,stm)}catch(e){if(String(e).includes("UNIQUE")||String(e).includes("malformed JSON"))throw new Bad("ORDERING_VERSION_CONFLICT","已被其他人修改，請重新載入",409);throw e}
   const orders=[];
   for(const id of ids){
    const result=await getOrder(ctx,id);
    const swept=await sweepPhotos(ctx,id,result.status==="CLOSED"||result.status==="VOID").catch(e=>{console.error("[ordering_photo_sweep]",{requestId:ctx.requestId,error:String(e).slice(0,300)});return 0});
    orders.push(swept?await getOrder(ctx,id):result);
   }
   return success({orders},requestId);
  }
  if(path==="pending"&&method==="GET"){
   const all=await rows<{order_id:number;id:number;item_code:string;item_name:string;vendor_item_code:string;vendor_item_name:string;quantity:number|null;unit:string;closed_as:string|null;received:number;source_name:string;order_date:string;source_id:number;order_version:number;sent_at:string|null}>(ctx.db,
    "SELECT l.id,l.order_id,l.item_code,l.item_name,l.vendor_item_code,l.vendor_item_name,l.quantity,l.unit,l.closed_as,COALESCE((SELECT SUM(quantity) FROM ordering_receipt_lines rl WHERE rl.line_id=l.id),0) received,s.name source_name,COALESCE(o.planned_send_date,substr(o.created_at,1,10)) order_date,o.source_id,o.version order_version,o.sent_at FROM ordering_lines l JOIN ordering_orders o ON o.id=l.order_id JOIN ordering_sources s ON s.id=o.source_id WHERE o.status='SENT' AND l.closed_as IS NULL ORDER BY o.sent_at DESC,o.id DESC,l.section,l.sort_order,l.id LIMIT 1501");
   const result=all.filter(x=>x.quantity!==null&&x.received<x.quantity);
   if(all.length>1500)throw new Bad("ORDERING_LIMIT","未到貨查詢超過安全上限",409);
   return success(result.map(x=>({orderId:x.order_id,lineId:x.id,itemCode:x.item_code,itemName:x.item_name,vendorItemCode:x.vendor_item_code,vendorItemName:x.vendor_item_name,sourceName:x.source_name,sourceId:x.source_id,orderVersion:x.order_version,sentAt:x.sent_at,orderDate:x.order_date,quantity:x.quantity,unit:x.unit,received:x.received,remaining:(x.quantity??0)-x.received})),requestId);
  }
  if(path==="vendor-memory"&&method==="GET"){
   const sourceId=int(Number(url.searchParams.get("sourceId")),"來源"),key=vendorItemKey(url.searchParams.get("itemCode")??"",url.searchParams.get("itemName")??"");if(!key)return success(null,requestId);
   return success(await one(ctx.db,"SELECT vendor_item_code,vendor_item_name FROM ordering_vendor_items WHERE source_id=? AND key_type=? AND item_key=?",sourceId,key.type,key.key),requestId);
  }
  if(path==="last-source"&&method==="GET")return success(await one(ctx.db,"SELECT source_id FROM ordering_item_last_source WHERE item_code=?",must(url.searchParams.get("itemCode"),"品號",40)),requestId);
  if(path==="last-source"&&method==="POST"){
   const v=await body(request),code=must(v.itemCode,"品號",40),sourceId=int(v.sourceId,"來源");
   if(!code||!await one(ctx.db,"SELECT id FROM ordering_sources WHERE id=? AND is_active=1",sourceId))throw new Bad("ORDERING_INVALID","無法記錄來源");
   await ctx.db.prepare("INSERT INTO ordering_item_last_source(item_code,source_id,updated_at) VALUES(?,?,?) ON CONFLICT(item_code) DO UPDATE SET source_id=excluded.source_id,updated_at=excluded.updated_at").bind(code,sourceId,ctx.now).run();
   return success({saved:true},requestId);
  }
  if(path==="item"&&method==="GET"){
   const code=must(url.searchParams.get("itemCode"),"品號",40);
   return success(await itemByCode(ctx.db,code),requestId);
  }
  if(path==="item-units"&&method==="GET")return success(await itemUnits(ctx.db,must(url.searchParams.get("itemCode"),"品號",40)),requestId);
  m=/^orders\/(\d+)(?:\/(.*))?$/.exec(path);
  if(m){const id=int(Number(m[1]),"單據"),action=m[2]??"",o=await one<Ord>(ctx.db,"SELECT * FROM ordering_orders WHERE id=?",id);if(!o)throw new Bad("ORDERING_NOT_FOUND","叫貨單不存在",404);
   if(!action&&method==="GET")return success(await getOrder(ctx,id,o),requestId);
   const photoRoute=/^lines\/(\d+)\/photo$/.exec(action);
   if(photoRoute){
    // 自訂中國貨: one photo per line (user 2026-11-11, 客訂書 to compare), deleted at 結案.
    const source=await one<Source>(ctx.db,"SELECT * FROM ordering_sources WHERE id=?",o.source_id);
    if(source?.kind!=="CN_CUSTOM")throw new Bad("ORDERING_INVALID","只有自訂中國貨可以附照片");
    const lineId=int(Number(photoRoute[1]),"明細");
    const line=await one<{id:number}>(ctx.db,"SELECT id FROM ordering_lines WHERE id=? AND order_id=?",lineId,id);if(!line)throw new Bad("ORDERING_NOT_FOUND","找不到明細",404);
    if(!ctx.files)return failure({code:"ORDERING_FILES_UNAVAILABLE",message:"附檔儲存尚未設定"},requestId,503);
    const photo=await one<{object_key:string;bytes:number}>(ctx.db,"SELECT object_key,bytes FROM ordering_line_photos WHERE line_id=? AND order_id=?",lineId,id);
    if(method==="GET"){
     if(!photo)throw new Bad("ORDERING_NOT_FOUND","沒有照片",404);
     const blob=await ctx.files.get(photo.object_key);if(!blob)throw new Bad("ORDERING_NOT_FOUND","照片不存在",404);
     return new Response(blob.body,{headers:{"content-type":"image/jpeg","cache-control":"private, no-store","x-content-type-options":"nosniff"}});
    }
    const status=(await one<{status:string}>(ctx.db,"SELECT "+currentStatusSql+" status FROM ordering_orders o WHERE o.id=?",id))?.status;
    if(status==="CLOSED"||status==="VOID")throw new Bad("ORDERING_INVALID","已結案或作廢的叫貨單不保留照片",409);
    if(method==="PUT"){
     const bytes=new Uint8Array(await request.arrayBuffer());
     let size:{width:number;height:number};
     try{size=inspectJpeg(bytes,request.headers.get("content-type"),1048576)}catch(e){if(e instanceof JpegUploadError)throw new Bad("ORDERING_INVALID",e.message);throw e}
     const key="ordering/"+id+"/"+lineId+"/"+crypto.randomUUID()+".jpg";
     await putJpegWithRecords(ctx.files,ctx.db,key,bytes,[
      ctx.db.prepare("DELETE FROM ordering_line_photos WHERE line_id=?").bind(lineId),
      ctx.db.prepare("INSERT INTO ordering_line_photos(line_id,order_id,object_key,bytes,width,height,created_at,created_by) VALUES(?,?,?,?,?,?,?,?)").bind(lineId,id,key,bytes.length,size.width,size.height,ctx.now,ctx.actor),
      audit(ctx,id,photo?"line_photo_replaced":"line_photo_uploaded",{lineId,bytes:bytes.length,...size}),
     ]);
     if(photo)await ctx.files.delete(photo.object_key);
     return success({lineId,photo:true},requestId);
    }
    if(method==="DELETE"){
     if(!photo)return success({lineId,photo:false},requestId);
     await run(ctx,[ctx.db.prepare("DELETE FROM ordering_line_photos WHERE line_id=? AND order_id=?").bind(lineId,id),audit(ctx,id,"line_photo_deleted",{lineId,bytes:photo.bytes})]);
     await ctx.files.delete(photo.object_key);
     return success({lineId,photo:false},requestId);
    }
    throw new Bad("NOT_FOUND","找不到照片功能",404);
   }
   if(action==="cn-purchase"||action.startsWith("cn-purchase/")){
    // 自訂中國貨採購: a grant of its own on top of 叫貨 (user 2026-11-10).
    if(!gate.principal||!(await checkModuleAccess(ctx.db,gate.principal,"ORDERING_CN_PURCHASE")).allowed)return failure({code:"ACCESS_DENIED",message:"沒有中國貨採購權限"},requestId,403);
    const source=await one<Source>(ctx.db,"SELECT * FROM ordering_sources WHERE id=?",o.source_id);
    return success(await handleCnPurchase({db:ctx.db,actor:ctx.actor,now:ctx.now,bad:(code,message,status)=>new Bad(code,message,status),
     mutate:(order,expected,stmts,summary,name)=>mutate(ctx,order as Ord,expected,stmts,summary,name),getOrder:orderId=>getOrder(ctx,orderId)},o,source?.kind??"GENERAL",action,method,request),requestId);
   }
   const v=await body(request),expected=int(v.expectedVersion,"版本");if(expected!==o.version)throw new Bad("ORDERING_VERSION_CONFLICT","已被其他人修改，請重新載入",409);
   if(!action&&method==="PATCH"){
    if(o.status!=="DRAFT")throw new Bad("ORDERING_INVALID","只有草稿可修改，已送出或作廢的叫貨單為唯讀",409);
    const sets:string[]=[],vals:unknown[]=[],history:string[]=[];
    if("plannedSendDate" in v){
     const next=v.plannedSendDate?date(v.plannedSendDate):null;
     if(next!==o.planned_send_date){sets.push("planned_send_date=?");vals.push(next);
      history.push("預計送出日期 "+(o.planned_send_date??"空白")+" → "+(next??"空白"))}
    }
    if("note" in v){
     const next=must(v.note,"備註",300);
     if(next!==o.note){sets.push("note=?");vals.push(next);history.push("備註 "+(o.note||"空白")+" → "+(next||"空白"))}
    }
    if(!sets.length)return success(await getOrder(ctx,id),requestId);
    return success(await mutate(ctx,o,expected,[ctx.db.prepare("UPDATE ordering_orders SET "+sets.join(",")+" WHERE id=?").bind(...vals,id)],history.join("、"),"updated"),requestId);
   }
   if(action==="send"&&method==="POST"){
    if(o.status!=="DRAFT")throw new Bad("ORDERING_INVALID","只有草稿能送出");
    const all=await rows<Line>(ctx.db,"SELECT * FROM ordering_lines WHERE order_id=? ORDER BY section,sort_order,id LIMIT 501",id);
    const source=await one<Source>(ctx.db,"SELECT * FROM ordering_sources WHERE id=?",o.source_id);
    // A draft row emptied out while editing is dropped on send rather than sent blank.
    const blank=(x:Line)=>![x.item_code,x.item_name,x.vendor_item_code,x.vendor_item_name,x.spec,x.publisher??"",x.author??"",x.quantity_text,x.unit,x.note].some(t=>t.trim());
    const lines=all.filter(x=>!blank(x));
    if(!lines.length)throw new Bad("ORDERING_INVALID","至少需要一列品項");
    // Row numbers as the grid shows them: counted within each block.
    const incomplete=lines.map(x=>({x,n:lines.filter(y=>y.section===x.section).indexOf(x)+1}))
     .filter(({x})=>!orderingLineHasName(source?.kind??"GENERAL",{itemName:x.item_name,vendorItemName:x.vendor_item_name})||!x.quantity_text.trim())
     .map(({x,n})=>(sectionLabel(source?.kind??"GENERAL",x.section)?sectionLabel(source?.kind??"GENERAL",x.section)+" ":"")+"第 "+n+" 列");
    if(incomplete.length)throw new Bad("ORDERING_INVALID",incomplete.slice(0,10).join("、")+(incomplete.length>10?" 等 "+incomplete.length+" 列":"")+"：品名（一般／廠商來源亦可填廠商品名）、數量必填");
    const guard=ctx.db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM ordering_orders WHERE id=? AND version=? AND status='DRAFT') THEN 1 ELSE json('') END").bind(id,expected);
    const drop=all.filter(blank).map(x=>ctx.db.prepare("DELETE FROM ordering_lines WHERE id=? AND order_id=?").bind(x.id,id));
    // 門市訂購 added to this 叫貨單 (V0.34.3): once all their lines are on sent 叫貨單, they are registered 已叫貨 in this same batch.
    const storeOrders=await autoOrderedCandidates(ctx.db,id);
    try{await run(ctx,[guard,...drop,ctx.db.prepare("UPDATE ordering_orders SET status='SENT',sent_at=?,sent_by=?,revision=1,version=version+1,updated_at=? WHERE id=? AND version=?").bind(ctx.now,ctx.actor,ctx.now,id,expected),audit(ctx,id,"sent",{sourceId:o.source_id,items:lines.length}),...autoOrderedStatements(ctx,id,storeOrders)])}
    catch(e){if(String(e).includes("malformed JSON"))throw new Bad("ORDERING_VERSION_CONFLICT","已被其他人修改，請重新載入",409);throw e}
    return success(await getOrder(ctx,id),requestId);
   }
   if(!action&&method==="DELETE"){
    // An unsent draft is simply removed (its lines cascade); a sent order is voided instead, keeping history.
    if(o.status!=="DRAFT")throw new Bad("ORDERING_INVALID","只有未送出的草稿可以刪除，已送出的叫貨單請作廢",409);
    const guard=ctx.db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM ordering_orders WHERE id=? AND version=? AND status='DRAFT') THEN 1 ELSE json('') END").bind(id,expected);
    const lines=await one<{n:number}>(ctx.db,"SELECT COUNT(*) n FROM ordering_lines WHERE order_id=?",id);
    try{await run(ctx,[guard,ctx.db.prepare("DELETE FROM ordering_orders WHERE id=? AND version=? AND status='DRAFT'").bind(id,expected),audit(ctx,id,"deleted",{sourceId:o.source_id,items:lines?.n??0})])}
    catch(e){if(String(e).includes("malformed JSON"))throw new Bad("ORDERING_VERSION_CONFLICT","已被其他人修改，請重新載入",409);throw e}
    await sweepPhotos(ctx,id,true).catch(e=>console.error("[ordering_photo_sweep]",{requestId,error:String(e).slice(0,300)}));
    return success({deleted:true},requestId);
   }
   if(action==="revise"&&method==="POST"){
    // A sent order is changed in one explicit save (no autosave): all edits become one new 版本.
    if(o.status!=="SENT")throw new Bad("ORDERING_INVALID","只有已送出的叫貨單可以這樣修改",409);
    const upserts=Array.isArray(v.lines)?v.lines as Record<string,unknown>[]:[],removes=Array.isArray(v.deleted)?v.deleted:[];
    if(upserts.length>500||removes.length>500||upserts.some(x=>!x||typeof x!=="object"||Array.isArray(x)))throw new Bad("ORDERING_INVALID","修改內容不正確");
    const all=await rows<Line>(ctx.db,"SELECT l.*,COALESCE((SELECT SUM(quantity) FROM ordering_receipt_lines WHERE line_id=l.id),0) received FROM ordering_lines l WHERE order_id=? LIMIT 501",id);
    // Before any receipt: fully revisable. After a partial receipt (or 指定結案): only 廠商品號／廠商品名, so quantities and
    // items are never changed once goods arrive (user 2026-11-09). 結案: no revision at all.
    const current=orderStatus(o.status,all.map(l=>({quantity:l.quantity,received:l.received,closedAs:l.closed_as})));
    if(current==="CLOSED")throw new Bad("ORDERING_INVALID","已結案的叫貨單不能再修改",409);
    const vendorOnly=current==="PARTIAL",vendorOnlyError=()=>new Bad("ORDERING_INVALID","部分到貨後只能修改廠商品號、廠商品名");
    const source=await one<Source>(ctx.db,"SELECT * FROM ordering_sources WHERE id=?",o.source_id),kind=source?.kind??"GENERAL";
    const stmts:D1PreparedStatement[]=[],changes:string[]=[];
    const label=(x:{item_name:string;vendor_item_name:string;item_code:string})=>x.item_name||x.vendor_item_name||x.item_code;
    if("note" in v){const next=must(v.note,"備註",300);if(next!==o.note){if(vendorOnly)throw vendorOnlyError();stmts.push(ctx.db.prepare("UPDATE ordering_orders SET note=? WHERE id=?").bind(next,id));changes.push("備註 "+(o.note||"空白")+" → "+(next||"空白"))}}
    // 自訂中國貨: once 採購 holds a line, its 數量 is the 採購數量 and is changed only there.
    const purchased=kind==="CN_CUSTOM"?await cnPurchasedLineIds(ctx.db,id):new Set<number>();
    const removed=new Set<number>();let moved=false;
    for(const value of removes){const lineId=int(value,"明細"),line=all.find(x=>x.id===lineId);
     if(!line)throw new Bad("ORDERING_NOT_FOUND","找不到明細",404);
     if(vendorOnly)throw vendorOnlyError();
     if(line.received>0)throw new Bad("ORDERING_INVALID",label(line)+" 已有到貨，不能刪除");
     if(line.closed_as)throw new Bad("ORDERING_INVALID",label(line)+" 已指定結案，不能刪除");
     if(purchased.has(lineId))throw new Bad("ORDERING_INVALID",label(line)+" 已開始採購，請在「採購」處理");
     removed.add(lineId);stmts.push(ctx.db.prepare("DELETE FROM ordering_lines WHERE id=? AND order_id=?").bind(lineId,id));changes.push("刪除 "+label(line));
    }
    if(all.length-removed.size+upserts.filter(x=>!x.lineId).length>500)throw new Bad("ORDERING_LIMIT","單張叫貨單最多 500 列",409);
    const labels:Record<string,string>={item_code:"品號",item_name:"品名",vendor_item_code:"廠商品號",vendor_item_name:"廠商品名",spec:"規格",publisher:"出版社",author:"作者",quantity_text:"數量",unit:"單位",note:"備註",section:"分類"};
    upserts.forEach((raw,index)=>{
     const old=raw.lineId?all.find(x=>x.id===Number(raw.lineId)):null;
     if(raw.lineId&&(!old||removed.has(old.id)))throw new Bad("ORDERING_NOT_FOUND","找不到明細",404);
     const text=(key:string,column:keyof Line,max:number)=>key in raw?must(raw[key],key,max):old?String(old[column]??""):"";
     const typedVendorName="vendorItemName" in raw?must(raw.vendorItemName,"vendorItemName",200):old&&!old.vendor_name_follows?old.vendor_item_name:"";
     const next={item_code:text("itemCode","item_code",40),item_name:text("itemName","item_name",200),vendor_item_code:text("vendorItemCode","vendor_item_code",200),
      spec:text("spec","spec",200),publisher:text("publisher","publisher",200),author:text("author","author",200),quantity_text:text("quantityText","quantity_text",40),unit:text("unit","unit",10),note:text("note","note",300),
      section:String(raw.section??old?.section??defaultSection(kind))};
     if(!orderingSections(kind).some(s=>s.key===next.section))throw new Bad("ORDERING_INVALID","區段不正確");
     const name=next.item_name||typedVendorName||next.item_code||"第 "+(index+1)+" 列";
     if(!orderingLineHasName(kind,{itemName:next.item_name,vendorItemName:typedVendorName})||!next.quantity_text.trim())throw new Bad("ORDERING_INVALID",name+"：品名（一般／廠商來源亦可填廠商品名）、數量必填");
     // 數量新打成「3箱」就以數量裡的單位為準，數量只留 3。
     const parsed=parseQuantity(next.quantity_text),retyped=!!parsed.unit&&next.quantity_text!==(old?.quantity_text??"");
     const unit=retyped?parsed.unit:next.unit||("quantityText" in raw?parsed.unit:"");
     if(retyped)next.quantity_text=parsed.text;
     if(vendorOnly){
      if(!old)throw vendorOnlyError();
      const changed=(["item_code","item_name","spec","publisher","author","quantity_text","note","section"] as const).some(k=>String(old[k]??"")!==String(next[k]))||String(old.unit??"")!==String(unit)
       ||("sortOrder" in raw&&Number(raw.sortOrder)!==old.sort_order);
      if(changed)throw vendorOnlyError();
     }
     if(old&&purchased.has(old.id)&&old.quantity_text!==next.quantity_text)throw new Bad("ORDERING_INVALID",name+"：已開始採購，數量請在「採購」修改");
     if(old&&old.received>0&&(parsed.quantity===null||parsed.quantity<old.received))throw new Bad("ORDERING_INVALID",name+"：數量不可少於已到貨 "+old.received);
     const follows=!typedVendorName,vendorName=typedVendorName||next.item_name;
     const row={...next,unit,vendor_item_name:vendorName};
     if(old){
      const diff=(Object.keys(row) as (keyof typeof row)[]).filter(k=>String(old[k as keyof Line]??"")!==String(row[k]));
      const sortOrder="sortOrder" in raw?Number(raw.sortOrder):old.sort_order;
      if(!Number.isSafeInteger(sortOrder)||sortOrder<0)throw new Bad("ORDERING_INVALID","排序不正確");
      if(sortOrder!==old.sort_order)moved=true;
      if(!diff.length&&(old.vendor_name_follows?1:0)===(follows?1:0)&&sortOrder===old.sort_order)return;
      stmts.push(ctx.db.prepare("UPDATE ordering_lines SET section=?,sort_order=?,item_code=?,item_name=?,vendor_item_code=?,vendor_item_name=?,vendor_name_follows=?,spec=?,publisher=?,author=?,quantity_text=?,quantity=?,unit=?,note=? WHERE id=? AND order_id=?")
       .bind(row.section,sortOrder,row.item_code,row.item_name,row.vendor_item_code,row.vendor_item_name,follows?1:0,row.spec,row.publisher,row.author,row.quantity_text,parsed.quantity,row.unit,row.note,old.id,id));
      if(diff.length)changes.push(label(old)+"："+diff.map(k=>labels[k]+" "+(String(old[k as keyof Line]??"")||"空白")+" → "+(String(row[k])||"空白")).join("、"));
     }else{
      const sortOrder=Number(raw.sortOrder??Date.now());if(!Number.isSafeInteger(sortOrder)||sortOrder<0)throw new Bad("ORDERING_INVALID","排序不正確");
      stmts.push(ctx.db.prepare("INSERT INTO ordering_lines(id,order_id,section,sort_order,item_code,item_name,vendor_item_code,vendor_item_name,vendor_name_follows,spec,publisher,author,quantity_text,quantity,unit,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
       .bind(Number.parseInt(crypto.randomUUID().replaceAll("-","").slice(0,13),16),id,row.section,sortOrder,row.item_code,row.item_name,row.vendor_item_code,row.vendor_item_name,follows?1:0,row.spec,row.publisher,row.author,row.quantity_text,parsed.quantity,row.unit,row.note));
      changes.push("新增 "+name+" "+row.quantity_text+row.unit);
     }
    });
    if(moved)changes.push("調整明細順序");
    if(!stmts.length)return success(await getOrder(ctx,id,o),requestId);
    return success(await mutate(ctx,o,expected,stmts,changes.join("；")||"修改明細","revised"),requestId);
   }
   if(action==="void"&&method==="POST"){
    if(o.status==="VOID")throw new Bad("ORDERING_INVALID","已作廢");
    // A voided draft was never sent: its 門市訂購 links go, so those lines can be added again (V0.34.3).
    return success(await mutate(ctx,o,expected,[ctx.db.prepare("UPDATE ordering_orders SET status='VOID' WHERE id=?").bind(id),...(o.status==="DRAFT"?[ctx.db.prepare("DELETE FROM store_order_ordering_links WHERE ordering_order_id=?").bind(id)]:[])],"單據作廢","voided"),requestId);
   }
   if(action==="lines"&&method==="POST"){
    if(o.status!=="DRAFT")throw new Bad("ORDERING_INVALID","只有草稿可修改，已送出或作廢的叫貨明細為唯讀",409);
    const input=String(v.operation??"save"),lineId=v.lineId?int(v.lineId,"明細"):null;
    let old:Line|null=null;if(lineId){old=await one<Line>(ctx.db,"SELECT * FROM ordering_lines WHERE id=? AND order_id=?",lineId,id);if(!old)throw new Bad("ORDERING_NOT_FOUND","找不到明細",404)}
    if(input==="reorder"){
     // The rows of one block in their new order (drag on 項次): renumbered in one write.
     const ids=Array.isArray(v.lineIds)?v.lineIds.map(x=>int(x,"明細")):[];
     if(!ids.length||ids.length>500||new Set(ids).size!==ids.length)throw new Bad("ORDERING_INVALID","排序內容不正確");
     const owned=await rows<{id:number;section:string}>(ctx.db,"SELECT id,section FROM ordering_lines WHERE order_id=? LIMIT 501",id);
     const sections=new Set(ids.map(x=>owned.find(l=>l.id===x)?.section));
     if(sections.has(undefined)||sections.size!==1)throw new Bad("ORDERING_INVALID","排序內容不正確");
     return success(await mutate(ctx,o,expected,ids.map((lineId,i)=>ctx.db.prepare("UPDATE ordering_lines SET sort_order=? WHERE id=? AND order_id=?").bind((i+1)*10,lineId,id)),"調整明細順序","lines_reordered"),requestId);
    }
    if(input==="delete"){if(!old)throw new Bad("ORDERING_INVALID","沒有選擇明細");
     const received=await one<{n:number}>(ctx.db,"SELECT COUNT(*) n FROM ordering_receipt_lines WHERE line_id=?",old.id);
     if(received?.n)throw new Bad("ORDERING_INVALID","已有到貨，不能刪除明細");
     return success(await mutate(ctx,o,expected,[ctx.db.prepare("DELETE FROM ordering_lines WHERE id=? AND order_id=?").bind(old.id,id)],(old.item_name||old.vendor_item_name)+" 刪除明細","line_deleted"),requestId);
    }
    const raw=(v.line??{}) as Record<string,unknown>;
    const field=(key:string,fallback:string,max:number)=>key in raw?must(raw[key],key,max):fallback;
    const itemCode=field("itemCode",old?.item_code??"",40),itemName=field("itemName",old?.item_name??"",200);
    let qt=field("quantityText",old?.quantity_text??"",40);
    // A partially entered DRAFT line is saved immediately. /send validates completeness.
    // Reject only a completely empty new row (no phantom draft records).
    if(!old&&!["itemCode","itemName","vendorItemCode","vendorItemName","spec","publisher","author","quantityText","unit","note"]
     .some(key=>typeof raw[key]==="string"&&(raw[key] as string).trim()))
     throw new Bad("ORDERING_INVALID","空白明細不需要儲存");
    if(!old){const total=await one<{n:number}>(ctx.db,"SELECT COUNT(*) n FROM ordering_lines WHERE order_id=?",id);
     if((total?.n??0)>=500)throw new Bad("ORDERING_LIMIT","單張叫貨單最多 500 列",409);
    }
    // `final` marks a committed edit (blur, Enter, saving before a switch). Autosave while typing is not
    // final: a half-typed 品號 or 品名 must neither pull ERP or vendor-memory values nor be remembered.
    const final=v.final===true;
    const erpOf=(code:string)=>itemByCode(ctx.db,code);
    const parsed=parseQuantity(qt);let unit=field("unit",old?.unit??"",10);
    let finalName=itemName;
    // Values an earlier 品號 filled in go with it when the 品號 changes, unless they were typed over.
    if(old&&old.item_code&&old.item_code!==itemCode){
     const before=await erpOf(old.item_code);
     if(before&&!("itemName" in raw)&&finalName===before.item_name)finalName="";
     if(before&&!("unit" in raw)&&unit===before.unit)unit="";
    }
    // A field sent empty on a saved line was cleared on purpose: nothing fills it back in.
    // 數量打「3箱」：確定輸入時以數量裡的單位為準，數量只留 3（使用者 2026-12-30）。
    if(final&&"quantityText" in raw&&parsed.unit){unit=parsed.unit;qt=parsed.text}
    const cleared=(key:string)=>!!old&&key in raw&&!String(raw[key]??"").trim();
    if(!unit&&"quantityText" in raw&&!cleared("unit"))unit=parsed.unit;
    // ERP fills only what is missing, and only when this request carries the 品號 (it was just
    // entered or confirmed); saving another field never brings a cleared 品名／單位 back.
    if(final&&itemCode&&"itemCode" in raw&&(!finalName||!unit)){
     const erp=await erpOf(itemCode);
     if(!finalName&&!cleared("itemName"))finalName=erp?.item_name??"";if(!unit&&!cleared("unit"))unit=erp?.unit??"";
    }
    const source=await one<Source>(ctx.db,"SELECT * FROM ordering_sources WHERE id=?",o.source_id);
    if(!old&&!source?.is_active)throw new Bad("ORDERING_INVALID","來源已隱藏，不能再加入品項",409);
    const kindOf=source?.kind??"GENERAL",section=String(raw.section??old?.section??defaultSection(kindOf));
    if(!orderingSections(kindOf).some(s=>s.key===section))throw new Bad("ORDERING_INVALID","區段不正確");
    const memoryOf=(key:{type:string;key:string}|null)=>key?one<{vendor_item_code:string;vendor_item_name:string}>(ctx.db,"SELECT vendor_item_code,vendor_item_name FROM ordering_vendor_items WHERE source_id=? AND key_type=? AND item_key=?",o.source_id,key.type,key.key):Promise.resolve(null);
    const remembered=vendorItemKey(itemCode,finalName),previous=old?vendorItemKey(old.item_code,old.item_name):null;
    // A field sent empty on an existing line is a deliberate clear; on a new row it is just not filled in yet.
    const sent=(key:string)=>key in raw&&(!!old||String(raw[key]??"").trim().length>0);
    let baseCode=old?.vendor_item_code??"",baseName=old&&old.vendor_name_follows===0?old.vendor_item_name:"";
    if(previous&&(previous.type!==remembered?.type||previous.key!==remembered?.key)){
     const before=await memoryOf(previous);
     if(before&&baseCode===before.vendor_item_code)baseCode="";
     if(before&&baseName&&baseName===before.vendor_item_name)baseName="";
    }
    const memory=final?await memoryOf(remembered):null;
    const vendorCode=sent("vendorItemCode")?field("vendorItemCode","",200).trim():baseCode||memory?.vendor_item_code||"";
    const typedName=sent("vendorItemName")?field("vendorItemName","",200).trim():"";
    // An empty 廠商品名 follows 品名 (export uses 品名); clearing it returns to following.
    const ownName=typedName||(sent("vendorItemName")?"":baseName||memory?.vendor_item_name||"");
    const vendorNameFollows=!ownName,vendorItemName=ownName||finalName;
    const spec=field("spec",old?.spec??"",200),note=field("note",old?.note??"",300);
    const publisher=field("publisher",old?.publisher??"",200),author=field("author",old?.author??"",200);
    const sortOrder=Number(raw.sortOrder??old?.sort_order??Date.now());if(!Number.isSafeInteger(sortOrder)||sortOrder<0)throw new Bad("ORDERING_INVALID","排序不正確");
    const fields=[section,sortOrder,itemCode,finalName,vendorCode,vendorItemName,vendorNameFollows?1:0,spec,publisher,author,qt,parsed.quantity,unit,note];
    const sql=old?"UPDATE ordering_lines SET section=?,sort_order=?,item_code=?,item_name=?,vendor_item_code=?,vendor_item_name=?,vendor_name_follows=?,spec=?,publisher=?,author=?,quantity_text=?,quantity=?,unit=?,note=? WHERE id=? AND order_id=?":
      "INSERT INTO ordering_lines(section,sort_order,item_code,item_name,vendor_item_code,vendor_item_name,vendor_name_follows,spec,publisher,author,quantity_text,quantity,unit,note,id,order_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)";
    const savedLineId=old?.id??Number.parseInt(crypto.randomUUID().replaceAll("-","").slice(0,13),16);
    const stmt=ctx.db.prepare(sql).bind(...fields,savedLineId,id);
    const oldKeys:Record<string,string>={itemCode:"item_code",itemName:"item_name",quantityText:"quantity_text",unit:"unit",vendorItemCode:"vendor_item_code",vendorItemName:"vendor_item_name",sortOrder:"sort_order",spec:"spec",publisher:"publisher",author:"author",section:"section",note:"note"};
    const labels:Record<string,string>={itemCode:"品號",itemName:"品名",quantityText:"數量",unit:"單位",vendorItemCode:"廠商品號",vendorItemName:"廠商品名",sortOrder:"排序",spec:"規格",publisher:"出版社",author:"作者",section:"分類",note:"備註"};
    const updates=Object.entries(raw).filter(([key,value])=>key in oldKeys&&String(old?.[oldKeys[key] as keyof Line]??"")!==String(value??""));
    const summary=(old?.item_name||finalName||vendorItemName)+" "+(!old?"新增":updates.length?updates.map(([key,value])=>labels[key]+" "+String(old?.[oldKeys[key] as keyof Line]??"")+" → "+String(value)).join("、"):"編輯");
    const stmts:D1PreparedStatement[]=[stmt];
    const typedCode=sent("vendorItemCode")?vendorCode:"";
    if(final&&remembered&&(typedCode||typedName)){
     stmts.push(ctx.db.prepare("INSERT INTO ordering_vendor_items(source_id,key_type,item_key,vendor_item_code,vendor_item_name,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(source_id,key_type,item_key) DO UPDATE SET vendor_item_code=CASE WHEN excluded.vendor_item_code<>'' THEN excluded.vendor_item_code ELSE ordering_vendor_items.vendor_item_code END, vendor_item_name=CASE WHEN excluded.vendor_item_name<>'' THEN excluded.vendor_item_name ELSE ordering_vendor_items.vendor_item_name END,updated_at=excluded.updated_at").bind(o.source_id,remembered.type,remembered.key,typedCode,typedName,ctx.now));
    }
    return success({...await mutate(ctx,o,expected,stmts,summary,"line_saved"),savedLineId},requestId);
   }
   if(action==="receipts"&&method==="POST"){
    if(o.status!=="SENT")throw new Bad("ORDERING_INVALID","尚未送出");
    const no=parseErpPurchaseNo(String(v.erpPurchaseNo??""));if(!no)throw new Bad("ORDERING_INVALID","進貨單號須為11碼，前8碼須為合法日期");
    const at=date(v.receivedDate),items=v.lines;if(!Array.isArray(items)||!items.length||items.length>100)throw new Bad("ORDERING_INVALID","本次到貨列數不正確");
    receiptPhase.value="persist";
    const stmts=await receiptStatements(ctx,id,no,at,items,receiptNote(v.note));
    return success(await mutate(ctx,o,expected,stmts,"到貨 "+no,"received",()=>{receiptPhase.value="readback"}),requestId);
   }
   const matchedReceipt=/^receipts\/(\d+)$/.exec(action);
   if(matchedReceipt&&(method==="PUT"||method==="DELETE")){
    if(o.status!=="SENT")throw new Bad("ORDERING_INVALID","只有已送出的叫貨單可修改到貨紀錄",409);
    const receiptId=int(Number(matchedReceipt[1]),"到貨紀錄");
    const original=await one<{erp_purchase_no:string;received_date:string;note:string}>(ctx.db,"SELECT erp_purchase_no,received_date,note FROM ordering_receipts WHERE id=? AND order_id=?",receiptId,id);
    if(!original)throw new Bad("ORDERING_NOT_FOUND","找不到這筆到貨紀錄",404);
    if(method==="DELETE")return success(await mutate(ctx,o,expected,[
     ctx.db.prepare("DELETE FROM ordering_receipt_lines WHERE receipt_id=?").bind(receiptId),
     ctx.db.prepare("DELETE FROM ordering_receipts WHERE id=? AND order_id=?").bind(receiptId,id),
    ],"刪除到貨 "+original.erp_purchase_no,"receipt_deleted"),requestId);
    const no=parseErpPurchaseNo(String(v.erpPurchaseNo??""));if(!no)throw new Bad("ORDERING_INVALID","進貨單號須為11碼，前8碼須為合法日期");
    const at=date(v.receivedDate),items=v.lines,note=v.note===undefined?original.note:receiptNote(v.note);
    if(!Array.isArray(items)||!items.length||items.length>100)throw new Bad("ORDERING_INVALID","本次到貨列數不正確");
    const [all,old]=await Promise.all([
     rows<Line>(ctx.db,"SELECT l.*,COALESCE((SELECT SUM(quantity) FROM ordering_receipt_lines WHERE line_id=l.id),0) received FROM ordering_lines l WHERE order_id=? LIMIT 501",id),
     rows<{line_id:number;quantity:number}>(ctx.db,"SELECT line_id,quantity FROM ordering_receipt_lines WHERE receipt_id=?",receiptId),
    ]);
    const prior=new Map(old.map(x=>[x.line_id,x.quantity])),next=new Map<number,number>();
    for(const raw of items){
     if(!raw||typeof raw!=="object")throw new Bad("ORDERING_INVALID","到貨品項不正確");
     const x=raw as Record<string,unknown>,lineId=int(x.lineId,"明細"),qty=x.quantity;
     const line=all.find(l=>l.id===lineId);
     if(next.has(lineId)||!line||line.quantity===null||typeof qty!=="number"||!Number.isFinite(qty)||qty<0||
      qty>line.quantity-line.received+(prior.get(lineId)??0)||
      !!line.closed_as&&qty>(prior.get(lineId)??0))throw new Bad("ORDERING_INVALID","到貨數量超過可修改上限或明細不正確");
     next.set(lineId,qty);
    }
    if(![...next.values()].some(q=>q>0))throw new Bad("ORDERING_INVALID","本筆到貨不可全部改為0，請使用刪除");
    const stmts:D1PreparedStatement[]=[
     ctx.db.prepare("UPDATE ordering_receipts SET erp_purchase_no=?,received_date=?,note=? WHERE id=? AND order_id=?").bind(no,at,note,receiptId,id),
     ctx.db.prepare("DELETE FROM ordering_receipt_lines WHERE receipt_id=?").bind(receiptId),
     ...[...next].filter(([,q])=>q>0).map(([lineId,q])=>ctx.db.prepare("INSERT INTO ordering_receipt_lines(receipt_id,line_id,quantity) VALUES(?,?,?)").bind(receiptId,lineId,q)),
    ];
    const describe=(lineId:number,q:number)=>{const l=all.find(x=>x.id===lineId)!;return receiptItemSummary([{itemName:l.item_name||l.vendor_item_name||l.item_code,quantity:q,unit:l.unit}])};
    const diffs=[...new Set([...prior.keys(),...next.keys()])].filter(i=>(prior.get(i)??0)!==(next.get(i)??0)).map(i=>
     describe(i,prior.get(i)??0)+" → "+(next.get(i)??0)+(all.find(l=>l.id===i)?.unit?" "+all.find(l=>l.id===i)!.unit:""));
    if(original.erp_purchase_no!==no)diffs.unshift("單號 "+original.erp_purchase_no+" → "+no);
    if(original.received_date!==at)diffs.push("日期 "+original.received_date.slice(5).replace("-","/")+" → "+at.slice(5).replace("-","/"));
    if(original.note!==note)diffs.push("備註 "+(original.note||"（無）")+" → "+(note||"（無）"));
    return success(await mutate(ctx,o,expected,stmts,"修改到貨 "+original.erp_purchase_no+(diffs.length?"："+diffs.join("、"):""),"receipt_updated"),requestId);
   }
   if(action==="close"&&method==="POST"){
    if(o.status!=="SENT")throw new Bad("ORDERING_INVALID","尚未送出");
    const lineId=int(v.lineId,"明細"),closed=String(v.closedAs??"");
    if(!["SHORTAGE","CANCELLED","OTHER"].includes(closed))throw new Bad("ORDERING_INVALID","結案類型錯誤");
    const note=must(v.reason??"","備註",200);if(closed==="OTHER"&&!note)throw new Bad("ORDERING_INVALID","原因選「其他」時，備註必填");
    const line=await one<Line>(ctx.db,"SELECT * FROM ordering_lines WHERE order_id=? AND id=?",id,lineId);
    if(!line||line.closed_as)throw new Bad("ORDERING_INVALID","這一項不能指定結案");
    return success(await mutate(ctx,o,expected,[ctx.db.prepare("UPDATE ordering_lines SET closed_as=?,closed_note=?,closed_at=?,closed_by=? WHERE order_id=? AND id=?").bind(closed,note,ctx.now,ctx.actor,id,lineId)],(line.item_name||line.vendor_item_name)+" 指定結案："+CLOSED_AS_LABELS[closed as OrderingClosedAs]+(note?"（"+note+"）":""),"closed"),requestId);
   }
  }
  return failure({code:"NOT_FOUND",message:"找不到叫貨功能"},requestId,404);
 }catch(e){
  if(receiptPhase.value && (receiptPhase.value==="readback" || !(e instanceof Bad))){
   // Worker logs are restricted; never log submitted receipt numbers, line values, or identity fields.
   console.error("[ordering_receipt_failure]",{
    requestId,phase:receiptPhase.value,
    errorName:e instanceof Error?e.name:"Unknown",
    errorMessage:String(e instanceof Error?e.message:e).slice(0,500),
   });
  }
  if(receiptPhase.value==="readback"){
   return failure({code:"ORDERING_RECEIPT_CONFIRMATION_REQUIRED",
    message:"到貨資料已寫入，但無法取得確認結果。請重新載入核對到貨紀錄，不要直接重複儲存。"},requestId,503);
  }
  if(e instanceof Bad)return failure({code:e.code,message:e.message},requestId,e.status);
  if(String(e).includes("UNIQUE constraint") && !receiptPhase.value)return failure({code:"ORDERING_DUPLICATE",message:"名稱或資料已存在"},requestId,409);
  if(receiptPhase.value)return failure({code:"ORDERING_UNAVAILABLE",message:"到貨結果尚未確認，請先重新載入核對紀錄。"},requestId,500);
  return failure({code:"ORDERING_UNAVAILABLE",message:"叫貨操作失敗"},requestId,500);
 }
}

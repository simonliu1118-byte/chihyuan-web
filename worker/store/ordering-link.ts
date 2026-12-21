/**
 * 門市訂購「加入叫貨單」 (V0.34.3). Adds lines of a 門市訂購 to the DRAFT 叫貨單 of a 來源, links them
 * (store_order_ordering_links, migration 0113) and, when the 叫貨單 is sent, advances the 門市訂購 to 已叫貨.
 * Every write is one atomic D1 batch guarded by the 門市訂購 version and the draft version.
 */
import {AuditService} from "../audit/audit-service";
import {displayCustomerName,type Honorific} from "../../shared/store";
import {defaultSection,parseQuantity,pickDraft,vendorItemKey,type OrderingSourceKind} from "../../shared/ordering";

export class LinkError extends Error{constructor(public code:string,message:string,public status=422){super(message)}}
export type LinkContext={db:D1Database;actor:number;now:string;requestId:string};
type StoreLine={id:number;item_code:string;item_name:string;quantity:number;metadata_mode:""|"BOOK"|"SPEC";publisher:string;author:string;specification:string};
type OrderingLine={id:number;order_id:number;section:string;sort_order:number;item_code:string;item_name:string;vendor_item_code:string;vendor_item_name:string;vendor_name_follows:number;spec:string;publisher:string;author:string;quantity_text:string;quantity:number|null;unit:string;note:string;closed_as:string|null};
const rows=async<T>(db:D1Database,sql:string,...args:unknown[])=>((await db.prepare(sql).bind(...args).all<T>()).results??[]) as T[];
const one=async<T>(db:D1Database,sql:string,...args:unknown[])=>db.prepare(sql).bind(...args).first<T>();
const randomId=()=>Number.parseInt(crypto.randomUUID().replaceAll("-","").slice(0,13),16);
const round=(n:number)=>Math.round(n*10000)/10000;
export const ORDERING_NOTE_LIMIT=300;
const conflict=()=>new LinkError("STORE_VERSION_CONFLICT","已被其他人修改，請重新載入",409);

/** Per line of one 門市訂購: where it was added (if anywhere) and whether that 叫貨單 is already sent. */
export async function orderingLinkLines(db:D1Database,storeOrderId:number){
 const lines=await rows<{id:number}>(db,"SELECT id FROM store_customer_order_lines WHERE order_id=? ORDER BY sort_order,id",storeOrderId);
 const links=await rows<{line_id:number;ordering_order_id:number;source_name:string;status:string}>(db,
  "SELECT k.store_order_line_id line_id,k.ordering_order_id,s.name source_name,oo.status FROM store_order_ordering_links k JOIN ordering_orders oo ON oo.id=k.ordering_order_id JOIN ordering_sources s ON s.id=oo.source_id WHERE k.store_order_id=?",storeOrderId);
 return lines.map(l=>{const k=links.find(x=>x.line_id===l.id);return {lineId:l.id,linked:!!k,sourceName:k?.source_name??"",orderingOrderId:k?.ordering_order_id??null,sent:k?.status==="SENT"}});
}

export interface AddInput{sourceId:number;lineIds:number[];expectedVersion:number;requestKey:string}
export async function addStoreOrderToOrdering(ctx:LinkContext,o:{id:number;version:number;status:string;customer_name:string;honorific:Honorific},input:AddInput){
 const {db}=ctx;
 if(o.status!=="REGISTERED")throw new LinkError("STORE_INVALID","只有「訂購」狀態的訂購可以加入叫貨單",409);
 if(input.expectedVersion!==o.version)throw conflict();
 const ids=input.lineIds;
 if(!Array.isArray(ids)||!ids.length||ids.length>50||ids.some(x=>!Number.isSafeInteger(x)||x<1)||new Set(ids).size!==ids.length)throw new LinkError("STORE_INVALID","請勾選要加入的品項");
 const storeLines=await rows<StoreLine>(db,"SELECT id,item_code,item_name,quantity,metadata_mode,publisher,author,specification FROM store_customer_order_lines WHERE order_id=? ORDER BY sort_order,id",o.id);
 const selected=ids.map(id=>storeLines.find(l=>l.id===id)).map(l=>{if(!l)throw new LinkError("STORE_INVALID","品項不屬於此訂購");return l});
 const already=await rows<{store_order_line_id:number}>(db,"SELECT store_order_line_id FROM store_order_ordering_links WHERE store_order_id=?",o.id);
 if(selected.some(l=>already.some(a=>a.store_order_line_id===l.id)))throw new LinkError("STORE_INVALID","品項已加入叫貨單，請重新載入",409);
 const source=await one<{id:number;name:string;kind:OrderingSourceKind}>(db,"SELECT id,name,kind FROM ordering_sources WHERE id=? AND is_active=1",input.sourceId);
 if(!source)throw new LinkError("STORE_INVALID","叫貨來源不存在或已停用");
 const drafts=await rows<{id:number;planned_send_date:string|null;created_at:string;version:number}>(db,"SELECT id,planned_send_date,created_at,version FROM ordering_orders WHERE source_id=? AND status='DRAFT' ORDER BY created_at DESC,id DESC LIMIT 201",input.sourceId);
 const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
 const picked=pickDraft(drafts.map(d=>({id:d.id,plannedSendDate:d.planned_send_date,createdAt:d.created_at})),today);
 const draft=picked?drafts.find(d=>d.id===picked.id)!:null;
 const existing=draft?await rows<OrderingLine>(db,"SELECT id,order_id,section,sort_order,item_code,item_name,vendor_item_code,vendor_item_name,vendor_name_follows,spec,publisher,author,quantity_text,quantity,unit,note,closed_as FROM ordering_lines WHERE order_id=? ORDER BY section,sort_order,id LIMIT 501",draft.id):[];
 if(existing.length>500)throw new LinkError("ORDERING_LIMIT","單張叫貨單最多 500 列",409);
 const orderId=draft?.id??randomId();
 const touched=new Map<number,OrderingLine>(),created:OrderingLine[]=[],links:{storeLineId:number;lineId:number;quantity:number}[]=[];
 const pool=()=>[...existing.map(l=>touched.get(l.id)??l),...created];
 let sort=Math.max(0,...existing.map(l=>l.sort_order));
 const customer=displayCustomerName(o.customer_name,o.honorific);
 for(const sl of selected){
  const piece=customer+" "+round(sl.quantity);
  const code=sl.item_code.trim(),name=sl.item_name.trim();
  const target=pool().find(l=>!l.closed_as&&l.quantity!==null&&(code?l.item_code===code:!l.item_code&&l.item_name.trim()===name));
  if(target){
   const note=target.note?target.note+"、"+piece:piece;
   if([...note].length>ORDERING_NOTE_LIMIT)throw new LinkError("STORE_INVALID","「"+(target.item_name||target.item_code)+"」叫貨單備註合併後超過 "+ORDERING_NOTE_LIMIT+" 字，請先到叫貨單縮短備註再加入");
   const sum=round((target.quantity??0)+sl.quantity),parsed=parseQuantity(target.quantity_text),text=String(sum)+(parsed.unit&&target.unit===parsed.unit?parsed.unit:"");
   if(text.length>40)throw new LinkError("STORE_INVALID","叫貨數量過長");
   const next={...target,quantity:sum,quantity_text:text,note};
   const index=created.findIndex(c=>c.id===target.id);if(index>=0)created[index]=next;else touched.set(target.id,next);
   links.push({storeLineId:sl.id,lineId:target.id,quantity:sl.quantity});continue;
  }
  const erp=code?await one<{item_name:string;unit:string}>(db,"SELECT item_name,unit FROM erp_sales_items WHERE item_code=? ORDER BY updated_at DESC,unit LIMIT 1",code):null;
  const key=vendorItemKey(code,name),memory=key?await one<{vendor_item_code:string;vendor_item_name:string}>(db,"SELECT vendor_item_code,vendor_item_name FROM ordering_vendor_items WHERE source_id=? AND key_type=? AND item_key=?",input.sourceId,key.type,key.key):null;
  const ownName=memory?.vendor_item_name??"",note=piece;
  sort+=10;
  created.push({id:randomId(),order_id:orderId,section:defaultSection(source.kind),sort_order:sort,item_code:code,item_name:name,vendor_item_code:memory?.vendor_item_code??"",vendor_item_name:ownName||name,vendor_name_follows:ownName?0:1,
   spec:sl.metadata_mode==="SPEC"?sl.specification:"",publisher:sl.metadata_mode==="BOOK"?sl.publisher:"",author:sl.metadata_mode==="BOOK"?sl.author:"",quantity_text:String(round(sl.quantity)),quantity:round(sl.quantity),unit:(erp?.unit??"").slice(0,10),note,closed_as:null});
  links.push({storeLineId:sl.id,lineId:created.at(-1)!.id,quantity:sl.quantity});
 }
 if(existing.length+created.length>500)throw new LinkError("ORDERING_LIMIT","單張叫貨單最多 500 列",409);
 const audit=(entityType:string,key:number,action:string,after:Record<string,unknown>)=>new AuditService(db).prepareRecord({entityType,entityKey:String(key),action,actorEmployeeId:ctx.actor,requestId:ctx.requestId,after});
 const stm:D1PreparedStatement[]=[
  db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM store_customer_orders WHERE id=? AND version=? AND status='REGISTERED') THEN 1 ELSE json('') END").bind(o.id,o.version)];
 if(draft){
  stm.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM ordering_orders WHERE id=? AND version=? AND status='DRAFT') THEN 1 ELSE json('') END").bind(draft.id,draft.version));
 }else{
  stm.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM ordering_sources WHERE id=? AND is_active=1) THEN 1 ELSE json('') END").bind(source.id),
   db.prepare("INSERT INTO ordering_orders(id,source_id,created_at,created_by,updated_at,updated_by) VALUES(?,?,?,?,?,?)").bind(orderId,source.id,ctx.now,ctx.actor,ctx.now,ctx.actor),
   audit("ordering",orderId,"ordering.created",{sourceId:source.id,fromStoreOrder:o.id}));
 }
 for(const l of touched.values())stm.push(db.prepare("UPDATE ordering_lines SET quantity_text=?,quantity=?,note=? WHERE id=? AND order_id=?").bind(l.quantity_text,l.quantity,l.note,l.id,orderId));
 for(const l of created)stm.push(db.prepare("INSERT INTO ordering_lines(id,order_id,section,sort_order,item_code,item_name,vendor_item_code,vendor_item_name,vendor_name_follows,spec,publisher,author,quantity_text,quantity,unit,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
  .bind(l.id,orderId,l.section,l.sort_order,l.item_code,l.item_name,l.vendor_item_code,l.vendor_item_name,l.vendor_name_follows,l.spec,l.publisher,l.author,l.quantity_text,l.quantity,l.unit,l.note));
 for(const k of links)stm.push(db.prepare("INSERT INTO store_order_ordering_links(store_order_id,store_order_line_id,ordering_order_id,ordering_line_id,quantity,created_at,created_by) VALUES(?,?,?,?,?,?,?)").bind(o.id,k.storeLineId,orderId,k.lineId,k.quantity,ctx.now,ctx.actor));
 for(const code of new Set(selected.map(l=>l.item_code.trim()).filter(Boolean)))
  stm.push(db.prepare("INSERT INTO ordering_item_last_source(item_code,source_id,updated_at) VALUES(?,?,?) ON CONFLICT(item_code) DO UPDATE SET source_id=excluded.source_id,updated_at=excluded.updated_at").bind(code,source.id,ctx.now));
 if(draft)stm.push(db.prepare("UPDATE ordering_orders SET version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=?").bind(ctx.now,ctx.actor,draft.id,draft.version));
 const summary=selected.map(l=>({itemName:l.item_name,quantity:l.quantity}));
 stm.push(audit("ordering",orderId,"ordering.store_order_added",{storeOrderId:o.id,sourceId:source.id,lines:selected.length}),
  db.prepare("INSERT INTO store_order_events(order_id,actor,at,kind,before_json,after_json,reason,request_key) VALUES(?,?,?,?,?,?,?,?)").bind(o.id,ctx.actor,ctx.now,"加入叫貨單","{}",JSON.stringify({source:source.name,orderingOrderId:orderId,lines:summary}),"加入叫貨單（"+source.name+"）",input.requestKey),
  audit("store_order",o.id,"store_order.ordering_linked",{orderingOrderId:orderId,lines:selected.length}));
 try{await db.batch(stm)}catch(e){if(String(e).includes("malformed JSON")||String(e).includes("UNIQUE"))throw conflict();throw e}
 return {orderingOrderId:orderId,sourceName:source.name};
}

/**
 * 移除 (user 2026-12-21): undo one 加入 while its 叫貨單 is still a DRAFT. The linked quantity is taken off the 叫貨 line
 * (the line goes when nothing is left), that customer's 「客人 數量」 segment leaves the note, the link is deleted so the
 * line can be added again. Lines on a sent 叫貨單 cannot be removed.
 */
export async function removeStoreOrderLinkFromOrdering(ctx:LinkContext,o:{id:number;version:number;customer_name:string;honorific:Honorific},input:{lineId:number;expectedVersion:number;requestKey:string}){
 const {db}=ctx;
 if(input.expectedVersion!==o.version)throw conflict();
 if(!Number.isSafeInteger(input.lineId)||input.lineId<1)throw new LinkError("STORE_INVALID","品項不正確");
 const link=await one<{id:number;quantity:number;ordering_order_id:number;ordering_line_id:number;order_status:string;order_version:number;source_name:string;line_quantity:number|null;quantity_text:string;unit:string;note:string}>(db,
  "SELECT k.id,k.quantity,k.ordering_order_id,k.ordering_line_id,oo.status order_status,oo.version order_version,s.name source_name,l.quantity line_quantity,l.quantity_text,l.unit,l.note FROM store_order_ordering_links k JOIN ordering_orders oo ON oo.id=k.ordering_order_id JOIN ordering_sources s ON s.id=oo.source_id JOIN ordering_lines l ON l.id=k.ordering_line_id WHERE k.store_order_id=? AND k.store_order_line_id=?",o.id,input.lineId);
 if(!link)throw new LinkError("STORE_INVALID","此品項尚未加入叫貨單",409);
 if(link.order_status!=="DRAFT")throw new LinkError("STORE_INVALID","叫貨單已送出，不能移除",409);
 if(link.line_quantity===null)throw new LinkError("STORE_INVALID","叫貨明細數量已改為無法計算，請直接在叫貨單處理",409);
 const left=round(link.line_quantity-link.quantity),removeLine=left<=0;
 const piece=displayCustomerName(o.customer_name,o.honorific)+" "+round(link.quantity);
 const parts=link.note?link.note.split("、"):[],at=parts.indexOf(piece);
 if(at>=0)parts.splice(at,1);
 const note=parts.join("、"),parsed=parseQuantity(link.quantity_text),text=String(left)+(parsed.unit&&link.unit===parsed.unit?parsed.unit:"");
 const audit=(entityType:string,key:number,action:string,after:Record<string,unknown>)=>new AuditService(db).prepareRecord({entityType,entityKey:String(key),action,actorEmployeeId:ctx.actor,requestId:ctx.requestId,after});
 const stm:D1PreparedStatement[]=[
  db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM store_customer_orders WHERE id=? AND version=?) THEN 1 ELSE json('') END").bind(o.id,o.version),
  db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM ordering_orders WHERE id=? AND version=? AND status='DRAFT') THEN 1 ELSE json('') END").bind(link.ordering_order_id,link.order_version),
  ...(removeLine?[db.prepare("DELETE FROM ordering_lines WHERE id=? AND order_id=?").bind(link.ordering_line_id,link.ordering_order_id)]
   :[db.prepare("UPDATE ordering_lines SET quantity_text=?,quantity=?,note=? WHERE id=? AND order_id=?").bind(text,left,note,link.ordering_line_id,link.ordering_order_id)]),
  db.prepare("DELETE FROM store_order_ordering_links WHERE id=?").bind(link.id),
  db.prepare("UPDATE ordering_orders SET version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=?").bind(ctx.now,ctx.actor,link.ordering_order_id,link.order_version),
  audit("ordering",link.ordering_order_id,"ordering.store_order_removed",{storeOrderId:o.id,removedLine:removeLine}),
  db.prepare("INSERT INTO store_order_events(order_id,actor,at,kind,before_json,after_json,reason,request_key) VALUES(?,?,?,?,?,?,?,?)").bind(o.id,ctx.actor,ctx.now,"移除叫貨單","{}",JSON.stringify({source:link.source_name,orderingOrderId:link.ordering_order_id,quantity:link.quantity}),"移除叫貨單（"+link.source_name+"）",input.requestKey),
  audit("store_order",o.id,"store_order.ordering_unlinked",{orderingOrderId:link.ordering_order_id})];
 try{await db.batch(stm)}catch(e){if(String(e).includes("malformed JSON")||String(e).includes("UNIQUE"))throw conflict();throw e}
 return {sourceName:link.source_name};
}

/** 門市訂購 that have a line on this 叫貨單: the only ones its sending can advance. */
export async function autoOrderedCandidates(db:D1Database,orderingOrderId:number){
 return (await rows<{store_order_id:number}>(db,"SELECT DISTINCT store_order_id FROM store_order_ordering_links WHERE ordering_order_id=?",orderingOrderId)).map(r=>r.store_order_id);
}
/**
 * Rule (user 2026-12-21): a 門市訂購 is registered 已叫貨 automatically only when EVERY one of its lines has been
 * added to a 叫貨單 and ALL those 叫貨單 are sent. The 叫貨 date is the latest sent date (Taipei) among them.
 * Pure SQL conditions inside the caller's batch: idempotent, and nothing happens to an order that is no
 * longer 訂購 (already 已叫貨 by hand, cancelled, closed).
 */
export function autoOrderedStatements(ctx:LinkContext,orderingOrderId:number,storeOrderIds:readonly number[]):D1PreparedStatement[]{
 const {db}=ctx;
 const everyLineSent=(a:string)=>`EXISTS(SELECT 1 FROM store_customer_order_lines x WHERE x.order_id=${a}.id) AND NOT EXISTS(SELECT 1 FROM store_customer_order_lines x WHERE x.order_id=${a}.id AND NOT EXISTS(SELECT 1 FROM store_order_ordering_links k JOIN ordering_orders oo ON oo.id=k.ordering_order_id WHERE k.store_order_line_id=x.id AND oo.status='SENT'))`;
 const sentDate=(a:string)=>`MAX(COALESCE((SELECT MAX(date(oo.sent_at,'+8 hours')) FROM store_order_ordering_links k JOIN ordering_orders oo ON oo.id=k.ordering_order_id WHERE k.store_order_id=${a}.id AND oo.status='SENT'),${a}.order_date),${a}.order_date)`;
 const out:D1PreparedStatement[]=[];
 for(const id of storeOrderIds){
  const key="auto-ordered-"+id+"-"+orderingOrderId;
  out.push(
   db.prepare(`INSERT INTO store_order_events(order_id,actor,at,kind,before_json,after_json,reason,request_key)
    SELECT so.id,?,?,'自動登記叫貨',
     json_object('status',so.status,'dates',json_object('ORDERED',so.ordered_date,'NOTIFIED',so.notified_date,'PICKED_UP',so.picked_up_date),'callResult',so.call_result),
     json_object('status','ORDERED','dates',json_object('ORDERED',${sentDate("so")},'NOTIFIED',so.notified_date,'PICKED_UP',so.picked_up_date),'callResult','ORDERED'),
     '叫貨單送出，自動登記已叫貨',?
    FROM store_customer_orders so WHERE so.id=? AND so.status='REGISTERED' AND ${everyLineSent("so")}`).bind(ctx.actor,ctx.now,key,id),
   db.prepare(`UPDATE store_customer_orders SET status='ORDERED',ordered_date=${sentDate("store_customer_orders")},call_result='ORDERED',has_ever_ordered=1,version=version+1,updated_at=?,updated_by=?
    WHERE id=? AND status='REGISTERED' AND ${everyLineSent("store_customer_orders")}`).bind(ctx.now,ctx.actor,id),
   new AuditService(db).prepareRecord({entityType:"store_order",entityKey:String(id),action:"store_order.auto_ordered",actorEmployeeId:ctx.actor,requestId:ctx.requestId,after:{orderingOrderId}},
    {sql:"EXISTS(SELECT 1 FROM store_order_events WHERE order_id=? AND request_key=?)",values:[id,key]}));
 }
 return out;
}

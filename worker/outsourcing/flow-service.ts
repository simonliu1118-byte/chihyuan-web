import { nextEntityIdSql } from "../persistence/entity-id";
import { parseScaled4, formatScaled4, formatMoney2, parseMoney2 } from "../../shared/fixed-point";
import { convertScaled4Exact, convertScaled4Rounded, bomConsumptionRounded, allowedUnits } from "../../shared/unit-conversion";
import { stockGaugeFromMovements, outsourcingLifecycle, outsourcingFlags, outsourcingProgress, roundedLineMoney2, roundedStatementMoney2, deductionAmountCents, type DeductionMode } from "../../shared/outsourcing-flow";
import { AuditService } from "../audit/audit-service";
import { FieldValidationError } from "../validation/fields";
import { taipeiToday } from "../../shared/erp-query-history";

export class OutsourcingFlowError extends Error {
  readonly code="OUTSOURCING_REVISION_CONFLICT";
  readonly status=409;
  constructor(message="資料已異動，請重新整理後重試") {super(message);this.name="OutsourcingFlowError";}
}
export interface FlowActor { actorMemberId: number; now: string; requestId?: string | null }
type Row = Record<string, any>;
const ROUNDED_NOTE="依 BOM 換算四捨五入至小數四位";

function object(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new FieldValidationError({ _request: "請提供資料物件" });
  return value as Row;
}
function id(value: unknown, name = "id"): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1) throw new FieldValidationError({ [name]: "必須是正整數" });
  return Number(value);
}
function text(value: unknown, name: string, required = true): string {
  const v = typeof value === "string" ? value.trim() : "";
  if (required && !v) throw new FieldValidationError({ [name]: "必填" });
  return v;
}
function date(value: unknown, name: string): string {
  const v = text(value, name);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v+"T00:00:00Z")) || new Date(v+"T00:00:00Z").toISOString().slice(0,10) !== v)
    throw new FieldValidationError({[name]:"日期格式無效"});
  return v;
}
function qty(value: unknown, name: string, positive = true): number {
  let n: number; try { n = parseScaled4(String(value)); } catch { throw new FieldValidationError({[name]:"請輸入最多四位小數的數量"}); }
  if (positive && n <= 0) throw new FieldValidationError({[name]:"必須大於零"});
  if (!positive && n === 0) throw new FieldValidationError({[name]:"不得為零"});
  return n;
}
/** A counted quantity: zero is a valid count, negative is not. */
function countQty(value: unknown, name: string): number {
  let n: number; try { n = parseScaled4(String(value)); } catch { throw new FieldValidationError({[name]:"請輸入最多四位小數的數量"}); }
  if (n < 0) throw new FieldValidationError({[name]:"實際數量不得為負"});
  return n;
}
function rows(value: unknown, name: string): Row[] {
  if (!Array.isArray(value) || value.length === 0) throw new FieldValidationError({[name]:"至少需要一筆"});
  return value.map(object);
}
function uniqueIDs(numbers: number[]): number[] { return [...new Set(numbers)]; }

export class OutsourcingFlowService {
  private audit: AuditService;
  constructor(private db: D1Database) { this.audit = new AuditService(db); }
  /** Abort the whole batch unless the preceding revision UPDATE changed exactly one row. */
  private gate(){return this.db.prepare("SELECT CASE WHEN changes()!=1 THEN json('') ELSE 1 END");}
  /** A tripped gate means a stale or repeated request: nothing was written. */
  private async commit(stmts:D1PreparedStatement[]){
    try{await this.db.batch(stmts);}catch(e){if(String(e).includes("malformed JSON"))throw new OutsourcingFlowError();throw e;}
  }
  /** Contractor-held stock changed: invalidate every open return / count form for this contractor. */
  private bumpStock(contractorId:number){return this.db.prepare("UPDATE contractors SET stock_revision=stock_revision+1 WHERE id=?").bind(contractorId);}
  private event(action:string,entityType:string,key:string,actor:FlowActor,metadata:Row = {}) {
    return this.audit.prepareRecord({entityType,entityKey:key,action,actorEmployeeId:actor.actorMemberId,occurredAt:actor.now,requestId:actor.requestId,metadata});
  }
  private async order(orderId:number): Promise<Row> {
    const row = await this.db.prepare("SELECT * FROM outsourcing_orders WHERE id=?").bind(orderId).first<Row>();
    if (!row) throw new FieldValidationError({orderId:"找不到代工單"});
    return row;
  }
  private async revision(orderId:number, expected:unknown):Promise<Row> {
    const row=await this.order(orderId);
    if(row.revision!==id(expected,"expectedRevision"))throw new OutsourcingFlowError();
    return row;
  }
  private async itemRefs(itemIds: number[]):Promise<Map<number,Row>> {
    const ids=uniqueIDs(itemIds);const map=new Map<number,Row>();
    if(!ids.length)return map;
    const json=JSON.stringify(ids);
    const [res,conversions]=await Promise.all([
      this.db.prepare("SELECT id,item_no,name,base_unit FROM items WHERE id IN (SELECT value FROM json_each(?))").bind(json).all<Row>(),
      this.db.prepare("SELECT item_id,from_unit,to_unit,quantity FROM item_unit_conversions WHERE item_id IN (SELECT value FROM json_each(?))").bind(json).all<Row>()
    ]);
    for(const r of res.results??[]) {
      map.set(r.id,{...r,conversions:(conversions.results??[]).filter(c=>c.item_id===r.id).map(c=>({fromUnit:c.from_unit,toUnit:c.to_unit,quantityScaled4:c.quantity}))});
    }
    return map;
  }
  private toBase(quantity:number,unit:string,item:Row):number {
    try{return convertScaled4Exact(quantity,unit,item.base_unit,item.base_unit,item.conversions);}
    catch{throw new FieldValidationError({unit:"料件單位無法換算到基準單位"});}
  }
  /** BOM consumption of one component in its base unit, rounded half up to four decimals. */
  private bomUse(output:number,c:Row,bom:Row,material:Row):{value:number;rounded:boolean}{
    try{return bomConsumptionRounded(output,c.quantity,c.unit,bom.output_quantity,material.base_unit,material.conversions);}
    catch{throw new FieldValidationError({unit:"料件單位無法換算到基準單位"});}
  }
  /**
   * Which BOM a delivery / preview line uses. `bomRecipeId` absent or null follows the order line's BOM;
   * `noConsumption:true` (with no bomRecipeId) explicitly consumes nothing; an id picks that BOM.
   * The line's own bound BOM stays usable after deactivation; any other BOM must be active.
   */
  private async resolveBom(x:Row,p:Row,finishedItemId:number):Promise<{bom:Row;components:Row[]}|null>{
    if(x.noConsumption!=null&&typeof x.noConsumption!=="boolean")throw new FieldValidationError({noConsumption:"必須是布林值"});
    if(x.noConsumption===true){
      if(x.bomRecipeId!=null)throw new FieldValidationError({bomRecipeId:"不扣料時不可指定 BOM"});
      return null;
    }
    const bomId=x.bomRecipeId==null?p.bom_recipe_id:id(x.bomRecipeId,"bomRecipeId");
    if(bomId==null)return null;
    const bound=bomId===p.bom_recipe_id;
    const bom=await this.db.prepare(`SELECT * FROM bom_recipes WHERE id=? AND finished_item_id=?${bound?"":" AND is_active=1"}`).bind(bomId,finishedItemId).first<Row>();
    if(!bom)throw new FieldValidationError({bomRecipeId:"無效的 BOM"});
    const components=await this.db.prepare("SELECT component_item_id,quantity,unit FROM bom_components WHERE bom_recipe_id=?").bind(bomId).all<Row>();
    return {bom,components:components.results??[]};
  }
  async listOrders(query:{q?:string;contractorId?:number;dateFrom?:string;dateTo?:string}={}) {
    const terms=["1=1"],values:(string|number)[]=[];
    if(query.q){terms.push("(instr(o.outsourcing_ref,?)>0 OR instr(c.display_name,?)>0)");values.push(query.q,query.q);}
    if(query.contractorId){terms.push("o.contractor_id=?");values.push(query.contractorId);}
    if(query.dateFrom){terms.push("o.order_date>=?");values.push(query.dateFrom);}
    if(query.dateTo){terms.push("o.order_date<=?");values.push(query.dateTo);}
    const result=await this.db.prepare(`SELECT o.*,c.display_name AS contractor_name,c.billing_method,
      (SELECT COUNT(*) FROM outsourcing_issues i WHERE i.outsourcing_order_id=o.id AND i.cancelled_at IS NULL) AS issue_count
      FROM outsourcing_orders o JOIN contractors c ON c.id=o.contractor_id WHERE ${terms.join(" AND ")}
      ORDER BY o.order_date DESC,o.id DESC LIMIT 100`).bind(...values).all<Row>();
    const orders=result.results??[];
    const progress=await this.productProgressMany(orders.map(o=>o.id));
    const items=orders.map(row=>{
      const products=progress.get(row.id)??[],life=this.lifecycleProducts(products);
      return {...row,statusCode:outsourcingLifecycle(row.closed_at,row.issue_count,life),
        flags:outsourcingFlags(row.closed_at,row.issue_count,life),
        products:products.map(p=>({id:p.id,item_no:p.item_no,item_name:p.item_name,unit:p.unit,planned_quantity:p.planned_quantity,
          stocked_quantity:p.stocked_quantity,progress:p.progress,rework_quantity:p.rework_quantity}))};
    });
    return {items,nextCursor:null};
  }
  private lifecycleProducts(products:Row[]){
    return products.map(x=>({planned:x.planned_quantity,delivered:x.stocked_quantity,reworking:x.rework_quantity,pendingStockIn:x.pending_stock_in_quantity}));
  }
  private async productProgress(orderId:number):Promise<Row[]> {
    return (await this.productProgressMany([orderId])).get(orderId)??[];
  }
  /**
   * Product progress for many orders in a fixed number of queries (no per-order / per-line lookups).
   * Every quantity is in the product's own unit: counted／passed／deducted come from inspections, 已入庫 from stock-ins,
   * 重做中 = 退回重做 − 重做回收 (never negative), 待入庫 = what inspections released but no stock-in has taken yet.
   */
  private async productProgressMany(orderIds:number[]):Promise<Map<number,Row[]>> {
    const byOrder=new Map<number,Row[]>();
    if(!orderIds.length)return byOrder;
    const json=JSON.stringify(orderIds);
    const [r,inspections,stockIns]=await Promise.all([
      this.db.prepare(`SELECT p.*,i.item_no,i.name AS item_name,b.recipe_ref,
        cp.pricing_unit AS current_pricing_unit,cp.unit_price AS current_unit_price
        FROM outsourcing_order_products p
        JOIN items i ON i.id=p.item_id
        JOIN outsourcing_orders o ON o.id=p.outsourcing_order_id
        LEFT JOIN bom_recipes b ON b.id=p.bom_recipe_id
        LEFT JOIN contractor_price_history cp ON cp.id=(SELECT h.id FROM contractor_price_history h WHERE h.contractor_id=o.contractor_id AND h.item_id=p.item_id AND h.effective_date<=? ORDER BY h.effective_date DESC LIMIT 1)
        WHERE p.outsourcing_order_id IN (SELECT value FROM json_each(?)) ORDER BY p.outsourcing_order_id,p.sort_order,p.id`).bind(taipeiToday(),json).all<Row>(),
      this.db.prepare(`SELECT ii.id,ii.order_product_id,ii.unit,ii.counted_qty,ii.passed_qty,ii.rework_qty,ii.deducted_qty,ii.rework_returned_qty
        FROM outsourcing_inspection_items ii JOIN outsourcing_inspections n ON n.id=ii.inspection_id
        WHERE n.outsourcing_order_id IN (SELECT value FROM json_each(?)) AND n.cancelled_at IS NULL`).bind(json).all<Row>(),
      this.db.prepare(`SELECT si.inspection_item_id,si.order_product_id,si.unit,si.passed_qty,si.deducted_qty
        FROM outsourcing_stock_in_items si JOIN outsourcing_stock_ins s ON s.id=si.stock_in_id
        WHERE s.outsourcing_order_id IN (SELECT value FROM json_each(?)) AND s.cancelled_at IS NULL`).bind(json).all<Row>()
    ]);
    const refs=await this.itemRefs((r.results??[]).map(p=>p.item_id));
    const inspectionsByProduct=new Map<number,Row[]>(),stockedByInspection=new Map<number,number>(),stockInsByProduct=new Map<number,Row[]>();
    for(const x of inspections.results??[])inspectionsByProduct.set(x.order_product_id,[...(inspectionsByProduct.get(x.order_product_id)??[]),x]);
    for(const x of stockIns.results??[]){
      stockedByInspection.set(x.inspection_item_id,(stockedByInspection.get(x.inspection_item_id)??0)+x.passed_qty+x.deducted_qty);
      stockInsByProduct.set(x.order_product_id,[...(stockInsByProduct.get(x.order_product_id)??[]),x]);
    }
    for(const p of r.results??[]){
      const finished=refs.get(p.item_id)!;
      const conv=(quantity:number,unit:string)=>convertScaled4Exact(quantity,unit,p.unit,finished.base_unit,finished.conversions);
      let counted=0,passed=0,deducted=0,reworkSent=0,reworkBack=0,pending=0,stocked=0;
      for(const x of inspectionsByProduct.get(p.id)??[]){
        counted+=conv(x.counted_qty,x.unit);passed+=conv(x.passed_qty,x.unit);deducted+=conv(x.deducted_qty,x.unit);
        reworkSent+=conv(x.rework_qty,x.unit);reworkBack+=conv(x.rework_returned_qty,x.unit);
        pending+=conv(Math.max(0,x.passed_qty+x.deducted_qty-(stockedByInspection.get(x.id)??0)),x.unit);
      }
      for(const x of stockInsByProduct.get(p.id)??[])stocked+=conv(x.passed_qty+x.deducted_qty,x.unit);
      const row={...p,counted_quantity:counted,passed_quantity:passed,deducted_quantity:deducted,
        rework_quantity:Math.max(0,reworkSent-reworkBack),stocked_quantity:stocked,pending_stock_in_quantity:pending,
        /** 已交＝已入庫（對外沿用舊欄位名稱）。 */
        delivered_quantity:stocked,
        allowed_units:[...allowedUnits(finished.base_unit,finished.conversions)],
        progress:outsourcingProgress(p.planned_quantity,stocked)};
      byOrder.set(p.outsourcing_order_id,[...(byOrder.get(p.outsourcing_order_id)??[]),row]);
    }
    return byOrder;
  }
  /** Payment state of the statements that hold stock-in items (paid／confirmed), cached per statement. */
  private async statementStates(statementIds:number[]):Promise<Map<number,string>>{
    const states=new Map<number,string>();
    for(const sid of uniqueIDs(statementIds)){
      const st=await this.statementDetail(sid);
      states.set(sid,st.status_code==="draft"?"draft":st.paymentStatus==="paid"?"paid":"confirmed");
    }
    return states;
  }
  async detail(orderId:number):Promise<Row> {
    const order=await this.order(orderId);
    const [products,issues,issueItems,inspections,inspectionItems,stockIns,stockInItems]=await Promise.all([
      this.productProgress(orderId),
      this.db.prepare("SELECT * FROM outsourcing_issues WHERE outsourcing_order_id=? ORDER BY id DESC").bind(orderId).all<Row>(),
      this.db.prepare(`SELECT ii.*,i.item_no,i.name FROM outsourcing_issue_items ii JOIN items i ON i.id=ii.item_id
        JOIN outsourcing_issues n ON n.id=ii.issue_id WHERE n.outsourcing_order_id=? ORDER BY ii.sort_order,ii.id`).bind(orderId).all<Row>(),
      this.db.prepare("SELECT * FROM outsourcing_inspections WHERE outsourcing_order_id=? ORDER BY id DESC").bind(orderId).all<Row>(),
      this.db.prepare(`SELECT ii.*,i.item_no,i.name FROM outsourcing_inspection_items ii JOIN items i ON i.id=ii.item_id
        JOIN outsourcing_inspections n ON n.id=ii.inspection_id WHERE n.outsourcing_order_id=? ORDER BY ii.sort_order,ii.id`).bind(orderId).all<Row>(),
      this.db.prepare("SELECT * FROM outsourcing_stock_ins WHERE outsourcing_order_id=? ORDER BY id DESC").bind(orderId).all<Row>(),
      this.db.prepare(`SELECT si.*,i.item_no,i.name,sl.statement_id,st.status_code AS statement_status
        FROM outsourcing_stock_in_items si JOIN items i ON i.id=si.item_id
        JOIN outsourcing_stock_ins n ON n.id=si.stock_in_id
        LEFT JOIN outsourcing_statement_lines sl ON sl.stock_in_item_id=si.id
        LEFT JOIN outsourcing_statements st ON st.id=sl.statement_id
        WHERE n.outsourcing_order_id=? ORDER BY si.sort_order,si.id`).bind(orderId).all<Row>()
    ]);
    const issueRows:Row[]=(issues.results??[]).map(r=>({...r,items:(issueItems.results??[]).filter(x=>x.issue_id===r.id)}));
    const confirmedIds=(stockInItems.results??[]).filter(x=>x.statement_id&&x.statement_status==="confirmed").map(x=>x.statement_id as number);
    const states=await this.statementStates(confirmedIds);
    const stockInRows:Row[]=(stockIns.results??[]).map(r=>({...r,items:(stockInItems.results??[]).filter(x=>x.stock_in_id===r.id).map(x=>
      ({...x,statement_status:x.statement_id&&x.statement_status==="confirmed"?states.get(x.statement_id)??"confirmed":x.statement_status??null}))}));
    const activeStock=stockInRows.filter(s=>!s.cancelled_at);
    const stockedBy=new Map<number,{passed:number;deducted:number}>();
    for(const s of activeStock)for(const x of s.items){
      const v=stockedBy.get(x.inspection_item_id)??{passed:0,deducted:0};v.passed+=x.passed_qty;v.deducted+=x.deducted_qty;stockedBy.set(x.inspection_item_id,v);
    }
    const inspectionRows:Row[]=(inspections.results??[]).map(r=>({...r,
      stock_ins:activeStock.filter(s=>s.items.some((x:Row)=>(inspectionItems.results??[]).some(i=>i.id===x.inspection_item_id&&i.inspection_id===r.id)))
        .map(s=>({id:s.id,stock_in_ref:s.stock_in_ref,stock_in_date:s.stock_in_date})),
      items:(inspectionItems.results??[]).filter(x=>x.inspection_id===r.id).map(x=>{
        const got=stockedBy.get(x.id)??{passed:0,deducted:0};
        return {...x,stocked_passed_qty:got.passed,stocked_deducted_qty:got.deducted,
          remaining_passed_qty:r.cancelled_at?0:x.passed_qty-got.passed,remaining_deducted_qty:r.cancelled_at?0:x.deducted_qty-got.deducted};
      })}));
    const life=this.lifecycleProducts(products),effective=issueRows.filter(r=>!r.cancelled_at).length;
    return {...order,products,issues:issueRows,inspections:inspectionRows,stockIns:stockInRows,
      statusCode:outsourcingLifecycle(order.closed_at,effective,life),flags:outsourcingFlags(order.closed_at,effective,life)};
  }
  async createOrder(raw:unknown,actor:FlowActor) {
    const body=object(raw), contractorId=id(body.contractorId,"contractorId"),orderDate=date(body.orderDate,"orderDate"),products=rows(body.products,"products");
    const contractor=await this.db.prepare("SELECT display_name FROM contractors WHERE id=? AND is_active=1").bind(contractorId).first<{display_name:string}>();
    if(!contractor)throw new FieldValidationError({contractorId:"協力廠商無效"});
    const refs=await this.itemRefs(products.map(x=>id(x.itemId,"itemId")));
    const normalized=[];
    for(const [index,p] of products.entries()) {
      const itemId=id(p.itemId,"itemId"),item=refs.get(itemId);if(!item)throw new FieldValidationError({itemId:"找不到成品"});
      const bomId=p.bomRecipeId == null ? null : id(p.bomRecipeId,"bomRecipeId");
      if(bomId){const bom=await this.db.prepare("SELECT id FROM bom_recipes WHERE id=? AND finished_item_id=? AND is_active=1").bind(bomId,itemId).first();if(!bom)throw new FieldValidationError({bomRecipeId:"BOM 與成品不符"});}
      const quantity=qty(p.quantity,"quantity"),unit=text(p.unit,"unit");
      try{convertScaled4Exact(quantity,unit,item.base_unit,item.base_unit,item.conversions);}
      catch{throw new FieldValidationError({unit:"成品計量單位無法換算"});}
      normalized.push({itemId,bomId,quantity,unit,sort:index});
    }
    const reference="OUT-"+actor.now.slice(0,10).replace(/-/g,"")+"-"+crypto.randomUUID().slice(0,8).toUpperCase();
    const stmts:D1PreparedStatement[]=[this.db.prepare(`INSERT INTO outsourcing_orders
      (id,outsourcing_ref,contractor_id,contractor_name_snapshot,order_date,note,created_at,created_by,updated_at,updated_by)
      VALUES (${nextEntityIdSql("outsourcing_orders")},?,?,?,?,?,?,?,?,?)`).bind(reference,contractorId,contractor.display_name,orderDate,text(body.note,"note",false)||null,actor.now,actor.actorMemberId,actor.now,actor.actorMemberId)];
    for(const p of normalized)stmts.push(this.db.prepare(`INSERT INTO outsourcing_order_products
      (outsourcing_order_id,item_id,bom_recipe_id,planned_quantity,unit,sort_order)
      VALUES((SELECT MAX(id) FROM outsourcing_orders),?,?,?,?,?)`).bind(p.itemId,p.bomId,p.quantity,p.unit,p.sort));
    stmts.push(this.event("outsourcing.created","outsourcing_order",reference,actor,{contractorId,productCount:normalized.length}));
    await this.commit(stmts);
    const order=await this.db.prepare("SELECT id FROM outsourcing_orders WHERE outsourcing_ref=?").bind(reference).first<{id:number}>();
    return this.detail(order!.id);
  }
  /** Pending, never-used orders can be edited in-place without rewriting history. */
  async updatePending(orderId:number,raw:unknown,actor:FlowActor){
    const b=object(raw),previous=await this.revision(orderId,b.expectedRevision);
    const [issues,receipts]=await Promise.all([
      this.db.prepare("SELECT 1 FROM outsourcing_issues WHERE outsourcing_order_id=? LIMIT 1").bind(orderId).first(),
      this.db.prepare("SELECT 1 FROM outsourcing_inspections WHERE outsourcing_order_id=? LIMIT 1").bind(orderId).first(),
    ]);
    if(issues||receipts||previous.closed_at)throw new FieldValidationError({orderId:"已有發料／驗收或已結案，不可修改"});
    const contractorId=id(b.contractorId,"contractorId"),orderDate=date(b.orderDate,"orderDate"),products=rows(b.products,"products");
    const contractor=await this.db.prepare("SELECT display_name FROM contractors WHERE id=? AND is_active=1").bind(contractorId).first<{display_name:string}>();
    if(!contractor)throw new FieldValidationError({contractorId:"協力廠商無效"});
    const refs=await this.itemRefs(products.map(p=>id(p.itemId,"itemId")));
    const normalized=[];
    for(const [index,p] of products.entries()){
      const itemId=id(p.itemId,"itemId"),item=refs.get(itemId);
      if(!item)throw new FieldValidationError({itemId:"成品不存在"});
      const bomId=p.bomRecipeId==null?null:id(p.bomRecipeId,"bomRecipeId");
      if(bomId){
        const bom=await this.db.prepare("SELECT id FROM bom_recipes WHERE id=? AND finished_item_id=? AND is_active=1").bind(bomId,itemId).first();
        if(!bom)throw new FieldValidationError({bomRecipeId:"BOM 與成品不符"});
      }
      const quantity=qty(p.quantity,"quantity"),unit=text(p.unit,"unit");
      try{convertScaled4Exact(quantity,unit,item.base_unit,item.base_unit,item.conversions);}
      catch{throw new FieldValidationError({unit:"成品計量單位無法換算"});}
      normalized.push({itemId,bomId,quantity,unit,index});
    }
    const stmts:D1PreparedStatement[]=[
      this.db.prepare(`UPDATE outsourcing_orders SET contractor_id=?,contractor_name_snapshot=?,
        order_date=?,note=?,updated_at=?,updated_by=?,revision=revision+1
        WHERE id=? AND revision=? AND closed_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM outsourcing_issues WHERE outsourcing_order_id=?)
        AND NOT EXISTS(SELECT 1 FROM outsourcing_inspections WHERE outsourcing_order_id=?)`)
        .bind(contractorId,contractor.display_name,orderDate,text(b.note,"note",false)||null,actor.now,actor.actorMemberId,orderId,previous.revision,orderId,orderId),
      // Atomic revision gate: abort the batch if another caller changed the row.
      this.gate(),
      this.db.prepare("DELETE FROM outsourcing_order_products WHERE outsourcing_order_id=?").bind(orderId),
    ];
    for(const p of normalized)stmts.push(this.db.prepare(
      "INSERT INTO outsourcing_order_products(outsourcing_order_id,item_id,bom_recipe_id,planned_quantity,unit,sort_order) VALUES(?,?,?,?,?,?)"
    ).bind(orderId,p.itemId,p.bomId,p.quantity,p.unit,p.index));
    stmts.push(this.event("outsourcing.updated","outsourcing_order",previous.outsourcing_ref,actor,
      {contractorId,productCount:normalized.length}));
    await this.commit(stmts);return this.detail(orderId);
  }

  async issue(orderId:number,raw:unknown,actor:FlowActor) {
    const b=object(raw),o=await this.revision(orderId,b.expectedRevision);
    if(o.closed_at)throw new FieldValidationError({orderId:"已結案不可發料"});
    const lines=rows(b.items,"items"),refs=await this.itemRefs(lines.map(x=>id(x.itemId,"itemId")));
    const d=date(b.date,"date");
    const data=lines.map((p,index)=>{const itemId=id(p.itemId,"itemId"),item=refs.get(itemId);
      if(!item)throw new FieldValidationError({itemId:"料件不存在"});
      const unit=text(p.unit,"unit"),quantity=qty(p.quantity,"quantity");
      return{itemId,quantity,unit,delta:this.toBase(quantity,unit,item),index};});
    const stmts:D1PreparedStatement[]=[
      this.db.prepare("INSERT INTO outsourcing_issues(outsourcing_order_id,issued_date,note,created_at,created_by) VALUES(?,?,?,?,?)").bind(orderId,d,text(b.note,"note",false)||null,actor.now,actor.actorMemberId)];
    for(const p of data) {
      stmts.push(this.db.prepare("INSERT INTO outsourcing_issue_items(issue_id,item_id,quantity,unit,sort_order) VALUES((SELECT MAX(id) FROM outsourcing_issues),?,?,?,?)").bind(p.itemId,p.quantity,p.unit,p.index));
      stmts.push(this.db.prepare(`INSERT INTO contractor_stock_movements
        (contractor_id,item_id,movement_type,quantity_delta,occurred_at,issue_id,created_at,operator_employee_id)
        VALUES(?,?,'issue',?, ?, (SELECT MAX(id) FROM outsourcing_issues),?,?)`).bind(o.contractor_id,p.itemId,p.delta,d,actor.now,actor.actorMemberId));
    }
    stmts.unshift(this.db.prepare("UPDATE outsourcing_orders SET revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=?").bind(actor.now,actor.actorMemberId,orderId,o.revision),this.gate());
    stmts.push(this.bumpStock(o.contractor_id));
    stmts.push(this.event("outsourcing.issued","outsourcing_order",o.outsourcing_ref,actor,{itemCount:data.length}));
    await this.commit(stmts);return this.detail(orderId);
  }
  async cancelIssue(orderId:number,issueId:number,raw:unknown,actor:FlowActor) {
    const b=object(raw),o=await this.revision(orderId,b.expectedRevision);
    const issue=await this.db.prepare("SELECT id FROM outsourcing_issues WHERE id=? AND outsourcing_order_id=? AND cancelled_at IS NULL").bind(issueId,orderId).first();
    if(!issue)throw new FieldValidationError({issueId:"發料紀錄不存在或已取消"});
    const moves=await this.db.prepare("SELECT * FROM contractor_stock_movements WHERE issue_id=? AND movement_type='issue'").bind(issueId).all<Row>();
    const stmts:D1PreparedStatement[]=[];
    for(const m of moves.results??[])stmts.push(this.db.prepare(`INSERT INTO contractor_stock_movements
      (contractor_id,item_id,movement_type,quantity_delta,occurred_at,issue_id,reversal_of_movement_id,created_at,operator_employee_id)
      VALUES(?,?,'reversal',?,?,?,?,?,?)`).bind(m.contractor_id,m.item_id,-m.quantity_delta,actor.now,issueId,m.id,actor.now,actor.actorMemberId));
    stmts.push(this.db.prepare("UPDATE outsourcing_issues SET cancelled_at=? WHERE id=? AND cancelled_at IS NULL").bind(actor.now,issueId));
    stmts.unshift(this.db.prepare("UPDATE outsourcing_orders SET revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=?").bind(actor.now,actor.actorMemberId,orderId,o.revision),this.gate());
    stmts.push(this.bumpStock(o.contractor_id));
    stmts.push(this.event("outsourcing.issue_cancelled","outsourcing_order",o.outsourcing_ref,actor,{issueId}));
    await this.commit(stmts);return this.detail(orderId);
  }
  async stock(contractorId?:number,showAll=false) {
    const q=contractorId?"WHERE m.contractor_id=?":"";
    const values=contractorId?[contractorId]:[];
    const res=await this.db.prepare(`SELECT m.id,m.contractor_id,m.item_id,m.movement_type,m.quantity_delta,m.reversal_of_movement_id,
      i.item_no,i.name AS item_name,i.base_unit,c.display_name AS contractor_name,c.billing_method
      FROM contractor_stock_movements m JOIN items i ON i.id=m.item_id JOIN contractors c ON c.id=m.contractor_id
      ${q} ORDER BY m.contractor_id,m.item_id,m.id`).bind(...values).all<Row>();
    const byKey=new Map<string,Row[]>();
    for(const m of res.results??[]){const key=m.contractor_id+":"+m.item_id;byKey.set(key,[...(byKey.get(key)??[]),m]);}
    const items=[];for(const group of byKey.values()){
      const g=stockGaugeFromMovements(group.map(m=>({id:m.id,type:m.movement_type,quantityDelta:m.quantity_delta,reversalOfMovementId:m.reversal_of_movement_id})));
      if(!showAll&&g.balance===0)continue;
      const row=group[0];items.push({contractorId:row.contractor_id,contractorName:row.contractor_name,billingMethod:row.billing_method,itemId:row.item_id,itemNo:row.item_no,itemName:row.item_name,unit:row.base_unit,
        quantity:formatScaled4(g.balance),baseline:formatScaled4(g.baseline),percentage:g.percentage,tone:g.tone});
    }
    const rev=contractorId?await this.db.prepare("SELECT stock_revision FROM contractors WHERE id=?").bind(contractorId).first<{stock_revision:number}>():null;
    return {items,stockRevision:rev?.stock_revision??null};
  }
  async adjustStock(raw:unknown,actor:FlowActor) {
    const b=object(raw),contractorId=id(b.contractorId,"contractorId"),eventType=text(b.type,"type");
    if(eventType!=="return"&&eventType!=="adjust")throw new FieldValidationError({type:"種類錯誤"});
    const reason=eventType==="adjust"?text(b.reason,"reason"):text(b.reason,"reason",false);
    if(eventType==="adjust"&&!["損耗","盤點差異","其他"].includes(reason))throw new FieldValidationError({reason:"請選擇盤點調整原因"});
    if(reason==="其他"&&!text(b.note,"note",false))throw new FieldValidationError({note:"請說明原因"});
    const expectedStockRevision=id(b.expectedStockRevision,"expectedStockRevision");
    const dateValue=date(b.date,"date"),lines=rows(b.items,"items"),stockNow=await this.stock(contractorId,true),stock=stockNow.items;
    if(stockNow.stockRevision==null)throw new FieldValidationError({contractorId:"協力廠商無效"});
    if(stockNow.stockRevision!==expectedStockRevision)throw new OutsourcingFlowError("代工庫存已異動，請重新整理後重試");
    const refs=await this.itemRefs(lines.map(x=>id(x.itemId,"itemId")));
    const data=[];
    for(const p of lines) {
      const itemId=id(p.itemId,"itemId"),item=refs.get(itemId);
      const previouslyIssued=await this.db.prepare("SELECT 1 FROM contractor_stock_movements WHERE contractor_id=? AND item_id=? AND movement_type='issue' LIMIT 1").bind(contractorId,itemId).first();
      if(!previouslyIssued)throw new FieldValidationError({itemId:"此料件尚未發料，不能退料或調整"});
      if(!item)throw new FieldValidationError({itemId:"料件不存在"});
      const unit=text(p.unit,"unit"),before=parseScaled4(stock.find(x=>x.itemId===itemId)?.quantity??"0");
      let delta=eventType==="return"?-this.toBase(qty(p.quantity,"quantity"),unit,item):0;
      if(eventType==="adjust")delta=p.actualQuantity!=null
        ? this.toBase(countQty(p.actualQuantity,"actualQuantity"),unit,item)-before
        : this.toBase(qty(p.delta,"delta",false),unit,item);
      if(delta===0)continue;
      data.push({itemId,unit,delta});
    }
    const stmts:D1PreparedStatement[]=[
      // Compare-and-set on the contractor's stock revision first: a stale count or a resubmit aborts the whole batch.
      this.db.prepare("UPDATE contractors SET stock_revision=stock_revision+1 WHERE id=? AND stock_revision=?").bind(contractorId,expectedStockRevision),
      this.gate(),
      this.db.prepare("INSERT INTO contractor_stock_events(contractor_id,event_type,event_date,reason,note,created_at,created_by) VALUES(?,?,?,?,?,?,?)").bind(contractorId,eventType,dateValue,reason||null,text(b.note,"note",false)||null,actor.now,actor.actorMemberId)];
    for(const p of data){
      stmts.push(this.db.prepare("INSERT INTO contractor_stock_event_items(event_id,item_id,quantity_delta,unit) VALUES((SELECT MAX(id) FROM contractor_stock_events),?,?,?)").bind(p.itemId,p.delta,p.unit));
      stmts.push(this.db.prepare(`INSERT INTO contractor_stock_movements(contractor_id,item_id,movement_type,quantity_delta,occurred_at,stock_event_id,reason,created_at,operator_employee_id)
        VALUES(?,?,?,?,?,(SELECT MAX(id) FROM contractor_stock_events),?,?,?)`).bind(contractorId,p.itemId,eventType,p.delta,dateValue,reason||null,actor.now,actor.actorMemberId));
    }
    stmts.push(this.event("outsourcing.stock_"+eventType,"contractor",String(contractorId),actor,{itemCount:data.length}));
    await this.commit(stmts);return this.stock(contractorId);
  }

  /** Active order products with their finished item's units, keyed by id. */
  private async orderProducts(orderId:number):Promise<{map:Map<number,Row>;refs:Map<number,Row>}> {
    const products=await this.db.prepare("SELECT * FROM outsourcing_order_products WHERE outsourcing_order_id=?").bind(orderId).all<Row>();
    const refs=await this.itemRefs((products.results??[]).map(p=>p.item_id));
    return {map:new Map((products.results??[]).map(p=>[p.id,p])),refs};
  }
  private deductionValue(mode:string,raw:unknown):number {
    if(mode==="percent"){
      const t=String(raw??"").trim().replace(/%$/,"");
      if(!/^\d{1,3}$/.test(t)||Number(t)>100)throw new FieldValidationError({deductionValue:"打折請輸入 0 到 100 的整數百分比（80 表示只付單價的 80%）"});
      return Number(t);
    }
    let v:number;try{v=parseMoney2(String(raw??"").trim());}catch{throw new FieldValidationError({deductionValue:"扣款金額最多兩位小數"});}
    if(v<0)throw new FieldValidationError({deductionValue:"扣款金額不可為負"});
    return v;
  }
  /** One 收回驗收 line, validated the same way the form does (the server is the authority). */
  private parseInspectionLine(x:Row,p:Row,finished:Row) {
    const unit=text(x.unit??p.unit,"unit"),counted=qty(x.counted,"counted");
    try{convertScaled4Exact(counted,unit,p.unit,finished.base_unit,finished.conversions);}
    catch{throw new FieldValidationError({unit:"驗收單位無法換算到工單單位"});}
    const blank=(v:unknown)=>v==null||v==="";
    const rework=blank(x.rework)?0:countQty(x.rework,"rework"),deducted=blank(x.deducted)?0:countQty(x.deducted,"deducted");
    const passed=blank(x.passed)?counted-rework-deducted:countQty(x.passed,"passed");
    if(passed<0||passed+rework+deducted!==counted)throw new FieldValidationError({counted:"合格＋退回重做＋接收扣款必須等於點收數量"});
    const returned=blank(x.reworkReturned)?0:countQty(x.reworkReturned,"reworkReturned");
    if(returned>counted)throw new FieldValidationError({reworkReturned:"重做回收不可超過點收數量"});
    let mode:string|null=null,value:number|null=null;
    if(deducted>0){
      mode=text(x.deductionMode,"deductionMode");
      if(!["per_unit","percent","lump"].includes(mode))throw new FieldValidationError({deductionMode:"扣款方式無效"});
      value=this.deductionValue(mode,x.deductionValue);
    }
    return {productId:p.id,itemId:p.item_id,unit,counted,passed,rework,deducted,returned,mode,value,reason:text(x.reason,"reason",false)||null};
  }
  /** 退回重做 − 重做回收 per product (product unit) over active inspections, optionally leaving one inspection out. May be negative. */
  private async reworkNet(orderId:number,excludeInspectionId:number|null,ctx:{map:Map<number,Row>;refs:Map<number,Row>}):Promise<Map<number,number>> {
    const rowsAll=await this.db.prepare(`SELECT ii.order_product_id,ii.unit,ii.rework_qty,ii.rework_returned_qty FROM outsourcing_inspection_items ii
      JOIN outsourcing_inspections n ON n.id=ii.inspection_id WHERE n.outsourcing_order_id=? AND n.cancelled_at IS NULL AND n.id<>?`).bind(orderId,excludeInspectionId??0).all<Row>();
    const result=new Map<number,number>();
    for(const x of rowsAll.results??[]){
      const p=ctx.map.get(x.order_product_id)!,f=ctx.refs.get(p.item_id)!;
      result.set(p.id,(result.get(p.id)??0)+convertScaled4Exact(x.rework_qty-x.rework_returned_qty,x.unit,p.unit,f.base_unit,f.conversions));
    }
    return result;
  }
  /** 其中重做回收 may not exceed the product's 重做中 before this batch, and no other batch's return may be left uncovered. */
  private async checkRework(orderId:number,excludeInspectionId:number|null,parsed:ReturnType<OutsourcingFlowService["parseInspectionLine"]>[],ctx:{map:Map<number,Row>;refs:Map<number,Row>}) {
    const others=await this.reworkNet(orderId,excludeInspectionId,ctx),back=new Map<number,number>(),sent=new Map<number,number>();
    for(const l of parsed){
      const p=ctx.map.get(l.productId)!,f=ctx.refs.get(p.item_id)!,to=(n:number)=>convertScaled4Exact(n,l.unit,p.unit,f.base_unit,f.conversions);
      back.set(p.id,(back.get(p.id)??0)+to(l.returned));sent.set(p.id,(sent.get(p.id)??0)+to(l.rework));
    }
    for(const [productId,returned] of back){
      if(returned>Math.max(0,others.get(productId)??0))throw new FieldValidationError({reworkReturned:"重做回收不可超過該成品目前的重做中數量"});
      if((others.get(productId)??0)+(sent.get(productId)??0)-returned<0)throw new FieldValidationError({rework:"其他批次已回收的重做數量超過這批退回重做的數量"});
    }
    for(const [productId,count] of sent)if(!back.has(productId)&&(others.get(productId)??0)+count<0)
      throw new FieldValidationError({rework:"其他批次已回收的重做數量超過這批退回重做的數量"});
  }
  /** One-statement stock-in plan: price snapshot, deduction amount and BOM consumption per line. */
  private async planStockIn(o:Row,entries:{p:Row;unit:string;passed:number;deducted:number;mode:string|null;value:number|null;
      totalDeducted:number;stockedDeducted:number;allocated:number;bom:Row;inspectionItemId:number|null;newIndex:number}[],stockInDate:string) {
    const planned=[];
    for(const [index,e] of entries.entries()){
      const finished=(await this.itemRefs([e.p.item_id])).get(e.p.item_id)!,quantity=e.passed+e.deducted;
      const resolved=await this.resolveBom(e.bom,e.p,e.p.item_id),bomId:number|null=resolved?.bom.id??null;
      // 單價以入庫日當天生效的價格為準（歷史調價依生效日，未來的調價尚未生效）。
      let currentPrice=await this.db.prepare(`SELECT pricing_unit,unit_price FROM contractor_price_history
        WHERE contractor_id=? AND item_id=? AND effective_date<=? ORDER BY effective_date DESC LIMIT 1`).bind(o.contractor_id,e.p.item_id,stockInDate).first<Row>();
      // 入庫日當天還沒有生效的價格時，第一次設定的單價往前適用（先入庫、後訂價是常態）；
      // 完全沒有歷史紀錄的舊資料，沿用現行單價。
      if(!currentPrice)currentPrice=await this.db.prepare(`SELECT pricing_unit,unit_price FROM contractor_price_history
        WHERE contractor_id=? AND item_id=? ORDER BY effective_date ASC,id ASC LIMIT 1`).bind(o.contractor_id,e.p.item_id).first<Row>();
      if(!currentPrice)currentPrice=await this.db.prepare("SELECT pricing_unit,unit_price FROM contractor_pricing WHERE contractor_id=? AND item_id=?").bind(o.contractor_id,e.p.item_id).first<Row>();
      let pricedUnit=currentPrice?.pricing_unit??null,unitPrice=currentPrice?.unit_price??null;
      if(pricedUnit&&!allowedUnits(finished.base_unit,finished.conversions).has(pricedUnit)){pricedUnit=null;unitPrice=null;}
      const movements:{itemId:number;finishedId:number;quantity:number;rounded:boolean}[]=[];
      if(resolved){
        const {bom,components}=resolved;
        let units:number;
        try{units=convertScaled4Exact(quantity,e.unit,bom.output_unit,finished.base_unit,finished.conversions);}
        catch{throw new FieldValidationError({unit:"成品數量無法依 BOM 換算"});}
        const componentRefs=await this.itemRefs(components.map(c=>c.component_item_id));
        for(const c of components){
          const use=this.bomUse(units,c,bom,componentRefs.get(c.component_item_id)!);
          if(use.value===0)continue;
          movements.push({itemId:c.component_item_id,finishedId:e.p.item_id,quantity:-use.value,rounded:use.rounded});
        }
      }
      let deductionAmount=0;
      if(e.deducted>0&&e.mode){
        let pricingQty=e.deducted;
        if(e.mode==="percent"){
          if(unitPrice==null||!pricedUnit)throw new FieldValidationError({deductionValue:"此成品尚未設定廠商單價，無法依單價打折計算扣款"});
          try{pricingQty=convertScaled4Rounded(e.deducted,e.unit,pricedUnit,finished.base_unit,finished.conversions).value;}
          catch{throw new FieldValidationError({unit:"扣款數量無法換算到計價單位"});}
        }
        deductionAmount=deductionAmountCents({mode:e.mode as DeductionMode,value:e.value??0,deductedQty:e.deducted,deductedPricingQty:pricingQty,
          unitPrice,totalDeductedQty:e.totalDeducted,stockedDeductedQty:e.stockedDeducted,allocatedCents:e.allocated});
      }
      planned.push({...e,index,bomId,pricedUnit,unitPrice,deductionAmount,movements});
    }
    return planned;
  }
  /** Statements that write a stock-in (header with its automatic MI number, lines, BOM consumption, audit). */
  private stockInStatements(o:Row,planned:Awaited<ReturnType<OutsourcingFlowService["planStockIn"]>>,header:{date:string;erpNo:string;note:string},actor:FlowActor):D1PreparedStatement[] {
    const stmts:D1PreparedStatement[]=[this.db.prepare(`INSERT INTO outsourcing_stock_ins(stock_in_ref,outsourcing_order_id,stock_in_date,erp_no,note,created_at,created_by)
      SELECT 'MI'||?||printf('%03d',COALESCE(MAX(CAST(substr(stock_in_ref,11) AS INTEGER)),0)+1),?,?,?,?,?,?
      FROM outsourcing_stock_ins WHERE substr(stock_in_ref,3,8)=?`)
      .bind(header.date.replace(/-/g,""),o.id,header.date,header.erpNo||null,header.note||null,actor.now,actor.actorMemberId,header.date.replace(/-/g,""))];
    let rounded=false,movementCount=0;
    for(const e of planned){
      stmts.push(this.db.prepare(`INSERT INTO outsourcing_stock_in_items
        (stock_in_id,inspection_item_id,order_product_id,item_id,passed_qty,deducted_qty,bom_recipe_id,unit,pricing_unit,unit_price,deduction_amount,sort_order)
        VALUES((SELECT MAX(id) FROM outsourcing_stock_ins),
          COALESCE(?,(SELECT id FROM outsourcing_inspection_items WHERE inspection_id=(SELECT MAX(id) FROM outsourcing_inspections) AND sort_order=?)),?,?,?,?,?,?,?,?,?,?)`)
        .bind(e.inspectionItemId,e.newIndex,e.p.id,e.p.item_id,e.passed,e.deducted,e.bomId,e.unit,e.pricedUnit,e.unitPrice,e.deductionAmount,e.index));
      for(const m of e.movements){
        rounded=rounded||m.rounded;movementCount++;
        stmts.push(this.db.prepare(`INSERT INTO contractor_stock_movements
          (contractor_id,item_id,related_finished_item_id,movement_type,quantity_delta,occurred_at,stock_in_id,reason,created_at,operator_employee_id)
          VALUES(?,?,?,'consumption',?,?,(SELECT MAX(id) FROM outsourcing_stock_ins),?,?,?)`)
          .bind(o.contractor_id,m.itemId,m.finishedId,m.quantity,header.date,m.rounded?ROUNDED_NOTE:null,actor.now,actor.actorMemberId));
      }
    }
    if(movementCount)stmts.push(this.bumpStock(o.contractor_id));
    stmts.push(this.event("outsourcing.stock_in_created","outsourcing_order",o.outsourcing_ref,actor,{itemCount:planned.length,erpNo:header.erpNo,
      deductionAmount:formatMoney2(planned.reduce((t,e)=>t+e.deductionAmount,0)),...(rounded?{consumptionRounded:ROUNDED_NOTE}:{})}));
    return stmts;
  }
  private bomChoice(x:Row):Row {return {bomRecipeId:x.bomRecipeId,noConsumption:x.noConsumption};}
  private async lastStockIn(orderId:number){
    return this.db.prepare("SELECT id,stock_in_ref FROM outsourcing_stock_ins WHERE outsourcing_order_id=? ORDER BY id DESC LIMIT 1").bind(orderId).first<Row>();
  }

  /** 收回驗收: one batch of counted goods; optionally 直接入庫 in the same atomic request. */
  async createInspection(orderId:number,raw:unknown,actor:FlowActor):Promise<Row> {
    const b=object(raw),o=await this.revision(orderId,b.expectedRevision);
    if(o.closed_at)throw new FieldValidationError({orderId:"已結案不可收回驗收"});
    const issue=await this.db.prepare("SELECT 1 FROM outsourcing_issues WHERE outsourcing_order_id=? AND cancelled_at IS NULL LIMIT 1").bind(orderId).first();
    if(!issue)throw new FieldValidationError({orderId:"請先登記發料"});
    const dateValue=date(b.date,"date"),lines=rows(b.items,"items"),ctx=await this.orderProducts(orderId);
    const parsed=lines.map(x=>{
      const p=ctx.map.get(id(x.orderProductId,"orderProductId"));
      if(!p)throw new FieldValidationError({orderProductId:"成品不屬於此代工單"});
      return this.parseInspectionLine(x,p,ctx.refs.get(p.item_id)!);
    });
    await this.checkRework(orderId,null,parsed,ctx);
    const direct=b.stockIn!=null&&b.stockIn!==false?object(b.stockIn):null;
    let planned:Awaited<ReturnType<OutsourcingFlowService["planStockIn"]>>=[];
    let header={date:"",erpNo:"",note:""};
    if(direct){
      header={date:date(direct.date,"stockInDate"),erpNo:text(direct.erpNo,"erpNo",false),note:text(direct.note,"stockInNote",false)};
      const entries=parsed.map((l,index)=>({l,index})).filter(({l})=>l.passed+l.deducted>0).map(({l,index})=>({p:ctx.map.get(l.productId)!,unit:l.unit,passed:l.passed,deducted:l.deducted,
        mode:l.mode,value:l.value,totalDeducted:l.deducted,stockedDeducted:0,allocated:0,bom:this.bomChoice(lines[index]),inspectionItemId:null,newIndex:index}));
      if(!entries.length)throw new FieldValidationError({stockIn:"沒有可入庫的數量"});
      planned=await this.planStockIn(o,entries,header.date);
    }
    const stmts:D1PreparedStatement[]=[
      this.db.prepare("UPDATE outsourcing_orders SET revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=?").bind(actor.now,actor.actorMemberId,orderId,o.revision),
      this.gate(),
      this.db.prepare("INSERT INTO outsourcing_inspections(outsourcing_order_id,inspected_date,note,created_at,created_by) VALUES(?,?,?,?,?)")
        .bind(orderId,dateValue,text(b.note,"note",false)||null,actor.now,actor.actorMemberId)];
    for(const [index,l] of parsed.entries())stmts.push(this.db.prepare(`INSERT INTO outsourcing_inspection_items
      (inspection_id,order_product_id,item_id,unit,counted_qty,passed_qty,rework_qty,deducted_qty,rework_returned_qty,deduction_mode,deduction_value,reason,sort_order)
      VALUES((SELECT MAX(id) FROM outsourcing_inspections),?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(l.productId,l.itemId,l.unit,l.counted,l.passed,l.rework,l.deducted,l.returned,l.mode,l.value,l.reason,index));
    stmts.push(this.event("outsourcing.inspected","outsourcing_order",o.outsourcing_ref,actor,{itemCount:parsed.length,
      rework:parsed.some(l=>l.rework>0),deducted:parsed.some(l=>l.deducted>0),directStockIn:!!direct}));
    if(direct)stmts.push(...this.stockInStatements(o,planned,header,actor));
    await this.commit(stmts);
    return {...(await this.detail(orderId)),createdStockIn:direct?await this.lastStockIn(orderId):null};
  }

  /** Edit a batch: only what is not stocked yet can change (cancel the stock-in first to touch the rest). */
  async updateInspection(orderId:number,inspectionId:number,raw:unknown,actor:FlowActor) {
    const b=object(raw),o=await this.revision(orderId,b.expectedRevision);
    if(o.closed_at)throw new FieldValidationError({orderId:"已結案不可修改驗收"});
    const insp=await this.db.prepare("SELECT * FROM outsourcing_inspections WHERE id=? AND outsourcing_order_id=? AND cancelled_at IS NULL").bind(inspectionId,orderId).first<Row>();
    if(!insp)throw new FieldValidationError({inspectionId:"驗收批次不存在或已取消"});
    const [existing,stocked]=await Promise.all([
      this.db.prepare("SELECT * FROM outsourcing_inspection_items WHERE inspection_id=?").bind(inspectionId).all<Row>(),
      this.db.prepare(`SELECT si.inspection_item_id,SUM(si.passed_qty) passed,SUM(si.deducted_qty) deducted FROM outsourcing_stock_in_items si
        JOIN outsourcing_stock_ins s ON s.id=si.stock_in_id WHERE s.outsourcing_order_id=? AND s.cancelled_at IS NULL GROUP BY si.inspection_item_id`).bind(orderId).all<Row>()
    ]);
    const have=new Map((existing.results??[]).map(x=>[x.id as number,x])),got=new Map((stocked.results??[]).map(x=>[x.inspection_item_id as number,x]));
    const dateValue=date(b.date,"date"),lines=rows(b.items,"items"),ctx=await this.orderProducts(orderId),seen=new Set<number>();
    const parsed=lines.map(x=>{
      const prior=x.id==null?null:have.get(id(x.id,"itemId"));
      if(x.id!=null&&!prior)throw new FieldValidationError({itemId:"驗收明細不屬於此批次"});
      if(prior){
        if(seen.has(prior.id))throw new FieldValidationError({itemId:"驗收明細重複"});
        seen.add(prior.id);
        if(x.orderProductId!=null&&id(x.orderProductId,"orderProductId")!==prior.order_product_id)throw new FieldValidationError({orderProductId:"不可更換成品"});
      }
      const p=ctx.map.get(prior?prior.order_product_id:id(x.orderProductId,"orderProductId"));
      if(!p)throw new FieldValidationError({orderProductId:"成品不屬於此代工單"});
      const l=this.parseInspectionLine({unit:prior?prior.unit:undefined,...x},p,ctx.refs.get(p.item_id)!);
      const s=prior?got.get(prior.id):null,sp=s?.passed??0,sd=s?.deducted??0;
      if(prior&&(sp>0||sd>0)){
        if(l.unit!==prior.unit)throw new FieldValidationError({unit:"已有入庫的明細不可更換單位"});
        if(l.passed<sp||l.deducted<sd)throw new FieldValidationError({counted:"只能修改尚未入庫的數量；已入庫的部分請先取消入庫單"});
        if(sd>0&&(l.mode!==prior.deduction_mode||l.value!==prior.deduction_value))
          throw new FieldValidationError({deductionMode:"扣款已有入庫，不可更改扣款方式與金額；請先取消入庫單"});
      }
      return {...l,priorId:prior?.id??null};
    });
    for(const [id_,x] of have){
      if(seen.has(id_))continue;
      const s=got.get(id_);
      if((s?.passed??0)>0||(s?.deducted??0)>0)throw new FieldValidationError({itemId:"已入庫的明細不可刪除；請先取消入庫單"});
    }
    await this.checkRework(orderId,inspectionId,parsed,ctx);
    const stmts:D1PreparedStatement[]=[
      this.db.prepare("UPDATE outsourcing_orders SET revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=? AND closed_at IS NULL").bind(actor.now,actor.actorMemberId,orderId,o.revision),
      this.gate(),
      this.db.prepare("UPDATE outsourcing_inspections SET inspected_date=?,note=? WHERE id=? AND cancelled_at IS NULL").bind(dateValue,text(b.note,"note",false)||null,inspectionId)];
    for(const [id_] of have)if(!seen.has(id_))stmts.push(this.db.prepare("DELETE FROM outsourcing_inspection_items WHERE id=? AND inspection_id=?").bind(id_,inspectionId));
    for(const [index,l] of parsed.entries()){
      if(l.priorId!=null)stmts.push(this.db.prepare(`UPDATE outsourcing_inspection_items SET unit=?,counted_qty=?,passed_qty=?,rework_qty=?,deducted_qty=?,rework_returned_qty=?,
        deduction_mode=?,deduction_value=?,reason=?,sort_order=? WHERE id=? AND inspection_id=?`)
        .bind(l.unit,l.counted,l.passed,l.rework,l.deducted,l.returned,l.mode,l.value,l.reason,index,l.priorId,inspectionId));
      else stmts.push(this.db.prepare(`INSERT INTO outsourcing_inspection_items
        (inspection_id,order_product_id,item_id,unit,counted_qty,passed_qty,rework_qty,deducted_qty,rework_returned_qty,deduction_mode,deduction_value,reason,sort_order)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(inspectionId,l.productId,l.itemId,l.unit,l.counted,l.passed,l.rework,l.deducted,l.returned,l.mode,l.value,l.reason,index));
    }
    stmts.push(this.event("outsourcing.inspection_updated","outsourcing_order",o.outsourcing_ref,actor,{inspectionId,itemCount:parsed.length}));
    await this.commit(stmts);return this.detail(orderId);
  }

  async cancelInspection(orderId:number,inspectionId:number,raw:unknown,actor:FlowActor) {
    const b=object(raw),o=await this.revision(orderId,b.expectedRevision);
    const insp=await this.db.prepare("SELECT id FROM outsourcing_inspections WHERE id=? AND outsourcing_order_id=? AND cancelled_at IS NULL").bind(inspectionId,orderId).first();
    if(!insp)throw new FieldValidationError({inspectionId:"驗收批次不存在或已取消"});
    const stocked=await this.db.prepare(`SELECT 1 FROM outsourcing_stock_in_items si JOIN outsourcing_stock_ins s ON s.id=si.stock_in_id
      JOIN outsourcing_inspection_items ii ON ii.id=si.inspection_item_id WHERE ii.inspection_id=? AND s.cancelled_at IS NULL LIMIT 1`).bind(inspectionId).first();
    if(stocked)throw new FieldValidationError({inspectionId:"這批已有入庫單，請先取消入庫單"});
    // Without this batch no product may be left with a negative 重做中 (another batch returned goods this one sent out).
    const left=await this.reworkNet(orderId,inspectionId,await this.orderProducts(orderId));
    if([...left.values()].some(v=>v<0))throw new FieldValidationError({inspectionId:"其他批次已回收這批退回重做的貨，不能取消這批驗收"});
    await this.commit([
      this.db.prepare("UPDATE outsourcing_orders SET revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=?").bind(actor.now,actor.actorMemberId,orderId,o.revision),
      this.gate(),
      this.db.prepare("UPDATE outsourcing_inspections SET cancelled_at=? WHERE id=? AND cancelled_at IS NULL").bind(actor.now,inspectionId),
      this.event("outsourcing.inspection_cancelled","outsourcing_order",o.outsourcing_ref,actor,{inspectionId})
    ]);return this.detail(orderId);
  }

  /** 入庫單: takes (part of) what inspections released; writes BOM consumption and the deduction. */
  async createStockIn(orderId:number,raw:unknown,actor:FlowActor):Promise<Row> {
    const b=object(raw),o=await this.revision(orderId,b.expectedRevision);
    if(o.closed_at)throw new FieldValidationError({orderId:"已結案不可入庫"});
    const dateValue=date(b.date,"date"),lines=rows(b.items,"items"),ctx=await this.orderProducts(orderId);
    const ids=uniqueIDs(lines.map(x=>id(x.inspectionItemId,"inspectionItemId")));
    if(ids.length!==lines.length)throw new FieldValidationError({inspectionItemId:"同一筆驗收明細不可重複入庫"});
    const found=await this.db.prepare(`SELECT ii.* FROM outsourcing_inspection_items ii JOIN outsourcing_inspections n ON n.id=ii.inspection_id
      WHERE n.outsourcing_order_id=? AND n.cancelled_at IS NULL AND ii.id IN (SELECT value FROM json_each(?))`).bind(orderId,JSON.stringify(ids)).all<Row>();
    const items=new Map((found.results??[]).map(x=>[x.id as number,x]));
    const stocked=await this.db.prepare(`SELECT si.inspection_item_id,SUM(si.passed_qty) passed,SUM(si.deducted_qty) deducted,SUM(si.deduction_amount) amount
      FROM outsourcing_stock_in_items si JOIN outsourcing_stock_ins s ON s.id=si.stock_in_id
      WHERE s.cancelled_at IS NULL AND si.inspection_item_id IN (SELECT value FROM json_each(?)) GROUP BY si.inspection_item_id`).bind(JSON.stringify(ids)).all<Row>();
    const got=new Map((stocked.results??[]).map(x=>[x.inspection_item_id as number,x]));
    const entries=lines.map(x=>{
      const ii=items.get(id(x.inspectionItemId,"inspectionItemId"));
      if(!ii)throw new FieldValidationError({inspectionItemId:"驗收明細不屬於此代工單或已取消"});
      const s=got.get(ii.id),remP=ii.passed_qty-(s?.passed??0),remD=ii.deducted_qty-(s?.deducted??0);
      const blank=(v:unknown)=>v==null||v==="";
      const passed=blank(x.passedQty)?remP:countQty(x.passedQty,"passedQty"),deducted=blank(x.deductedQty)?remD:countQty(x.deductedQty,"deductedQty");
      if(passed>remP||deducted>remD)throw new FieldValidationError({passedQty:"入庫數量不可超過尚可入庫的數量"});
      if(passed+deducted<=0)throw new FieldValidationError({passedQty:"入庫數量必須大於零"});
      return {p:ctx.map.get(ii.order_product_id)!,unit:ii.unit,passed,deducted,mode:ii.deduction_mode as string|null,value:ii.deduction_value as number|null,
        totalDeducted:ii.deducted_qty,stockedDeducted:s?.deducted??0,allocated:s?.amount??0,bom:this.bomChoice(x),inspectionItemId:ii.id as number,newIndex:0};
    });
    const planned=await this.planStockIn(o,entries,dateValue);
    const stmts=[
      this.db.prepare("UPDATE outsourcing_orders SET revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=?").bind(actor.now,actor.actorMemberId,orderId,o.revision),
      this.gate(),
      ...this.stockInStatements(o,planned,{date:dateValue,erpNo:text(b.erpNo,"erpNo",false),note:text(b.note,"note",false)},actor)];
    await this.commit(stmts);
    return {...(await this.detail(orderId)),createdStockIn:await this.lastStockIn(orderId)};
  }

  async cancelStockIn(orderId:number,stockInId:number,raw:unknown,actor:FlowActor){
    const b=object(raw),o=await this.revision(orderId,b.expectedRevision);
    const stockIn=await this.db.prepare("SELECT id FROM outsourcing_stock_ins WHERE id=? AND outsourcing_order_id=? AND cancelled_at IS NULL").bind(stockInId,orderId).first();
    if(!stockIn)throw new FieldValidationError({stockInId:"入庫單不存在或已取消"});
    const confirmed=await this.db.prepare(`SELECT 1 FROM outsourcing_statement_lines sl JOIN outsourcing_statements s ON s.id=sl.statement_id
      JOIN outsourcing_stock_in_items si ON si.id=sl.stock_in_item_id WHERE si.stock_in_id=? AND s.status_code='confirmed' LIMIT 1`).bind(stockInId).first();
    if(confirmed)throw new FieldValidationError({stockInId:"此入庫單已進入已確認對帳單"});
    const movements=await this.db.prepare("SELECT * FROM contractor_stock_movements WHERE stock_in_id=? AND movement_type='consumption'").bind(stockInId).all<Row>();
    const drafts=await this.db.prepare(`SELECT DISTINCT s.id,s.revision FROM outsourcing_statement_lines sl JOIN outsourcing_statements s ON s.id=sl.statement_id
      JOIN outsourcing_stock_in_items si ON si.id=sl.stock_in_item_id WHERE si.stock_in_id=? AND s.status_code='draft'`).bind(stockInId).all<Row>();
    const draftIds=(drafts.results??[]).map(d=>d.id as number);
    const stmt:D1PreparedStatement[]=[
      this.db.prepare("UPDATE outsourcing_orders SET revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=?").bind(actor.now,actor.actorMemberId,orderId,o.revision),
      this.gate(),
      // The statements holding this stock-in must be exactly the drafts read above: a statement confirmed
      // (or created) meanwhile aborts the whole batch, so a confirmed statement is never touched.
      this.db.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM outsourcing_statement_lines sl JOIN outsourcing_statements s ON s.id=sl.statement_id
        JOIN outsourcing_stock_in_items si ON si.id=sl.stock_in_item_id WHERE si.stock_in_id=? AND s.status_code<>'draft')
        AND (SELECT COUNT(DISTINCT sl.statement_id) FROM outsourcing_statement_lines sl JOIN outsourcing_stock_in_items si ON si.id=sl.stock_in_item_id WHERE si.stock_in_id=?)=?
        THEN 1 ELSE json('') END`).bind(stockInId,stockInId,draftIds.length)
    ];
    // Draft lines (and their automatic 扣款 rows) no longer represent a valid stock-in and are released; each draft statement is revised and audited.
    for(const d of drafts.results??[])stmt.push(
      this.db.prepare("UPDATE outsourcing_statements SET revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND status_code='draft'").bind(actor.now,actor.actorMemberId,d.id),
      this.event("outsourcing.statement_line_released","statement",String(d.id),actor,{stockInId}));
    stmt.push(this.db.prepare(`DELETE FROM outsourcing_statement_adjustments WHERE source_stock_in_item_id IN
      (SELECT id FROM outsourcing_stock_in_items WHERE stock_in_id=?)`).bind(stockInId));
    stmt.push(this.db.prepare(`DELETE FROM outsourcing_statement_lines WHERE stock_in_item_id IN
      (SELECT id FROM outsourcing_stock_in_items WHERE stock_in_id=?)`).bind(stockInId));
    for(const m of movements.results??[])stmt.push(this.db.prepare(`INSERT INTO contractor_stock_movements
      (contractor_id,item_id,related_finished_item_id,movement_type,quantity_delta,occurred_at,stock_in_id,reversal_of_movement_id,created_at,operator_employee_id)
      VALUES(?,?,?,'reversal',?,?,?,?,?,?)`).bind(m.contractor_id,m.item_id,m.related_finished_item_id,-m.quantity_delta,actor.now,stockInId,m.id,actor.now,actor.actorMemberId));
    if(movements.results?.length)stmt.push(this.bumpStock(o.contractor_id));
    stmt.push(this.db.prepare("UPDATE outsourcing_stock_ins SET cancelled_at=? WHERE id=?").bind(actor.now,stockInId));
    stmt.push(this.event("outsourcing.stock_in_cancelled","outsourcing_order",o.outsourcing_ref,actor,{stockInId}));
    await this.commit(stmt);return this.detail(orderId);
  }

  async setClosed(orderId:number,raw:unknown,actor:FlowActor,reopen=false){
    const b=object(raw),o=await this.revision(orderId,b.expectedRevision);
    if(!reopen&&!text(b.reason,"reason"))throw new FieldValidationError({reason:"結案原因必填"});
    if(reopen&&!o.closed_at)throw new FieldValidationError({orderId:"尚未結案"});
    if(!reopen&&o.closed_at)throw new FieldValidationError({orderId:"已結案"});
    await this.commit([
      this.db.prepare("UPDATE outsourcing_orders SET closed_at=?,closed_reason=?,revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=?")
        .bind(reopen?null:actor.now,reopen?null:text(b.reason,"reason"),actor.now,actor.actorMemberId,orderId,o.revision),
      this.gate(),
      this.event(reopen?"outsourcing.reopened":"outsourcing.closed","outsourcing_order",o.outsourcing_ref,actor,{reason:reopen?null:text(b.reason,"reason")})
    ]);
    return this.detail(orderId);
  }
  async deleteEmptyOrder(orderId:number,raw:unknown,actor:FlowActor){
    const b=object(raw),o=await this.revision(orderId,b.expectedRevision);
    const hasIssues=await this.db.prepare("SELECT 1 FROM outsourcing_issues WHERE outsourcing_order_id=? LIMIT 1").bind(orderId).first();
    const hasReceipts=await this.db.prepare("SELECT 1 FROM outsourcing_inspections WHERE outsourcing_order_id=? LIMIT 1").bind(orderId).first();
    if(hasIssues||hasReceipts)throw new FieldValidationError({orderId:"已有發料或驗收紀錄，不可刪除"});
    await this.commit([
      this.db.prepare("DELETE FROM outsourcing_orders WHERE id=? AND revision=?").bind(orderId,o.revision),
      this.gate(),
      this.db.prepare("DELETE FROM outsourcing_order_products WHERE outsourcing_order_id=?").bind(orderId),
      this.event("outsourcing.deleted","outsourcing_order",o.outsourcing_ref,actor)
    ]);return {deleted:true,orderId};
  }


  /** The suggested material issue is remaining ordered output x BOM - vendor-held inventory. */
  async recommendedIssue(orderId:number) {
    const o=await this.detail(orderId);
    const requirements=new Map<number,number>();
    for(const p of o.products as Row[]) {
      if(!p.bom_recipe_id || p.delivered_quantity>=p.planned_quantity)continue;
      const bom=await this.db.prepare("SELECT * FROM bom_recipes WHERE id=?").bind(p.bom_recipe_id).first<Row>();
      if(!bom)continue;
      const refs=await this.itemRefs([p.item_id]);
      const item=refs.get(p.item_id)!;
      const remaining=p.planned_quantity-p.delivered_quantity;
      const output=convertScaled4Exact(remaining,p.unit,bom.output_unit,item.base_unit,item.conversions);
      const components=await this.db.prepare("SELECT component_item_id,quantity,unit FROM bom_components WHERE bom_recipe_id=?").bind(bom.id).all<Row>();
      const materials=await this.itemRefs((components.results??[]).map(c=>c.component_item_id));
      for(const c of components.results??[]){
        const needed=this.bomUse(output,c,bom,materials.get(c.component_item_id)!).value;
        requirements.set(c.component_item_id,(requirements.get(c.component_item_id)??0)+needed);
      }
    }
    const balance=new Map((await this.stock(o.contractor_id,true)).items.map(x=>[x.itemId,parseScaled4(x.quantity)]));
    const refs=await this.itemRefs([...requirements.keys()]);
    return {items:[...requirements].map(([itemId,needed])=>{
      const item=refs.get(itemId)!;
      return {itemId,itemNo:item.item_no,itemName:item.name,unit:item.base_unit,
        quantity:formatScaled4(Math.max(0,needed-(balance.get(itemId)??0)))};
    }).filter(x=>parseScaled4(x.quantity)>0)};
  }
  async previewConsumption(orderId:number,raw:unknown) {
    const o=await this.detail(orderId),b=object(raw),entries=rows(b.items,"items");
    const byProduct=new Map((o.products as Row[]).map(p=>[p.id,p]));
    const materials=new Map<number,number>();
    for(const itemRow of entries){
      const p=byProduct.get(id(itemRow.orderProductId,"orderProductId"));
      if(!p)throw new FieldValidationError({orderProductId:"成品不屬於此工單"});
      const resolved=await this.resolveBom(itemRow,p,p.item_id);
      if(!resolved)continue;
      const {bom,components}=resolved;
      const finished=(await this.itemRefs([p.item_id])).get(p.item_id)!;
      let output:number;
      try{output=convertScaled4Exact(qty(itemRow.quantity,"quantity"),text(itemRow.unit,"unit"),bom.output_unit,finished.base_unit,finished.conversions);}
      catch(e){if(e instanceof FieldValidationError)throw e;throw new FieldValidationError({unit:"成品數量無法依 BOM 換算"});}
      const refs=await this.itemRefs(components.map(c=>c.component_item_id));
      for(const c of components){
        const delta=-this.bomUse(output,c,bom,refs.get(c.component_item_id)!).value;
        if(delta!==0)materials.set(c.component_item_id,(materials.get(c.component_item_id)??0)+delta);
      }
    }
    const refs=await this.itemRefs([...materials.keys()]);
    return {items:[...materials].map(([itemId,delta])=>{
      const item=refs.get(itemId)!;return {itemId,itemNo:item.item_no,itemName:item.name,quantity:formatScaled4(delta),unit:item.base_unit};
    })};
  }
  async groupedStock(contractorId?:number,showAll=false){
    const all=(await this.stock(contractorId,showAll)).items;
    const orders=await this.db.prepare(`SELECT p.item_id,p.bom_recipe_id,p.outsourcing_order_id,i.item_no,i.name AS item_name,
      o.contractor_id,b.output_quantity,b.output_unit,b.recipe_ref
      FROM outsourcing_order_products p JOIN outsourcing_orders o ON o.id=p.outsourcing_order_id
      JOIN items i ON i.id=p.item_id LEFT JOIN bom_recipes b ON b.id=p.bom_recipe_id
      WHERE o.closed_at IS NULL AND p.bom_recipe_id IS NOT NULL
      ORDER BY o.contractor_id,p.item_id,p.id`).all<Row>();
    const byVendor=new Map<number,Row[]>();
    for(const r of orders.results??[])byVendor.set(r.contractor_id,[...(byVendor.get(r.contractor_id)??[]),r]);
    const vendors=[];
    const stockByVendor=new Map<number,typeof all>();
    for(const row of all)stockByVendor.set(row.contractorId,[...(stockByVendor.get(row.contractorId)??[]),row]);
    for(const [vendorId,items]of stockByVendor){
      const grouped=[],used=new Set<number>(),seenProducts=new Set<string>();
      for(const p of byVendor.get(vendorId)??[]){
        const productKey=p.item_id+":"+p.bom_recipe_id;
        if(seenProducts.has(productKey))continue;
        seenProducts.add(productKey);
        const cs=await this.db.prepare("SELECT component_item_id,quantity,unit FROM bom_components WHERE bom_recipe_id=?").bind(p.bom_recipe_id).all<Row>();
        const refs=await this.itemRefs((cs.results??[]).map(c=>c.component_item_id));
        const rows=[];let capacity=Number.MAX_SAFE_INTEGER;
        let shortage=false;
        for(const c of cs.results??[]){
          const material=refs.get(c.component_item_id);
          if(!material)continue;
          const r=items.find(x=>x.itemId===c.component_item_id);
          if(!r){
            shortage=true;capacity=0;
            if(showAll)rows.push({contractorId:vendorId,contractorName:items[0].contractorName,
              billingMethod:items[0].billingMethod,itemId:material.id,itemNo:material.item_no,
              itemName:material.name,unit:material.base_unit,quantity:"0",baseline:"0",
              percentage:null,tone:"red"});
            continue;
          }
          used.add(c.component_item_id);rows.push(r);
          const count=parseScaled4(r.quantity);
          const perBatch=this.toBase(c.quantity,c.unit,material);
          const canProduce=perBatch>0?Number((BigInt(Math.max(0,count))*BigInt(p.output_quantity))/(BigInt(perBatch)*10000n)):0;
          capacity=Math.min(capacity,canProduce);
          if(count<=0)shortage=true;
        }
        if((cs.results??[]).length)grouped.push({title:p.item_no+" "+p.item_name,bomName:p.recipe_ref,
          capacity:capacity===Number.MAX_SAFE_INTEGER?0:capacity,outputUnit:p.output_unit,shortage,items:rows});
      }
      const other=items.filter(r=>!used.has(r.itemId));
      if(other.length)grouped.push({title:"其他料件",capacity:null,outputUnit:null,shortage:false,items:other});
      vendors.push({contractorId:vendorId,contractorName:items[0].contractorName,
        billingMethod:items[0].billingMethod,groups:grouped});
    }
    return {items:vendors};
  }

  /** 已入庫、尚未進任何對帳單的入庫明細（月結以入庫日的月份篩選）。 */
  async unbilledStockIns(contractorId:number,month?:string) {
    const where=month?"AND substr(s.stock_in_date,1,7)=?":"";
    const args=month?[contractorId,month]:[contractorId];
    const result=await this.db.prepare(`SELECT si.id AS stock_in_item_id,si.stock_in_id,s.stock_in_ref,s.stock_in_date,s.erp_no,
      o.outsourcing_ref,o.id AS order_id,si.item_id,i.item_no,i.name AS item_name,
      si.passed_qty,si.deducted_qty,si.passed_qty+si.deducted_qty AS quantity,si.unit,si.pricing_unit,si.unit_price,si.deduction_amount,
      ii.reason,ii.deduction_mode
      FROM outsourcing_stock_in_items si JOIN outsourcing_stock_ins s ON s.id=si.stock_in_id
      JOIN outsourcing_inspection_items ii ON ii.id=si.inspection_item_id
      JOIN outsourcing_orders o ON o.id=s.outsourcing_order_id
      JOIN items i ON i.id=si.item_id
      LEFT JOIN outsourcing_statement_lines sl ON sl.stock_in_item_id=si.id
      WHERE o.contractor_id=? AND s.cancelled_at IS NULL AND sl.id IS NULL ${where}
      ORDER BY s.stock_in_date,s.id,si.id`).bind(...args).all<Row>();
    return result.results??[];
  }
  /** 期間：月結看對帳月份、單次看對帳日期（清單上顯示的那一個）。 */
  async listStatements(query:{contractorId?:number;dateFrom?:string;dateTo?:string}={}) {
    const terms=["1=1"],values:(string|number)[]=[];
    if(query.contractorId){terms.push("s.contractor_id=?");values.push(query.contractorId);}
    if(query.dateFrom){terms.push("CASE WHEN s.period_month IS NULL THEN s.statement_date>=? ELSE s.period_month>=? END");values.push(query.dateFrom,query.dateFrom.slice(0,7));}
    if(query.dateTo){terms.push("CASE WHEN s.period_month IS NULL THEN s.statement_date<=? ELSE s.period_month<=? END");values.push(query.dateTo,query.dateTo.slice(0,7));}
    const result=await this.db.prepare(`SELECT s.*,c.display_name AS contractor_name,c.billing_method,
      (SELECT COALESCE(SUM(amount),0) FROM outsourcing_statement_payments p WHERE p.statement_id=s.id) AS paid_amount
      FROM outsourcing_statements s JOIN contractors c ON c.id=s.contractor_id WHERE ${terms.join(" AND ")}
      ORDER BY s.statement_date DESC,s.id DESC LIMIT 100`).bind(...values).all<Row>();
    const rows=[];for(const x of result.results??[]) {
      const total=await this.statementAmount(x.id);
      rows.push({...x,total_amount:total,paid_amount:x.paid_amount,paymentStatus:x.status_code==="draft"?"draft":
        x.paid_amount>=total?"paid":x.paid_amount>0?"partial":"confirmed"});
    }
    return {items:rows,nextCursor:null};
  }
  async statementDetail(statementId:number):Promise<Row> {
    const statement=await this.db.prepare(`SELECT s.*,c.display_name AS contractor_name,c.billing_method
      FROM outsourcing_statements s JOIN contractors c ON c.id=s.contractor_id WHERE s.id=?`).bind(statementId).first<Row>();
    if(!statement)throw new FieldValidationError({statementId:"對帳單不存在"});
    const [lines,adjustments,payments]=await Promise.all([
      this.db.prepare(`SELECT sl.*,si.passed_qty+si.deducted_qty AS stock_in_quantity,si.unit AS stock_in_unit,si.item_id,si.deduction_amount,
       i.item_no,i.name AS item_name,s.stock_in_date,s.stock_in_ref,s.erp_no,o.outsourcing_ref
       FROM outsourcing_statement_lines sl JOIN outsourcing_stock_in_items si ON si.id=sl.stock_in_item_id
       JOIN outsourcing_stock_ins s ON s.id=si.stock_in_id JOIN outsourcing_orders o ON o.id=s.outsourcing_order_id
       JOIN items i ON i.id=si.item_id WHERE sl.statement_id=? ORDER BY s.stock_in_date,sl.id`).bind(statementId).all<Row>(),
      this.db.prepare("SELECT * FROM outsourcing_statement_adjustments WHERE statement_id=? ORDER BY sort_order,id").bind(statementId).all<Row>(),
      this.db.prepare("SELECT * FROM outsourcing_statement_payments WHERE statement_id=? ORDER BY payment_date,id").bind(statementId).all<Row>()
    ]);
    const list=lines.results??[],adds=adjustments.results??[],pays=payments.results??[];
    const raw=list.reduce((t,l)=>t+(l.amount??0),0)+adds.reduce((t,l)=>t+l.amount,0);
    const total=roundedStatementMoney2([raw]),paid=pays.reduce((t,p)=>t+p.amount,0);
    return {...statement,lines:list,adjustments:adds,payments:pays,total_amount:total,paid_amount:paid,
      paymentStatus:statement.status_code==="draft"?"draft":paid>=total?"paid":paid>0?"partial":"confirmed"};
  }
  private async statementAmount(statementId:number):Promise<number> {
    const row=await this.db.prepare(`SELECT
      COALESCE((SELECT SUM(amount) FROM outsourcing_statement_lines WHERE statement_id=?),0) +
      COALESCE((SELECT SUM(amount) FROM outsourcing_statement_adjustments WHERE statement_id=?),0) AS total`)
      .bind(statementId,statementId).first<{total:number}>();
    return roundedStatementMoney2([row?.total??0]);
  }
  private async draftStatement(statementId:number,expected:unknown):Promise<Row>{
    const s=await this.db.prepare("SELECT * FROM outsourcing_statements WHERE id=?").bind(statementId).first<Row>();
    if(!s)throw new FieldValidationError({statementId:"對帳單不存在"});
    if(s.revision!==id(expected,"expectedRevision"))throw new OutsourcingFlowError();
    if(s.status_code!=="draft")throw new FieldValidationError({statementId:"對帳單已確認，不可修改"});
    return s;
  }
  private deductionDescription(r:Row):string {
    return "扣款："+r.item_no+" "+r.item_name+"（"+r.stock_in_ref+(r.reason?"，"+r.reason:"")+"）";
  }
  async createStatement(raw:unknown,actor:FlowActor) {
    const b=object(raw),contractorId=id(b.contractorId,"contractorId"),statementDate=date(b.date,"date");
    const contractor=await this.db.prepare("SELECT id,billing_method FROM contractors WHERE id=?").bind(contractorId).first<Row>();
    if(!contractor)throw new FieldValidationError({contractorId:"廠商無效"});
    const month=typeof b.month==="string"&&/^\d{4}-\d{2}$/.test(b.month)?b.month:null;
    const candidates=await this.unbilledStockIns(contractorId,month??undefined);
    // Arrays of IDs are accepted for manually selected stock-in items; nothing selected means every candidate.
    const picked=b.stockInItemIds==null?candidates.map(r=>r.stock_in_item_id):Array.isArray(b.stockInItemIds)?b.stockInItemIds.map((v:unknown)=>id(v,"stockInItemId")):[];
    const selected=uniqueIDs(picked);
    if(!selected.length)throw new FieldValidationError({stockInItemIds:"沒有可對帳的入庫明細"});
    const candidateMap=new Map(candidates.map(r=>[r.stock_in_item_id,r]));
    for(const key of selected)if(!candidateMap.has(key))throw new FieldValidationError({stockInItemIds:"入庫明細已被對帳或不屬於廠商"});
    const stmt:D1PreparedStatement[]=[this.db.prepare(`INSERT INTO outsourcing_statements
      (contractor_id,statement_date,period_month,created_at,created_by,updated_at,updated_by)
      VALUES(?,?,?,?,?,?,?)`).bind(contractorId,statementDate,month,actor.now,actor.actorMemberId,actor.now,actor.actorMemberId)];
    let adjustmentOrder=0;
    for(const key of selected){
      const r=candidateMap.get(key)!;const pricingUnit=r.pricing_unit??r.unit;
      const refs=await this.itemRefs([r.item_id]),item=refs.get(r.item_id)!;
      let converted:number;
      // A stock-in that does not convert exactly into the pricing unit (e.g. 7 個 -> 打) is rounded half up to four decimals.
      try{converted=convertScaled4Rounded(r.quantity,r.unit,pricingUnit,item.base_unit,item.conversions).value;}
      catch{throw new FieldValidationError({stockInItemIds:"入庫數量無法換算到計價單位："+r.item_no});}
      if(converted<=0)throw new FieldValidationError({stockInItemIds:"入庫數量換算到計價單位後為零："+r.item_no});
      const amount=r.unit_price==null?null:roundedLineMoney2(converted,r.unit_price);
      stmt.push(this.db.prepare(`INSERT INTO outsourcing_statement_lines
        (statement_id,stock_in_item_id,pricing_unit,quantity,unit_price,amount)
        VALUES((SELECT MAX(id) FROM outsourcing_statements),?,?,?,?,?)`).bind(key,pricingUnit,converted,r.unit_price,amount));
      // 接收扣款自動帶成負數調整列（草稿階段可修改金額與說明）。
      if(r.deduction_amount>0)stmt.push(this.db.prepare(`INSERT INTO outsourcing_statement_adjustments
        (statement_id,description,amount,sort_order,source_stock_in_item_id) VALUES((SELECT MAX(id) FROM outsourcing_statements),?,?,?,?)`)
        .bind(this.deductionDescription(r),-r.deduction_amount,adjustmentOrder++,key));
    }
    stmt.push(this.event("outsourcing.statement_created","contractor",String(contractorId),actor,{lineCount:selected.length,month}));
    try{await this.commit(stmt);}
    catch(e){
      // Two users statementing the same stock-in item: the loser's batch rolls back on the UNIQUE stock_in_item_id.
      if(String(e).includes("UNIQUE constraint failed"))throw new OutsourcingFlowError("入庫明細已被其他對帳單使用，請重新整理後重試");
      throw e;
    }
    const latest=await this.db.prepare("SELECT MAX(id) AS id FROM outsourcing_statements WHERE contractor_id=?").bind(contractorId).first<{id:number}>();
    return this.statementDetail(latest!.id);
  }
  async editStatement(statementId:number,raw:unknown,actor:FlowActor) {
    const b=object(raw),s=await this.draftStatement(statementId,b.expectedRevision);
    const lines=rows(b.lines,"lines");
    const existing=await this.db.prepare("SELECT id FROM outsourcing_statement_lines WHERE statement_id=?").bind(statementId).all<{id:number}>();
    const known=new Set((existing.results??[]).map(x=>x.id));
    const stmts:D1PreparedStatement[]=[];
    for(const l of lines) {
      const lineId=id(l.id,"lineId");if(!known.has(lineId))throw new FieldValidationError({lineId:"明細不屬於本對帳單"});
      let price:number|null;
      try{price=l.unitPrice==null||l.unitPrice===""?null:parseScaled4(String(l.unitPrice));}
      catch{throw new FieldValidationError({unitPrice:"單價請輸入最多四位小數的數字"});}
      if(price!==null&&price<0)throw new FieldValidationError({unitPrice:"單價不能小於零"});
      const row=await this.db.prepare("SELECT quantity FROM outsourcing_statement_lines WHERE id=?").bind(lineId).first<{quantity:number}>();
      stmts.push(this.db.prepare("UPDATE outsourcing_statement_lines SET unit_price=?,amount=? WHERE id=? AND statement_id=?")
        .bind(price,price===null?null:roundedLineMoney2(row!.quantity,price),lineId,statementId));
    }
    const adjustments=Array.isArray(b.adjustments)?b.adjustments.map(object):[];
    // 自動扣款列（source_stock_in_item_id）只能改說明與金額，不能刪；沒帶回來的自動列維持原樣。
    const autos=await this.db.prepare("SELECT * FROM outsourcing_statement_adjustments WHERE statement_id=? AND source_stock_in_item_id IS NOT NULL").bind(statementId).all<Row>();
    const auto=new Map((autos.results??[]).map(a=>[a.source_stock_in_item_id as number,a])),keep=new Set<number>();
    stmts.push(this.db.prepare("DELETE FROM outsourcing_statement_adjustments WHERE statement_id=?").bind(statementId));
    const rowsOut:{description:string;amount:number;source:number|null}[]=[];
    for(const a of adjustments){
      const amount=(()=>{try{return parseMoney2(String(a.amount));}catch{throw new FieldValidationError({amount:"金額最多兩位小數"});}})();
      let source:number|null=null;
      if(a.sourceStockInItemId!=null){
        source=id(a.sourceStockInItemId,"sourceStockInItemId");
        if(!auto.has(source)||keep.has(source))throw new FieldValidationError({sourceStockInItemId:"扣款列不屬於本對帳單"});
        keep.add(source);
      }
      rowsOut.push({description:text(a.description,"description"),amount,source});
    }
    for(const [source,a] of auto)if(!keep.has(source))rowsOut.push({description:a.description,amount:a.amount,source});
    for(const [index,a] of rowsOut.entries())stmts.push(this.db.prepare("INSERT INTO outsourcing_statement_adjustments(statement_id,description,amount,sort_order,source_stock_in_item_id) VALUES(?,?,?,?,?)")
      .bind(statementId,a.description,a.amount,index,a.source));
    stmts.unshift(this.db.prepare("UPDATE outsourcing_statements SET revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=? AND status_code='draft'")
      .bind(actor.now,actor.actorMemberId,statementId,s.revision),this.gate());
    stmts.push(this.event("outsourcing.statement_edited","statement",String(statementId),actor,{lineCount:lines.length}));
    await this.commit(stmts);return this.statementDetail(statementId);
  }
  async confirmStatement(statementId:number,raw:unknown,actor:FlowActor) {
    const b=object(raw),s=await this.draftStatement(statementId,b.expectedRevision);
    const hasLines=await this.db.prepare("SELECT 1 FROM outsourcing_statement_lines WHERE statement_id=? LIMIT 1").bind(statementId).first();
    if(!hasLines)throw new FieldValidationError({statementId:"對帳單沒有有效交貨明細"});
    const unpriced=await this.db.prepare("SELECT 1 FROM outsourcing_statement_lines WHERE statement_id=? AND unit_price IS NULL LIMIT 1").bind(statementId).first();
    if(unpriced)throw new FieldValidationError({unitPrice:"所有明細均須設定單價"});
    await this.commit([
      this.db.prepare("UPDATE outsourcing_statements SET status_code='confirmed',confirmed_at=?,revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=?")
        .bind(actor.now,actor.now,actor.actorMemberId,statementId,s.revision),
      this.gate(),
      this.event("outsourcing.statement_confirmed","statement",String(statementId),actor)
    ]);return this.statementDetail(statementId);
  }
  async cancelStatementConfirmation(statementId:number,raw:unknown,actor:FlowActor) {
    const b=object(raw),s=await this.db.prepare("SELECT * FROM outsourcing_statements WHERE id=?").bind(statementId).first<Row>();
    if(!s||s.status_code!=="confirmed")throw new FieldValidationError({statementId:"對帳單狀態已變更"});
    if(s.revision!==id(b.expectedRevision,"expectedRevision"))throw new OutsourcingFlowError();
    const paid=await this.db.prepare("SELECT 1 FROM outsourcing_statement_payments WHERE statement_id=? LIMIT 1").bind(statementId).first();
    if(paid)throw new FieldValidationError({statementId:"已有付款，不能取消確認"});
    await this.commit([
      this.db.prepare("UPDATE outsourcing_statements SET status_code='draft',confirmed_at=NULL,revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=?")
        .bind(actor.now,actor.actorMemberId,statementId,s.revision),
      this.gate(),
      this.event("outsourcing.statement_unconfirmed","statement",String(statementId),actor)
    ]);return this.statementDetail(statementId);
  }
  async removeDraftStatement(statementId:number,raw:unknown,actor:FlowActor) {
    const b=object(raw),s=await this.draftStatement(statementId,b.expectedRevision);
    await this.commit([
      this.db.prepare("UPDATE outsourcing_statements SET revision=revision+1 WHERE id=? AND revision=? AND status_code='draft'").bind(statementId,s.revision),
      this.gate(),
      this.db.prepare("DELETE FROM outsourcing_statement_lines WHERE statement_id=?").bind(statementId),
      this.db.prepare("DELETE FROM outsourcing_statement_adjustments WHERE statement_id=?").bind(statementId),
      this.db.prepare("DELETE FROM outsourcing_statements WHERE id=?").bind(statementId),
      this.event("outsourcing.statement_deleted","statement",String(statementId),actor)
    ]);return {deleted:true,statementId};
  }
  async addPayment(statementId:number,raw:unknown,actor:FlowActor) {
    const b=object(raw),s=await this.statementDetail(statementId);
    if(s.status_code!=="confirmed")throw new FieldValidationError({statementId:"請先確認對帳單"});
    if(s.revision!==id(b.expectedRevision,"expectedRevision"))throw new OutsourcingFlowError();
    const method=text(b.method,"method");if(!["cash","transfer","cheque","other"].includes(method))throw new FieldValidationError({method:"付款方式無效"});
    let amount:number;try{amount=parseMoney2(String(b.amount));}catch{throw new FieldValidationError({amount:"付款金額格式錯誤"});}
    if(amount<=0||s.paid_amount+amount>s.total_amount)throw new FieldValidationError({amount:"付款金額須大於零且不可超過剩餘應付"});
    await this.commit([
      this.db.prepare("UPDATE outsourcing_statements SET revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=?")
        .bind(actor.now,actor.actorMemberId,statementId,s.revision),
      this.gate(),
      this.db.prepare("INSERT INTO outsourcing_statement_payments(statement_id,payment_date,method,amount,note,created_at,created_by) VALUES(?,?,?,?,?,?,?)")
        .bind(statementId,date(b.date,"date"),method,amount,text(b.note,"note",false)||null,actor.now,actor.actorMemberId),
      this.event("outsourcing.payment_added","statement",String(statementId),actor,{amount:formatMoney2(amount),method})
    ]);return this.statementDetail(statementId);
  }
  async deletePayment(statementId:number,paymentId:number,raw:unknown,actor:FlowActor) {
    const b=object(raw),s=await this.statementDetail(statementId);
    if(s.revision!==id(b.expectedRevision,"expectedRevision"))throw new OutsourcingFlowError("對帳單已異動，請重新整理後重試");
    const payment=s.payments.find((p:Row)=>p.id===paymentId);
    if(!payment)throw new FieldValidationError({paymentId:"付款紀錄不存在"});
    await this.commit([
      this.db.prepare("UPDATE outsourcing_statements SET revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=?")
        .bind(actor.now,actor.actorMemberId,statementId,s.revision),
      this.gate(),
      this.db.prepare("DELETE FROM outsourcing_statement_payments WHERE id=? AND statement_id=?").bind(paymentId,statementId),
      this.event("outsourcing.payment_deleted","statement",String(statementId),actor,{paymentId,amount:formatMoney2(payment.amount)})
    ]);return this.statementDetail(statementId);
  }

}

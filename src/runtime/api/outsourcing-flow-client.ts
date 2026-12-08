import {apiRequest} from "../../api/client";
type Dict = Record<string, string | number | boolean | undefined>;
function params(values:Dict={}) {
  const q=new URLSearchParams();
  Object.entries(values).forEach(([k,v])=>{if(v!==undefined&&v!=="")q.set(k,String(v));});
  const s=q.toString();return s?"?"+s:"";
}
const root="/api/business/outsourcing";
export type FlowStatus="pending_issue"|"in_production"|"pending_stock_in"|"reworking"|"delivered"|"closed";
export interface FlowProduct {
  id:number; item_id:number; item_no:string; item_name:string; bom_recipe_id:number|null;
  recipe_ref:string|null; planned_quantity:number; delivered_quantity:number; unit:string; progress:number;
  counted_quantity:number; passed_quantity:number; deducted_quantity:number; rework_quantity:number;
  stocked_quantity:number; pending_stock_in_quantity:number;
  current_pricing_unit:string|null; current_unit_price:number|null; allowed_units:readonly string[];
}
export interface FlowIssue {
  id:number;issued_date:string;note:string|null;cancelled_at:string|null;
  items:readonly {id:number;item_id:number;item_no:string;name:string;quantity:number;unit:string}[];
}
export type DeductionMode="per_unit"|"percent"|"lump";
export interface FlowInspectionItem {
  id:number;inspection_id:number;order_product_id:number;item_id:number;item_no:string;name:string;unit:string;
  counted_qty:number;passed_qty:number;rework_qty:number;deducted_qty:number;rework_returned_qty:number;
  deduction_mode:DeductionMode|null;deduction_value:number|null;reason:string|null;
  stocked_passed_qty:number;stocked_deducted_qty:number;remaining_passed_qty:number;remaining_deducted_qty:number;
}
export interface FlowInspection {
  id:number;inspected_date:string;note:string|null;cancelled_at:string|null;
  stock_ins:readonly {id:number;stock_in_ref:string;stock_in_date:string}[];
  items:readonly FlowInspectionItem[];
}
export interface FlowStockIn {
  id:number;stock_in_ref:string;stock_in_date:string;erp_no:string|null;note:string|null;cancelled_at:string|null;
  items:readonly {id:number;inspection_item_id:number;order_product_id:number;item_id:number;item_no:string;name:string;
    passed_qty:number;deducted_qty:number;unit:string;pricing_unit:string|null;unit_price:number|null;deduction_amount:number;
    statement_id:number|null;statement_status:string|null}[];
}
export interface FlowOrder {
  id:number;outsourcing_ref:string;contractor_id:number;contractor_name_snapshot:string;order_date:string;
  note:string|null;closed_at:string|null;closed_reason:string|null;revision:number;
  statusCode:FlowStatus;flags:readonly FlowStatus[];
  products:readonly FlowProduct[];issues:readonly FlowIssue[];inspections:readonly FlowInspection[];stockIns:readonly FlowStockIn[];
  createdStockIn?:{id:number;stock_in_ref:string}|null;
}
export interface FlowOrderRow {
  id:number;outsourcing_ref:string;contractor_id:number;contractor_name_snapshot:string;order_date:string;
  statusCode:FlowStatus;flags:readonly FlowStatus[];
  products:readonly {id:number;item_no:string;item_name:string;unit:string;planned_quantity:number;stocked_quantity:number;progress:number;rework_quantity:number}[];
}
export interface FlowStock {
  contractorId:number;contractorName:string;billingMethod:"single"|"monthly";
  itemId:number;itemNo:string;itemName:string;unit:string;quantity:string;baseline:string;percentage:number|null;tone:"green"|"yellow"|"red";
}
export interface StatementLine {
  id:number;stock_in_item_id:number;quantity:number;pricing_unit:string;unit_price:number|null;amount:number|null;
  item_no:string;item_name:string;stock_in_date:string;stock_in_ref:string;erp_no:string|null;outsourcing_ref:string;deduction_amount:number;
}
export interface Statement {
  id:number;contractor_id:number;contractor_name:string;billing_method:"single"|"monthly";
  statement_date:string;period_month:string|null;revision:number;status_code:"draft"|"confirmed";
  total_amount:number;paid_amount:number;paymentStatus:"draft"|"confirmed"|"partial"|"paid";
  lines:readonly StatementLine[];adjustments:readonly {id:number;description:string;amount:number;source_stock_in_item_id:number|null}[];
  payments:readonly {id:number;payment_date:string;method:string;amount:number;note:string|null}[];
}
export const flowApi={
  listOrders:(q:Dict={})=>apiRequest<{items:FlowOrderRow[];nextCursor:null}>(root+"/orders"+params(q)),
  order:(id:number)=>apiRequest<FlowOrder>(root+"/orders/"+id),
  createOrder:(data:unknown)=>apiRequest<FlowOrder>(root+"/orders",{method:"POST",json:data}),
  updateOrder:(id:number,data:unknown)=>apiRequest<FlowOrder>(root+"/orders/"+id,{method:"PATCH",json:data}),
  issue:(id:number,data:unknown)=>apiRequest<FlowOrder>(root+"/orders/"+id+"/issues",{method:"POST",json:data}),
  inspect:(id:number,data:unknown)=>apiRequest<FlowOrder>(root+"/orders/"+id+"/inspections",{method:"POST",json:data}),
  updateInspection:(id:number,inspectionId:number,data:unknown)=>apiRequest<FlowOrder>(root+`/orders/${id}/inspections/${inspectionId}`,{method:"PATCH",json:data}),
  createStockIn:(id:number,data:unknown)=>apiRequest<FlowOrder>(root+"/orders/"+id+"/stock-ins",{method:"POST",json:data}),
  cancelIssue:(id:number,entry:number,revision:number)=>apiRequest<FlowOrder>(root+`/orders/${id}/issues/${entry}/cancel`,{method:"POST",json:{expectedRevision:revision}}),
  cancelInspection:(id:number,entry:number,revision:number)=>apiRequest<FlowOrder>(root+`/orders/${id}/inspections/${entry}/cancel`,{method:"POST",json:{expectedRevision:revision}}),
  cancelStockIn:(id:number,entry:number,revision:number)=>apiRequest<FlowOrder>(root+`/orders/${id}/stock-ins/${entry}/cancel`,{method:"POST",json:{expectedRevision:revision}}),
  close:(id:number,revision:number,reason:string)=>apiRequest<FlowOrder>(root+`/orders/${id}/close`,{method:"POST",json:{expectedRevision:revision,reason}}),
  reopen:(id:number,revision:number)=>apiRequest<FlowOrder>(root+`/orders/${id}/reopen`,{method:"POST",json:{expectedRevision:revision}}),
  deleteOrder:(id:number,revision:number)=>apiRequest<{deleted:boolean}>(root+"/orders/"+id,{method:"DELETE",json:{expectedRevision:revision}}),
  groupedStock:(contractorId?:number,showAll=false)=>apiRequest<{items:{contractorId:number;contractorName:string;billingMethod:string;groups:{title:string;bomName:string|null;capacity:number|null;outputUnit:string|null;shortage:boolean;items:FlowStock[]}[]}[]}>(root+"/stock/groups"+params({contractorId,showAll})),
  issueSuggestion:(id:number)=>apiRequest<{items:{itemId:number;itemNo:string;itemName:string;unit:string;quantity:string}[]}>(root+`/orders/${id}/issue-suggestion`),
  consumptionPreview:(id:number,items:unknown[])=>apiRequest<{items:{itemId:number;itemNo:string;itemName:string;unit:string;quantity:string}[]}>(root+`/orders/${id}/consumption-preview`,{method:"POST",json:{items}}),
  stock:(contractorId?:number,showAll=false)=>apiRequest<{items:FlowStock[];stockRevision:number|null}>(root+"/stock"+params({contractorId,showAll})),
  history:(contractorId?:number)=>apiRequest<{items:Record<string,unknown>[]}>(root+"/stock/history"+params({contractorId})),
  stockEvent:(data:unknown)=>apiRequest<{items:FlowStock[];stockRevision:number|null}>(root+"/stock",{method:"POST",json:data}),
  statements:(contractorId?:number)=>apiRequest<{items:Statement[]}>(root+"/statements"+params({contractorId})),
  statement:(id:number)=>apiRequest<Statement>(root+"/statements/"+id),
  unbilled:(contractorId:number,month?:string)=>apiRequest<{items:Record<string,any>[]}>(root+"/statements/unbilled"+params({contractorId,month})),
  createStatement:(data:unknown)=>apiRequest<Statement>(root+"/statements",{method:"POST",json:data}),
  editStatement:(id:number,data:unknown)=>apiRequest<Statement>(root+"/statements/"+id,{method:"PATCH",json:data}),
  confirmStatement:(id:number,revision:number)=>apiRequest<Statement>(root+`/statements/${id}/confirm`,{method:"POST",json:{expectedRevision:revision}}),
  unconfirmStatement:(id:number,revision:number)=>apiRequest<Statement>(root+`/statements/${id}/unconfirm`,{method:"POST",json:{expectedRevision:revision}}),
  deleteStatement:(id:number,revision:number)=>apiRequest<{deleted:boolean}>(root+"/statements/"+id,{method:"DELETE",json:{expectedRevision:revision}}),
  addPayment:(id:number,data:unknown)=>apiRequest<Statement>(root+`/statements/${id}/payments`,{method:"POST",json:data}),
  deletePayment:(id:number,paymentId:number,revision:number)=>apiRequest<Statement>(root+`/statements/${id}/payments/${paymentId}`,{method:"DELETE",json:{expectedRevision:revision}})
};

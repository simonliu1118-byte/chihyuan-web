import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {build} from 'esbuild';
// V0.32.0 委外代工流程改版：收回驗收、入庫單、扣款、依入庫計價。
const bundle=async path=>import('data:text/javascript;base64,'+Buffer.from((await build({entryPoints:[path],bundle:true,write:false,platform:'node',format:'esm'})).outputFiles[0].text).toString('base64'));
const {OutsourcingFlowService}=await bundle('worker/outsourcing/flow-service.ts');
const math=await bundle('shared/outsourcing-flow.ts');
const at='2026-12-08T00:00:00.000Z',actor={actorMemberId:1,now:at,requestId:'t'};
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 for(const file of readdirSync(new URL('../migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 const db={prepare(query){let bind=[];const st=sql.prepare(query);const exec=()=>({results:st.all(...bind),meta:{}});
  return{bind(...p){bind=p;return this},async first(){return exec().results[0]??null},async all(){return exec()},async run(){return exec()},execute:exec}},
  async batch(stmts){sql.exec('BEGIN');try{const out=stmts.map(s=>s.execute());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 sql.prepare("INSERT INTO app_members(id,identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(1,'syn','9999','合成',1,?,?)").run(at,at);
 sql.prepare("INSERT INTO contractors(id,entity_type,display_name,created_at,updated_at) VALUES(1,'organization','合成廠商',?,?)").run(at,at);
 const item=sql.prepare("INSERT INTO items(id,item_no,name,base_unit,created_at,updated_at) VALUES(?,?,?,?,?,?)");
 item.run(1,'F1','成品','個',at,at);item.run(2,'M1','料件','個',at,at);
 sql.prepare("INSERT INTO item_unit_conversions(item_id,from_unit,quantity,to_unit) VALUES(1,'打',120000,'個')").run();
 sql.prepare("INSERT INTO bom_recipes(id,recipe_ref,finished_item_id,output_quantity,output_unit,is_active,created_at,updated_at) VALUES(1,'B1',1,10000,'個',1,?,?)").run(at,at);
 sql.prepare("INSERT INTO bom_components(bom_recipe_id,component_item_id,quantity,unit) VALUES(1,2,10000,'個')").run();
 // 100 元／打 = 8.3333 元／個
 sql.prepare("INSERT INTO contractor_pricing(contractor_id,item_id,pricing_unit,unit_price,updated_at) VALUES(1,1,'打',1000000,?)").run(at);
 return {sql,db,svc:new OutsourcingFlowService(db)};
}
async function order(f,{qty='1000',issue=true}={}){
 let o=await f.svc.createOrder({contractorId:1,orderDate:'2026-12-01',products:[{itemId:1,bomRecipeId:1,quantity:qty,unit:'個'}]},actor);
 if(issue)o=await f.svc.issue(o.id,{expectedRevision:o.revision,date:'2026-12-01',items:[{itemId:2,quantity:'5000',unit:'個'}]},actor);
 return o;
}
const line=(o,x)=>({orderProductId:o.products[0].id,unit:'個',...x});
const inspect=(f,o,x,stockIn)=>f.svc.createInspection(o.id,{expectedRevision:o.revision,date:'2026-12-02',items:[line(o,x)],...(stockIn?{stockIn}:{})},actor);
const stockIn=(f,o,x,date='2026-12-03')=>f.svc.createStockIn(o.id,{expectedRevision:o.revision,date,items:[x]},actor);
const material=f=>f.sql.prepare('SELECT COALESCE(SUM(quantity_delta),0) n FROM contractor_stock_movements WHERE item_id=2').get().n;
const rejects=(promise,field)=>assert.rejects(promise,e=>{assert.equal(e.name,'FieldValidationError');if(field)assert.ok(field in e.fields,JSON.stringify(e.fields));return true});
const yuan=n=>n*100;

test('inspection: 合格＋退回重做＋接收扣款 must equal 點收; 合格 defaults to 點收',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const o=await order(f);
 await rejects(inspect(f,o,{counted:'100',passed:'90',rework:'5',deducted:'4',deductionMode:'per_unit',deductionValue:'2'}),'counted');
 await rejects(inspect(f,o,{counted:'100',passed:'-1',rework:'101'}),'passed');
 await rejects(inspect(f,o,{counted:'100',deducted:'10'}),'deductionMode');
 await rejects(inspect(f,o,{counted:'100',deducted:'10',deductionMode:'percent',deductionValue:'101'}),'deductionValue');
 await rejects(inspect(f,o,{counted:'100',deducted:'10',deductionMode:'weird',deductionValue:'1'}),'deductionMode');
 await rejects(inspect(f,o,{counted:'0'}),'counted');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM outsourcing_inspections').get().n,0);
 const ok=await inspect(f,o,{counted:'100'});
 const it=ok.inspections[0].items[0];
 assert.equal(it.passed_qty,1000000);assert.equal(it.rework_qty,0);assert.equal(it.deducted_qty,0);assert.equal(it.deduction_mode,null);
 // 已發料才能驗收；已結案不能驗收
 const none=await order(f,{issue:false});
 await rejects(inspect(f,none,{counted:'1'}),'orderId');
});

test('partial stock-in: remaining per inspection item, numbered per day, consumption happens at stock-in',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const o=await order(f);
 const a=await inspect(f,o,{counted:'100'});
 assert.equal(material(f),50000000,'inspection alone consumes nothing');
 assert.equal(a.statusCode,'pending_stock_in');assert.deepEqual([...a.flags].sort(),['in_production','pending_stock_in']);
 assert.equal(a.products[0].pending_stock_in_quantity,1000000);assert.equal(a.products[0].stocked_quantity,0);
 const itemId=a.inspections[0].items[0].id;
 await rejects(stockIn(f,a,{inspectionItemId:itemId,passedQty:'101'}),'passedQty');
 await rejects(stockIn(f,a,{inspectionItemId:itemId,passedQty:'0'}),'passedQty');
 const s1=await stockIn(f,a,{inspectionItemId:itemId,passedQty:'60'});
 assert.equal(s1.createdStockIn.stock_in_ref,'MI20261203001');
 assert.equal(material(f),50000000-600000,'60 個 x BOM 1 = 60 consumed');
 assert.equal(s1.inspections[0].items[0].remaining_passed_qty,400000);
 assert.equal(s1.products[0].stocked_quantity,600000);assert.equal(s1.products[0].progress,6);
 await rejects(stockIn(f,s1,{inspectionItemId:itemId,passedQty:'41'}),'passedQty');
 const s2=await stockIn(f,s1,{inspectionItemId:itemId}); // defaults to the remaining 40
 assert.equal(s2.createdStockIn.stock_in_ref,'MI20261203002');
 assert.equal(s2.stockIns[0].items[0].passed_qty,400000);
 assert.equal(s2.inspections[0].items[0].remaining_passed_qty,0);
 assert.equal(s2.statusCode,'in_production');assert.equal(s2.products[0].stocked_quantity,1000000);
 assert.equal(material(f),50000000-1000000);
 await rejects(stockIn(f,s2,{inspectionItemId:itemId}),'passedQty');
 // a different day restarts the sequence
 const b=await inspect(f,s2,{counted:'10'});
 const s3=await stockIn(f,b,{inspectionItemId:b.inspections[0].items[0].id},'2026-12-09');
 assert.equal(s3.createdStockIn.stock_in_ref,'MI20261209001');
 // 直接入庫 is one atomic request: a bad stock-in rolls the inspection back too
 const before=f.sql.prepare('SELECT count(*) n FROM outsourcing_inspections').get().n;
 await rejects(f.svc.createInspection(s3.id,{expectedRevision:s3.revision,date:'2026-12-04',items:[line(s3,{counted:'5',bomRecipeId:2})],stockIn:{date:'2026-12-04'}},actor),'bomRecipeId');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM outsourcing_inspections').get().n,before);
});

test('order status: 已交齊 when stocked >= planned, 重做中 > 待入庫 > 生產中, 已結案 overrides',async t=>{
 const f=fixture();t.after(()=>f.sql.close());
 const pending=await order(f,{issue:false});assert.equal(pending.statusCode,'pending_issue');
 let o=await order(f,{qty:'100'});assert.equal(o.statusCode,'in_production');
 o=await inspect(f,o,{counted:'100',passed:'70',rework:'30'},{date:'2026-12-03'});
 // 70 stocked, 30 sent back for rework: reworking wins over in_production; nothing is waiting for stock-in
 assert.equal(o.statusCode,'reworking');assert.deepEqual([...o.flags].sort(),['in_production','reworking']);
 assert.equal(o.products[0].rework_quantity,300000);
 o=await inspect(f,o,{counted:'20',passed:'10',rework:'10'}); // 10 of this batch wait for stock-in AND 10 more go back
 assert.equal(o.statusCode,'reworking');assert.ok(o.flags.includes('pending_stock_in'));
 const list=(await f.svc.listOrders()).items.find(x=>x.id===o.id);
 const day=o.order_date;assert.ok(day);
 for(const [range,n] of [[{dateFrom:day,dateTo:day},1],[{dateFrom:'2999-01-01'},0],[{dateTo:'2000-01-01'},0]])assert.equal((await f.svc.listOrders(range)).items.filter(x=>x.id===o.id).length,n,'期間含起訖當日');
 assert.equal(list.statusCode,'reworking');assert.equal(list.products[0].rework_quantity,400000);
 // rework comes back: 40 returned, 36 passed, 4 deducted
 o=await f.svc.createInspection(o.id,{expectedRevision:o.revision,date:'2026-12-05',items:[line(o,{counted:'40',passed:'36',deducted:'4',deductionMode:'lump',deductionValue:'20',reworkReturned:'40'})]},actor);
 assert.equal(o.products[0].rework_quantity,0);
 // 重做回收 cannot exceed what is out
 await rejects(inspect(f,o,{counted:'1',reworkReturned:'1'}),'reworkReturned');
 assert.ok(o.flags.includes('pending_stock_in'));
 const items=o.inspections.flatMap(i=>i.items).filter(i=>i.remaining_passed_qty+i.remaining_deducted_qty>0);
 for(const i of items)o=await stockIn(f,o,{inspectionItemId:i.id});
 assert.equal(o.statusCode,'delivered');assert.equal(o.products[0].stocked_quantity,1200000,'over-delivery is allowed');
 const closed=await f.svc.setClosed(o.id,{expectedRevision:o.revision,reason:'完成'},actor);
 assert.equal(closed.statusCode,'closed');assert.deepEqual([...closed.flags],['closed']);
 const reopened=await f.svc.setClosed(o.id,{expectedRevision:closed.revision},actor,true);
 assert.equal(reopened.statusCode,'delivered');
});

test('rework tracking: returns are bounded by 重做中, and a batch others returned against cannot be cancelled',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let o=await order(f);
 o=await inspect(f,o,{counted:'100',passed:'80',rework:'20'});
 await rejects(inspect(f,o,{counted:'25',reworkReturned:'21'}),'reworkReturned');
 await rejects(inspect(f,o,{counted:'10',reworkReturned:'11'}),'reworkReturned');
 o=await inspect(f,o,{counted:'20',reworkReturned:'20'});
 assert.equal(o.products[0].rework_quantity,0);
 const first=o.inspections.find(i=>i.items[0].rework_qty>0);
 await rejects(f.svc.cancelInspection(o.id,first.id,{expectedRevision:o.revision},actor),'inspectionId');
 const second=o.inspections.find(i=>i.items[0].rework_returned_qty>0);
 const back=await f.svc.cancelInspection(o.id,second.id,{expectedRevision:o.revision},actor);
 assert.equal(back.products[0].rework_quantity,200000);
 const gone=await f.svc.cancelInspection(o.id,first.id,{expectedRevision:back.revision},actor);
 assert.equal(gone.products[0].rework_quantity,0);
});

test('deduction math: per-unit, percent (pay N% of unit price) and lump split with the remainder on the last stock-in',()=>{
 const {deductionAmountCents:d}=math;
 // per unit: 10 pieces x 5 yuan = 50 yuan
 assert.equal(d({mode:'per_unit',value:500,deductedQty:100000}),yuan(50));
 assert.equal(d({mode:'per_unit',value:250,deductedQty:30000}),yuan(8),'7.5 yuan rounds half up to whole yuan');
 // percent 80: pay 80% of 100 yuan x 3 = 300 -> deduct 60 yuan
 assert.equal(d({mode:'percent',value:80,deductedQty:30000,deductedPricingQty:30000,unitPrice:1000000}),yuan(60));
 assert.equal(d({mode:'percent',value:100,deductedQty:30000,deductedPricingQty:30000,unitPrice:1000000}),0);
 assert.equal(d({mode:'percent',value:0,deductedQty:30000,deductedPricingQty:30000,unitPrice:1000000}),yuan(300));
 assert.equal(d({mode:'percent',value:80,deductedQty:30000,deductedPricingQty:30000,unitPrice:null}),0);
 // lump 100 yuan over 3 pieces: 1 piece = 33.33 -> 33 yuan; the last stock-in takes the 67 left
 const total=30000,lump=yuan(100)-yuan(100)+10000;
 assert.equal(d({mode:'lump',value:lump,deductedQty:10000,totalDeductedQty:total,stockedDeductedQty:0,allocatedCents:0}),yuan(33));
 assert.equal(d({mode:'lump',value:lump,deductedQty:10000,totalDeductedQty:total,stockedDeductedQty:10000,allocatedCents:yuan(33)}),yuan(33));
 assert.equal(d({mode:'lump',value:lump,deductedQty:10000,totalDeductedQty:total,stockedDeductedQty:20000,allocatedCents:yuan(66)}),yuan(34));
 assert.equal(d({mode:'lump',value:lump,deductedQty:30000,totalDeductedQty:total,stockedDeductedQty:0,allocatedCents:0}),lump);
 assert.equal(d({mode:'per_unit',value:500,deductedQty:0}),0);
});

test('deduction through stock-ins: per unit, percent on the pricing unit, lump split across two stock-ins',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let o=await order(f);
 // per unit: 10 pieces x 5 yuan
 o=await inspect(f,o,{counted:'100',passed:'90',deducted:'10',deductionMode:'per_unit',deductionValue:'5',reason:'瑕疵'},{date:'2026-12-03'});
 let row=f.sql.prepare('SELECT passed_qty,deducted_qty,deduction_amount FROM outsourcing_stock_in_items').get();
 assert.equal(row.deducted_qty,100000);assert.equal(row.deduction_amount,yuan(50));
 // percent: 12 個 = 1 打 at 100 yuan, pay 80% -> deduct 20 yuan
 f.sql.exec('DELETE FROM outsourcing_stock_in_items;DELETE FROM contractor_stock_movements WHERE movement_type=\'consumption\';DELETE FROM outsourcing_stock_ins;DELETE FROM outsourcing_inspection_items;DELETE FROM outsourcing_inspections');
 o=await f.svc.detail(o.id);
 o=await inspect(f,o,{counted:'12',passed:'0',deducted:'12',deductionMode:'percent',deductionValue:'80%'},{date:'2026-12-03'});
 row=f.sql.prepare('SELECT deduction_amount FROM outsourcing_stock_in_items').get();
 assert.equal(row.deduction_amount,yuan(20));
 // lump 100 yuan over 10 pieces taken in two stock-ins (4 then 6)
 o=await inspect(f,o,{counted:'10',passed:'0',deducted:'10',deductionMode:'lump',deductionValue:'100'});
 const lump=o.inspections.find(i=>i.items[0].deduction_mode==='lump').items[0];
 o=await stockIn(f,o,{inspectionItemId:lump.id,passedQty:'0',deductedQty:'4'});
 o=await stockIn(f,o,{inspectionItemId:lump.id,passedQty:'0',deductedQty:'6'});
 const parts=f.sql.prepare('SELECT deduction_amount FROM outsourcing_stock_in_items WHERE inspection_item_id=? ORDER BY id').all(lump.id).map(r=>r.deduction_amount);
 assert.deepEqual(parts,[yuan(40),yuan(60)]);
 // percent needs a price: without one the stock-in is refused
 f.sql.exec('DELETE FROM contractor_pricing');
 const x=await inspect(f,o,{counted:'5',passed:'0',deducted:'5',deductionMode:'percent',deductionValue:'80'});
 const open=x.inspections.find(i=>i.items[0].remaining_deducted_qty>0).items[0];
 await rejects(stockIn(f,x,{inspectionItemId:open.id,passedQty:'0'}),'deductionValue');
});

test('stock-in cancel: consumption is reversed, referenced by a confirmed statement it is refused, drafts are released',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let o=await order(f);
 o=await inspect(f,o,{counted:'100',passed:'90',deducted:'10',deductionMode:'per_unit',deductionValue:'5'},{date:'2026-12-03',erpNo:'E1'});
 const sid=o.stockIns[0].id;
 assert.equal(material(f),50000000-1000000,'all 100 (passed + deducted) consumed at stock-in');
 let s=await f.svc.createStatement({contractorId:1,date:'2026-12-10'},actor);
 assert.equal(s.lines.length,1);assert.equal(s.lines[0].stock_in_ref,o.stockIns[0].stock_in_ref);
 // 100 個 at 100 yuan／打 = 833.33 yuan; the 50 yuan deduction is its own negative row
 assert.equal(s.lines[0].amount,83333);
 assert.equal(s.adjustments.length,1);assert.equal(s.adjustments[0].amount,-yuan(50));assert.equal(s.adjustments[0].source_stock_in_item_id,s.lines[0].stock_in_item_id);
 assert.equal(s.total_amount,yuan(783));
 // while the statement is a draft, cancelling the stock-in releases the line and its deduction row
 const before=s.revision;
 s=await f.svc.confirmStatement(s.id,{expectedRevision:s.revision},actor);
 await assert.rejects(f.svc.cancelStockIn(o.id,sid,{expectedRevision:o.revision},actor),e=>e.name==='FieldValidationError'&&'stockInId' in e.fields);
 assert.equal(f.sql.prepare('SELECT cancelled_at FROM outsourcing_stock_ins WHERE id=?').get(sid).cancelled_at,null);
 s=await f.svc.cancelStatementConfirmation(s.id,{expectedRevision:s.revision},actor);
 assert.ok(s.revision>before);
 const cancelled=await f.svc.cancelStockIn(o.id,sid,{expectedRevision:o.revision},actor);
 assert.equal(material(f),50000000,'reversal puts the material back');
 assert.equal(f.sql.prepare("SELECT count(*) n FROM contractor_stock_movements WHERE movement_type='reversal'").get().n,1);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM outsourcing_statement_lines').get().n,0);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM outsourcing_statement_adjustments').get().n,0);
 assert.equal(cancelled.inspections[0].items[0].remaining_passed_qty,900000);
 assert.equal(cancelled.statusCode,'pending_stock_in');
 // the inspection can be stocked again
 const again=await stockIn(f,cancelled,{inspectionItemId:cancelled.inspections[0].items[0].id});
 assert.equal(again.createdStockIn.stock_in_ref,'MI20261203002');
 assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_events WHERE action='outsourcing.stock_in_cancelled'").get().n,1);
});

test('statements pick stock-in items: monthly by stock-in date, no double use, deduction row can be edited but not dropped',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let o=await order(f);
 o=await inspect(f,o,{counted:'12',passed:'10',deducted:'2',deductionMode:'per_unit',deductionValue:'30'},{date:'2026-11-28'});
 o=await inspect(f,o,{counted:'12'},{date:'2026-12-02'});
 const un=await f.svc.unbilledStockIns(1);assert.equal(un.length,2);
 assert.equal((await f.svc.unbilledStockIns(1,'2026-12')).length,1);
 assert.equal(un[0].deduction_amount,yuan(60));
 const s=await f.svc.createStatement({contractorId:1,date:'2026-12-10',month:'2026-12'},actor);
 assert.equal(s.lines.length,1);assert.equal(s.adjustments.length,0);
 await rejects(f.svc.createStatement({contractorId:1,date:'2026-12-10',stockInItemIds:[s.lines[0].stock_in_item_id]},actor),'stockInItemIds');
 let t2=await f.svc.createStatement({contractorId:1,date:'2026-12-11',stockInItemIds:[un[0].stock_in_item_id]},actor);
 const found=async range=>(await f.svc.listStatements(range)).items.map(x=>x.id).sort();
 assert.deepEqual(await found({}),[s.id,t2.id].sort());
 assert.deepEqual(await found({dateFrom:'2026-12-11',dateTo:'2026-12-11'}),[s.id,t2.id].sort(),'月結看月份、單次看日期');
 assert.deepEqual(await found({dateFrom:'2026-12-12',dateTo:'2026-12-31'}),[s.id]);assert.deepEqual(await found({dateTo:'2026-11-30'}),[]);
 const auto=t2.adjustments[0],L=t2.lines.map(l=>({id:l.id,unitPrice:'10'}));
 assert.equal(auto.amount,-yuan(60));assert.match(auto.description,/扣款/);
 // edit the amount (a waiver) and add a manual row; omitting the automatic row keeps it
 t2=await f.svc.editStatement(t2.id,{expectedRevision:t2.revision,lines:L,adjustments:[{description:'扣款調整',amount:'-40',sourceStockInItemId:auto.source_stock_in_item_id},{description:'運費',amount:'-5'}]},actor);
 assert.deepEqual(t2.adjustments.map(a=>[a.description,a.amount,a.source_stock_in_item_id===null]).sort(),[['扣款調整',-yuan(40),false],['運費',-yuan(5),true]]);
 t2=await f.svc.editStatement(t2.id,{expectedRevision:t2.revision,lines:L,adjustments:[{description:'運費',amount:'-5'}]},actor);
 assert.equal(t2.adjustments.length,2,'automatic deduction row stays');
 await rejects(f.svc.editStatement(t2.id,{expectedRevision:t2.revision,lines:L,adjustments:[{description:'x',amount:'1',sourceStockInItemId:s.lines[0].stock_in_item_id}]},actor),'sourceStockInItemId');
});

test('edit an inspection: only the not-yet-stocked part can change',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let o=await order(f);
 o=await inspect(f,o,{counted:'100',passed:'90',deducted:'10',deductionMode:'per_unit',deductionValue:'5'});
 const insp=o.inspections[0],it=insp.items[0];
 const edit=(x,date='2026-12-02')=>f.svc.updateInspection(o.id,insp.id,{expectedRevision:o.revision,date,note:'改',items:[{id:it.id,...x}]},actor);
 // nothing stocked yet: everything may change
 o=await edit({counted:'120',passed:'100',rework:'10',deducted:'10',deductionMode:'percent',deductionValue:'70',unit:'個'});
 assert.equal(o.inspections[0].items[0].rework_qty,100000);assert.equal(o.inspections[0].items[0].deduction_mode,'percent');
 // stock part of it
 o=await stockIn(f,o,{inspectionItemId:it.id,passedQty:'60',deductedQty:'10'});
 await rejects(edit({counted:'110',passed:'50',rework:'10',deducted:'10',deductionMode:'percent',deductionValue:'70'}),'counted');
 await rejects(edit({counted:'120',passed:'100',rework:'10',deducted:'10',deductionMode:'per_unit',deductionValue:'5'}),'deductionMode');
 await rejects(f.svc.updateInspection(o.id,insp.id,{expectedRevision:o.revision,date:'2026-12-02',items:[]},actor),'items');
 // raising the unstocked part is fine
 o=await edit({counted:'130',passed:'110',rework:'10',deducted:'10',deductionMode:'percent',deductionValue:'70'},'2026-12-04');
 assert.equal(o.inspections[0].items[0].passed_qty,1100000);assert.equal(o.inspections[0].inspected_date,'2026-12-04');
 assert.equal(o.inspections[0].items[0].remaining_passed_qty,500000);
 // cancelling the stock-in frees the rest for editing again
 await rejects(f.svc.cancelInspection(o.id,insp.id,{expectedRevision:o.revision},actor),'inspectionId');
 o=await f.svc.cancelStockIn(o.id,o.stockIns[0].id,{expectedRevision:o.revision},actor);
 o=await edit({counted:'50',passed:'50'});
 assert.equal(o.inspections[0].items[0].counted_qty,500000);
 o=await f.svc.cancelInspection(o.id,insp.id,{expectedRevision:o.revision},actor);
 assert.ok(o.inspections[0].cancelled_at);assert.equal(o.products[0].counted_quantity,0);
 await rejects(f.svc.updateInspection(o.id,insp.id,{expectedRevision:o.revision,date:'2026-12-04',items:[{id:it.id,counted:'1'}]},actor),'inspectionId');
});

test('stale revisions are refused and an order with inspections cannot be edited or deleted',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const o=await order(f);
 const a=await inspect(f,o,{counted:'10'});
 await assert.rejects(inspect(f,o,{counted:'10'}),e=>e.status===409);
 await rejects(f.svc.updatePending(o.id,{expectedRevision:a.revision,contractorId:1,orderDate:'2026-12-01',products:[{itemId:1,quantity:'10',unit:'個'}]},actor),'orderId');
 await rejects(f.svc.deleteEmptyOrder(o.id,{expectedRevision:a.revision},actor),'orderId');
 await assert.rejects(stockIn(f,o,{inspectionItemId:a.inspections[0].items[0].id}),e=>e.status===409);
});

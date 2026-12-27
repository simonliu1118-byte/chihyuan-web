import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {build} from 'esbuild';
// V0.33.18 委外代工介面改版：協力廠商刪除／停用、電話 2、單價歷史（依生效日）、BOM 每個成品一份。
const bundle=async path=>import('data:text/javascript;base64,'+Buffer.from((await build({entryPoints:[path],bundle:true,write:false,platform:'node',format:'esm'})).outputFiles[0].text).toString('base64'));
const {ContractorService}=await bundle('worker/contractor/contractor-service.ts');
const {BomService}=await bundle('worker/bom/bom-service.ts');
const {OutsourcingFlowService}=await bundle('worker/outsourcing/flow-service.ts');
const list=await bundle('src/runtime/modules/outsourcing-order-list.ts');
const at='2026-12-08T00:00:00.000Z',ctx={actorMemberId:1,now:at,requestId:'t'};

function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 for(const file of readdirSync(new URL('../migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 const reads=/^\s*(select|with)\b|\breturning\b/i;
 const db={prepare(query){let bind=[];const st=sql.prepare(query);
  const exec=()=>{if(reads.test(query))return{results:st.all(...bind),meta:{changes:0}};const r=st.run(...bind);return{results:[],meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}};};
  return{bind(...p){bind=p;return this},async first(){return exec().results[0]??null},async all(){return exec()},async run(){return exec()},execute:exec}},
  async batch(stmts){sql.exec('BEGIN');try{const out=stmts.map(s=>s.execute());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 sql.prepare("INSERT INTO app_members(id,identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(1,'syn','9999','合成',1,?,?)").run(at,at);
 const item=sql.prepare("INSERT INTO items(id,item_no,name,base_unit,created_at,updated_at) VALUES(?,?,?,?,?,?)");
 item.run(1,'F1','成品一','個',at,at);item.run(2,'M1','料件','個',at,at);item.run(3,'F2','成品二','個',at,at);
 sql.prepare("INSERT INTO item_unit_conversions(item_id,from_unit,quantity,to_unit) VALUES(1,'打',120000,'個')").run();
 return {sql,db,contractors:new ContractorService(db),boms:new BomService(db),flow:new OutsourcingFlowService(db)};
}
const profile=(extra={})=>({entityType:'organization',displayName:'測試廠商',...extra});
const rejectsWith=(promise,code,status)=>assert.rejects(promise,e=>{assert.equal(e.code,code);if(status)assert.equal(e.status,status);return true});
const bomInput=(extra={})=>({finishedItemId:1,outputQuantity:'1',outputUnit:'個',components:[{itemId:2,quantity:'2',unit:'個'}],...extra});

test('contractor: phone2 is saved on create and update and comes back in list and detail',async t=>{
 const f=fixture();t.after(()=>f.sql.close());
 const created=await f.contractors.create(profile({phone:'0223456789',phone2:'0912345678'}),ctx);
 assert.equal(created.phone,'0223456789');assert.equal(created.phone2,'0912345678');
 assert.equal((await f.contractors.search({})).items[0].phone2,'0912345678');
 const updated=await f.contractors.update(created.id,{...profile({phone:'0223456789',phone2:null,isActive:true}),expectedRevision:created.revision},ctx);
 assert.equal(updated.phone2,null);assert.equal(updated.phone,'0223456789');
 const again=await f.contractors.update(created.id,{...profile({phone2:'0987654321'}),expectedRevision:updated.revision},ctx);
 assert.equal(again.phone2,'0987654321');
 assert.equal((await f.contractors.search({q:'0987'})).items.length,1,'phone 2 is searchable');
});

test('contractor: delete works only when never used; a used one answers 409 and can be disabled instead',async t=>{
 const f=fixture();t.after(()=>f.sql.close());
 const fresh=await f.contractors.create(profile({displayName:'沒用過'}),ctx);
 assert.equal(fresh.canDelete,true);
 await f.contractors.deleteNeverUsed(fresh.id,fresh.revision,ctx,true);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM contractors').get().n,0);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_events WHERE action='contractor.deleted'").get().n,1);

 const used=await f.contractors.create(profile({displayName:'有代工單'}),ctx);
 await f.flow.createOrder({contractorId:used.id,orderDate:'2026-12-01',products:[{itemId:1,quantity:'10',unit:'個'}]},ctx);
 const detail=await f.contractors.getDetail(used.id);
 assert.equal(detail.canDelete,false);
 await rejectsWith(f.contractors.deleteNeverUsed(used.id,detail.revision,ctx,true),'CONTRACTOR_IN_USE',409);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM contractors WHERE id=?').get(used.id).n,1,'nothing was deleted');
 await assert.rejects(f.contractors.deleteNeverUsed(used.id,detail.revision,ctx,true),/此廠商已有代工資料，無法刪除，可改為停用/);

 const disabled=await f.contractors.setActive(used.id,detail.revision,false,ctx);
 assert.equal(disabled.isActive,false);assert.equal(disabled.revision,detail.revision+1);
 const enabled=await f.contractors.setActive(used.id,disabled.revision,true,ctx);
 assert.equal(enabled.isActive,true);
 const actions=f.sql.prepare("SELECT action FROM audit_events WHERE entity_type='contractor' AND entity_key=? ORDER BY id").all(String(used.id)).map(r=>r.action);
 assert.deepEqual(actions,['contractor.disabled','contractor.enabled']);
 await rejectsWith(f.contractors.setActive(used.id,detail.revision,false,ctx),'CONTRACTOR_REVISION_CONFLICT',409);
});

test('contractor: every FK reference counts as used (statements, stock events, stock movements)',async t=>{
 const f=fixture();t.after(()=>f.sql.close());
 for(const [kind,insert] of [
  ['stock event',id=>f.sql.prepare("INSERT INTO contractor_stock_events(contractor_id,event_type,event_date,created_at,created_by) VALUES(?,'return','2026-12-01',?,1)").run(id,at)],
  ['stock movement',id=>f.sql.prepare("INSERT INTO contractor_stock_movements(contractor_id,item_id,movement_type,quantity_delta,occurred_at,created_at,operator_employee_id) VALUES(?,2,'issue',10000,'2026-12-01',?,1)").run(id,at)],
  ['statement',id=>f.sql.prepare("INSERT INTO outsourcing_statements(contractor_id,statement_date,created_at,created_by,updated_at,updated_by) VALUES(?,'2026-12-01',?,1,?,1)").run(id,at,at)],
 ]){
  const c=await f.contractors.create(profile({displayName:kind}),ctx);
  insert(c.id);
  const d=await f.contractors.getDetail(c.id);
  assert.equal(d.canDelete,false,kind);
  await rejectsWith(f.contractors.deleteNeverUsed(c.id,d.revision,ctx,true),'CONTRACTOR_IN_USE',409);
 }
});

test('price history: 調價 inserts history and mirrors the price effective today; future entries wait for their date',async t=>{
 const f=fixture();t.after(()=>f.sql.close());
 const c=await f.contractors.create(profile(),ctx);
 await f.contractors.adjustPrice(c.id,{itemId:1,effectiveDate:'2026-12-01',unitPrice:'100',pricingUnit:'打'},ctx);
 let d=await f.contractors.getDetail(c.id,'2026-12-08');
 assert.equal(d.pricing[0].unitPrice,'100');assert.equal(d.pricing[0].pricingUnit,'打');assert.equal(d.pricing[0].pricingUnitLabel,'打（12 個）');
 assert.equal(d.pricing[0].effectiveDate,'2026-12-01');assert.equal(d.pricing[0].olderCount,0);
 // a future-dated raise does not change today's price
 await f.contractors.adjustPrice(c.id,{itemId:1,effectiveDate:'2026-12-20',unitPrice:'110',pricingUnit:'打',note:'原料漲價'},ctx);
 d=await f.contractors.getDetail(c.id,'2026-12-08');
 assert.equal(d.pricing[0].unitPrice,'100');assert.equal(d.pricing[0].upcomingCount,1);
 assert.equal(f.sql.prepare('SELECT unit_price FROM contractor_pricing WHERE contractor_id=?').get(c.id).unit_price,1000000,'contractor_pricing still mirrors today');
 // ...but it is the price once its date arrives
 d=await f.contractors.getDetail(c.id,'2026-12-20');
 assert.equal(d.pricing[0].unitPrice,'110');assert.equal(d.pricing[0].effectiveDate,'2026-12-20');assert.equal(d.pricing[0].olderCount,1);assert.equal(d.pricing[0].upcomingCount,0);
 // a back-dated entry becomes history, never the current price
 await f.contractors.adjustPrice(c.id,{itemId:1,effectiveDate:'2026-06-01',unitPrice:'95',pricingUnit:'打'},ctx);
 d=await f.contractors.getDetail(c.id,'2026-12-08');
 assert.equal(d.pricing[0].unitPrice,'100');assert.equal(d.pricing[0].olderCount,1);
 const history=await f.contractors.priceHistory(c.id,1,'2026-12-08');
 assert.deepEqual(history.map(h=>h.effectiveDate),['2026-12-20','2026-12-01','2026-06-01']);
 assert.deepEqual(history.map(h=>h.unitPrice),['110','100','95']);
 assert.equal(history[0].note,'原料漲價');assert.deepEqual(history.map(h=>h.isCurrent),[false,true,false]);
 // same date twice, bad unit, unknown item
 await rejectsWith(f.contractors.adjustPrice(c.id,{itemId:1,effectiveDate:'2026-12-01',unitPrice:'120',pricingUnit:'打'},ctx),'CONTRACTOR_PRICE_DATE_CONFLICT',409);
 await rejectsWith(f.contractors.adjustPrice(c.id,{itemId:1,effectiveDate:'2026-12-02',unitPrice:'1',pricingUnit:'箱'},ctx),'CONTRACTOR_PRICE_UNIT_INVALID',422);
 await assert.rejects(f.contractors.adjustPrice(c.id,{itemId:1,effectiveDate:'2026/12/02',unitPrice:'1',pricingUnit:'打'},ctx),e=>e.name==='FieldValidationError'&&'effectiveDate' in e.fields);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_events WHERE action='contractor_price.adjusted'").get().n,3);
});

test('price history: migration seeds a history row from each current price; deleting an unused contractor removes it',async t=>{
 const f=fixture();t.after(()=>f.sql.close());
 const c=await f.contractors.create(profile(),ctx);
 await f.contractors.adjustPrice(c.id,{itemId:1,effectiveDate:'2026-12-01',unitPrice:'8.5',pricingUnit:'個'},ctx);
 const d=await f.contractors.getDetail(c.id);
 await f.contractors.deleteNeverUsed(c.id,d.revision,ctx,true);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM contractor_price_history').get().n,0);
 // the seed statement of migration 0099, run on a pre-existing price
 const g=fixture();t.after(()=>g.sql.close());
 const k=await g.contractors.create(profile(),ctx);
 g.sql.prepare("INSERT INTO contractor_pricing(contractor_id,item_id,pricing_unit,unit_price,updated_at,updated_by) VALUES(?,1,'打',1000000,'2026-11-03T08:00:00.000Z',1)").run(k.id);
 g.sql.exec(readFileSync(new URL('../migrations/0099_outsourcing_master_redesign.sql',import.meta.url),'utf8').split('\n').filter(l=>/^INSERT INTO contractor_price_history/.test(l)||/^SELECT contractor_id/.test(l)).join('\n'));
 const row=g.sql.prepare('SELECT * FROM contractor_price_history').get();
 assert.equal(row.effective_date,'2026-11-03');assert.equal(row.unit_price,1000000);assert.equal(row.pricing_unit,'打');
});

test('stock-in snapshots the price effective on the stock-in date; stocked records never change',async t=>{
 const f=fixture();t.after(()=>f.sql.close());
 const c=await f.contractors.create(profile(),ctx);
 f.sql.prepare("INSERT INTO bom_recipes(id,recipe_ref,finished_item_id,output_quantity,output_unit,is_active,created_at,updated_at) VALUES(1,'F1',1,10000,'個',1,?,?)").run(at,at);
 f.sql.prepare("INSERT INTO bom_components(bom_recipe_id,component_item_id,quantity,unit) VALUES(1,2,10000,'個')").run();
 await f.contractors.adjustPrice(c.id,{itemId:1,effectiveDate:'2026-11-01',unitPrice:'100',pricingUnit:'打'},ctx);
 await f.contractors.adjustPrice(c.id,{itemId:1,effectiveDate:'2026-12-10',unitPrice:'120',pricingUnit:'打'},ctx);
 let o=await f.flow.createOrder({contractorId:c.id,orderDate:'2026-12-01',products:[{itemId:1,bomRecipeId:1,quantity:'100',unit:'個'}]},ctx);
 o=await f.flow.issue(o.id,{expectedRevision:o.revision,date:'2026-12-01',items:[{itemId:2,quantity:'500',unit:'個'}]},ctx);
 o=await f.flow.createInspection(o.id,{expectedRevision:o.revision,date:'2026-12-05',items:[{orderProductId:o.products[0].id,unit:'個',counted:'100'}]},ctx);
 const inspectionItem=o.inspections[0].items[0].id;
 // stocked in before the raise takes effect -> the old price
 o=await f.flow.createStockIn(o.id,{expectedRevision:o.revision,date:'2026-12-09',items:[{inspectionItemId:inspectionItem,passedQty:'40'}]},ctx);
 // stocked in on the day the raise takes effect -> the new price
 o=await f.flow.createStockIn(o.id,{expectedRevision:o.revision,date:'2026-12-10',items:[{inspectionItemId:inspectionItem,passedQty:'60'}]},ctx);
 const rows=f.sql.prepare('SELECT unit_price,pricing_unit,passed_qty FROM outsourcing_stock_in_items ORDER BY id').all();
 assert.deepEqual(rows.map(r=>r.unit_price),[1000000,1200000]);assert.deepEqual(rows.map(r=>r.pricing_unit),['打','打']);
 // a later raise never touches the stocked-in snapshots
 await f.contractors.adjustPrice(c.id,{itemId:1,effectiveDate:'2026-12-08',unitPrice:'999',pricingUnit:'打'},ctx);
 assert.deepEqual(f.sql.prepare('SELECT unit_price FROM outsourcing_stock_in_items ORDER BY id').all().map(r=>r.unit_price),[1000000,1200000]);
 // stocked in before the first price's date -> the first price applies retroactively (stock in first, price later)
 let p=await f.flow.createOrder({contractorId:c.id,orderDate:'2026-10-01',products:[{itemId:1,quantity:'10',unit:'個'}]},ctx);
 p=await f.flow.issue(p.id,{expectedRevision:p.revision,date:'2026-10-01',items:[{itemId:2,quantity:'5',unit:'個'}]},ctx);
 p=await f.flow.createInspection(p.id,{expectedRevision:p.revision,date:'2026-10-02',items:[{orderProductId:p.products[0].id,unit:'個',counted:'10'}]},ctx);
 await f.flow.createStockIn(p.id,{expectedRevision:p.revision,date:'2026-10-03',items:[{inspectionItemId:p.inspections[0].items[0].id}]},ctx);
 assert.equal(f.sql.prepare('SELECT unit_price FROM outsourcing_stock_in_items ORDER BY id DESC LIMIT 1').get().unit_price,1000000);
});

test('BOM: one per finished item, recipe_ref follows the item no, 成品 change re-checks uniqueness',async t=>{
 const f=fixture();t.after(()=>f.sql.close());
 const a=await f.boms.create(bomInput(),ctx);
 assert.equal(a.recipeRef,'F1');assert.equal(a.canDelete,true);
 await rejectsWith(f.boms.create(bomInput({recipeRef:'換個代號'}),ctx),'BOM_ITEM_CONFLICT',409);
 assert.throws(()=>f.sql.prepare("INSERT INTO bom_recipes(recipe_ref,finished_item_id,output_quantity,output_unit,created_at,updated_at) VALUES('X',1,10000,'個',?,?)").run(at,at),/UNIQUE/);
 const b=await f.boms.create(bomInput({finishedItemId:3,recipeRef:'ignored'}),ctx);
 assert.equal(b.recipeRef,'F2','a client-supplied recipeRef is ignored');
 await rejectsWith(f.boms.update(b.id,{...bomInput({finishedItemId:1}),expectedRevision:b.revision},ctx),'BOM_ITEM_CONFLICT',409);
 const moved=await f.boms.update(a.id,{...bomInput({outputQuantity:'2'}),expectedRevision:a.revision},ctx);
 assert.equal(moved.outputQuantity,'2');assert.equal(moved.recipeRef,'F1');
});

test('BOM: delete only when never used; a used one answers 409 and can be disabled instead (audited)',async t=>{
 const f=fixture();t.after(()=>f.sql.close());
 const fresh=await f.boms.create(bomInput({finishedItemId:3}),ctx);
 await f.boms.deleteNeverUsed(fresh.id,fresh.revision,ctx);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bom_recipes').get().n,0);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bom_components').get().n,0);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_events WHERE action='bom.deleted'").get().n,1);

 const used=await f.boms.create(bomInput(),ctx);
 const c=await f.contractors.create(profile(),ctx);
 await f.flow.createOrder({contractorId:c.id,orderDate:'2026-12-01',products:[{itemId:1,bomRecipeId:used.id,quantity:'10',unit:'個'}]},ctx);
 const detail=await f.boms.getDetail(used.id);
 assert.equal(detail.canDelete,false);
 await rejectsWith(f.boms.deleteNeverUsed(used.id,detail.revision,ctx),'BOM_IN_USE',409);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bom_recipes').get().n,1);
 const off=await f.boms.setActive(used.id,detail.revision,false,ctx);
 assert.equal(off.isActive,false);
 const on=await f.boms.setActive(used.id,off.revision,true,ctx);
 assert.equal(on.isActive,true);
 assert.deepEqual(f.sql.prepare("SELECT action FROM audit_events WHERE entity_type='bom_recipe' ORDER BY id").all().map(r=>r.action).filter(x=>/disabled|enabled/.test(x)),['bom.disabled','bom.enabled']);
 await rejectsWith(f.boms.setActive(used.id,detail.revision,false,ctx),'BOM_REVISION_CONFLICT',409);
});

test('order list: default filter is 未結案; 全部 and each status filter; same-day rows are told apart by the first item',()=>{
 const row=(over)=>({outsourcing_ref:'M1',contractor_id:1,contractor_name_snapshot:'王小姐',order_date:'2026-12-01',statusCode:'in_production',flags:['in_production'],products:[{item_name:'拔罐杯組（大）'}],...over});
 const rows=[row({}),row({outsourcing_ref:'M2',products:[{item_name:'艾灸盒'}],statusCode:'pending_issue',flags:['pending_issue']}),
  row({outsourcing_ref:'M3',contractor_id:2,contractor_name_snapshot:'林師傅',order_date:'2026-11-01',statusCode:'closed',flags:['closed']}),
  row({outsourcing_ref:'M4',contractor_id:2,contractor_name_snapshot:'林師傅',order_date:'2026-12-02',statusCode:'reworking',flags:['in_production','reworking']})];
 assert.deepEqual(rows.filter(r=>list.orderMatchesFilter(r,'open')).map(r=>r.outsourcing_ref),['M1','M2','M4']);
 assert.equal(rows.filter(r=>list.orderMatchesFilter(r,'all')).length,4);
 assert.deepEqual(rows.filter(r=>list.orderMatchesFilter(r,'open',['closed'])).map(r=>r.outsourcing_ref),['M3']);
 assert.deepEqual(rows.filter(r=>list.orderMatchesFilter(r,'all',['reworking'])).map(r=>r.outsourcing_ref),['M4']);
 assert.deepEqual(rows.filter(r=>list.orderMatchesFilter(r,'open',['closed','reworking'])).map(r=>r.outsourcing_ref).sort(),['M3','M4']);
 assert.deepEqual(list.orderFilterCounts(rows),{in_production:2,pending_issue:1,closed:1,reworking:1});
 assert.equal(list.orderRowName(rows,rows[0]),'王小姐(拔罐杯組（大）)');assert.equal(list.orderRowName(rows,rows[1]),'王小姐(艾灸盒)');
 assert.equal(list.orderRowName(rows,rows[3]),'林師傅','a unique date+contractor shows only the contractor');
 assert.ok(list.orderMatchesSearch(rows[0],'M1'),'the order number is still searchable');assert.ok(!list.orderMatchesSearch(rows[0],'M9'));
});

test('UI source: five tabs, no 基本資料 tab, order number kept in the detail header only',()=>{
 const page=readFileSync(new URL('../src/runtime/modules/OutsourcingOperationalPage.tsx',import.meta.url),'utf8');
 const view=readFileSync(new URL('../src/runtime/modules/OutsourcingFlowView.tsx',import.meta.url),'utf8');
 assert.match(page,/\{key:"orders",label:"代工單"\},\{key:"statements",label:"對帳付款"\},\{key:"stock",label:"代工庫存"\}/);
 assert.match(page,/\{key:"contractors",label:"協力廠商"\},\{key:"boms",label:"BOM"\}/);
 assert.doesNotMatch(page,/基本資料|SegmentedControl/);
 assert.doesNotMatch(page,/row\.outsourcing_ref\}/,'the list rows no longer show the order number');
 assert.match(view,/formatDate\(order\.order_date\)\} 開單 · \{order\.outsourcing_ref\}/);
});

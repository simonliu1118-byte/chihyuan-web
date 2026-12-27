import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
async function compiled(path){const r=await build({entryPoints:[path],bundle:true,write:false,platform:'node',format:'esm'});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64'))}
const {calculateItemMargin}=await compiled('worker/item/item-margin-service.ts');
const {handleBusinessApiRoute}=await compiled('worker/http/business-api-routes.ts');
const {ItemService}=await compiled('worker/item/item-service.ts');
const {ItemPersistence}=await compiled('worker/item/item-persistence.ts');
const {normalizeUpdateItemRequest}=await compiled('worker/item/item-validation.ts');
const backup=await compiled('scripts/test-support/portable-backup.ts');
const input={itemNo:'TEST-MARGIN',name:'合成商品',baseUnit:'個',cost:'100',costTaxMode:'exclusive',storePrice:'210',clinicPrice:'180',
 wholesalePrices:[{condition:'300個以上',unit:'個',price:'160',sortOrder:0},{unit:'盒',price:'1260',sortOrder:1}],onlinePrices:[{platformId:1,price:'220'}],
 unitConversions:[{fromUnit:'盒',quantity:'6',toUnit:'個',sortOrder:0}]};
const item={...input,id:1,revision:1,unitConversions:input.unitConversions};
const now='2026-11-14T04:00:00Z',context={actorMemberId:1,now};

test('three tax modes separate payment and net cost; channel and unit interpretations use exact fractions',()=>{
 for(const [mode,payment,tax,cost] of [['inclusive','100.00','4.76','95.24'],['exclusive','105.00','5.00','100.00'],['no_tax','100.00','0.00','100.00']]){
  const result=calculateItemMargin({...item,costTaxMode:mode});assert.equal(result.payment,payment);assert.equal(result.inputTax,tax);assert.equal(result.netCost,cost);
 }
 const r=calculateItemMargin(item);assert.equal(r.rows[0].inclusive.grossMarginPercent,'50.00');assert.equal(r.rows[0].exclusive,null);
 assert.equal(r.rows[1].exclusive.grossMarginPercent,'44.44');assert.equal(r.rows[1].inclusive.grossMarginPercent,'41.67');
 assert.equal(r.rows[2].exclusive.grossMarginPercent,'37.50');assert.equal(r.rows[2].inclusive.grossMarginPercent,'34.38');
 assert.equal(r.rows[3].netCost,'600.00');assert.equal(r.rows[3].exclusive.grossMarginPercent,'52.38');assert.equal(r.rows[3].inclusive.grossMarginPercent,'50.00');
 assert.equal(r.rows.some(row=>row.channel==='online'),false);
 const exact=calculateItemMargin({...item,costTaxMode:'inclusive',storePrice:'100'});assert.equal(exact.rows[0].inclusive.grossProfit,'0.00');
});
test('missing data is local to the row, legacy chained conversions work, zero and negative remain meaningful',()=>{
 assert.equal(calculateItemMargin({...item,costTaxMode:null}).rows[0].inclusive,null);
 assert.equal(calculateItemMargin({...item,cost:null}).costStatus,'待補成本');
 const missingWholesale=calculateItemMargin({...item,wholesalePrices:[]});assert.equal(missingWholesale.rows[2].status,'未設定售價');
 const empty=calculateItemMargin({...item,storePrice:null});assert.equal(empty.rows[0].status,'未設定售價');assert.ok(empty.rows[1].inclusive);
 const noPath=calculateItemMargin({...item,unitConversions:[]});assert.equal(noPath.rows[3].status,'待補單位換算');assert.ok(noPath.rows[0].inclusive);
 const chain=calculateItemMargin({...item,unitConversions:[{fromUnit:'盒',quantity:'2',toUnit:'袋'},{fromUnit:'袋',quantity:'3',toUnit:'個'}]});assert.equal(chain.rows[3].netCost,'600.00');
 const zero=calculateItemMargin({...item,storePrice:'0'}).rows[0].inclusive;assert.equal(zero.grossProfit,'-100.00');assert.equal(zero.grossMarginPercent,null);assert.equal(zero.negative,true);
 assert.equal(calculateItemMargin({...item,cost:'0'}).rows[0].inclusive.grossMarginPercent,'100.00');
 assert.equal(calculateItemMargin({...item,storePrice:'52.5'}).rows[0].inclusive.grossMarginPercent,'-100.00');
});

test('item API reads ERP standard cost, enforces permissions and keeps website revision and audit atomic',async()=>{
 const f=botCenterFixture();try{
 const call=async(path,method='GET',json,cookie=true)=>{
  const response=await handleBusinessApiRoute(new Request('https://test.invalid/api/business/items'+path,{method,headers:{...(cookie?{cookie:'cyweb_identity_session=cyid_'+'a'.repeat(64)}:{}),'content-type':'application/json'},body:json===undefined?undefined:JSON.stringify(json)}),f.env,'margin-test');
  return {status:response.status,body:await response.json()};
 };
 assert.equal((await call('','POST',input)).status,403);
 const {id}=await new ItemService(f.db).create(input,context);
 f.sql.prepare("UPDATE items SET erp_profile_json=? WHERE id=?").run(JSON.stringify({version:1,fields:{"標準進價":"100"}}),id);
 for(const mode of [null,'none',''])assert.equal((await call('/'+id,'PATCH',{costTaxMode:mode,expectedRevision:1})).status,422);
 const r=await call('/'+id+'/margin?cost=0&storePrice=999');assert.equal(r.status,200);assert.equal(r.body.data.rows[0].inclusive.grossMarginPercent,'50.00');
 assert.equal((await call('/'+id+'/margin','GET',undefined,false)).status,401);
 const before=f.sql.prepare('SELECT * FROM items').all();await call('/'+id+'/margin');assert.deepEqual(f.sql.prepare('SELECT * FROM items').all(),before);
 assert.equal((await call('/'+id,'PATCH',{costTaxMode:'no_tax',expectedRevision:1})).status,200);
 assert.equal((await call('/'+id,'PATCH',{clinicPrice:'225',expectedRevision:1})).status,409);
 const stale=normalizeUpdateItemRequest({...input,cost:'999',expectedRevision:1,onlinePrices:[]});
 assert.equal(await new ItemPersistence(f.db).update(id,stale,context),false);
 assert.equal(f.sql.prepare('SELECT cost FROM items').get().cost,1000000);
 assert.equal(f.sql.prepare('SELECT price FROM item_online_prices').get().price,2200000);
 assert.ok(f.sql.prepare("SELECT before_json,after_json FROM audit_events WHERE after_json LIKE '%no_tax%'").get());
 }finally{f.sql.close()}
 const denied=botCenterFixture('USER',false);try{
 denied.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,'DEFECTS',1,?,1)").run(now);
 const response=await handleBusinessApiRoute(new Request('https://test.invalid/api/business/items/1/margin',{headers:{cookie:'cyweb_identity_session=cyid_'+'a'.repeat(64)}}),denied.env,'denied');assert.equal(response.status,403);
 }finally{denied.sql.close()}
});

test('0069 preserves references, prices, triggers, and explicit taxes; old none becomes pending',()=>{
 const sql=new DatabaseSync(':memory:');try{
 sql.exec('PRAGMA foreign_keys=ON');const files=readdirSync('migrations').filter(x=>x.endsWith('.sql')).sort();
 for(const file of files.filter(x=>x<'0069'))sql.exec(readFileSync('migrations/'+file,'utf8'));
 sql.exec("INSERT INTO items(id,item_no,name,base_unit,cost,cost_tax_mode,store_price,created_at,updated_at) VALUES(1,'A','合成','個',1000000,'none',2100000,'t','t'),(2,'B','明確','個',1000000,'inclusive',2100000,'t','t')");
 sql.exec("INSERT INTO item_unit_conversions(item_id,from_unit,quantity,to_unit) VALUES(1,'盒',60000,'個'); INSERT INTO item_wholesale_prices(item_id,unit,price) VALUES(1,'盒',12600000); INSERT INTO item_online_prices(item_id,platform_id,price) VALUES(1,1,2200000)");
 const tables=['item_unit_conversions','item_wholesale_prices','item_online_prices'];const rows=tables.map(t=>sql.prepare('SELECT * FROM '+t).all());
 const structures=sql.prepare("SELECT name FROM sqlite_schema WHERE type IN ('index','trigger') ORDER BY name").all();
 sql.exec(readFileSync('migrations/0069_item_cost_tax_modes.sql','utf8'));
 assert.equal(sql.prepare('SELECT cost_tax_mode FROM items WHERE id=1').get().cost_tax_mode,null);assert.equal(sql.prepare('SELECT cost_tax_mode FROM items WHERE id=2').get().cost_tax_mode,'inclusive');
 for(const [i,t]of tables.entries())assert.deepEqual(sql.prepare('SELECT * FROM '+t).all(),rows[i]);
 assert.deepEqual(sql.prepare("SELECT name FROM sqlite_schema WHERE type IN ('index','trigger') ORDER BY name").all(),structures);
 assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(),[]);
 assert.throws(()=>sql.exec("UPDATE items SET cost_tax_mode='none'"),/CHECK/);sql.exec("UPDATE items SET cost_tax_mode='no_tax' WHERE id=1");
 }finally{sql.close()}
});

test('old backup none restores as pending, new no_tax roundtrips without changing any price',async()=>{
 const source=botCenterFixture(),target=botCenterFixture('SUPER_ADMIN',false,{seedMember:false}),oldTarget=botCenterFixture('SUPER_ADMIN',false,{seedMember:false});
 try{
 await new ItemService(source.db).create({...input,costTaxMode:'no_tax'},context);
 const bundle=await backup.exportPortableBackup(source.db,{workspaceScope:'synthetic',appVersion:'0.19.0'});
 await backup.restoreIntoEmptyDatabase(target.db,bundle,'synthetic');assert.equal(target.sql.prepare('SELECT cost_tax_mode FROM items').get().cost_tax_mode,'no_tax');
 const manifest=JSON.parse(Buffer.from(bundle.manifestBytes)),data=JSON.parse(Buffer.from(bundle.dataBytes));manifest.schemaMigration='0068_bot_revisions';
 const col=data.tables.items.columns.indexOf('cost_tax_mode');data.tables.items.rows[0][col]='none';const bytes=Buffer.from(JSON.stringify(data));
 manifest.dataByteLength=bytes.length;manifest.dataSha256=createHash('sha256').update(bytes).digest('hex');
 await backup.restoreIntoEmptyDatabase(oldTarget.db,{manifestBytes:Buffer.from(JSON.stringify(manifest)),dataBytes:bytes},'synthetic');
 assert.equal(oldTarget.sql.prepare('SELECT cost_tax_mode FROM items').get().cost_tax_mode,null);
 assert.deepEqual(oldTarget.sql.prepare('SELECT * FROM item_online_prices').all(),source.sql.prepare('SELECT * FROM item_online_prices').all());
 }finally{source.sql.close();target.sql.close();oldTarget.sql.close()}
});

test('ITEMS alone masks cost on every item response, denies margin/cost writes, and preserves hidden cost on ordinary edits',async()=>{
 for (const role of ['USER','ADMIN']) {
 const f=botCenterFixture(role);try {
  await new ItemService(f.db).create(input,context);
  f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,'ITEMS',1,?,1)").run(now);
  const call=async(path,method='GET',json)=>{
   const response=await handleBusinessApiRoute(new Request('https://test.invalid/api/business/items'+path,{method,headers:{cookie:'cyweb_identity_session=cyid_'+'a'.repeat(64),'content-type':'application/json'},body:json===undefined?undefined:JSON.stringify(json)}),f.env,'cost-grant');
   return {status:response.status,body:await response.json()};
  };
  for(const path of ['', '/1']) {const r=await call(path);assert.equal(r.status,200);const item=path?r.body.data:r.body.data.items[0];assert.equal(item.cost,null);assert.equal(item.costTaxMode,null);}
  assert.equal((await call('/1/margin')).status,403);
  assert.equal((await call('/1','PATCH',{...input,expectedRevision:1})).status,403);
  f.sql.prepare("UPDATE items SET erp_profile_json=? WHERE id=1").run(JSON.stringify({version:1,fields:{"標準進價":"100"}}));
  const updated=await call('/1','PATCH',{notes:'只改備註',expectedRevision:1});assert.equal(updated.status,200);assert.equal(updated.body.data.cost,null);
  assert.equal(f.sql.prepare('SELECT cost FROM items').get().cost,1000000);assert.equal(f.sql.prepare('SELECT cost_tax_mode FROM items').get().cost_tax_mode,'exclusive');
  assert.equal((await call('/1/number','POST',{newItemNo:'MASKED-NEW',expectedRevision:2})).status,403);
  f.sql.prepare("UPDATE items SET cost_tax_mode=NULL WHERE id=1").run();
  assert.equal((await call('/1','PATCH',{expectedRevision:2,clinicPrice:'212'})).status,200);assert.equal(f.sql.prepare('SELECT cost_tax_mode FROM items').get().cost_tax_mode,null);
  f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,'ITEMS_COST_MARGIN',1,?,1)").run(now);
  assert.equal((await call('/1/margin')).status,403);
  f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,'ERP_ITEM_COST',1,?,1)").run(now);
  assert.equal((await call('/1/margin')).status,200);assert.equal((await call('/1')).body.data.cost,'100');
  assert.equal((await call('/1','PATCH',{costTaxMode:'no_tax',expectedRevision:3})).status,200);
  assert.ok((await call('/1/price-history')).body.data.some(row=>row.after['成本稅別']==='no_tax'));
  f.sql.prepare("UPDATE app_member_module_access SET enabled=0 WHERE module_code='ITEMS_COST_MARGIN'").run();
  f.sql.prepare("UPDATE app_member_module_access SET enabled=0 WHERE module_code='ERP_ITEM_COST'").run();
  for(const row of (await call('/1/price-history')).body.data) for(const fields of [row.before,row.after]) {assert.equal(fields['成本'],undefined);assert.equal(fields['成本稅別'],undefined);}assert.equal((await call('/1/margin')).status,403);
  const {AuditService}=await compiled('worker/audit/audit-service.ts');
  assert.equal((await new AuditService(f.db).listDetailedPage({entityType:'item',q:'no_tax',includeItemCosts:false})).events.length,0);
  assert.ok((await new AuditService(f.db).listDetailedPage({entityType:'item',q:'no_tax',includeItemCosts:true})).events.length);
  f.sql.prepare("UPDATE app_member_module_access SET enabled=1 WHERE module_code='ITEMS_COST_MARGIN'").run();
  f.sql.prepare("UPDATE app_member_module_access SET enabled=0 WHERE module_code='ITEMS'").run();
  assert.equal((await call('/1/margin')).status,403);
 }finally{f.sql.close()}
 }
});

test('V0.33.39 wholesale condition/unit: base-unit row calculates margin, label parts come from condition, validation keeps condition and rejects duplicates',()=>{
 const base={...item,wholesalePrices:[{condition:'300個以上',unit:'個',price:'160',sortOrder:0},{condition:'',unit:'盒',price:'1260',sortOrder:1}]};
 const r=calculateItemMargin(base);
 assert.equal(r.rows[2].status,null,'基本單位批發列不再是待補單位換算');assert.ok(r.rows[2].exclusive&&r.rows[2].inclusive);
 assert.equal(r.rows[2].condition,'300個以上');assert.equal(r.rows[2].unit,'個');assert.equal(r.rows[3].condition,undefined);assert.equal(r.rows[3].netCost,'600.00');
 // 舊資料：條件文字塞在 unit，單位無法換算 → 仍是待補單位換算（遷移會把它搬到 condition）
 assert.equal(calculateItemMargin({...item,wholesalePrices:[{condition:'',unit:'300個以上',price:'160',sortOrder:0}]}).rows[2].status,'待補單位換算');
 const ok=normalizeUpdateItemRequest({...input,expectedRevision:1,wholesalePrices:[{condition:' 300個以上 ',unit:'個',price:'95'},{unit:'個',price:'90'}]});
 assert.deepEqual(ok.wholesalePrices,[{condition:'300個以上',unit:'個',priceScaled4:950000,sortOrder:0},{condition:'',unit:'個',priceScaled4:900000,sortOrder:1}]);
 assert.throws(()=>normalizeUpdateItemRequest({...input,expectedRevision:1,wholesalePrices:[{condition:'A',unit:'個',price:'95'},{condition:'A',unit:'個',price:'90'}]}),e=>JSON.stringify(e.fields??e.errors??e).includes('不可重複'));
 assert.throws(()=>normalizeUpdateItemRequest({...input,expectedRevision:1,wholesalePrices:[{condition:'x'.repeat(201),unit:'個',price:'95'}]}),e=>JSON.stringify(e.fields??e.errors??e).includes('200'));
});

test('0107 moves wholesale text that is not a real unit into condition and sets the base unit; real units stay',()=>{
 const sql=new DatabaseSync(':memory:');try{
 sql.exec('PRAGMA foreign_keys=ON');const files=readdirSync('migrations').filter(x=>x.endsWith('.sql')).sort();
 for(const file of files.filter(x=>x<'0107'))sql.exec(readFileSync('migrations/'+file,'utf8'));
 sql.exec("INSERT INTO items(id,item_no,name,base_unit,cost,cost_tax_mode,store_price,created_at,updated_at) VALUES(1,'A','合成','個',1000000,'exclusive',2100000,'t','t'),(2,'B','另一','包',1000000,'exclusive',2100000,'t','t')");
 sql.exec("INSERT INTO item_unit_conversions(item_id,from_unit,quantity,to_unit) VALUES(1,'箱',1000000,'個'),(1,'盒',60000,'個')");
 sql.exec(`INSERT INTO item_wholesale_prices(item_id,unit,price,sort_order) VALUES
  (1,'個',1600000,0),(1,'箱',90000000,1),(1,'300個以上',950000,2),(1,'1000個以上，且同一張訂單',900000,3),(2,'10包以上',500000,0),(2,'包',600000,1)`);
 sql.exec(readFileSync('migrations/0107_item_wholesale_condition.sql','utf8'));
 const rows=sql.prepare('SELECT item_id,condition,unit,price,sort_order FROM item_wholesale_prices ORDER BY item_id,sort_order').all().map(r=>({...r}));
 assert.deepEqual(rows,[
  {item_id:1,condition:'',unit:'個',price:1600000,sort_order:0},{item_id:1,condition:'',unit:'箱',price:90000000,sort_order:1},
  {item_id:1,condition:'300個以上',unit:'個',price:950000,sort_order:2},{item_id:1,condition:'1000個以上，且同一張訂單',unit:'個',price:900000,sort_order:3},
  {item_id:2,condition:'10包以上',unit:'包',price:500000,sort_order:0},{item_id:2,condition:'',unit:'包',price:600000,sort_order:1}]);
 assert.equal(rows.filter(r=>r.condition).length,3,'3 筆舊資料的條件文字被搬到 condition');
 // 同單位可有不同條件；同條件同單位不可重複
 sql.exec("INSERT INTO item_wholesale_prices(item_id,condition,unit,price) VALUES(1,'500個以上','個',800000)");
 assert.throws(()=>sql.exec("INSERT INTO item_wholesale_prices(item_id,condition,unit,price) VALUES(1,'500個以上','個',700000)"),/UNIQUE/);
 sql.exec('DELETE FROM items WHERE id=2');assert.equal(sql.prepare('SELECT count(*) n FROM item_wholesale_prices WHERE item_id=2').get().n,0,'ON DELETE CASCADE 保留');
 assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(),[]);
 assert.ok(sql.prepare("SELECT 1 FROM sqlite_schema WHERE name='idx_item_wholesale_prices_item'").get());
 }finally{sql.close()}
});

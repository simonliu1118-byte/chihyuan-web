// 商品大類（使用者 2026-12-28）：ERP 分類代號第一碼的名稱，管理員在商品設定修改，清單「分類」依此分組。
import test from 'node:test';import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
const bundle=await build({stdin:{contents:`export * from "./worker/item/item-category-groups"; export * from "./shared/backup-migration-seeds";
 export {handleBusinessApiRoute} from "./worker/http/business-api-routes";`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'});
const code=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const at='2026-12-28T01:00:00.000Z';
const items=f=>{for(const [no,cat] of [['T1','A01'],['T2','A02'],['T3','A02'],['T4','H01']])
 f.sql.prepare("INSERT INTO items(item_no,name,base_unit,erp_category_code,erp_category_name,created_at,updated_at) VALUES(?,?,'個',?,?,?,?)").run(no,no,cat,'分類'+cat,at,at)};

test('the seven groups are seeded and the restore guard knows them',async()=>{
 const f=botCenterFixture();
 try{
  assert.deepEqual(await code.categoryGroupNames(f.env.DB),{A:'醫療器材',B:'書籍',C:'保健用品',D:'模型掛圖',E:'其他',F:'零配件',G:'維修訂製'});
  const seed=code.MIGRATION_SEEDS.item_category_groups;
  assert.equal(seed.count,7);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM item_category_groups WHERE "+seed.predicate).get().n,7);
 }finally{f.sql.close()}
});
test('a new ERP prefix shows up unnamed; naming and renaming are audited; bad names are refused',async()=>{
 const f=botCenterFixture();
 try{
  items(f);
  const member=f.sql.prepare("SELECT id FROM app_members LIMIT 1").get().id;
  const row=(rows,prefix)=>rows.find(r=>r.prefix===prefix);
  let rows=await code.listCategoryGroups(f.env.DB);
  assert.deepEqual(row(rows,'A'),{prefix:'A',name:'醫療器材',categories:['分類A01','分類A02']});assert.deepEqual(row(rows,'H'),{prefix:'H',name:null,categories:['分類H01']});
  const save=input=>code.saveCategoryGroup(f.env.DB,input,member,at,null);
  rows=await save({prefix:'H',name:' 新大類 '});assert.equal(row(rows,'H').name,'新大類');
  rows=await save({prefix:'C',name:'保健'});assert.equal(row(rows,'C').name,'保健');
  await save({prefix:'C',name:'保健'});
  const audits=f.sql.prepare("SELECT entity_key,before_json,after_json FROM audit_events WHERE action='item_category_group.renamed' ORDER BY id").all().map(r=>({...r}));
  assert.deepEqual(audits,[{entity_key:'H',before_json:'{"名稱":"未命名"}',after_json:'{"名稱":"新大類"}'},{entity_key:'C',before_json:'{"名稱":"保健用品"}',after_json:'{"名稱":"保健"}'}]);
  for(const bad of [{prefix:'C',name:' '},{prefix:'C',name:'字'.repeat(11)},{prefix:'C',name:'書籍'},{prefix:'Q',name:'沒有'},null])await assert.rejects(save(bad),bad?.name);
 }finally{f.sql.close()}
});

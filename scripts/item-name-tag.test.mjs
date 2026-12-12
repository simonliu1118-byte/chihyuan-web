import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {leadingNameTag,splitItemNameTag,suggestItemNameTagKind,collectLeadingNameTags,SEED_ITEM_NAME_TAGS} from '../shared/item-name-tag.ts';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';

const bundle=await build({stdin:{contents:`
 export * from "./worker/item/item-erp-sync";
 export * from "./worker/item/item-name-tags";
 export * from "./shared/item-erp-sync";
 export {handleBusinessApiRoute} from "./worker/http/business-api-routes";
 export {handleHomeHubRoute} from "./worker/http/home-hub-routes";
`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'});
const code=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const at=new Date().toISOString(),later=new Date(Date.now()+60000).toISOString();
const field=(name,value)=>({name,value});
const profile=(id,name,spec)=>code.parseErpItemProfile([field('品號',id),field('品名',name),field('單位','盒'),...(spec?[field('規格',spec)]:[])]);
const userAuth={cookie:'cyweb_identity_session=cyid_'+'a'.repeat(64)};
const seedMap=Object.fromEntries(Object.entries(SEED_ITEM_NAME_TAGS).filter(([kind])=>kind!=='notTag').flatMap(([kind,tags])=>tags.map(tag=>[tag,kind])));

test('suggestion rules are ordered and the first match wins',()=>{
 for(const [tag,kind] of [['最後1支/暫缺','lastFew'],['最後一批','lastFew'],['舊價最後1本','lastFew'],['缺書','outOfStock'],['缺貨','outOfStock'],['無貨','outOfStock'],['再版中','outOfStock'],['未出版','outOfStock'],
  ['絕版','ended'],['停售','ended'],['停產','ended'],['無代理','ended'],['無經銷','ended'],['無生產','ended'],['改版','changed'],['改艾功夫','changed'],['升級8冊版','changed'],['特訂','special'],['需確認','special']])
  assert.equal(suggestItemNameTagKind(tag),kind,tag);
 // 最後 beats 缺 (rule 1 before 2); 缺 beats 停產 (rule 2 before 3); 停產 beats 改 (rule 3 before 4)
 assert.equal(suggestItemNameTagKind('最後缺貨'),'lastFew');assert.equal(suggestItemNameTagKind('缺貨停產'),'outOfStock');assert.equal(suggestItemNameTagKind('停產改版'),'ended');
 assert.equal(suggestItemNameTagKind('改版特訂'),'changed');
 // 無代理／無經銷／無生產 only when the whole tag equals them
 assert.equal(suggestItemNameTagKind('無代理商'),null);
 for(const tag of ['新品','輔行訣五臟用藥法要','促銷','']) assert.equal(suggestItemNameTagKind(tag),null,tag);
 // every seeded tag (except the book title) is what the rules suggest
 for(const [kind,tags] of Object.entries(SEED_ITEM_NAME_TAGS)) for(const tag of tags) assert.equal(suggestItemNameTagKind(tag),kind==='notTag'?null:kind,tag);
});

test('a leading tag is 1–20 chars between the first < and > with no nesting, only at the very start',()=>{
 assert.equal(leadingNameTag('<停售>勤達 PVC無粉手套(M)'),'停售');
 assert.equal(leadingNameTag('<'+'字'.repeat(20)+'>x'),'字'.repeat(20));
 for(const name of ['<'+'字'.repeat(21)+'>x','<>x','<a<b>>x','手套<停售>','停售>x',' <停售>x',null,undefined,'']) assert.equal(leadingNameTag(name),null,String(name));
 assert.deepEqual([...collectLeadingNameTags(['<停售>A','<停售>B','<新品>C','D<x>',null])].sort(),['停售','新品']);
});

test('only confirmed, non-notTag tags display as chips; pending, unknown and notTag stay plain text',()=>{
 assert.deepEqual(splitItemNameTag('<停售>勤達 PVC無粉手套(M)',seedMap),{tag:'停售',kind:'ended',rest:'勤達 PVC無粉手套(M)'});
 assert.equal(splitItemNameTag('<最後1支/暫缺>艾條',seedMap).kind,'lastFew');
 assert.equal(splitItemNameTag('<特訂>針灸針',seedMap).kind,'special');
 // pending / unknown tag: not in the confirmed map
 assert.deepEqual(splitItemNameTag('<新品>手套',seedMap),{tag:null,kind:null,rest:'<新品>手套'});
 // notTag (a book title) is never in the map
 assert.deepEqual(splitItemNameTag('<輔行訣五臟用藥法要>解讀',seedMap),{tag:null,kind:null,rest:'<輔行訣五臟用藥法要>解讀'});
 // before the map arrives (or without one) names are shown as they are
 assert.equal(splitItemNameTag('<停售>手套',null).tag,null);assert.equal(splitItemNameTag('<停售>手套',{}).rest,'<停售>手套');
 // inherited object keys are not tags
 assert.equal(splitItemNameTag('<constructor>x',seedMap).tag,null);
 assert.equal(splitItemNameTag('<停售>',seedMap).tag,null);assert.equal(splitItemNameTag(null,seedMap).rest,'');
});

test('migration 0101 seeds the production tags as confirmed, the book title as notTag',async()=>{
 const f=botCenterFixture();
 try{
  const rows=f.sql.prepare("SELECT tag,kind,status,suggested_kind FROM item_name_tags").all();
  const expected=Object.entries(SEED_ITEM_NAME_TAGS).flatMap(([kind,tags])=>tags.map(tag=>[tag,kind]));
  assert.equal(rows.length,expected.length);
  assert.ok(rows.every(row=>row.status==='confirmed'&&row.suggested_kind===null));
  assert.deepEqual(rows.map(row=>[row.tag,row.kind]).sort(),expected.sort());
  assert.equal(rows.find(row=>row.tag==='輔行訣五臟用藥法要').kind,'notTag');
  assert.deepEqual(await code.confirmedNameTagMap(f.db),seedMap);
  assert.throws(()=>f.sql.prepare("INSERT INTO item_name_tags(tag,kind,status,first_seen_at,updated_at) VALUES('x','bogus','pending','a','a')").run());
  assert.throws(()=>f.sql.prepare("INSERT INTO item_name_tags(tag,kind,status,first_seen_at,updated_at) VALUES('y','ended','maybe','a','a')").run());
 }finally{f.sql.close()}
});

function addMember(f,no,{active=1,modules=[]}={}){
 const id=Number(f.sql.prepare("INSERT INTO app_members(identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(?,?,?,?,?,?)").run('syn-'+no,no,'同事'+no,active,at,at).lastInsertRowid);
 for(const module of modules)f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(?,?,1,?,1)").run(id,module,at);
 return id;
}
const sync=async(f,rows,now=at)=>f.db.batch((await code.itemMasterStatements(f.db,rows,now)).statements);

test('the restore guard treats exactly the 0101 seed as empty',async()=>{
 const {MIGRATION_SEEDS}=await import('../shared/backup-migration-seeds.ts');
 const f=botCenterFixture();
 try{
  const seed=MIGRATION_SEEDS.item_name_tags;
  assert.equal(seed.count,Object.values(SEED_ITEM_NAME_TAGS).flat().length);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM item_name_tags WHERE ("+seed.predicate+")").get().n,seed.count);
 }finally{f.sql.close()}
});

test('detection creates a pending tag once with a suggestion and notifies only permitted members',async()=>{
 const f=botCenterFixture();
 try{
  const permitted=addMember(f,'1001',{modules:['ITEMS','ITEMS_NAME_TAG_NOTICE']});
  addMember(f,'1002',{modules:['ITEMS']});                                   // no notice grant
  addMember(f,'1003',{modules:['ITEMS_NAME_TAG_NOTICE']});                   // sub-permission without 商品
  addMember(f,'1004',{active:0,modules:['ITEMS','ITEMS_NAME_TAG_NOTICE']});  // inactive
  await sync(f,[profile('A1','<停售>已知標籤手套'),profile('A2','<缺書特價>新標籤一'),profile('A3','<缺書特價>新標籤二'),profile('A4','<新品>沒有建議'),profile('A5','<輔行訣五臟用藥法要>解讀'),profile('A6','沒有標籤')]);
  const tags=f.sql.prepare("SELECT tag,kind,status,suggested_kind,first_seen_at,confirmed_at FROM item_name_tags WHERE status='pending' ORDER BY tag").all();
  assert.deepEqual(tags.map(row=>[row.tag,row.suggested_kind,row.kind]),[['新品',null,'notTag'],['缺書特價','outOfStock','outOfStock']]);
  assert.ok(tags.every(row=>row.first_seen_at===at&&row.confirmed_at===null));
  const notices=f.sql.prepare("SELECT id,kind,title,body,created_by,author_name FROM hub_notices ORDER BY body").all();
  assert.equal(notices.length,2,'one notice per new tag, not per item or per known tag');
  assert.ok(notices.every(row=>row.kind==='personal'&&row.title.startsWith('發現新的品名標籤 <')&&row.created_by===null));
  assert.equal(notices.find(row=>row.body.includes('<缺書特價>')).body,'發現新的品名標籤 <缺書特價>（建議：暫時沒貨），共 2 筆，請到商品設定確認');
  assert.equal(notices.find(row=>row.body.includes('<新品>')).body,'發現新的品名標籤 <新品>，共 1 筆，請到商品設定確認');
  for(const notice of notices)assert.deepEqual(f.sql.prepare("SELECT member_id FROM hub_notice_recipients WHERE notice_id=?").all(notice.id).map(row=>row.member_id),[permitted]);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='item_name_tag.detected'").get().n,2);
  // known tags (pending or confirmed) are not announced again, even when the items change
  await sync(f,[profile('A2','<缺書特價>新標籤一','規格改了'),profile('A7','<缺書特價>新標籤三'),profile('A8','<停售>又一個')],later);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hub_notices").get().n,2);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM item_name_tags WHERE status='pending'").get().n,2);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hub_notice_recipients").get().n,2);
  // the stored name is never changed
  assert.equal(f.sql.prepare("SELECT name FROM items WHERE item_no='A2'").get().name,'<缺書特價>新標籤一');
 }finally{f.sql.close()}
});

test('the notice reaches the permitted member\'s bell and nobody else\'s',async()=>{
 const f=botCenterFixture('USER');
 try{
  for(const module of ['ITEMS','ITEMS_NAME_TAG_NOTICE'])f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,?,1,?,1)").run(module,at);
  addMember(f,'4001',{modules:['ITEMS']});
  await sync(f,[profile('E1','<缺書特價>甲'),profile('E2','<新品>乙')]);
  const bell=await code.handleHomeHubRoute(new Request('https://fixture.invalid/api/hub/reminders?limit=5',{headers:userAuth}),f.env,'bell').then(r=>r.json());
  assert.equal(bell.data.counts.personal,2);
  assert.deepEqual(bell.data.items.map(i=>i.title).sort(),['發現新的品名標籤 <新品>','發現新的品名標籤 <缺書特價>（建議：暫時沒貨）']);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hub_notice_recipients WHERE member_id<>1").get().n,0);
 }finally{f.sql.close()}
});

test('a new tag nobody may be told about is still recorded as pending, without a notice',async()=>{
 const f=botCenterFixture();
 try{
  addMember(f,'2001',{modules:['ITEMS']});
  await sync(f,[profile('B1','<新款>手套')]);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM item_name_tags WHERE tag='新款' AND status='pending'").get().n,1);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hub_notices").get().n,0);
 }finally{f.sql.close()}
});

test('the single-item refresh path detects tags too',async()=>{
 const f=botCenterFixture();
 try{
  addMember(f,'3001',{modules:['ITEMS','ITEMS_NAME_TAG_NOTICE']});
  await f.db.batch(await code.singleItemSyncStatements(f.db,'C1',[field('品號','C1'),field('品名','<缺貨中>單筆'),field('單位','盒')],[],at));
  assert.equal(f.sql.prepare("SELECT suggested_kind FROM item_name_tags WHERE tag='缺貨中'").get().suggested_kind,'outOfStock');
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hub_notices").get().n,1);
 }finally{f.sql.close()}
});

test('settings: pending first, count per tag, confirm and modify with audit, administrators only',async()=>{
 const f=botCenterFixture('SUPER_ADMIN');
 try{
  f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,'ITEMS',1,?,1)").run(at);
  await sync(f,[profile('D1','<停售>甲'),profile('D2','<停售>乙'),profile('D3','<缺書特價>丙'),profile('D4','<輔行訣五臟用藥法要>解讀'),profile('D5','丁<停售>')]);
  const api=(method,body)=>code.handleBusinessApiRoute(new Request('https://fixture.invalid/api/business/items/name-tags',{method,headers:{'content-type':'application/json',...userAuth},body:body===undefined?undefined:JSON.stringify(body)}),f.env,'name-tag-test').then(async r=>({status:r.status,...(await r.json())}));
  const listed=(await api('GET')).data.tags;
  assert.equal(listed[0].tag,'缺書特價');assert.equal(listed[0].status,'pending');assert.equal(listed[0].suggestedKind,'outOfStock');assert.equal(listed[0].itemCount,1);
  assert.equal(listed.find(row=>row.tag==='停售').itemCount,2,'only names that start with the tag');
  assert.equal(listed.find(row=>row.tag==='輔行訣五臟用藥法要').itemCount,1);
  assert.equal(listed.find(row=>row.tag==='絕版').itemCount,0);
  assert.equal((await api('PUT',{tag:'缺書特價',kind:'bogus'})).status,422);
  assert.equal((await api('PUT',{tag:'不存在',kind:'ended'})).status,404);
  // confirm with a different class than suggested
  assert.equal((await api('PUT',{tag:'缺書特價',kind:'special'})).status,200);
  let row=f.sql.prepare("SELECT kind,status,confirmed_by,confirmed_at FROM item_name_tags WHERE tag='缺書特價'").get();
  assert.deepEqual([row.kind,row.status,row.confirmed_by],['special','confirmed',1]);assert.ok(row.confirmed_at);
  assert.equal((await code.confirmedNameTagMap(f.db))['缺書特價'],'special');
  // modify a confirmed tag to notTag: it stops displaying
  assert.equal((await api('PUT',{tag:'停售',kind:'notTag'})).status,200);
  assert.equal((await code.confirmedNameTagMap(f.db))['停售'],undefined);
  // same value again: no audit
  await api('PUT',{tag:'停售',kind:'notTag'});
  const audits=f.sql.prepare("SELECT action,entity_key,before_json,after_json,actor_employee_id FROM audit_events WHERE entity_type='item_name_tag' AND action<>'item_name_tag.detected' ORDER BY id").all();
  assert.deepEqual(audits.map(a=>[a.action,a.entity_key,a.actor_employee_id]),[['item_name_tag.confirmed','缺書特價',1],['item_name_tag.kind_changed','停售',1]]);
  assert.deepEqual(JSON.parse(audits[1].before_json),{分類:'已結束'});assert.deepEqual(JSON.parse(audits[1].after_json),{分類:'不是標籤'});
  // the lookups carry the confirmed map once
  const lookups=await code.handleBusinessApiRoute(new Request('https://fixture.invalid/api/business/items/lookups',{headers:userAuth}),f.env,'x').then(r=>r.json());
  assert.equal(lookups.data.nameTags['缺書特價'],'special');assert.equal(lookups.data.nameTags['停售'],undefined);assert.equal(lookups.data.nameTags['最後一批'],'lastFew');
 }finally{f.sql.close()}
});

test('a USER cannot read or change the 品名標籤 settings',async()=>{
 const f=botCenterFixture('USER');
 try{
  f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,'ITEMS',1,?,1)").run(at);
  for(const [method,body] of [['GET'],['PUT',{tag:'停售',kind:'notTag'}]]){
   const r=await code.handleBusinessApiRoute(new Request('https://fixture.invalid/api/business/items/name-tags',{method,headers:{'content-type':'application/json',...userAuth},body:body&&JSON.stringify(body)}),f.env,'x');
   assert.equal(r.status,403);
  }
  assert.equal(f.sql.prepare("SELECT kind FROM item_name_tags WHERE tag='停售'").get().kind,'ended');
 }finally{f.sql.close()}
});

test('立即更新 refreshes the item detail in the background without blanking',()=>{
 const s=readFileSync('src/runtime/modules/ItemOperationalPage.tsx','utf8');
 assert.match(s,/loadingDetail && selected\?\.id !== selectedId \? \(/);
 assert.match(s,/setSelected\(current => current\?\.id === selectedId \? current : null\)/);
});

test('the 品名標籤 settings section and the sub-permission are wired in the UI',()=>{
 assert.match(readFileSync('src/App.tsx','utf8'),/only=\{\["item_erp_sync","item_name_tag"/);
 assert.match(readFileSync('src/runtime/modules/ModuleSettingsPanel.tsx','utf8'),/key: "item_name_tag", label: "品名標籤"/);
 assert.match(readFileSync('shared/modules.ts','utf8'),/ITEMS_NAME_TAG_NOTICE: \["ITEMS"\]/);
});

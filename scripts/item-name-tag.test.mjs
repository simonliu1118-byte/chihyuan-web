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

test('detection creates a pending tag once with a suggestion; it sends no push notice',async()=>{
 const f=botCenterFixture();
 try{
  addMember(f,'1001',{modules:['ITEMS','ITEMS_NAME_TAG_NOTICE']});
  await sync(f,[profile('A1','<停售>已知標籤手套'),profile('A2','<缺書特價>新標籤一'),profile('A3','<缺書特價>新標籤二'),profile('A4','<新品>沒有建議'),profile('A5','<輔行訣五臟用藥法要>解讀'),profile('A6','沒有標籤')]);
  const tags=f.sql.prepare("SELECT tag,kind,status,suggested_kind,first_seen_at,confirmed_at FROM item_name_tags WHERE status='pending' ORDER BY tag").all();
  assert.deepEqual(tags.map(row=>[row.tag,row.suggested_kind,row.kind]),[['新品',null,'notTag'],['缺書特價','outOfStock','outOfStock']]);
  assert.ok(tags.every(row=>row.first_seen_at===at&&row.confirmed_at===null));
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='item_name_tag.detected'").get().n,2);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hub_notices").get().n,0,'pull-based: nothing is pushed');
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hub_notice_recipients").get().n,0);
  // known tags (pending or confirmed) are not detected again, even when the items change
  await sync(f,[profile('A2','<缺書特價>新標籤一','規格改了'),profile('A7','<缺書特價>新標籤三'),profile('A8','<停售>又一個')],later);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM item_name_tags WHERE status='pending'").get().n,2);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='item_name_tag.detected'").get().n,2);
  // the stored name is never changed
  assert.equal(f.sql.prepare("SELECT name FROM items WHERE item_no='A2'").get().name,'<缺書特價>新標籤一');
 }finally{f.sql.close()}
});

const bell=async(f)=>code.handleHomeHubRoute(new Request('https://fixture.invalid/api/hub/reminders?limit=5',{headers:userAuth}),f.env,'bell').then(r=>r.json());
const grant=(f,...modules)=>{for(const module of modules)f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,?,1,?,1)").run(module,at)};

test('bell: one pull line 「品名標籤待確認 N 個」 for permitted members, counted in total, gone once confirmed',async()=>{
 const f=botCenterFixture('USER');
 try{
  await sync(f,[profile('E1','<缺書特價>甲'),profile('E2','<新品>乙'),profile('E3','<特價>丙'),profile('E4','<預購>丁')]);
  // no grant: nothing
  let r=(await bell(f)).data;assert.equal(r.counts.nameTags,0);assert.equal(r.counts.total,0);assert.equal(r.items.length,0);
  // the sub-permission without 商品 does not count (needs its parent)
  grant(f,'ITEMS_NAME_TAG_NOTICE');
  r=(await bell(f)).data;assert.equal(r.counts.nameTags,0);
  grant(f,'ITEMS');
  r=(await bell(f)).data;
  assert.equal(r.counts.nameTags,4);assert.equal(r.counts.total,4);
  assert.equal(r.items[0].kind,'nameTag');assert.equal(r.items[0].title,'品名標籤待確認 4 個');
  assert.equal(r.items[0].subtitle,'<新品>、<特價>、<缺書特價> 等','first three (oldest, then by tag), then 等');
  // it is a single line on the first page only
  assert.equal(r.items.filter(i=>i.kind==='nameTag').length,1);
  f.sql.prepare("UPDATE item_name_tags SET status='confirmed' WHERE tag IN ('新品','特價','預購')").run();
  r=(await bell(f)).data;assert.equal(r.items[0].title,'品名標籤待確認 1 個');assert.equal(r.items[0].subtitle,'<缺書特價>');
  f.sql.prepare("UPDATE item_name_tags SET status='confirmed'").run();
  r=(await bell(f)).data;assert.equal(r.counts.nameTags,0);assert.equal(r.items.length,0);assert.equal(r.counts.total,0);
 }finally{f.sql.close()}
});

test('bell: a super admin gets the line without any explicit grant',async()=>{
 const f=botCenterFixture('SUPER_ADMIN');
 try{
  await sync(f,[profile('S1','<新品>甲')]);
  const r=(await bell(f)).data;
  assert.equal(r.counts.nameTags,1);assert.equal(r.items.find(i=>i.kind==='nameTag').title,'品名標籤待確認 1 個');
  const summary=await code.handleHomeHubRoute(new Request('https://fixture.invalid/api/hub/summary',{headers:userAuth}),f.env,'s').then(x=>x.json());
  assert.equal(summary.data.counts.nameTags,1);
 }finally{f.sql.close()}
});

test('the single-item refresh path detects tags too',async()=>{
 const f=botCenterFixture();
 try{
  await f.db.batch(await code.singleItemSyncStatements(f.db,'C1',[field('品號','C1'),field('品名','<缺貨中>單筆'),field('單位','盒')],[],at));
  assert.equal(f.sql.prepare("SELECT suggested_kind FROM item_name_tags WHERE tag='缺貨中'").get().suggested_kind,'outOfStock');
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM hub_notices").get().n,0);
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

test('settings access: a USER needs 品名標籤通知 (with 商品); ADMIN and super admin always',async()=>{
 const call=(f,method,body)=>code.handleBusinessApiRoute(new Request('https://fixture.invalid/api/business/items/name-tags',{method,headers:{'content-type':'application/json',...userAuth},body:body&&JSON.stringify(body)}),f.env,'x');
 const f=botCenterFixture('USER');
 try{
  grant(f,'ITEMS');
  for(const [method,body] of [['GET'],['PUT',{tag:'停售',kind:'notTag'}]]) assert.equal((await call(f,method,body)).status,403);
  assert.equal(f.sql.prepare("SELECT kind FROM item_name_tags WHERE tag='停售'").get().kind,'ended');
  grant(f,'ITEMS_NAME_TAG_NOTICE');
  assert.equal((await call(f,'GET')).status,200);
  assert.equal((await call(f,'PUT',{tag:'停售',kind:'notTag'})).status,200);
  assert.equal(f.sql.prepare("SELECT kind FROM item_name_tags WHERE tag='停售'").get().kind,'notTag');
  // without the parent 商品 the sub-permission does not count and the route itself is refused
  f.sql.prepare("UPDATE app_member_module_access SET enabled=0 WHERE module_code='ITEMS'").run();
  assert.equal((await call(f,'GET')).status,403);
 }finally{f.sql.close()}
 const admin=botCenterFixture('ADMIN');
 try{grant(admin,'ITEMS');assert.equal((await call(admin,'GET')).status,200)}finally{admin.sql.close()}
});

test('立即更新 refreshes the item detail in the background without blanking',()=>{
 const s=readFileSync('src/runtime/modules/ItemOperationalPage.tsx','utf8');
 assert.match(s,/loadingDetail && selected\?\.id !== selectedId \? \(/);
 assert.match(s,/setSelected\(current => current\?\.id === selectedId \? current : null\)/);
});

test('the 品名標籤 settings section and the sub-permission are wired in the UI',()=>{
 assert.match(readFileSync("src/App.tsx","utf8"),/\["item_erp_sync","item_name_tag","item_category_group","item_platform"/);
 assert.match(readFileSync('src/runtime/modules/ModuleSettingsPanel.tsx','utf8'),/key: "item_name_tag", label: "品名標籤"/);
 assert.match(readFileSync('shared/modules.ts','utf8'),/ITEMS_NAME_TAG_NOTICE: \["ITEMS"\]/);
 assert.match(readFileSync('src/App.tsx','utf8'),/allowUser=\{allowedModules\.has\("ITEMS_NAME_TAG_NOTICE"\)\}/);
 assert.match(readFileSync('src/App.tsx','utf8'),/only=\{role==="USER"\?\["item_name_tag"\]/,'a USER only ever sees the 品名標籤 tab');
});

test('the bell 品名標籤待確認 line opens 商品設定 on the 品名標籤 tab',()=>{
 const bell=readFileSync('src/runtime/modules/NotificationBell.tsx','utf8');
 assert.match(bell,/item\.kind==="nameTag"\)\{requestModuleSettings\("items","item_name_tag"\);onNavigate\("items"\)\}/);
 assert.match(readFileSync('src/App.tsx','utf8'),/<ModuleSettingsButton key="items" settingsKey="items"/);
 const panel=readFileSync('src/runtime/modules/ModuleSettingsPanel.tsx','utf8');
 assert.match(panel,/takeModuleSettingsRequest\(settingsKey\)/);
 assert.match(panel,/if \(!requested \|\| !allowed \|\| openRef\.current\) return;/,'never opens for someone who cannot open the gear, or over an open dialog');
 assert.match(panel,/initialSection=\{initialSection\}/);
 assert.match(panel,/sections\.find\(\(row\) => row\.key === initialSection\)\?\.key \?\? sections\[0\]\.key/);
});

test('an open-settings request is taken once, only by its module, and expires',async()=>{
 const listeners=[];
 globalThis.window={dispatchEvent:()=>{listeners.push(1);return true}};
 globalThis.CustomEvent ??= class{constructor(type){this.type=type}};
 const src=readFileSync('src/runtime/modules/settings-events.ts','utf8').replace(/^import[^\n]*\n/m,'').replace(/export function useSettingsSaved[\s\S]*?\n}\n/,'');
 const {transformSync}=await import('esbuild');
 const js=transformSync(src,{loader:'ts',format:'esm'}).code;
 const mod=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
 mod.requestModuleSettings('items','item_name_tag');
 assert.equal(listeners.length,1);
 assert.equal(mod.takeModuleSettingsRequest('customers'),null,'another module does not take it');
 assert.equal(mod.takeModuleSettingsRequest('items'),'item_name_tag');
 assert.equal(mod.takeModuleSettingsRequest('items'),null,'taken only once');
 const realNow=Date.now;
 try{
  mod.requestModuleSettings('items','item_name_tag');
  Date.now=()=>realNow()+16_000;
  assert.equal(mod.takeModuleSettingsRequest('items'),null,'a stale request is dropped');
 }finally{Date.now=realNow;delete globalThis.window}
});

test('標籤篩選：複選標籤、正常（沒有顯示標籤）、兩者合併，與分類和分頁並用',async()=>{
 const f=botCenterFixture('ADMIN');
 try{
  grant(f,'ITEMS');
  f.sql.exec('DELETE FROM items');
  const add=f.sql.prepare("INSERT INTO items(item_no,name,base_unit,erp_category_code,is_active,created_at,updated_at) VALUES(?,?,'盒',?,?,?,?)");
  for(const [no,name,category='A',active=1] of [['T1','<停售>手套'],['T2','<絕版>舊書','B'],['T3','<最後1支/暫缺>筆'],['T4','針灸針'],['T5','經絡圖','B'],
   ['T6','<新標籤>待確認'],['T7','<輔行訣五臟用藥法要>解讀'],['T8','<停產>ERP 已刪除的商品','C',0],['Z1','運費']]) add.run(no,name,category,active,at,at);
  f.sql.prepare("UPDATE items SET erp_missing_since=? WHERE item_no='T8'").run(at);
  const get=async query=>{const r=await code.handleBusinessApiRoute(new Request('https://fixture.invalid/api/business/items?'+query,{headers:userAuth}),f.env,'x');const b=await r.json();return {status:r.status,next:b.data?.nextCursor,nos:b.data?.items.map(i=>i.itemNo)}};
  const q=(tags,rest='')=>get(tags.map(t=>'nameTag='+encodeURIComponent(t)).join('&')+rest);
  assert.deepEqual((await get('')).nos,['T1','T2','T3','T4','T5','T6','T7']);
  assert.deepEqual((await q(['停售'])).nos,['T1']);
  assert.deepEqual((await q(['停售','絕版','最後1支/暫缺'])).nos,['T1','T2','T3']);
  // ERP 已刪除：清單、標籤篩選、分類都不出現，明細仍可開（舊單據連結）
  assert.deepEqual((await q(['停產'])).nos,[]);assert.deepEqual((await get('q=T8')).nos,[]);
  const gone='<ERP已刪除>';
  assert.deepEqual((await q([gone])).nos,['T8']);assert.deepEqual((await q([gone,'停售'])).nos,['T1','T8']);
  assert.deepEqual((await q([gone,'停產'])).nos,['T8']);assert.deepEqual((await q([gone],'&erpCategory=A')).nos,[]);
  const goneId=f.sql.prepare("SELECT id FROM items WHERE item_no='T8'").get().id;
  assert.equal((await code.handleBusinessApiRoute(new Request('https://fixture.invalid/api/business/items/'+goneId,{headers:userAuth}),f.env,'x')).status,200);
  const cats=(await code.handleBusinessApiRoute(new Request('https://fixture.invalid/api/business/items/lookups',{headers:userAuth}),f.env,'x').then(r=>r.json())).data.erpCategories.map(c=>c.code);
  assert.deepEqual(cats,['A','B']);
  // 待確認與「不是標籤」畫面上沒有標籤，算正常；ERP 已無的不算
  assert.deepEqual((await q([''])).nos,['T4','T5','T6','T7']);
  assert.deepEqual((await q(['','絕版'])).nos,['T2','T4','T5','T6','T7']);
  assert.deepEqual((await q(['','絕版'],'&erpCategory=B')).nos,['T2','T5']);
  // 分類可複選（V0.34.35）
  const both=(await get('erpCategory=A&erpCategory=B')).nos,a=(await get('erpCategory=A')).nos,b=(await get('erpCategory=B')).nos;
  assert.ok(a.length&&b.length);assert.deepEqual(both,[...a,...b].sort());
  const first=await q([''],'&limit=2');assert.deepEqual(first.nos,['T4','T5']);
  assert.deepEqual((await q([''],'&limit=2&cursor='+encodeURIComponent(first.next))).nos,['T6','T7']);
  assert.deepEqual((await q(['沒有這個'])).nos,[]);
  // 篩選選項只列有商品在用的；ERP 把標籤拿掉後自動消失，再出現就回來
  const used=async()=>(await code.handleBusinessApiRoute(new Request('https://fixture.invalid/api/business/items/lookups',{headers:userAuth}),f.env,'x').then(r=>r.json())).data.nameTagsInUse.sort();
  assert.deepEqual(await used(),['停售','最後1支/暫缺','絕版'].sort());
  f.sql.exec("UPDATE items SET name='筆' WHERE item_no='T3'");assert.deepEqual(await used(),['停售','絕版'].sort());
  f.sql.exec("UPDATE items SET name='<最後1支/暫缺>筆' WHERE item_no='T3'");assert.ok((await used()).includes('最後1支/暫缺'));
  assert.equal((await q(['長'.repeat(21)])).status,422);
 }finally{f.sql.close()}
});

test('商品清單用標籤篩選，不再有「使用中／已停用」狀態下拉',()=>{
 const s=readFileSync('src/runtime/modules/ItemOperationalPage.tsx','utf8');
 assert.match(s,/<FilterMenu label="標籤"/);
 assert.doesNotMatch(s,/全部狀態|已停用|activeFilter\b/);
});

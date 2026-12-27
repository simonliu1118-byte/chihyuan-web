import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';

// 價格觀測室 reads CY Web items through the PriceDeskReader entrypoint (Service Binding RPC).
const alias={'cloudflare:workers':'./scripts/test-support/cloudflare-workers-shim.mjs'};
async function compiled(entry){const r=await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'esm',alias});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64'))}
const {PriceDeskReader}=await compiled('worker/index.ts');
const {ItemService}=await compiled('worker/item/item-service.ts');
const {ItemPersistence}=await compiled('worker/item/item-persistence.ts');
const {normalizeUpdateItemRequest}=await compiled('worker/item/item-validation.ts');
const {PRICE_DESK_ITEM_KEYS,PRICE_DESK_ITEM_COLUMNS}=await compiled('worker/item/item-price-desk-reader.ts');

const context={actorMemberId:1,now:'2026-12-13T02:00:00Z'};
const input={itemNo:'PD-001',name:'合成手套',spec:'M 號',baseUnit:'盒',cost:'100',costTaxMode:'exclusive',storePrice:'210',clinicPrice:'180',
 wholesalePrices:[{unit:'盒',price:'160',sortOrder:0}],onlinePrices:[{platformId:1,price:'220.5'},{platformId:4,price:'230'}],unitConversions:[]};
const reader=f=>new PriceDeskReader({},{DB:f.db});

test('getItemByNo returns only the fixed field list, platforms 1-3 as plain numbers',async()=>{
 const f=botCenterFixture();
 try{
  await new ItemService(f.db).create(input,context);
  const item=await reader(f).getItemByNo(' PD-001 ');
  assert.deepEqual(item,{itemNo:'PD-001',name:'合成手套',spec:'M 號',unit:'盒',active:true,prices:{'1':220.5,'2':null,'3':null},photoId:null});
  assert.equal(await reader(f).getItemByNo('NOPE'),null);
  assert.equal(await reader(f).getItemByNo('bad no with spaces'),null);
  assert.equal(await reader(f).getItemByNo(123),null);
  f.sql.prepare('UPDATE items SET is_active=0').run();
  assert.equal((await reader(f).getItemByNo('PD-001')).active,false);
 }finally{f.sql.close()}
});

test('no cost, margin, wholesale, store or clinic price ever leaves CY Web',async()=>{
 const f=botCenterFixture();
 try{
  await new ItemService(f.db).create(input,context);
  const items=await reader(f).getItemsByNos(['PD-001','PD-001','MISSING']);
  assert.equal(items.length,1);
  assert.deepEqual(Object.keys(items[0]).sort(),[...PRICE_DESK_ITEM_KEYS].sort());
  assert.deepEqual(Object.keys(items[0].prices).sort(),['1','2','3']);
  const text=JSON.stringify(items);
  for(const word of ['cost','Cost','wholesale','store','clinic','margin','160','210','180','100'])assert.ok(!text.includes(word),word);
  for(const column of PRICE_DESK_ITEM_COLUMNS)assert.ok(!/cost|price/i.test(column),column);
  // Only the reader's own SELECTs touch items; none of them names a cost or price column.
  const itemQueries=f.queries.filter(q=>/FROM items/.test(q)&&/item_no IN/.test(q));
  assert.ok(itemQueries.length);for(const q of itemQueries)assert.ok(!/cost|store_price|clinic_price|wholesale/.test(q),q);
  assert.deepEqual(await reader(f).getItemsByNos('PD-001'),[]);
 }finally{f.sql.close()}
});

test('封面縮圖: only this item\'s current cover, only the thumbnail, bytes over the binding',async()=>{
 const f=botCenterFixture(),asked=[];
 try{
  const {id}=await new ItemService(f.db).create(input,context);
  const {id:otherId}=await new ItemService(f.db).create({...input,itemNo:'PD-002'},context);
  const photo=n=>String(n).repeat(8)+'-0000-4000-8000-000000000000',[cover,second,other]=[photo(1),photo(2),photo(3)];
  const add=(itemId,position,fileId)=>f.sql.prepare("INSERT INTO item_photos VALUES(?,?,?,10,10,9,3,'t',1,'')").run(itemId,position,fileId);
  add(id,1,cover);add(id,2,second);add(otherId,1,other);
  const files={async get(key){asked.push(key);return {arrayBuffer:async()=>Uint8Array.of(255,216,255).buffer}}};
  const desk=new PriceDeskReader({},{DB:f.db,ITEM_FILES:files});
  assert.deepEqual((await desk.getItemsByNos(['PD-001','PD-002'])).map(i=>[i.itemNo,i.photoId]).sort(),[['PD-001',cover],['PD-002',other]]);
  const thumb=await desk.getPhotoThumb(' PD-001 ',cover);
  assert.deepEqual([thumb.photoId,thumb.contentType,[...new Uint8Array(thumb.bytes)]],[cover,'image/jpeg',[255,216,255]]);
  assert.deepEqual(asked,['items/'+id+'/'+cover+'-thumb.jpg']);
  // Another item's photo, the 2nd photo, a replaced cover and malformed ids never reach the bucket.
  for(const [no,p] of [['PD-001',other],['PD-001',second],['PD-001',photo(9)],['PD-001','../x'],['PD-001',null],['MISSING',cover],[null,cover]])assert.equal(await desk.getPhotoThumb(no,p),null);
  assert.equal(asked.length,1);
  assert.equal(await reader(f).getPhotoThumb('PD-001',cover),null,'no bucket bound');
  // Replacing the cover changes the id, which is how 價格觀測室 knows to look again.
  f.sql.prepare('UPDATE item_photos SET file_id=? WHERE file_id=?').run(photo(4),cover);
  assert.equal((await desk.getItemByNo('PD-001')).photoId,photo(4));
  assert.equal(await desk.getPhotoThumb('PD-001',cover),null);
 }finally{f.sql.close()}
});

test('price changes come from the item audit by platform id, oldest first, platforms 1-3 only',async()=>{
 const f=botCenterFixture();
 try{
  const {id}=await new ItemService(f.db).create(input,context);
  // Older audit rows (before metadata existed) keyed by platform name on update.
  f.sql.prepare(`INSERT INTO audit_events(entity_type,entity_key,action,actor_employee_id,occurred_at,before_json,after_json) VALUES('item',?,'item.price.changed',1,'2026-12-13T02:30:00Z',?,?)`)
   .run(String(id),JSON.stringify({'網路價/MO':null}),JSON.stringify({'網路價/MO':'300'}));
  const update=normalizeUpdateItemRequest({...input,expectedRevision:1,onlinePrices:[{platformId:1,price:'199'},{platformId:3,price:'250'}]});
  assert.equal(await new ItemPersistence(f.db).update(id,update,{...context,now:'2026-12-13T03:00:00Z'}),true);
  const meta=f.sql.prepare("SELECT metadata_json FROM audit_events WHERE after_json LIKE '%網路價%' ORDER BY id").all().map(r=>r.metadata_json);
  assert.ok(meta.filter(Boolean).length>=4,'new online price audits carry the platform id');
  const changes=await reader(f).getPriceChanges('PD-001');
  assert.deepEqual(changes.map(c=>[c.platformId,c.at,c.before,c.after]),[
   [1,'2026-12-13T02:00:00Z',null,220.5],
   [2,'2026-12-13T02:30:00Z',null,300],
   [1,'2026-12-13T03:00:00Z',220.5,199],
   [3,'2026-12-13T03:00:00Z',null,250],
  ]);
  assert.equal(changes[0].actorName,'合成同事');
  assert.ok(!JSON.stringify(changes).includes('批發價'));
  assert.deepEqual(await reader(f).getPriceChanges('MISSING'),[]);
 }finally{f.sql.close()}
});

test('商品頁「價格觀測室」按鈕: origin from the verified catalog, enabled only with App Access',async()=>{
 const {priceDeskLink,priceDeskItemUrl,PRICE_DESK_NO_ACCESS}=await compiled('src/runtime/modules/item/price-desk-link.ts');
 const {verifiedProgramCatalog}=await compiled('shared/program-catalog.ts');
 const programs=verifiedProgramCatalog.programs,origin='https://price.chihyuancm.com';
 assert.deepEqual(priceDeskLink(programs,null),{origin,state:'loading'});
 assert.deepEqual(priceDeskLink(programs,[{origin:'https://other.example'}]),{origin,state:'denied'});
 assert.deepEqual(priceDeskLink(programs,[{origin}]),{origin,state:'allowed'});
 assert.equal(priceDeskLink([],[{origin}]),null);
 assert.equal(priceDeskItemUrl(origin,' A B/1 '),origin+'/?cyweb=A%20B%2F1');
 assert.equal(PRICE_DESK_NO_ACCESS,'沒有價格觀測室權限');
 const {readFileSync}=await import('node:fs');
 const sheet=readFileSync('src/runtime/modules/item/ItemSheet.tsx','utf8');
 // Button only outside editing, opens a new tab; the product page shows no market price data.
 assert.match(sheet,/!editing&&priceDesk&&priceDesk\.state!=="loading"/);
 assert.match(sheet,/target="_blank" rel="noopener noreferrer">價格觀測室<\/a>/);
 const app=readFileSync('src/App.tsx','utf8');
 assert.equal(app.split('/api/sso/applications').length,2,'App Access still loaded once');
});

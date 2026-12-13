import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';

// 價格觀測室通知（第二階段）: 價格觀測室 sends the whole list through PriceDeskNotifier; the bell shows the items, no prices.
const alias={'cloudflare:workers':'./scripts/test-support/cloudflare-workers-shim.mjs'};
async function compiled(entry){const r=await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'esm',alias});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64'))}
const {PriceDeskNotifier}=await compiled('worker/index.ts');
const {handleHomeHubRoute}=await compiled('worker/http/home-hub-routes.ts');
const userAuth={cookie:'cyweb_identity_session=cyid_'+'a'.repeat(64)};
const at='2026-12-13T02:00:00Z';
const notifier=f=>new PriceDeskNotifier({},{DB:f.db});
const addItem=(f,no,name)=>f.sql.prepare("INSERT INTO items(item_no,name,base_unit,created_at,updated_at) VALUES(?,?,'盒',?,?)").run(no,name,at,at);
const bell=f=>handleHomeHubRoute(new Request('https://fixture.invalid/api/hub/reminders?limit=5',{headers:userAuth}),f.env,'bell').then(r=>r.json());
const seen=(f,itemNos)=>handleHomeHubRoute(new Request('https://fixture.invalid/api/hub/price-desk/seen',{method:'POST',headers:{...userAuth,'content-type':'application/json'},body:JSON.stringify({itemNos})}),f.env,'seen');
const grant=(f,module)=>f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,?,1,?,1)").run(module,at);

test('replaceAlerts keeps the list in step: new, changed, unchanged and cleared entries',async()=>{
 const f=botCenterFixture();
 try{
  addItem(f,'A1','甲');addItem(f,'A2','乙');
  assert.deepEqual(await notifier(f).replaceAlerts([{itemNo:'A1',signature:'s1'},{itemNo:' A2 ',signature:'s2'}]),{flagged:2,changed:0,cleared:0,total:2});
  const first=f.sql.prepare("SELECT flagged_at FROM price_desk_alerts WHERE item_no='A1'").get().flagged_at;
  assert.deepEqual(await notifier(f).replaceAlerts([{itemNo:'A1',signature:'s1'},{itemNo:'A2',signature:'s2b'}]),{flagged:0,changed:1,cleared:0,total:2});
  assert.equal(f.sql.prepare("SELECT flagged_at FROM price_desk_alerts WHERE item_no='A1'").get().flagged_at,first,'unchanged keeps its time');
  assert.deepEqual(await notifier(f).replaceAlerts([]),{flagged:0,changed:0,cleared:2,total:0});
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM price_desk_alerts').get().n,0);
 }finally{f.sql.close()}
});

test('a bad entry rejects the whole call and leaves the stored list as it was',async()=>{
 const f=botCenterFixture();
 try{
  await notifier(f).replaceAlerts([{itemNo:'A1',signature:'s1'}]);
  for(const bad of [null,'x',[{itemNo:'A1'}],[{itemNo:'has space',signature:'s'}],[{itemNo:'A1',signature:'價格'}],[{itemNo:'A1',signature:'s'.repeat(65)}],Array.from({length:1001},(_,i)=>({itemNo:'N'+i,signature:'s'}))])
   await assert.rejects(notifier(f).replaceAlerts(bad));
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM price_desk_alerts').get().n,1);
 }finally{f.sql.close()}
});

test('the stored alert never carries a price',()=>{
 const sql=readFileSync('migrations/0103_price_desk_alerts.sql','utf8').replace(/--.*$/gm,'');
 assert.ok(!/price\s+(REAL|INTEGER|NUMERIC)|min_|market|selling/i.test(sql),sql);
});

test('bell: one line per item for admins with 商品, with the name only; seen hides it until the market moves',async()=>{
 const f=botCenterFixture('ADMIN');
 try{
  addItem(f,'A1','甲手套');addItem(f,'A2','乙棉片');
  await notifier(f).replaceAlerts([{itemNo:'A1',signature:'s1'},{itemNo:'A2',signature:'s2'},{itemNo:'GONE',signature:'s3'}]);
  let r=(await bell(f)).data;assert.equal(r.counts.priceDesk,0,'needs 商品');
  grant(f,'ITEMS');
  r=(await bell(f)).data;
  assert.equal(r.counts.priceDesk,2,'an item no longer in CY Web is left out');assert.equal(r.counts.total,2);
  const lines=r.items.filter(i=>i.kind==='priceDesk');
  assert.deepEqual(lines.map(i=>i.title).sort(),['乙棉片','甲手套']);
  assert.deepEqual(lines.map(i=>i.itemNos).sort(),[['A1'],['A2']]);
  assert.ok(lines.every(i=>!/\$|\d+\s*元/.test(i.title+i.subtitle)),'no prices');
  assert.deepEqual(lines.map(i=>i.subtitle).sort(),['售價高於市場中位數（A1）','售價高於市場中位數（A2）'],'the bell adds 價格觀測室 in front; no repeat');
  assert.equal((await seen(f,['A1'])).status,200);
  r=(await bell(f)).data;assert.equal(r.counts.priceDesk,1);assert.equal(r.items[0].itemNos[0],'A2');
  await notifier(f).replaceAlerts([{itemNo:'A1',signature:'s1'},{itemNo:'A2',signature:'s2'}]);
  assert.equal((await bell(f)).data.counts.priceDesk,1,'same signature stays seen');
  await notifier(f).replaceAlerts([{itemNo:'A1',signature:'s1-lower'},{itemNo:'A2',signature:'s2'}]);
  assert.equal((await bell(f)).data.counts.priceDesk,2,'a new market median reminds again');
  await seen(f,['A1','A2']);
  await notifier(f).replaceAlerts([]);await notifier(f).replaceAlerts([{itemNo:'A1',signature:'s1-lower'}]);
  assert.equal((await bell(f)).data.counts.priceDesk,1,'cleared then back is a new reminder');
  assert.equal((await seen(f,['bad no'])).status,400);
 }finally{f.sql.close()}
});

test('bell: more than five items fold into one line that opens the list',async()=>{
 const f=botCenterFixture('SUPER_ADMIN');
 try{
  const alerts=[];
  for(let i=1;i<=8;i++){addItem(f,'B'+i,'商品'+i);alerts.push({itemNo:'B'+i,signature:'s'})}
  await notifier(f).replaceAlerts(alerts);
  const r=(await bell(f)).data;
  const lines=r.items.filter(i=>i.kind==='priceDesk');
  assert.equal(r.counts.priceDesk,8);assert.equal(lines.length,6);
  assert.equal(lines[5].title,'價格觀測室還有 3 個商品要看');assert.equal(lines[5].itemNos.length,3);
 }finally{f.sql.close()}
});

test('bell: plain users, even with 商品, get no price desk lines and cannot mark them',async()=>{
 const f=botCenterFixture('USER');
 try{
  addItem(f,'A1','甲');grant(f,'ITEMS');
  await notifier(f).replaceAlerts([{itemNo:'A1',signature:'s1'}]);
  assert.equal((await bell(f)).data.counts.priceDesk,0);
  assert.equal((await seen(f,['A1'])).status,403);
 }finally{f.sql.close()}
});

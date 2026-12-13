import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {build} from 'esbuild';
import {monthlyEditDeadline,monthlyEditLocked,monthlyKey,setMonthlyEnabled,activeInMonth,scheduleInMonth,scheduleAppliesInMonth,setMonthlySchedule} from '../shared/store-monthly.ts';import {CYWEB_CRON} from '../shared/cyweb-cron.ts';
const bundle=await build({entryPoints:['worker/http/store-monthly-routes.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {handleStoreMonthlyRoute}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const workerBundle=await build({entryPoints:['worker/index.ts'],bundle:true,write:false,platform:'node',format:'esm',alias:{"cloudflare:workers":"./scripts/test-support/cloudflare-workers-shim.mjs"}});
const {default:monthlyWorker}=await import('data:text/javascript;base64,'+Buffer.from(workerBundle.outputFiles[0].text).toString('base64'));
export function monthlyFixture(role='SUPER_ADMIN',grant=true){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');for(const f of readdirSync('migrations').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('migrations/'+f,'utf8'));
 let now='2026-10-15T08:00:00.000Z';sql.prepare("INSERT INTO app_members(id,identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(1,'monthly-test','9999','合成同事',1,?,?)").run(now,now);
 if(grant)sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at) VALUES(1,'STORE_MONTHLY_TODOS',1,?)").run(now);
 const db={prepare(query){const s=sql.prepare(query);let params=[];const execute=()=>({results:s.all(...params),meta:{changes:sql.prepare('SELECT changes() n').get().n,last_row_id:sql.prepare('SELECT last_insert_rowid() n').get().n}});return {bind(...p){params=p;return this},execute,async first(){return execute().results[0]??null},async all(){return execute()},async run(){return execute()}}},async batch(stmts){sql.exec('BEGIN');try{const r=stmts.map(s=>s.execute());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
 const principal={workspaceId:'workspace-test',employeeId:'monthly-test',employeeNo:'9999',displayName:'合成同事',workspaceRole:role,isIdentityAdmin:false,emailVerified:true,isWorkspaceSuperAdmin:role==='SUPER_ADMIN',credentialVersion:1,employeeRevision:1};
 const env={DB:db,IDENTITY_APPLICATION_ID:'APP_TEST',IDENTITY_WORKSPACE_ID:'workspace-test',IDENTITY:{async fetch(){return Response.json({principal,session:{expiresAt:'2999-01-01T00:00:00Z'}})}}};
 const call=async(path='',method='GET',json)=>{const req=new Request('https://test.local/api/business/store/monthly'+path,{method,headers:{cookie:'cyweb_identity_session=cyid_'+'a'.repeat(64),'content-type':'application/json'},body:json===undefined?undefined:JSON.stringify(json)});const r=await handleStoreMonthlyRoute(req,env,'test-monthly',now);return {status:r.status,body:await r.json()}};
 return {sql,db,env,call,setNow:v=>now=v,setRole:v=>{principal.workspaceRole=v;principal.isWorkspaceSuperAdmin=v==='SUPER_ADMIN'}};
}
const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.body));return r.body.data};
const page=async f=>ok(await f.call());
async function settings(f,kind,rows,extra={}){const c=(await page(f)).settings;return f.call('/settings/'+kind,'POST',{expectedVersion:c.version,requestKey:crypto.randomUUID(),rows,...extra})}
async function setup(f){ok(await settings(f,'stores',[{name:'台北門市',enabled:true},{name:'高雄門市',enabled:true}]));const c=(await page(f)).settings;ok(await settings(f,'items',[{name:'水費',enabled:true,storeIds:[c.stores[1].id]},{name:'電費',enabled:true,storeIds:c.stores.map(s=>s.id)}]));return page(f)}
const cellPath=(r,item)=>'/rows/'+encodeURIComponent(r.id)+'/cells/'+item.id;
const mark=(f,r,item,cell,completed=true,completionDate=null,extra={})=>f.call(cellPath(r,item),'PATCH',{expectedVersion:cell.version,requestKey:crypto.randomUUID(),completed,completionDate,...extra});

test('module gate protects reads; only ADMIN and SUPER_ADMIN can configure, USER can mark',async()=>{
 const denied=monthlyFixture('ADMIN',false);try{assert.equal((await denied.call()).status,403);assert.equal((await denied.call('/settings/stores','POST',{})).status,403)}finally{denied.sql.close()}
 const f=monthlyFixture('ADMIN');try{const p=await setup(f);assert.equal(p.canManage,true);f.setRole('USER');assert.equal((await page(f)).canManage,false);assert.equal((await settings(f,'stores',[])).status,403);const r=p.rows.find(r=>r.storeName==='高雄門市');ok(await mark(f,r,p.settings.items[0],r.cells.find(c=>c.itemId===p.settings.items[0].id)));assert.equal((await page(f)).rows.find(x=>x.id===r.id).cells.find(c=>c.itemId===p.settings.items[0].id).completed,true)}finally{f.sql.close()}
});
test('new stores/current items materialize immediately and scopes leave no applicable cell for Taipei water',async()=>{const f=monthlyFixture();try{const p=await setup(f);assert.equal(p.rows.length,2);assert(p.rows.every(r=>r.month==='2026-10'));const water=p.settings.items[0].id;assert.equal(p.rows.find(r=>r.storeName==='台北門市').cells.some(c=>c.itemId===water),false);assert.equal(p.rows.find(r=>r.storeName==='高雄門市').cells.length,2);assert.deepEqual(f.sql.prepare('PRAGMA foreign_key_check').all(),[])}finally{f.sql.close()}});
test('Taiwan month boundary, missed-month catch-up and duplicate generation are stable',async()=>{const f=monthlyFixture();try{await setup(f);f.setNow('2026-10-15T15:59:59Z');assert.equal((await page(f)).rows.length,2);f.setNow('2026-10-15T16:00:00Z');assert.equal((await page(f)).rows.length,4);f.setNow('2026-10-31T16:00:00Z');assert.equal((await page(f)).rows.length,4);assert.equal((await page(f)).rows[0].month,'2026-11');f.setNow('2027-01-01T00:00:00Z');assert.equal((await page(f)).rows.length,8);assert.equal((await page(f)).rows.length,8);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM store_monthly_cells').get().n,12);assert.equal(CYWEB_CRON,'*/5 * * * *');assert.equal(monthlyKey('2026-10-31T16:00:00Z'),'2026-11')}finally{f.sql.close()}});
test('new items never backfill older months; scope and store stops apply next month; re-enable retains gaps',async()=>{const f=monthlyFixture();try{let p=await setup(f);f.setNow('2026-11-10T00:00:00Z');p=await page(f);ok(await settings(f,'items',[...p.settings.items.map(i=>({id:i.id,name:i.name,enabled:true,storeIds:p.settings.stores.map(s=>s.id)})),{name:'房租',enabled:true,storeIds:p.settings.stores.map(s=>s.id)}]));p=await page(f);const rent=p.settings.items[2];assert(p.rows.filter(r=>r.month==='2026-11').every(r=>r.cells.some(c=>c.itemId===rent.id)));assert(p.rows.filter(r=>r.month==='2026-10').every(r=>!r.cells.some(c=>c.itemId===rent.id)));
 ok(await settings(f,'stores',p.settings.stores.map((s,i)=>({id:s.id,name:s.name,enabled:i===0}))));assert.equal((await page(f)).rows.filter(r=>r.month==='2026-11').length,2);
 f.setNow('2026-12-10T00:00:00Z');p=await page(f);assert.equal(p.rows.filter(r=>r.month==='2026-12').length,1);f.setNow('2027-01-01T00:00:00Z');p=await page(f);ok(await settings(f,'stores',p.settings.stores.map(s=>({id:s.id,name:s.name,enabled:true}))));p=await page(f);assert.equal(p.rows.filter(r=>r.month==='2027-01').length,2);assert.equal(p.rows.filter(r=>r.month==='2026-12').length,1);
 const ranges=p.settings.stores[1].periods;assert.equal(activeInMonth(ranges,'2026-12'),false);assert.equal(activeInMonth(ranges,'2027-01'),true)
 }finally{f.sql.close()}});
test('independent completion supports no date, date correction and explicit undo; validates dates and applicability',async()=>{const f=monthlyFixture();try{const p=await setup(f),r=p.rows.find(r=>r.storeName==='高雄門市'),item=p.settings.items[0],c=r.cells.find(c=>c.itemId===item.id);ok(await mark(f,r,item,c));let row=(await page(f)).rows.find(x=>x.id===r.id),water=row.cells.find(c=>c.itemId===item.id);assert.equal(water.completed,true);assert.equal(water.completionDate,null);assert.equal(row.cells.find(c=>c.itemId!==item.id).completed,false);
 for(const date of ['','2026-02-30','2026-10-16'])assert.equal((await mark(f,r,item,water,true,date)).status,422);
 ok(await mark(f,r,item,water,true,'2026-10-14'));water=(await page(f)).rows.find(x=>x.id===r.id).cells.find(c=>c.itemId===item.id);ok(await mark(f,r,item,water,false,null));assert.equal((await page(f)).rows.find(x=>x.id===r.id).cells.find(c=>c.itemId===item.id).completed,false);
 const taipei=p.rows.find(r=>r.storeName==='台北門市');assert.equal((await mark(f,taipei,item,c)).status,404)
 }finally{f.sql.close()}});
test('idempotent requests, stale versions, concurrent writes and request-key reuse are guarded',async()=>{const f=monthlyFixture();try{const p=await setup(f),r=p.rows.find(r=>r.storeName==='高雄門市'),item=p.settings.items[0],c=r.cells.find(c=>c.itemId===item.id),key=crypto.randomUUID();ok(await mark(f,r,item,c,true,null,{requestKey:key}));ok(await mark(f,r,item,c,true,null,{requestKey:key}));assert.equal((await mark(f,r,item,c,true,'2026-10-14',{requestKey:key})).status,409);assert.equal((await mark(f,r,item,c)).status,409);
 const other=p.settings.items[1],cell=r.cells.find(c=>c.itemId===other.id);const results=await Promise.all([mark(f,r,other,cell,true,null),mark(f,r,other,cell,true,'2026-10-13')]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM store_monthly_events WHERE row_id=?').get(r.id).n,2)
 }finally{f.sql.close()}});
test('failed event insert rolls back cell and shared Audit atomically',async()=>{const f=monthlyFixture();try{const p=await setup(f),r=p.rows.find(r=>r.storeName==='高雄門市'),item=p.settings.items[0],cell=r.cells.find(c=>c.itemId===item.id),count=f.sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n;f.sql.exec("CREATE TRIGGER synthetic_fail_monthly BEFORE INSERT ON store_monthly_events BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");assert.equal((await mark(f,r,item,cell)).status,500);assert.equal(f.sql.prepare('SELECT completed FROM store_monthly_cells WHERE row_id=? AND item_id=?').get(r.id,item.id).completed,0);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n,count)}finally{f.sql.close()}});
test('history is per-row newest-first and supports cursor pagination',async()=>{const f=monthlyFixture();try{const p=await setup(f),r=p.rows.find(r=>r.storeName==='高雄門市'),item=p.settings.items[0];for(let i=0;i<22;i++){const row=(await page(f)).rows.find(x=>x.id===r.id);ok(await mark(f,r,item,row.cells.find(c=>c.itemId===item.id),i%2===0))}const path='/rows/'+encodeURIComponent(r.id)+'/history',h=ok(await f.call(path));assert.equal(h.rows.length,20);assert(h.nextCursor);assert.equal(h.rows[0].kind,'取消完成');assert.equal(h.rows[0].actorName,'合成同事');const older=ok(await f.call(path+'?cursor='+h.nextCursor));assert.equal(older.rows.length,2);assert(older.rows.every(e=>e.id<h.nextCursor));assert.equal(ok(await f.call('/rows/'+encodeURIComponent(p.rows.find(x=>x.id!==r.id).id)+'/history')).rows.length,0)}finally{f.sql.close()}});
test('settings prevent deletion, duplicate names, unknown stores, stale writes; more than 100 items work',async()=>{const f=monthlyFixture();try{let p=await setup(f);assert.equal((await settings(f,'stores',[])).status,422);assert.equal((await settings(f,'items',[{name:'錯誤',enabled:true,storeIds:['unknown']}])).status,422);assert.equal((await settings(f,'stores',p.settings.stores.map(s=>({id:s.id,name:'重複',enabled:true})))).status,422);assert.equal((await settings(f,'stores',p.settings.stores.map(s=>({id:s.id,name:s.name,enabled:true})),{expectedVersion:0})).status,409);
 ok(await settings(f,'items',[...p.settings.items.map(i=>({id:i.id,name:i.name,enabled:true,storeIds:p.settings.stores.map(s=>s.id)})),...Array.from({length:130},(_,i)=>({name:'項目'+i,enabled:true,storeIds:p.settings.stores.map(s=>s.id)}))]));p=await page(f);assert.equal(p.settings.items.length,132);assert.equal(p.rows[0].cells.length,132)
 }finally{f.sql.close()}});
test('period stop cancellation preserves historical periods',()=>{let p=[{from:'2026-10'}];p=setMonthlyEnabled(p,false,'2026-10');assert.equal(activeInMonth(p,'2026-10'),true);assert.equal(activeInMonth(p,'2026-11'),false);p=setMonthlyEnabled(p,true,'2026-10');assert.equal(activeInMonth(p,'2026-11'),true)});
test('real Worker dispatch uses independent module gate and daily cron creates month rows with backup disabled',async()=>{const f=monthlyFixture('ADMIN');try{await setup(f);f.setRole('USER');const response=await monthlyWorker.fetch(new Request('https://test.local/api/business/store/monthly',{headers:{cookie:'cyweb_identity_session=cyid_'+'a'.repeat(64)}}),f.env);assert.equal(response.status,200);assert.equal((await response.json()).data.canManage,false);await monthlyWorker.scheduled({cron:CYWEB_CRON,scheduledTime:Date.parse('2026-10-31T16:00:00Z')},{DB:f.db,BACKUP_SCHEDULE_ENABLED:'false'});await monthlyWorker.scheduled({cron:CYWEB_CRON,scheduledTime:Date.parse('2026-10-31T16:00:00Z')},{DB:f.db,BACKUP_SCHEDULE_ENABLED:'false'});assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM store_monthly_rows WHERE month='2026-11'").get().n,2)}finally{f.sql.close()}});

test('changes after next-month generation hide stopped applicability without deleting completion or history, and re-enable restores it',async()=>{const f=monthlyFixture();try{let p=await setup(f);f.setNow('2026-10-16T00:00:00Z');p=await page(f);const water=p.settings.items[0],next=p.rows.find(r=>r.month==='2026-11'&&r.storeName==='高雄門市');ok(await mark(f,next,water,next.cells.find(c=>c.itemId===water.id),true,'2026-10-15'));const cells=f.sql.prepare('SELECT count(*) n FROM store_monthly_cells').get().n;ok(await settings(f,'items',p.settings.items.map(i=>({id:i.id,name:i.name,note:'保留備註',enabled:i.id!==water.id,storeIds:p.settings.stores.map(s=>s.id)}))));p=await page(f);assert(!p.rows.find(r=>r.id===next.id).cells.some(c=>c.itemId===water.id));assert(p.rows.filter(r=>r.month==='2026-10').some(r=>r.cells.some(c=>c.itemId===water.id)));assert.equal(f.sql.prepare('SELECT completed FROM store_monthly_cells WHERE row_id=? AND item_id=?').get(next.id,water.id).completed,1);assert(f.sql.prepare('SELECT count(*) n FROM store_monthly_cells').get().n>=cells);assert.equal((await mark(f,next,water,{version:2},true,null)).status,404);ok(await settings(f,'items',p.settings.items.map(i=>({id:i.id,name:i.name,note:i.note,enabled:true,storeIds:p.settings.stores.map(s=>s.id)}))));p=await page(f);assert.equal(p.rows.find(r=>r.id===next.id).cells.find(c=>c.itemId===water.id).completed,true);assert.equal(p.settings.items[0].note,'保留備註');assert.equal(f.sql.prepare('SELECT count(*) n FROM store_monthly_events WHERE row_id=?').get(next.id).n,1)}finally{f.sql.close()}});

test('real daily cron pre-generates next month at midnight on the sixteenth and repeats without duplicate cells',async()=>{const f=monthlyFixture();try{await setup(f);const controller={cron:CYWEB_CRON,scheduledTime:Date.parse('2026-10-15T16:00:00Z')};await monthlyWorker.scheduled(controller,{DB:f.db,BACKUP_SCHEDULE_ENABLED:'false'});assert.equal(f.sql.prepare('SELECT generated_through FROM store_monthly_settings').get().generated_through,'2026-11');assert.equal(f.sql.prepare('SELECT count(*) n FROM store_monthly_rows').get().n,4);await monthlyWorker.scheduled(controller,{DB:f.db,BACKUP_SCHEDULE_ENABLED:'false'});assert.equal(f.sql.prepare('SELECT count(*) n FROM store_monthly_rows').get().n,4);assert.equal(f.sql.prepare('SELECT count(*) n FROM store_monthly_cells').get().n,6)}finally{f.sql.close()}});

test('monthly schedule history retains past months, supports all kinds and legacy items',()=>{
 const item={};assert.equal(scheduleAppliesInMonth(item,'2025-12'),true);
 item.schedules=setMonthlySchedule([], 'ODD', [], '2026-11');
 assert.equal(scheduleAppliesInMonth(item,'2026-10'),true);
 assert.equal(scheduleAppliesInMonth(item,'2026-11'),true);
 assert.equal(scheduleAppliesInMonth(item,'2026-12'),false);
 item.schedules=setMonthlySchedule(item.schedules,'EVEN',[],'2027-01');
 assert.equal(scheduleAppliesInMonth(item,'2026-11'),true);
 assert.equal(scheduleAppliesInMonth(item,'2027-01'),false);
 assert.equal(scheduleAppliesInMonth(item,'2027-02'),true);
 item.schedules=setMonthlySchedule(item.schedules,'CUSTOM',[12,3,3].filter((v,i,a)=>a.indexOf(v)===i),'2027-02');
 assert.equal(scheduleAppliesInMonth(item,'2027-02'),false);
 assert.equal(scheduleAppliesInMonth(item,'2027-03'),true);
 assert.equal(scheduleAppliesInMonth(item,'2027-12'),true);
 item.schedules=setMonthlySchedule(item.schedules,'ALL',[],'2027-02');
 assert.equal(item.schedules.filter(s=>s.from==='2027-02').length,1);
 assert.equal(scheduleInMonth(item,'2027-04').kind,'ALL');
});
test('D1 monthly schedule materialization excludes off-month cells, keeps completed history and rejects invalid custom months',async()=>{
 const f=monthlyFixture();try{
  let p=await setup(f);
  const water=p.settings.items[0],store=p.settings.stores[1],first=p.rows.find(r=>r.month==='2026-10'&&r.storeId===store.id);
  ok(await mark(f,first,water,first.cells.find(c=>c.itemId===water.id),true,'2026-10-14'));
  f.setNow('2026-11-03T00:00:00Z');p=await page(f);
  const settingsRows=(kind,months)=>p.settings.items.map(i=>({id:i.id,name:i.name,enabled:true,storeIds:[store.id],schedule:i.id===water.id?{kind,...(months?{months}:{})}:{kind:'ALL'}}));
  assert.equal((await settings(f,'items',settingsRows('CUSTOM',[]))).status,422);
  assert.equal((await settings(f,'items',settingsRows('CUSTOM',[1,1]))).status,422);
  assert.equal((await settings(f,'items',settingsRows('CUSTOM',[0,13]))).status,422);
  ok(await settings(f,'items',settingsRows('ODD')));
  p=await page(f);assert.equal(p.settings.items[0].schedules.at(-1).from,'2026-11');
  assert.equal(p.rows.find(r=>r.id===first.id).cells.find(c=>c.itemId===water.id).completed,true);
  f.setNow('2026-12-02T00:00:00Z');p=await page(f);
  assert(!p.rows.find(r=>r.month==='2026-12'&&r.storeId===store.id).cells.some(c=>c.itemId===water.id));
  assert.equal(f.sql.prepare("SELECT count(*) n FROM store_monthly_cells c JOIN store_monthly_rows r ON r.id=c.row_id WHERE r.month='2026-12' AND c.item_id=?").get(water.id).n,0);
  f.setNow('2027-01-02T00:00:00Z');p=await page(f);
  assert(p.rows.find(r=>r.month==='2027-01'&&r.storeId===store.id).cells.some(c=>c.itemId===water.id));
  ok(await settings(f,'items',settingsRows('CUSTOM',[4,12])));p=await page(f);
  assert.equal(p.settings.items[0].schedules.at(-1).kind,'CUSTOM');
  assert(p.rows.find(r=>r.id===first.id).cells.find(c=>c.itemId===water.id).completed);
  const before=p.settings.items[0].schedules.length;
  ok(await settings(f,'items',settingsRows('CUSTOM',[12,4])));p=await page(f);
  assert.equal(p.settings.items[0].schedules.length,before);
 }finally{f.sql.close()}
});

test('monthly editing closes at the following sixteenth Taipei midnight, including year rollover',async()=>{
 assert.equal(monthlyEditDeadline('2026-11'),'2026-12-16');
 assert.equal(monthlyEditLocked('2026-11','2026-12-15T15:59:59.999Z'),false);
 assert.equal(monthlyEditLocked('2026-11','2026-12-15T16:00:00.000Z'),true);
 assert.equal(monthlyEditDeadline('2026-12'),'2027-01-16');
 assert.equal(monthlyEditLocked('2026-12','2027-01-15T15:59:59.999Z'),false);
 assert.equal(monthlyEditLocked('2026-12','2027-01-15T16:00:00.000Z'),true);
 const f=monthlyFixture();try{
  f.setNow('2026-11-01T00:00:00Z');const p=await setup(f),r=p.rows.find(r=>r.month==='2026-11'&&r.storeName==='高雄門市'),item=p.settings.items[0],water=r.cells.find(c=>c.itemId===item.id);
  f.setNow('2026-12-15T15:59:59.999Z');ok(await mark(f,r,item,water,true,'2026-12-15'));
  const saved=f.sql.prepare('SELECT * FROM store_monthly_cells WHERE row_id=? AND item_id=?').get(r.id,item.id),events=f.sql.prepare('SELECT count(*) n FROM store_monthly_events WHERE row_id=?').get(r.id).n;
  f.setNow('2026-12-15T16:00:00.000Z');
  const other=p.settings.items[1],untouched=r.cells.find(c=>c.itemId===other.id);
  for(const [role,target,cell,completed,date] of [['USER',other,untouched,true,null],['SUPER_ADMIN',item,{version:saved.version},true,'2026-12-14'],['ADMIN',item,{version:saved.version},false,null]]){
   f.setRole(role);const result=await mark(f,r,target,cell,completed,date);assert.equal(result.status,409);assert.equal(result.body.error.code,'MONTHLY_EDIT_CLOSED');
  }
  assert.deepEqual(f.sql.prepare('SELECT * FROM store_monthly_cells WHERE row_id=? AND item_id=?').get(r.id,item.id),saved);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM store_monthly_events WHERE row_id=?').get(r.id).n,events);
  assert.equal((await f.call('/rows/'+encodeURIComponent(r.id)+'/history')).status,200);
 }finally{f.sql.close()}
});

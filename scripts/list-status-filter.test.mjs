// 銷售工單、瑕疵、工作日誌清單的狀態可複選（使用者 2026-12-28）：任一狀態符合即列出，各狀態筆數不受勾選影響。
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync as read} from 'node:fs';
import {build} from 'esbuild';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
const bundle=await build({stdin:{contents:`export {SalesWorkOrderRepository} from "./worker/sales-order/sales-order-repository"; export {SalesWorkOrderService} from "./worker/sales-order/sales-order-service"; export {DefectRepository} from "./worker/defect/defect-repository"; export {WorkLogRepository} from "./worker/worklog/work-log-repository"; export {normalizeWorkLogSearchQuery} from "./worker/worklog/work-log-validation";`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'});
const code=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const at='2026-12-28T01:00:00.000Z';
const fill=(f,table,statuses,extra=()=>({}))=>statuses.forEach((status,i)=>{
 const more=extra(i),need=f.sql.prepare(`PRAGMA table_info(${table})`).all().filter(c=>c.name in more||c.notnull&&c.dflt_value===null&&!c.pk);
 const values=need.map(c=>c.name in more?more[c.name]:c.name==='status_code'?status:/_ref$/.test(c.name)?'T-'+i:/date|_from$|_to$/.test(c.name)?'2026-12-2'+i:/_at$/.test(c.name)?at:/INT/i.test(c.type)?1:'x');
 f.sql.prepare(`INSERT INTO ${table}(${need.map(c=>c.name)}) VALUES(${need.map(()=>'?')})`).run(...values);
});
test('several statuses list together; counts keep every status',async()=>{
 const f=botCenterFixture();
 try{
  f.sql.exec('PRAGMA foreign_keys=OFF');
  fill(f,'sales_work_orders',['created','waiting_stock','waiting_stock','shipped']);
  const repo=new code.SalesWorkOrderRepository(f.env.DB),list=async statusCodes=>{const r=await repo.search({statusCodes});return [r.items.map(x=>x.statusCode).sort(),r.statusCounts]};
  const counts={created:1,waiting_stock:2,shipped:1};
  assert.deepEqual(await list(undefined),[['created','shipped','waiting_stock','waiting_stock'],counts]);
  assert.deepEqual(await list(['created','waiting_stock']),[['created','waiting_stock','waiting_stock'],counts]);
  assert.deepEqual(await list(['shipped']),[['shipped'],counts]);
  await assert.rejects(new code.SalesWorkOrderService(f.env.DB,{}).search({statusCodes:['created','bad']}));
 }finally{f.sql.close()}
});
test('voided defects are their own status and stay hidden until ticked',async()=>{
 const f=botCenterFixture();
 try{
  f.sql.exec('PRAGMA foreign_keys=OFF');
  fill(f,'defect_reports',['created','processing','processing','resolved'],i=>i===2?{invalidated_at:at,invalidated_by_employee_id:1}:{});
  const repo=new code.DefectRepository(f.env.DB),list=async query=>{const r=await repo.search(query);return [r.items.map(x=>x.invalidatedAt?'voided':x.statusCode).sort(),r.statusCounts]};
  const counts={created:1,processing:1,resolved:1,voided:1};
  assert.deepEqual(await list({}),[['created','processing','resolved'],counts]);
  assert.deepEqual(await list({statusCodes:['voided']}),[['voided'],counts]);
  assert.deepEqual(await list({statusCodes:['processing','voided']}),[['processing','voided'],counts]);
  assert.deepEqual(await list({statusCodes:['processing']}),[['processing'],counts],'a voided record never shows under its old progress');
  assert.deepEqual((await list({includeInvalid:true}))[0],['created','processing','resolved','voided']);
 }finally{f.sql.close()}
});
test('work logs filter by several statuses and refuse unknown ones',async()=>{
 const f=botCenterFixture();
 try{
  f.sql.exec('PRAGMA foreign_keys=OFF');fill(f,'work_logs',['created','pending_review','reviewed'],i=>({reviewed_by:i===2?1:null,reviewed_at:i===2?at:null,final_score:i===2?1:null,average_daily_score:i===2?1:null}));
  const repo=new code.WorkLogRepository(f.env.DB),r=await repo.search({statusCodes:['created','reviewed']});
  assert.deepEqual(r.items.map(x=>x.statusCode).sort(),['created','reviewed']);assert.deepEqual(r.statusCounts,{created:1,pending_review:1,reviewed:1});
  const dates=async query=>(await repo.search(query)).items.map(x=>x.logDate).sort();
  assert.deepEqual(await dates({dateFrom:'2026-12-21',dateTo:'2026-12-22'}),['2026-12-21','2026-12-22'],'both ends count');
  assert.deepEqual(await dates({dateTo:'2026-12-20'}),['2026-12-20']);
  assert.equal((await dates({employeeIds:[1,2]})).length,3);assert.deepEqual(await dates({employeeId:2,employeeIds:[1]}),[],'picking people never widens the own-records limit');
  assert.throws(()=>code.normalizeWorkLogSearchQuery({statusCodes:['created','bad']}));
 }finally{f.sql.close()}
});
test('the list sends one statusCode per checked status',()=>{
 assert.match(read('src/runtime/api/sales-order-runtime-client.ts','utf8'),/for \(const code of query\.statusCodes \?\? \[\]\) params\.append\("statusCode", code\)/);
 assert.match(read('src/runtime/api/defect-runtime-client.ts','utf8'),/for \(const code of query\.statusCodes \?\? \[\]\) params\.append\("statusCode", code\)/);
 assert.match(read('src/runtime/api/work-log-runtime-client.ts','utf8'),/for \(const item of value\) params\.append\(key, String\(item\)\)/);
 for(const file of ['business-api-phase2-routes','business-api-routes'])assert.match(read('worker/http/'+file+'.ts','utf8'),/searchParams\.getAll\("statusCode"\)/);
});

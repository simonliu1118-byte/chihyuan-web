// 銷售工單清單的狀態可複選（使用者 2026-12-28）：任一狀態符合即列出，各狀態筆數不受勾選影響。
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync as read} from 'node:fs';
import {build} from 'esbuild';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
const bundle=await build({stdin:{contents:`export {SalesWorkOrderRepository} from "./worker/sales-order/sales-order-repository"; export {SalesWorkOrderService} from "./worker/sales-order/sales-order-service";`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'});
const code=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const at='2026-12-28T01:00:00.000Z';
test('several statuses list together; counts keep every status',async()=>{
 const f=botCenterFixture();
 try{
  f.sql.exec('PRAGMA foreign_keys=OFF');
  const need=f.sql.prepare('PRAGMA table_info(sales_work_orders)').all().filter(c=>c.notnull&&c.dflt_value===null&&!c.pk);
  ['created','waiting_stock','waiting_stock','shipped'].forEach((status,i)=>{
   const values=need.map(c=>c.name==='status_code'?status:c.name==='work_order_ref'?'T-'+i:c.name==='order_date'?'2026-12-28':/_at$/.test(c.name)?at:/INT/i.test(c.type)?1:'x');
   f.sql.prepare(`INSERT INTO sales_work_orders(${need.map(c=>c.name)}) VALUES(${need.map(()=>'?')})`).run(...values);
  });
  const repo=new code.SalesWorkOrderRepository(f.env.DB),list=async statusCodes=>{const r=await repo.search({statusCodes});return [r.items.map(x=>x.statusCode).sort(),r.statusCounts]};
  const counts={created:1,waiting_stock:2,shipped:1};
  assert.deepEqual(await list(undefined),[['created','shipped','waiting_stock','waiting_stock'],counts]);
  assert.deepEqual(await list(['created','waiting_stock']),[['created','waiting_stock','waiting_stock'],counts]);
  assert.deepEqual(await list(['shipped']),[['shipped'],counts]);
  await assert.rejects(new code.SalesWorkOrderService(f.env.DB,{}).search({statusCodes:['created','bad']}));
 }finally{f.sql.close()}
});
test('the list sends one statusCode per checked status',()=>{
 assert.match(read('src/runtime/api/sales-order-runtime-client.ts','utf8'),/for \(const code of query\.statusCodes \?\? \[\]\) params\.append\("statusCode", code\)/);
 assert.match(read('worker/http/business-api-phase2-routes.ts','utf8'),/searchParams\.getAll\("statusCode"\)/);
});

// V0.34.14 人事假別改手把排序：PUT ids、10/20/30、稽核、衝突、新增排最後、修改不動順序、畫面沒有數字排序欄。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {botCenterFixture} from './test-support/bot-center-fixture.mjs';
import {compiled} from './test-support/hr-ui-fixture.mjs';
const {handleHrPhase2bRoute}=await compiled('worker/http/hr-phase2b-routes.ts');

function setup(){
 const f=botCenterFixture(),ctx={actor:1,now:'2026-12-22T00:00:00Z',requestId:'leave-order'};
 const call=async(method,json)=>{
  const request=new Request('https://acceptance.test/api/business/hr/settings/leave-types',{method,headers:{'content-type':'application/json'},body:json===undefined?undefined:JSON.stringify(json)});
  const response=await handleHrPhase2bRoute(request,f.db,ctx,{});return {status:response.status,body:await response.json()};
 };
 const rows=()=>f.sql.prepare('SELECT id,code,name,sort_order FROM hr_leave_types ORDER BY sort_order,id').all().map(r=>({...r}));
 return {f,call,rows};
}

test('leave types: drag order saves 10,20,30 with an audit; a stale or partial list is refused',async()=>{
 const {f,call,rows}=setup();try{
  const before=rows().map(r=>r.id),ids=[...before].reverse();
  assert.equal((await call('PUT',{ids})).status,200);
  assert.deepEqual(rows().map(r=>[r.id,r.sort_order]),ids.map((id,i)=>[id,(i+1)*10]));
  const audit=f.sql.prepare("SELECT before_json,after_json FROM audit_events WHERE entity_type='hr_setting' AND entity_key='leave-types:order'").all();
  assert.equal(audit.length,1);assert.deepEqual(JSON.parse(audit[0].after_json),{ids});assert.deepEqual(JSON.parse(audit[0].before_json),{ids:before});
  for(const bad of [ids.slice(1),[...ids,99999],[ids[0],...ids.slice(0,-1)]])assert.equal((await call('PUT',{ids:bad})).status,409);
  assert.deepEqual(rows().map(r=>r.id),ids);
 }finally{f.sql.close()}
});

test('leave types: a new type goes last and editing keeps the dragged position',async()=>{
 const {f,call,rows}=setup();try{
  const last=rows().at(-1).sort_order;
  assert.equal((await call('POST',{code:'測',name:'合成公司假',isActive:true})).status,200);
  const added=rows().at(-1);assert.deepEqual([added.code,added.sort_order],['測',last+10]);
  assert.equal((await call('PATCH',{id:added.id,name:'合成改名',isActive:false})).status,200);
  assert.deepEqual(rows().at(-1),{...added,name:'合成改名'});
 }finally{f.sql.close()}
});

test('leave type UI source: 項次 and grip, no numeric sort field, no card layout',()=>{
 const source=readFileSync('src/runtime/modules/HrLeaveTypeSettings.tsx','utf8');
 assert.doesNotMatch(source,/label="排序"|sortOrder|stacked|上移|下移/);
 assert.match(source,/<ReorderHandle/);assert.match(source,/<th className="cy-hrs-seq">項次<\/th>/);
});

// V0.34.8：WEB 依實際工作事件自行判斷 BOT 動態（不含 /progress 狀態回報）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {botCenterFixture as fixture} from './test-support/bot-center-fixture.mjs';
const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.body));return r.body.data};
const bots=async f=>{await f.call('/api/bot-center');return bots2(f)};
const bots2=async f=>Object.fromEntries(ok(await f.call('/api/bot-center/progress')).bots.map(b=>[b.code,b]));
const id=(f,code)=>f.sql.prepare('SELECT id FROM bot_profiles WHERE code=?').get(code).id;
const T=d=>`2026-12-${String(d).padStart(2,'0')}T00:00:00.000Z`;
test('lastActivity is the newest real work event of each BOT, never the status update',async t=>{
 const f=fixture();t.after(()=>f.sql.close());
 let b=await bots(f);
 assert.equal(b.SOCIAL_EDITOR.lastActivityAt,null);assert.equal(b.SOCIAL_EDITOR.lastActivity,null);
 const sid=id(f,'SOCIAL_EDITOR'),cid=id(f,'CEO');
 f.sql.prepare("UPDATE bot_profiles SET updated_at=?,summary='12/15 早巡',status='working' WHERE id=?").run(T(30),sid);
 b=await bots(f);assert.equal(b.SOCIAL_EDITOR.lastActivity,null,'a status update alone is not activity');
 f.sql.prepare("INSERT INTO bot_reports(bot_id,title,body,reported_at) VALUES(?,?,?,?)").run(sid,'回報A','b',T(2));
 b=await bots(f);assert.deepEqual(b.SOCIAL_EDITOR.lastActivity,{kind:'report',title:'回報A',at:T(2)});
 f.sql.prepare("INSERT INTO bot_completions(bot_id,title,detail,completed_at,work_type) VALUES(?,?,?,?,'general')").run(sid,'完成B','',T(3));
 f.sql.prepare("INSERT INTO bot_drafts(bot_id,title,body,created_at) VALUES(?,?,?,?)").run(sid,'稿C','x',T(4));
 b=await bots(f);assert.deepEqual(b.SOCIAL_EDITOR.lastActivity,{kind:'draft',title:'稿C',at:T(4)});
 f.sql.prepare("INSERT INTO bot_patrol_sessions(bot_id,session_ref,day,label,updated_at) VALUES(?,?,?,?,?)").run(sid,'s1','2026-12-05','早巡',T(5));
 b=await bots(f);assert.deepEqual(b.SOCIAL_EDITOR.lastActivity,{kind:'session',title:'早巡',at:T(5)});
 f.sql.prepare("INSERT INTO bot_deliveries(bot_id,event_ref,kind,title,body,sent_at,approval_source) VALUES(?,?,?,?,?,?,?)").run(sid,'e1','post','貼文D','x',T(6),'cyweb');
 b=await bots(f);assert.deepEqual(b.SOCIAL_EDITOR.lastActivity,{kind:'delivery',title:'貼文D',at:T(6)});
 assert.equal(b.SOCIAL_EDITOR.lastActivityAt,T(6));assert.equal(b.CEO.lastActivityAt,null);
 f.sql.prepare("INSERT INTO bot_completions(bot_id,title,detail,completed_at,work_type) VALUES(?,?,?,?,'general')").run(cid,'CEO完成','',T(7));
 b=await bots(f);assert.deepEqual(b.CEO.lastActivity,{kind:'completion',title:'CEO完成',at:T(7)});assert.equal(b.SOCIAL_EDITOR.lastActivityAt,T(6));
});
test('legacy /progress still accepts status (incl. blocked with reason) and never counts as activity',async t=>{
 const f=fixture();t.after(()=>f.sql.close());
 const token=ok(await f.call('/api/bot-center/bots/SOCIAL_EDITOR/credential','POST')).token;
 const r=await f.call('/api/bot-ingest/progress','POST',{status:'blocked',summary:'登入失效'},{authorization:'Bearer '+token});
 assert.equal(r.status,200,JSON.stringify(r.body));
 const b=(await bots(f)).SOCIAL_EDITOR;
 assert.equal(b.status,'blocked');assert.equal(b.summary,'登入失效');assert.equal(b.lastActivity,null);
});

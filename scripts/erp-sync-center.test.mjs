import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { botCenterFixture } from "./test-support/bot-center-fixture.mjs";

// V0.35.12 帳號與系統 › ERP 同步。全部為合成資料。
const bundle = await build({ stdin:{contents:`
  export * from "./worker/erp/sync-center"; export * from "./worker/erp/sync-schedule"; export * from "./shared/erp-sync-center";
  export {scheduleFinanceRefresh} from "./worker/finance/erp-snapshots"; export {scheduleCustomerSync} from "./worker/customer/customer-erp-sync";
  export {handleErpSyncRoute} from "./worker/http/erp-sync-routes";`,resolveDir:process.cwd()}, bundle:true,write:false,platform:"node",format:"esm" });
const code = await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
function setup(role="ADMIN"){
  const f=botCenterFixture(role);
  const api=async(path="",method="GET",body)=>{const r=await code.handleErpSyncRoute(new Request("https://fixture.invalid/api/erp/sync"+path,{method,
    headers:{"content-type":"application/json",cookie:"cyweb_identity_session=cyid_"+"a".repeat(64)},body:body===undefined?undefined:JSON.stringify(body)}),f.env,"sync-test");
    return {status:r.status,...await r.json()}};
  return {...f,api};
}
const taipei=(day,hm)=>Date.parse(`${day}T${hm}:00.000+08:00`), iso=ms=>new Date(ms).toISOString();

test("總覽：六項、預設時間；修改只存有改的，留異動紀錄；格式不對不收",async()=>{
  const f=setup();
  try{
    const first=(await f.api()).data;
    assert.deepEqual(first.items.map(i=>[i.kind,i.time,i.limit]),[["CUSTOMER","01:30",null],["SUPPLIER","01:40",null],["RECEIVABLE","02:00",null],["PAYABLE","02:10",null],["ITEM","02:30",null],["ITEM_DETAIL","03:30",300]]);
    const audits=()=>f.sql.prepare("SELECT entity_key,before_json,after_json FROM audit_events WHERE entity_type='erp_sync_schedule' ORDER BY id").all();
    const saved=await f.api("","PUT",{times:{CUSTOMER:"01:30",PAYABLE:"04:05",ITEM_DETAIL:"03:30"},limit:200});
    assert.equal(saved.status,200,JSON.stringify(saved));
    assert.equal(saved.data.items[3].time,"04:05");assert.equal(saved.data.items[5].limit,200);
    assert.deepEqual(audits().map(a=>a.entity_key),["應付帳款","商品庫別輪替"]);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM erp_sync_schedules").get().n,1);
    for(const body of [{times:{ITEM:"24:00"}},{times:{ITEM:"2:30"}},{times:{OTHER:"02:30"}},{times:{},limit:0},{times:{},limit:1001},{},null])assert.equal((await f.api("","PUT",body)).status,422,JSON.stringify(body));
    assert.equal(audits().length,2);
    assert.equal((await f.api("/OTHER")).status,404);
  }finally{f.sql.close()}
});

test("一般使用者不能看也不能按",async()=>{
  const f=setup("USER");
  try{ for(const [path,method,body] of [["","GET"],["","PUT",{times:{}}],["/ITEM","GET"],["/ITEM","POST"],["/missing-items","POST"]])assert.equal((await f.api(path,method,body)).status,403); }finally{f.sql.close()}
});

test("實際跑多久：從查詢程式開始做算起，不含排隊；每次只記一筆，平常取中間值",async()=>{
  const f=setup();
  try{
    const now=Date.now();
    const run=(id,queued,start,end,status="succeeded")=>{
      f.sql.prepare("INSERT INTO customer_erp_sync_runs(id,kind,trigger_type,started_at,completed_at,status) VALUES(?,'CUSTOMER_SYNC','scheduled',?,?,?)").run(id,iso(queued),iso(end),status);
      f.sql.prepare("INSERT INTO erp_item_queries(id,query_type,item_no,status,created_at,started_at,completed_at,expires_at,item_sync_run_id) VALUES(?,'CUSTOMER_SYNC','T0','DONE',?,?,?,?,?)").run("q"+id,iso(queued),iso(start),iso(end),iso(end),id);
    };
    const m=60000;
    run("a",now-300*m,now-200*m,now-196*m); run("b",now-190*m,now-180*m,now-170*m); run("c",now-160*m,now-150*m,now-145*m); run("x",now-140*m,now-130*m,now-70*m,"failed");
    const item=(await f.api()).data.items[0];
    assert.deepEqual([item.usual,item.longest],[5,10],"失敗的不算");
    await f.api();
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM erp_sync_times").get().n,4);
    assert.equal((await f.api("/CUSTOMER")).data.runs.length,4);
  }finally{f.sql.close()}
});

test("照設定的時間開始；今天跑過才改晚，明天才照新時間；跨午夜的 30 分鐘內也算",async()=>{
  assert.equal(code.inStartWindow("23:50",taipei("2026-12-30","00:10")),true);
  assert.equal(code.inStartWindow("23:50",taipei("2026-12-30","00:25")),false);
  assert.equal(code.inStartWindow("01:30",taipei("2026-12-30","01:29")),false);
  const f=setup();
  try{
    f.sql.prepare("INSERT INTO erp_sync_schedules(kind,start_time,updated_at) VALUES('CUSTOMER','05:00',?)").run(iso(taipei("2026-12-20","10:00")));
    f.sql.prepare("INSERT INTO customer_erp_sync_runs(id,kind,trigger_type,scheduled_day,started_at,completed_at,status) VALUES('old','CUSTOMER_SYNC','scheduled','2026-12-29',?1,?1,'succeeded')").run(iso(taipei("2026-12-29","05:00")));
    f.sql.prepare("INSERT INTO erp_item_agent_status(id,last_seen_at,agent_version,erp_state) VALUES(1,?,?,?)").run(iso(Date.now()),"V1.4.9","READY");
    const n=()=>f.sql.prepare("SELECT COUNT(*) n FROM customer_erp_sync_runs").get().n;
    await code.scheduleCustomerSync(f.db,taipei("2026-12-30","01:30"));assert.equal(n(),1);
    await code.scheduleCustomerSync(f.db,taipei("2026-12-30","05:00"));assert.equal(n(),2);
  }finally{f.sql.close()}
});

test("時間帶：後一項撞到前一項要等；18:00 以後算前一晚",()=>{
  const line=code.syncTimeline([{kind:"ITEM",time:"02:30",usual:90},{kind:"ITEM_DETAIL",time:"03:30",usual:60},{kind:"CUSTOMER",time:"23:50",usual:20}]);
  assert.equal(line.get("CUSTOMER").waitsFor,null);assert.equal(line.get("ITEM").waitsFor,null);
  assert.equal(line.get("ITEM_DETAIL").waitsFor,"ITEM");assert.equal(line.get("ITEM_DETAIL").start,240);
});

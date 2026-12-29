import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { botCenterFixture } from "./test-support/bot-center-fixture.mjs";

const bundle = await build({
  stdin:{contents:`
    export * from "./worker/item/item-erp-sync";
    export * from "./worker/item/erp-missing";
    export * from "./shared/item-erp-sync";
    export {handleBusinessApiRoute} from "./worker/http/business-api-routes";
    export {handleErpItemQueryRoute} from "./worker/http/erp-item-query-routes";
    export { AuditService } from "./worker/audit/audit-service";
  `,resolveDir:process.cwd()}, bundle:true,write:false,platform:"node",format:"esm",
});
const code = await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const token = "a".repeat(43);
const field = (name,value)=>({name,value});
const fields = (id, other={})=>[
  field("品號",id),field("品名","合成商品 "+id),field("單位","盒"),
  ...Object.entries(other).map(([key,value])=>field(key,value)),
];
const at = new Date().toISOString();
const agentAuth = {authorization:"Bearer "+token};
const userAuth = {cookie:"cyweb_identity_session=cyid_"+"a".repeat(64)};

function setup(role="SUPER_ADMIN") {
  const f=botCenterFixture(role);
  f.sql.prepare("INSERT INTO erp_item_agent_credentials(id,token_hash,created_at,updated_by) VALUES(1,?,?,1)")
    .run(createHash("sha256").update(token).digest("hex"),at);
  const request = async (handler,path,method,body,auth)=>{
    const response=await handler(new Request("https://fixture.invalid"+path,{
      method,headers:{"content-type":"application/json",...auth},
      body:body===undefined?undefined:JSON.stringify(body),
    }),f.env,"item-sync-test");
    return {status:response.status, ...(await response.json())};
  };
  const agent = (path,body)=>request(code.handleErpItemQueryRoute,"/api/erp-agent/item-queries/"+path,"POST",body,agentAuth);
  const items = (path="",method="GET",body)=>request(code.handleBusinessApiRoute,"/api/business/items"+path,method,body,userAuth);
  const claim = async (queryTypes=["ITEM_NO","ITEM_SYNC"])=>(await agent("claim",{queryTypes,agentVersion:"1.4.0",erpState:"BROWSE"})).data.job;
  const complete = (job,body)=>agent(job.id+"/complete",{elapsedMs:1000,...body});
  const page = (job,rows,truncated=false)=>complete(job,{
    outcome:rows.length?"FOUND":"NOT_FOUND",fields:[],warehouses:[],...(job.codes?{codes:job.codes}:{codeFrom:job.codeFrom,codeTo:job.codeTo}),
    total:rows.length,truncated,items:rows.map(fields=>({fields})),
  });
  const grant = module=>f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,?,1,?,1)").run(module,at);
  const refresh = id=>request(code.handleErpItemQueryRoute,"/api/erp/item-queries","POST",{itemNo:id,refreshItemMaster:true},userAuth);
  return {...f,items,claim,complete,page,grant,refresh,agent};
}

test("匯出欄名、選項及百分比分開保存，比對時忽略數值格式差異",()=>{
  const profile=code.parseErpItemProfile([
    field("品號","X0001"),field(" 會計","A"),field(" POS介面","B"),field("  商品","C"),
    field(" NTD","1,200.0000"),field("本階人工@","10"),field("品號屬性","P:採購件"),
    field("應稅否","1.應稅"),field("關稅率","0.00%"),field("庫存金額","1000"),
  ],true);
  assert.equal(profile.fields.會計分類,"A");
  assert.equal(profile.fields.POS分類,"B");
  assert.equal(profile.fields.商品分類,"C");
  assert.equal(profile.fields.最近進價本國幣,"1,200.0000");
  assert.deepEqual(profile.fields.品號屬性,{raw:"P:採購件",code:"P",label:"採購件"});
  assert.deepEqual(profile.fields.應稅否,{raw:"1.應稅",code:"1",label:"應稅"});
  assert.equal(profile.fields.關稅率,"0.00%");
  assert.equal(profile.fields.庫存金額,undefined);
  assert.equal(code.erpComparable("標準進價","1,200.0000"),code.erpComparable("標準進價","1200"));
  assert.equal(code.erpComparable("關稅率","0.00%"),"0");
  for(const input of [field("庫存數量","1e3"),field("庫存管理","T"),field("品號屬性","不合格式"),
    field("商品描述","a".repeat(4097)),field("品號","duplicate")])
    assert.throws(()=>code.parseErpItemProfile([...fields("X0001"),input]));
  assert.throws(()=>code.parseItemSyncTarget({codes:Array(101).fill("X1")}));
  assert.throws(()=>code.parseItemSyncTarget({codeFrom:"Z",codeTo:"A"}));
  assert.deepEqual(code.parseItemSyncTarget({codes:["X1","X1"]}),{codes:["X1"]});
});

const missing=(f,entity)=>f.sql.prepare("SELECT record_id,decision FROM erp_missing_reviews WHERE entity=?").all(entity).map(r=>({...r}));
test("分段全量、跳過重複接續品號、只寫有變動的品號，網站欄位保留",async()=>{
  const f=setup();
  try{
    assert.equal((await f.items("/erp-sync","POST")).status,202);
    assert.equal((await f.items("/erp-sync","POST")).status,409);
    const a=await f.claim();
    assert.equal(a.queryType,"ITEM_SYNC");
    assert.equal(a.includeCost,true);
    const one=fields("X0001",{"庫存數量":"12.0","標準進價":"100.000","應稅否":"1.應稅"});
    assert.equal((await f.page(a,[one],true)).data.status,"DONE");
    const b=await f.claim();
    assert.equal(b.codeFrom,"X0001");
    assert.equal((await f.page(b,[one,fields("X0002",{"標準售價":"150"})])).data.status,"DONE");
    assert.equal(f.sql.prepare("SELECT read_count FROM item_erp_sync_runs").get().read_count,2);
    assert.equal(f.sql.prepare("SELECT cost_tax_mode FROM items WHERE item_no='X0001'").get().cost_tax_mode,"exclusive");
    assert.equal((await f.items("/1","PATCH",{expectedRevision:1,notes:"網站備註",costTaxMode:"inclusive"})).status,200);
    const before=f.sql.prepare("SELECT * FROM items ORDER BY id").all();
    // ERP sync writes no 修改紀錄 at all (user 2026-12-09).
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action LIKE 'item.erp.%'").get().n,0);
    await f.items("/erp-sync","POST");
    const c=await f.claim();
    assert.equal((await f.page(c,[fields("X0001",{"庫存數量":"12","標準進價":"100","應稅否":"1:應稅"}),fields("X0002",{"標準售價":"150.0"})])).data.status,"DONE");
    assert.deepEqual(f.sql.prepare("SELECT * FROM items ORDER BY id").all(),before);
    await f.items("/erp-sync","POST");
    assert.equal((await f.page(await f.claim(),[fields("X0001",{"庫存數量":"20"}),fields("X0002")])).data.status,"DONE");
    const after=f.sql.prepare("SELECT * FROM items WHERE id=1").get();
    assert.equal(after.store_price,null);
    assert.equal(after.notes,"網站備註");
    assert.equal(after.cost_tax_mode,"inclusive");
    assert.equal(after.cost,1000000);
    assert.equal(after.revision,3);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action LIKE 'item.erp.%'").get().n,0);
    assert.deepEqual(f.sql.prepare("PRAGMA foreign_key_check").all(),[]);
    const explain=f.sql.prepare("EXPLAIN QUERY PLAN SELECT id FROM items WHERE is_active=1 AND item_no COLLATE NOCASE>=? AND item_no COLLATE NOCASE<=?").all("X0001","X0002");
    assert.match(explain[0].detail,/SEARCH.*idx_items_erp_sync_range/);
    assert.match(f.sql.prepare("EXPLAIN QUERY PLAN SELECT id FROM items WHERE item_no IN (?,?)").all("X0001","X0002")[0].detail,/SEARCH.*sqlite_autoindex_items/);
  }finally{f.sql.close()}
});

test("中途失敗保留先前批次；完整查無只列待確認，標為已刪除後再出現恢復相同商品 ID",async()=>{
  const f=setup();
  try{
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),[fields("X0001"),fields("X0002")]);
    const keep=f.sql.prepare("SELECT id FROM items WHERE item_no='X0001'").get().id;
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),[fields("X0002",{"商品描述":"新欄位"})],true);
    const fail=await f.claim();
    await f.complete(fail,{outcome:"FAILED",errorCode:"EXPORT_FAILED",fields:[],warehouses:[]});
    assert.equal(f.sql.prepare("SELECT is_active FROM items WHERE id=?").get(keep).is_active,1);
    assert.equal(JSON.parse(f.sql.prepare("SELECT erp_profile_json FROM items WHERE item_no='X0002'").get().erp_profile_json).fields.商品描述,"新欄位");
    await f.items("/erp-sync","POST");
    assert.equal((await f.page(await f.claim(),[fields("X0002")])).data.status,"DONE");
    // V0.33.2: a range sweep alone retires nothing; the missing 品號 is asked for once more by code.
    assert.equal(f.sql.prepare("SELECT is_active FROM items WHERE id=?").get(keep).is_active,1);
    const verify=await f.claim();
    assert.deepEqual(verify.codes,["X0001","X0002"],"最後一筆是剛剛還查得到的對照品號");
    assert.equal((await f.page(verify,[fields("X0002")])).data.status,"DONE");
    // 使用者 2026-12-29：查不到不自動標已刪除，由超級管理員決定。
    assert.deepEqual({...f.sql.prepare("SELECT is_active,erp_missing_since FROM items WHERE id=?").get(keep)},{is_active:1,erp_missing_since:null});
    assert.deepEqual(missing(f,"ITEM"),[{record_id:keep,decision:null}]);
    assert.deepEqual({...f.sql.prepare("SELECT status,retired_count FROM item_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get()},{status:"succeeded",retired_count:1});
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM item_erp_sync_pages").get().n,0);
    const context={actor:null,now:at,requestId:"r"};
    await code.decideErpMissing(f.db,"KEEP",[{entity:"ITEM",id:keep}],context);
    assert.equal(await code.erpMissingPending(f.db,true),0);
    assert.deepEqual((await code.listErpMissing(f.db)).map(r=>[r.code,r.kept]),[["X0001",true]]);
    await code.decideErpMissing(f.db,"DELETED",[{entity:"ITEM",id:keep}],context);
    assert.deepEqual([f.sql.prepare("SELECT is_active FROM items WHERE id=?").get(keep).is_active,missing(f,"ITEM").length],[0,0]);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action IN ('item.erp_missing_kept','item.erp_missing_deleted')").get().n,2);
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),[fields("X0001"),fields("X0002")]);
    assert.deepEqual({...f.sql.prepare("SELECT id,is_active,erp_missing_since FROM items WHERE item_no='X0001'").get()},{id:keep,is_active:1,erp_missing_since:null});
  }finally{f.sql.close()}
});

test("頁縫漏掉的品號：停用前以品號再查一次，ERP 仍有就保留",async()=>{
  const f=setup();
  try{
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),[fields("A00183"),fields("A00183-1"),fields("A001831")]);
    assert.equal(f.sql.prepare("SELECT status FROM item_erp_sync_runs").get().status,"succeeded");
    await f.items("/erp-sync","POST");
    // ERP's collation put A00183-1 on another page than ours: the range sweep never returned it.
    await f.page(await f.claim(),[fields("A00183"),fields("A001831",{"商品描述":"改"})]);
    const verify=await f.claim();
    assert.equal(verify.codes[0],"A00183-1");assert.equal(verify.codes.length,2);
    assert.equal(f.sql.prepare("SELECT status FROM item_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get().status,"running");
    assert.equal((await f.page(verify,[...verify.codes].sort().map(no=>fields(no)))).data.status,"DONE");
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM items WHERE is_active=1").get().n,3);
    const run=f.sql.prepare("SELECT status,retired_count FROM item_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get();
    assert.deepEqual({...run},{status:"succeeded",retired_count:0});
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM erp_item_queries WHERE status='QUEUED'").get().n,0);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM item_erp_sync_pages").get().n,0);
  }finally{f.sql.close()}
});

test("只重查查不到的：不掃全部品號，查得到的恢復，已刪除仍查不到的不再提醒",async()=>{
  const f=setup();
  try{
    assert.equal((await f.items("/erp-sync?scope=missing","POST")).error.code,"ITEM_SYNC_NOTHING");
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),["X0001","X0002","X0003","X0004"].map(no=>fields(no)));
    // 舊版自動標成已刪除的兩筆，加上一筆待確認。
    f.sql.exec("UPDATE items SET erp_missing_since='2026-12-29T09:00:00.000Z',is_active=0 WHERE item_no IN ('X0001','X0002')");
    f.sql.exec("INSERT INTO erp_missing_reviews(entity,record_id,missing_since) SELECT 'ITEM',id,'2026-12-29' FROM items WHERE item_no='X0003'");
    assert.equal((await f.items("/erp-sync")).data.notFound,3);
    assert.equal((await f.items("/erp-sync?scope=missing","POST")).status,202);
    assert.equal((await f.items("/erp-sync?scope=missing","POST")).status,409);
    const job=await f.claim();
    assert.deepEqual(job.codes,["X0001","X0002","X0003","X0004"],"只問查不到的三筆，最後一筆是對照品號");
    await f.page(job,["X0001","X0003","X0004"].map(no=>fields(no)));
    assert.deepEqual(f.sql.prepare("SELECT item_no,is_active,erp_missing_since IS NULL ok FROM items ORDER BY item_no").all().map(r=>[r.item_no,r.is_active,r.ok]),
      [["X0001",1,1],["X0002",0,0],["X0003",1,1],["X0004",1,1]]);
    assert.deepEqual(missing(f,"ITEM"),[]);
    const state=(await f.items("/erp-sync")).data;
    assert.equal(state.notFound,1);assert.equal(state.runs[0].status,"succeeded");assert.equal(state.runs[0].recheck,1);assert.equal(state.runs[0].restored_count,1);
    assert.equal(state.latestFull.read_count,4,"重查不算最近一次全量");
    assert.equal((await f.items("/erp-sync?scope=missing","POST")).status,202,"還是查不到可以再按一次");
  }finally{f.sql.close()}
});

test("重查按一次全部問完，每批 50 筆依序送；ERP 沒回覆的一批跳過，再按才重問",async()=>{
  const f=setup();
  try{
    const all=Array.from({length:121},(_,i)=>"Y"+String(i).padStart(4,"0"));
    await f.items("/erp-sync","POST");await f.page(await f.claim(),all.map(no=>fields(no)));
    f.sql.prepare("UPDATE items SET erp_missing_since='2026-12-29T09:00:00.000Z',is_active=0 WHERE item_no<>?").run("Y0120");
    await f.items("/erp-sync?scope=missing","POST");
    const asked=[];
    for(const answer of [true,false,true]){
      const job=await f.claim();
      asked.push(job.codes.slice(0,-1)); // 最後一筆是對照品號
      await f.page(job,answer?[...job.codes].sort().map(no=>fields(no)):[]);
    }
    assert.deepEqual(asked,[all.slice(0,50),all.slice(50,100),all.slice(100,120)]);
    const run=(await f.items("/erp-sync")).data;
    assert.deepEqual([run.runs[0].status,run.runs[0].restored_count,run.runs[0].failed_count,run.notFound],["succeeded",70,50,50]);
    assert.match(run.runs[0].error_message,/再按一次/);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM erp_item_queries WHERE status='QUEUED'").get().n,0,"不自動重問");
    await f.items("/erp-sync?scope=missing","POST");
    assert.deepEqual((await f.claim()).codes.slice(0,50),all.slice(50,100));
  }finally{f.sql.close()}
});

test("ERP 沒真的回答（連對照品號都沒回）：隔一下重問，三次都這樣就整次失敗，一筆都不標",async()=>{
  const f=setup();
  try{
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),[fields("X0001"),fields("X0002")]);
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),[fields("X0002")]);
    for(let n=1;n<=3;n++){
      f.sql.exec("UPDATE erp_item_queries SET not_before=NULL WHERE status='QUEUED'");
      const verify=await f.claim();
      assert.deepEqual(verify.codes,["X0001","X0002"],"第"+n+"次");
      await f.page(verify,[]);
    }
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM erp_item_queries WHERE status='QUEUED'").get().n,0);
    const run=f.sql.prepare("SELECT status,error_message FROM item_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get();
    assert.equal(run.status,"failed");assert.match(run.error_message,/連續 3 次/);
    assert.deepEqual(missing(f,"ITEM"),[]);
    // 中途的接續範圍空白也一樣：接續品號一定查得到，空白就是 ERP 沒回答。
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),[fields("X0001")],true);
    await f.page(await f.claim(),[]);
    assert.equal(f.sql.prepare("SELECT status FROM item_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get().status,"running");
    f.sql.exec("UPDATE erp_item_queries SET not_before=NULL WHERE status='QUEUED'");
    await f.page(await f.claim(),[fields("X0001"),fields("X0002")]);
    assert.equal(f.sql.prepare("SELECT status FROM item_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get().status,"succeeded");
    assert.deepEqual(missing(f,"ITEM"),[]);
  }finally{f.sql.close()}
});

test("停用確認失敗時整次同步失敗，不停用任何商品",async()=>{
  const f=setup();
  try{
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),[fields("X0001"),fields("X0002")]);
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),[fields("X0002")]);
    const verify=await f.claim();
    await f.complete(verify,{outcome:"FAILED",errorCode:"EXPORT_FAILED",fields:[],warehouses:[]});
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM items WHERE is_active=1").get().n,2);
    assert.deepEqual({...f.sql.prepare("SELECT actor_employee_id actor,status_to FROM audit_events WHERE action='erp_item_query.completed' AND entity_key=?").get(verify.id)},{actor:null,status_to:"FAILED"});
    assert.equal(f.sql.prepare("SELECT status FROM item_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get().status,"failed");
  }finally{f.sql.close()}
});

test("商品清單依品號由小到大分頁，Z 開頭的費用代碼不顯示",async()=>{
  const f=setup();
  try{
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),[fields("A00002"),fields("A00010"),fields("B0001"),fields("Z-FHPOS001"),fields("Z999")]);
    const first=(await f.items("?limit=2")).data;
    assert.deepEqual(first.items.map(row=>row.itemNo),["A00002","A00010"]);
    const second=(await f.items("?limit=2&cursor="+first.nextCursor)).data;
    assert.deepEqual(second.items.map(row=>row.itemNo),["B0001"]);
    assert.equal(second.nextCursor,null);
    assert.equal((await f.items("?q=Z999")).data.items.length,0);
    assert.equal((await f.items("?cursor=%%%")).status,200);
  }finally{f.sql.close()}
});

test("單筆回寫、庫別輪替、排程不重複，使用者查詢優先",async()=>{
  const f=setup();
  try{
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),[fields("X0001"),fields("X0002")]);
    const t=Date.now();
    const local0330=Date.parse(new Date(t-24*3600000).toISOString().slice(0,10)+"T19:30:00Z");
    // Keep the queued work eligible using a deterministic scheduler window, then use a live clock for the Agent.
    await code.scheduleItemSync(f.db,local0330);
    await code.scheduleItemSync(f.db,local0330);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM item_erp_sync_runs WHERE kind='ITEM_DETAIL_SYNC'").get().n,1);
    f.sql.prepare("UPDATE erp_item_queries SET expires_at='2999-01-01T00:00:00Z' WHERE status='QUEUED'").run();
    assert.equal((await f.refresh("X0001")).status,202);
    const one=await f.claim();
    assert.equal(one.itemNo,"X0001");
    assert.equal(one.includeCost,true);
    const warehouses=[[field("庫別","DEMO-W1"),field("庫性","1:存貨倉"),field("安全存量","10.000"),field("補貨點","4")]];
    const master=fields("X0001",{"標準進價":"56","庫存數量":"7"});
    assert.equal((await f.complete(one,{outcome:"FOUND",fields:master,warehouses})).data.status,"DONE");
    const before=f.sql.prepare("SELECT * FROM item_erp_warehouses").get();
    assert.equal(before.safety_stock,"10");
    assert.equal(f.sql.prepare("SELECT cost FROM items WHERE item_no='X0001'").get().cost,560000);
    const report=(await f.items("/erp-sync")).data;
    assert.ok(report.runs.some(run=>run.kind==="ITEM_NO"&&run.trigger_type==="single"));
    assert.equal(report.latestFull.kind,"ITEM_SYNC");
    const rotated=await f.claim();
    assert.equal(rotated.queryType,"ITEM_NO");
    assert.equal(rotated.itemNo,"X0001");
    await f.complete(rotated,{outcome:"FOUND",fields:master,warehouses});
    assert.deepEqual(f.sql.prepare("SELECT * FROM item_erp_warehouses WHERE item_id=1").get(),before);
    const second=await f.claim();
    assert.equal(second.itemNo,"X0002");
    await f.complete(second,{outcome:"NOT_FOUND",fields:[],warehouses:[]});
    assert.equal(f.sql.prepare("SELECT status FROM item_erp_sync_runs WHERE kind='ITEM_DETAIL_SYNC'").get().status,"failed");
    assert.equal(f.sql.prepare("SELECT is_active FROM items WHERE id=2").get().is_active,1);
    // A person's query and an automatic 查無資料 keep their own Audit row; an automatic success goes into the daily summary (user 2026-12-27).
    const completed=id=>f.sql.prepare("SELECT actor_employee_id actor,status_to FROM audit_events WHERE action='erp_item_query.completed' AND entity_key=?").all(id).map(r=>({...r}));
    assert.deepEqual(completed(one.id),[{actor:1,status_to:"DONE"}]);
    assert.deepEqual(completed(rotated.id),[]);
    assert.deepEqual(completed(second.id),[{actor:null,status_to:"NOT_FOUND"}]);
  }finally{f.sql.close()}
});

test("庫別輪替：沒有庫別算完成；ERP 畫面卡住時同一筆試 3 次、間隔 10 分鐘",async()=>{
  const f=setup();
  try{
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),["X0001","X0002","X0003","X0004","X0005","X0006"].map(id=>fields(id)));
    const t=Date.now();
    await code.scheduleItemSync(f.db,Date.parse(new Date(t-24*3600000).toISOString().slice(0,10)+"T19:30:00Z"));
    f.sql.prepare("UPDATE erp_item_queries SET expires_at='2999-01-01T00:00:00Z' WHERE status='QUEUED'").run();
    f.sql.prepare("UPDATE item_erp_sync_runs SET started_at=? WHERE kind='ITEM_DETAIL_SYNC'").run(new Date().toISOString());
    const first=await f.claim();
    // V1.4.3 Agent: an item without any 庫別 answers DONE with no warehouses; that is a checked item, not an error.
    assert.equal((await f.complete(first,{outcome:"FOUND",fields:fields(first.itemNo),warehouses:[]})).data.status,"DONE");
    assert.notEqual(f.sql.prepare("SELECT checked_at FROM item_erp_detail_checks c JOIN items i ON i.id=c.item_id WHERE i.item_no=?").get(first.itemNo).checked_at,"");
    const stuckState={outcome:"FAILED",errorCode:"ERP_STATE",errorMessage:"ERP 畫面狀態不符",fields:[],warehouses:[]};
    // A stuck ERP screen: the same 品號 is tried three times in all, ten minutes apart.
    const release=()=>f.sql.prepare("UPDATE erp_item_queries SET not_before=NULL WHERE status='QUEUED'").run();
    const waitingFor=code=>{const q=f.sql.prepare("SELECT item_no,not_before FROM erp_item_queries WHERE status='QUEUED'").get();
      assert.equal(q.item_no,code);assert.ok(Date.parse(q.not_before)-Date.now()>9*60000);};
    const stuck=await f.claim();
    await f.complete(stuck,stuckState);
    waitingFor(stuck.itemNo);release();
    const retry=await f.claim(); assert.equal(retry.itemNo,stuck.itemNo);
    // ERP recovered on the second try: the rotation carries on with the next 品號.
    await f.complete(retry,{outcome:"FOUND",fields:fields(retry.itemNo),warehouses:[]});
    let run=f.sql.prepare("SELECT status,read_count,failed_count FROM item_erp_sync_runs WHERE kind='ITEM_DETAIL_SYNC'").get();
    assert.deepEqual({...run},{status:"running",read_count:2,failed_count:0});
    const next=await f.claim(); assert.notEqual(next.itemNo,stuck.itemNo);
    // Three failures in a row on one 品號 stop the run with an error.
    await f.complete(next,stuckState); waitingFor(next.itemNo); release();
    await f.complete(await f.claim(),stuckState); waitingFor(next.itemNo); release();
    await f.complete(await f.claim(),stuckState);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM erp_item_queries WHERE status='QUEUED'").get().n,0);
    run=f.sql.prepare("SELECT status,read_count,failed_count,error_message FROM item_erp_sync_runs WHERE kind='ITEM_DETAIL_SYNC'").get();
    assert.deepEqual({...run},{status:"failed",read_count:2,failed_count:1,error_message:"ERP 畫面狀態不符，同一品號試了 3 次（間隔 10 分鐘）仍失敗，已停止本次輪替"});
  }finally{f.sql.close()}
});

test("超級管理員也不能改 ERP 欄位，成本及異動內容在伺服器依權限過濾",async()=>{
  const admin=setup(),user=setup("USER");
  try{
    for(const [path,method,body] of [
      ["","POST",{name:"測試"}],["/1","DELETE"],["/1/number","POST",{newItemNo:"X2"}],
      ["/1","PATCH",{expectedRevision:1,name:"改名"}],["/1","PATCH",{expectedRevision:1,isActive:false}],
      ["/1","PATCH",{expectedRevision:1,cost:"20"}],
    ]){
      const denied=await admin.items(path,method,body);
      assert.equal(denied.status,403);
      assert.equal(denied.error.message,"商品請在 ERP 修改");
    }
    await user.db.batch((await code.itemMasterStatements(user.db,[code.parseErpItemProfile(fields("X0001",{"標準進價":"123.45","最近進價本國幣":"232.12"}))],at)).statements);
    user.grant("ITEMS");
    user.grant("ITEMS_COST_MARGIN");
    assert.equal((await user.items("/erp-sync","POST")).status,403);
    assert.equal((await user.items("/1/margin")).status,403);
    const hidden=(await user.items("/1")).data;
    assert.equal(hidden.cost,null);
    assert.equal(hidden.erpProfile.fields.標準進價,undefined);
    assert.equal(hidden.margin,undefined);
    assert.equal((await user.items("/1/price-history")).data.some(row=>row.action==="item.erp.cost_changed"),false);
    assert.equal((await new code.AuditService(user.db).listDetailedPage({entityType:"item",q:"123.45"})).events.length,0);
    user.grant("ERP_ITEM_COST");
    assert.equal((await user.items("/1")).data.erpProfile.fields.標準進價,"123.45");
    assert.equal((await user.items("/1/margin")).status,200);
  }finally{admin.sql.close();user.sql.close()}
});

test("台灣 02:30 的全量排程同日只建一筆，錯誤回傳範圍會停止且保留舊品號",async()=>{
  const f=setup();
  try {
    const t=Date.parse("2026-12-09T18:30:00Z");
    await f.db.batch((await code.itemMasterStatements(f.db,[code.parseErpItemProfile(fields("X0001"))],at)).statements);
    await code.scheduleItemSync(f.db,t);
    await code.scheduleItemSync(f.db,t+5*60000);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM item_erp_sync_runs").get().n,1);
    const scheduled=f.sql.prepare("SELECT scheduled_day,trigger_type FROM item_erp_sync_runs").get();
    assert.deepEqual({...scheduled},{scheduled_day:"2026-12-10",trigger_type:"scheduled"});
    f.sql.prepare("UPDATE erp_item_queries SET expires_at='2999-01-01T00:00:00Z'").run();
    const job=await f.claim();
    const reply=await f.complete(job,{outcome:"FOUND",fields:[],warehouses:[],codeFrom:"Q",codeTo:job.codeTo,
      total:1,truncated:false,items:[{fields:fields("X0002")}]});
    assert.equal(reply.data.status,"FAILED");
    assert.equal(f.sql.prepare("SELECT is_active FROM items").get().is_active,1);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM items").get().n,1);
  }finally{f.sql.close()}
});

test("門市價跟隨 ERP 售價定價一：0 為空、設定不同即回填、網站不可改",async()=>{
  const f=setup();
  try{
    const sync=async rows=>{await f.items("/erp-sync","POST");assert.equal((await f.page(await f.claim(),rows)).data.status,"DONE")};
    const price=()=>f.sql.prepare("SELECT store_price,revision FROM items WHERE item_no='P0001'").get();
    await sync([fields("P0001",{"售價定價一":"120.5"})]);
    assert.equal(price().store_price,1205000);
    await sync([fields("P0001",{"售價定價一":"0"})]);
    assert.equal(price().store_price,null);
    await sync([fields("P0001",{"售價定價一":"88"})]);
    assert.equal(price().store_price,880000);
    // profile unchanged, stored 門市價 differs (legacy value) -> backfilled
    f.sql.prepare("UPDATE items SET store_price=1 WHERE item_no='P0001'").run();
    const before=price().revision;
    await sync([fields("P0001",{"售價定價一":"88.00"})]);
    assert.equal(price().store_price,880000);
    assert.equal(price().revision,before+1);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action LIKE 'item.erp.%'").get().n,0);
    const id=f.sql.prepare("SELECT id FROM items WHERE item_no='P0001'").get().id;
    const patch=await f.items("/"+id,"PATCH",{expectedRevision:price().revision,storePrice:"999"});
    assert.equal(patch.status,403);
    assert.equal(price().store_price,880000);
  }finally{f.sql.close()}
});

const T={"批號管理":"T:需要且檢查庫存量","有效天數":"1095"};
const batchRow=(no,qty,inDate,expiry)=>[field("批號",no),field("庫存數量",qty),field("入庫日",inDate),field("有效日期",expiry)];

test("批號庫存與庫別日期：每晚先更新有變動的批號管理商品（不佔上限），改成非批號管理時清掉",async()=>{
  const f=setup();
  try{
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),[fields("A1"),fields("B2",T),fields("C3",{"批號管理":"N:不需要"}),fields("D4",{"批號管理":"W:需要僅警告"})]);
    f.sql.prepare("INSERT INTO item_erp_sync_settings(id,detail_limit,detail_time) VALUES(1,1,'03:30') ON CONFLICT(id) DO UPDATE SET detail_limit=1").run();
    await code.scheduleItemSync(f.db,Date.parse(new Date(Date.now()-24*3600000).toISOString().slice(0,10)+"T19:30:00Z"));
    assert.deepEqual(JSON.parse(f.sql.prepare("SELECT work_json FROM item_erp_sync_runs WHERE kind='ITEM_DETAIL_SYNC'").get().work_json),["B2","D4","A1"]);
    f.sql.prepare("UPDATE erp_item_queries SET expires_at='2999-01-01T00:00:00Z' WHERE status='QUEUED'").run();
    f.sql.prepare("UPDATE item_erp_sync_runs SET started_at=? WHERE kind='ITEM_DETAIL_SYNC'").run(new Date().toISOString());
    const warehouses=[[field("庫別","KH01"),field("儲位","1393;3212"),field("上次盤點日","2026/11/30"),field("最近入庫日","2026/12/20"),field("最近出庫日","2026/12/27")]];
    const job=await f.claim();
    assert.equal(job.itemNo,"B2");
    assert.equal((await f.complete(job,{outcome:"FOUND",fields:fields("B2",T),warehouses,batchManaged:true,
      batches:[batchRow("L1","32","2024/06/03","2027/05/31"),batchRow("L2","60","2025/02/18","2028/02/10")]})).data.status,"DONE");
    const id=f.sql.prepare("SELECT id FROM items WHERE item_no='B2'").get().id;
    let detail=(await f.items("/"+id)).data;
    assert.deepEqual(detail.erpBatches.rows,[{batchNo:"L1",quantity:"32",inDate:"2024/06/03",expiryDate:"2027/05/31"},{batchNo:"L2",quantity:"60",inDate:"2025/02/18",expiryDate:"2028/02/10"}]);
    assert.deepEqual([detail.erpWarehouses[0].last_count_date,detail.erpWarehouses[0].last_in_date,detail.erpWarehouses[0].last_out_date],["2026/11/30","2026/12/20","2026/12/27"]);
    assert.equal((await f.claim()).itemNo,"D4");
    f.sql.prepare("UPDATE erp_item_queries SET status='EXPIRED' WHERE status='RUNNING'").run();
    // 沒變動的批號商品當晚不重查，排進一般輪替；全量同步讀到庫存數量變了才重查。
    const nightly=async day=>{
      f.sql.exec("UPDATE item_erp_sync_runs SET status='failed',completed_at=started_at WHERE status='running'");
      await code.startItemSync(f.db,new Date().toISOString(),"scheduled",null,day,1);
      const work=JSON.parse(f.sql.prepare("SELECT work_json FROM item_erp_sync_runs WHERE scheduled_day=?").get(day).work_json);
      f.sql.exec("UPDATE item_erp_sync_runs SET status='failed',completed_at=started_at WHERE status='running'; UPDATE erp_item_queries SET status='EXPIRED' WHERE status='QUEUED'");
      return work;
    };
    assert.deepEqual(await nightly("2098-01-01"),["D4","A1"]);
    await new Promise(done=>setTimeout(done,5));
    await f.items("/erp-sync","POST");
    await f.page(await f.claim(),[fields("A1"),fields("B2",{...T,"庫存數量":"91"}),fields("C3",{"批號管理":"N:不需要"}),fields("D4",{"批號管理":"W:需要僅警告"})]);
    assert.deepEqual((await nightly("2098-01-02")).slice(0,2).sort(),["B2","D4"]);
    // 舊版 Agent 沒回報批號：保留；回報非批號管理：清掉。
    for(const [extra,expected] of [[{},2],[{batchManaged:false,batches:[]},null]]){
      assert.equal((await f.refresh("B2")).status,202);
      await f.complete(await f.claim(),{outcome:"FOUND",fields:fields("B2",T),warehouses:[],...extra});
      detail=(await f.items("/"+id)).data;
      assert.equal(detail.erpBatches?.rows.length??null,expected);
    }
  }finally{f.sql.close()}
});

test("商品頁歷史異動：有商品權限即可查，回傳異動但不帶主檔欄位，並更新商品",async()=>{
  const f=setup("USER");
  try{
    await f.db.batch((await code.itemMasterStatements(f.db,[code.parseErpItemProfile(fields("B2",T))],at)).statements);
    const call=(path,method,body)=>code.handleErpItemQueryRoute(new Request("https://fixture.invalid/api/erp/item-queries"+path,{method,
      headers:{"content-type":"application/json",...userAuth},body:body&&JSON.stringify(body)}),f.env,"history-test");
    const ask={itemNo:"B2",refreshItemMaster:true,includeHistory:true,historyFrom:"2026-10-01",historyTo:"2026-12-01"};
    assert.equal((await call("","POST",ask)).status,403);
    f.grant("ITEMS");
    const created=await call("","POST",ask); assert.equal(created.status,202);
    const {id}=(await created.json()).data;
    const job=await f.claim();
    assert.equal(job.includeHistory,true);
    const columns=["日期","單別-單號-序號","庫別","庫別名稱","入出別","異動數量","備註"];
    const history={from:"2026-10-01",to:"2026-12-01",columns,rows:[["2026/10/05","2301-1-1","KH01","高雄門市","出","2",""]],total:1,truncated:false};
    assert.equal((await f.complete(job,{outcome:"FOUND",fields:fields("B2",{...T,"庫存數量":"9","標準進價":"98765.4321"}),warehouses:[],batchManaged:true,batches:[],history})).data.status,"DONE");
    const seen=(await (await call("/"+id,"GET")).json()).data;
    assert.equal(seen.history.rows.length,1);
    assert.deepEqual(seen.fields,[]);
    assert.ok(!JSON.stringify(seen).includes("98765"));
    const row=f.sql.prepare("SELECT id FROM items WHERE item_no='B2'").get();
    const detail=(await f.items("/"+row.id)).data;
    assert.equal(code.erpProfileValue(detail.erpProfile.fields.庫存數量),"9");
    assert.deepEqual(detail.erpBatches.rows,[]);
  }finally{f.sql.close()}
});

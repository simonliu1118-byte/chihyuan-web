import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { botCenterFixture } from "./test-support/bot-center-fixture.mjs";

// 叫貨 › 供應商由 ERP 同步（V0.34.30，使用者 2026-12-27）。全部為合成資料。
const bundle = await build({
  stdin:{contents:`
    export * from "./worker/supplier/supplier-erp-sync";
    export * from "./worker/item/erp-missing";
    export * from "./shared/supplier-erp-sync";
    export {handleSupplierRoute} from "./worker/http/supplier-routes";
    export {handleErpItemQueryRoute} from "./worker/http/erp-item-query-routes";
    export {handleErpSyncRoute} from "./worker/http/erp-sync-routes";
  `,resolveDir:process.cwd()}, bundle:true,write:false,platform:"node",format:"esm",
});
const code = await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const token = "a".repeat(43);
const at = new Date().toISOString();
const agentAuth = {authorization:"Bearer "+token};
const userAuth = {cookie:"cyweb_identity_session=cyid_"+"a".repeat(64)};
const supplier = (no, other={})=>code.ERP_SUPPLIER_SYNC_FIELDS.map(name=>({name,value:
  name==="廠商代號"?no:name==="簡稱"?"測試廠商"+no:name==="公司全名"?"測試廠商全名"+no:other[name]??""}));

function setup(role="SUPER_ADMIN") {
  const f=botCenterFixture(role);
  f.sql.prepare("INSERT INTO erp_item_agent_credentials(id,token_hash,created_at,updated_by) VALUES(1,?,?,1)")
    .run(createHash("sha256").update(token).digest("hex"),at);
  const request = async (handler,path,method,body,auth)=>{
    const response=await handler(new Request("https://fixture.invalid"+path,{
      method,headers:{"content-type":"application/json",...auth},
      body:body===undefined?undefined:JSON.stringify(body),
    }),f.env,"supplier-sync-test");
    return response?{status:response.status, ...(await response.json())}:null;
  };
  const agent = (path,body)=>request(code.handleErpItemQueryRoute,"/api/erp-agent/item-queries/"+path,"POST",body,agentAuth);
  const api = (path,method="GET",body)=>request(code.handleSupplierRoute,"/api/business/ordering/"+path,method,body,userAuth);
  const sync = (path="",method="GET",body)=>request(code.handleErpSyncRoute,"/api/erp/sync"+(path?"/"+path:""),method,body,userAuth);
  const claim = async (queryTypes=["SUPPLIER_SYNC"],agentVersion="1.4.9")=>(await agent("claim",{queryTypes,agentVersion,erpState:"BROWSE"})).data.job;
  const complete = (job,body)=>agent(job.id+"/complete",{elapsedMs:1000,...body});
  const page = (job,rows,truncated=false)=>complete(job,{
    outcome:rows.length?"FOUND":"NOT_FOUND",fields:[],warehouses:[],...(job.codes?{codes:job.codes}:{codeFrom:job.codeFrom,codeTo:job.codeTo}),
    total:rows.length,truncated,items:rows.map(fields=>({fields})),
  });
  return {...f,api,sync,claim,complete,page,agent};
}
const row = (f,no)=>f.sql.prepare("SELECT * FROM suppliers WHERE supplier_no=?").get(no);
const sources = f=>f.sql.prepare("SELECT COUNT(*) n FROM ordering_sources").get().n;

test("欄位解析：57 欄全到、空值不存、廠商描述保留換行；缺欄或未知欄整批不收",()=>{
  assert.equal(code.ERP_SUPPLIER_SYNC_FIELDS.length,57);
  const profile=code.parseErpSupplierProfile(supplier("X0001",{廠商描述:" 第一行\r\n第二行 ",採購人員:"SA02"}));
  assert.equal(profile.fields.廠商描述,"第一行\n第二行");
  assert.equal(profile.fields.TEL,undefined);
  assert.throws(()=>code.parseErpSupplierProfile(supplier("X0001").slice(1)));
  assert.throws(()=>code.parseErpSupplierProfile([...supplier("X0001"),{name:"版次",value:"1"}]));
  assert.throws(()=>code.parseErpSupplierProfile(supplier("X 01")));
});

test("分頁全量：新增、只改有變動的；網站備註不動；不會建立叫貨的廠商",async()=>{
  const f=setup();
  try{
    const before=sources(f);
    assert.equal((await f.sync("SUPPLIER","POST")).status,202);
    assert.equal((await f.sync("SUPPLIER","POST")).status,409);
    const a=await f.claim();
    assert.equal(a.queryType,"SUPPLIER_SYNC");
    assert.equal((await f.page(a,[supplier("X0001",{付款條件:"P01",付款條件名稱:"月結"})],true)).data.status,"DONE");
    const b=await f.claim();
    assert.equal(b.codeFrom,"X0001");
    assert.equal((await f.page(b,[supplier("X0001",{付款條件:"P01",付款條件名稱:"月結"}),supplier("X0002",{廠商描述:"多行\n描述",匯款帳號:"000-000"})])).data.status,"DONE");
    const run=f.sql.prepare("SELECT * FROM supplier_erp_sync_runs").get();
    assert.deepEqual([run.status,run.read_count,run.added_count],["succeeded",2,2]);
    assert.equal(row(f,"X0001").full_name,"測試廠商全名X0001");
    assert.equal(JSON.parse(row(f,"X0002").erp_profile_json).fields.廠商描述,"多行\n描述");
    // 網站備註
    const id=row(f,"X0001").id;
    const saved=await f.api("suppliers/"+id,"PATCH",{revision:1,siteNote:"網站自己的備註"});
    assert.equal(saved.status,200,JSON.stringify(saved));
    assert.equal(saved.data.siteNote,"網站自己的備註");
    assert.equal((await f.api("suppliers/"+id,"PATCH",{revision:1,siteNote:"舊版本"})).status,409);
    // Same data again: nothing is written; the note stays.
    const rows=f.sql.prepare("SELECT * FROM suppliers ORDER BY id").all();
    await f.sync("SUPPLIER","POST");
    await f.page(await f.claim(),[supplier("X0001",{付款條件:"P01",付款條件名稱:"月結"}),supplier("X0002",{廠商描述:"多行\n描述",匯款帳號:"000-000"})]);
    assert.deepEqual(f.sql.prepare("SELECT * FROM suppliers ORDER BY id").all(),rows);
    // 使用者 2026-12-27：不是所有廠商都要放到叫貨。
    assert.equal(sources(f),before);
    const list=(await f.api("suppliers")).data;
    assert.deepEqual(list.map(item=>item.supplierNo),["X0001","X0002"]);
    assert.equal(list[0].paymentTermName,"月結");
    assert.deepEqual(f.sql.prepare("PRAGMA foreign_key_check").all(),[]);
  }finally{f.sql.close()}
});

test("ERP 查不到：先以代號再查一次，仍查無列為待確認，超級管理員決定後才標已刪除；再出現恢復同一家",async()=>{
  const f=setup();
  try{
    await f.sync("SUPPLIER","POST");
    await f.page(await f.claim(),[supplier("X0001"),supplier("X0002")]);
    const keep=row(f,"X0001").id;
    await f.sync("SUPPLIER","POST");
    await f.page(await f.claim(),[supplier("X0002")]);
    assert.equal(row(f,"X0001").erp_missing_since,null);
    const verify=await f.claim();
    assert.deepEqual(verify.codes,["X0001","X0002"]);
    assert.equal((await f.page(verify,[supplier("X0002")])).data.status,"DONE");
    assert.equal(row(f,"X0001").erp_missing_since,null);
    assert.deepEqual((await code.listErpMissing(f.db)).map(r=>[r.entity,r.code,r.kept]),[["SUPPLIER","X0001",false]]);
    assert.equal(await code.erpMissingPending(f.db,false),0,"只提醒超級管理員");
    await code.decideErpMissing(f.db,"DELETED",[{entity:"SUPPLIER",id:keep}],{actor:null,now:at,requestId:"r"});
    assert.ok(row(f,"X0001").erp_missing_since);
    const run=f.sql.prepare("SELECT status,retired_count FROM supplier_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get();
    assert.deepEqual({...run},{status:"succeeded",retired_count:1});
    assert.ok((await f.api("suppliers")).data.find(item=>item.supplierNo==="X0001").erpMissingSince);
    await f.sync("SUPPLIER","POST");
    await f.page(await f.claim(),[supplier("X0001"),supplier("X0002")]);
    assert.equal(row(f,"X0001").erp_missing_since,null);
    assert.equal(row(f,"X0001").id,keep);
  }finally{f.sql.close()}
});

test("中途失敗或格式不符：整次失敗，不標任何供應商為已刪除",async()=>{
  const f=setup();
  try{
    await f.sync("SUPPLIER","POST");
    await f.page(await f.claim(),[supplier("X0001"),supplier("X0002")]);
    await f.sync("SUPPLIER","POST");
    await f.page(await f.claim(),[supplier("X0002")],true);
    await f.complete(await f.claim(),{outcome:"FAILED",errorCode:"EXPORT_FAILED",fields:[],warehouses:[]});
    assert.equal(f.sql.prepare("SELECT status FROM supplier_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get().status,"failed");
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM suppliers WHERE erp_missing_since IS NOT NULL").get().n,0);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM supplier_erp_sync_pages").get().n,0);
    await f.sync("SUPPLIER","POST");
    assert.equal((await f.page(await f.claim(),[supplier("X0001").slice(0,30)])).data.status,"FAILED");
    assert.equal(f.sql.prepare("SELECT status FROM supplier_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get().status,"failed");
  }finally{f.sql.close()}
});

test("舊版 query 程式不會領到供應商同步；排程：更新到 1.4.9 後才自動開始，不重複開",async()=>{
  const f=setup();
  try{
    // 工作單一天後過期，所以用當天的中午，不能寫死日期。
    const noon=Date.parse(new Date().toISOString().slice(0,10)+"T04:00:00.000Z");
    const agent=v=>f.sql.prepare("INSERT INTO erp_item_agent_status(id,last_seen_at,agent_version,erp_state) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET agent_version=excluded.agent_version").run(at,v,"READY");
    agent("V1.4.8");
    await code.scheduleSupplierSync(f.env.DB,noon);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM supplier_erp_sync_runs").get().n,0);
    assert.equal(code.agentSupportsSupplierSync("V1.4.9"),true);assert.equal(code.agentSupportsSupplierSync("1.4.10"),true);
    assert.equal(code.agentSupportsSupplierSync("V1.4.8"),false);
    agent("V1.4.9");
    await code.scheduleSupplierSync(f.env.DB,noon);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM supplier_erp_sync_runs").get().n,1);
    await code.scheduleSupplierSync(f.env.DB,noon+60000);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM supplier_erp_sync_runs").get().n,1);
    assert.equal(await f.claim(["CUSTOMER_SYNC","ITEM_SYNC"]),null);
    assert.equal((await f.claim()).queryType,"SUPPLIER_SYNC");
  }finally{f.sql.close()}
});

test("單一供應商立即更新：用廠商代號問 ERP 一家；查無不標刪除",async()=>{
  const f=setup();
  try{
    await f.sync("SUPPLIER","POST");
    await f.page(await f.claim(),[supplier("X0001")]);
    const id=row(f,"X0001").id;
    f.sql.prepare("UPDATE suppliers SET erp_synced_at='2000-01-01T00:00:00.000Z' WHERE id=?").run(id);
    const queued=await f.api("suppliers/"+id+"/erp-refresh","POST");
    assert.equal(queued.status,202,JSON.stringify(queued));
    assert.equal((await f.api("suppliers/"+id+"/erp-refresh","POST")).data.id,queued.data.id);
    const job=await f.claim();
    assert.deepEqual(job.codes,["X0001"]);
    assert.equal((await f.page(job,[supplier("X0001",{廠商描述:"改過"})])).status,200);
    assert.equal(JSON.parse(row(f,"X0001").erp_profile_json).fields.廠商描述,"改過");
    assert.notEqual(row(f,"X0001").erp_synced_at,"2000-01-01T00:00:00.000Z");
    await f.api("suppliers/"+id+"/erp-refresh","POST");
    await f.page(await f.claim(),[]);
    assert.equal(row(f,"X0001").erp_missing_since,null);
  }finally{f.sql.close()}
});

test("一般使用者可看清單、不能管同步；路徑不是供應商的不接",async()=>{
  const f=setup("USER");
  try{
    f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,'ORDERING',1,?,1)").run(at);
    assert.equal((await f.api("suppliers")).status,200);
    assert.equal((await f.sync()).status,403);
    assert.equal(await f.api("sources"),null);
  }finally{f.sql.close()}
});

test("migration 0118 只加供應商資料表與工作類型，叫貨的廠商表不動",()=>{
  const sql=readFileSync("migrations/0118_supplier_erp_sync.sql","utf8");
  assert.match(sql,/'SUPPLIER_SYNC'/);
  assert.doesNotMatch(sql.replace(/--.*$/gm,""),/ordering_sources/);
});

test("V0.35.12 供應商有自己的開始時間（預設 01:40），一天一次，不再跟著客戶同步",async()=>{
  const f=setup();
  try{
    f.sql.prepare("INSERT INTO erp_item_agent_status(id,last_seen_at,agent_version,erp_state) VALUES(1,?,?,?)").run(at,"V1.4.9","READY");
    const taipei=(day,hm)=>Date.parse(`${day}T${hm}:00.000+08:00`);
    const runs=()=>f.sql.prepare("SELECT trigger_type,scheduled_day FROM supplier_erp_sync_runs ORDER BY started_at").all().map(row=>({...row}));
    f.sql.prepare("INSERT INTO supplier_erp_sync_runs(id,kind,trigger_type,scheduled_day,started_at,completed_at,status) VALUES('old','SUPPLIER_SYNC','scheduled','2026-12-27',?1,?1,'succeeded')")
      .run(new Date(taipei("2026-12-27","05:00")).toISOString());
    await code.scheduleSupplierSync(f.env.DB,taipei("2026-12-28","01:35"));
    assert.equal(runs().length,1);
    await code.scheduleSupplierSync(f.env.DB,taipei("2026-12-28","01:40"));
    await code.scheduleSupplierSync(f.env.DB,taipei("2026-12-28","01:45"));
    assert.deepEqual(runs().slice(1),[{trigger_type:"scheduled",scheduled_day:"2026-12-28"}]);
  }finally{f.sql.close()}
});

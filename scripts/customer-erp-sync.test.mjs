import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { botCenterFixture } from "./test-support/bot-center-fixture.mjs";

// 客戶由 ERP 同步（V0.34.22，使用者 2026-12-27）。全部為合成資料。
const bundle = await build({
  stdin:{contents:`
    export * from "./worker/customer/customer-erp-sync";
    export * from "./shared/customer-erp-sync";
    export {handleBusinessApiRoute} from "./worker/http/business-api-routes";
    export {handleErpItemQueryRoute} from "./worker/http/erp-item-query-routes";
  `,resolveDir:process.cwd()}, bundle:true,write:false,platform:"node",format:"esm",
});
const code = await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const token = "a".repeat(43);
const at = new Date().toISOString();
const agentAuth = {authorization:"Bearer "+token};
const userAuth = {cookie:"cyweb_identity_session=cyid_"+"a".repeat(64)};
const customer = (no, other={})=>code.ERP_CUSTOMER_SYNC_FIELDS.map(name=>({name,value:
  name==="客戶代號"?no:name==="客戶簡稱"?"測試客戶"+no:name==="客戶全名"?"測試客戶全名"+no:other[name]??""}));

function setup(role="SUPER_ADMIN") {
  const f=botCenterFixture(role);
  f.sql.prepare("INSERT INTO erp_item_agent_credentials(id,token_hash,created_at,updated_by) VALUES(1,?,?,1)")
    .run(createHash("sha256").update(token).digest("hex"),at);
  const request = async (handler,path,method,body,auth)=>{
    const response=await handler(new Request("https://fixture.invalid"+path,{
      method,headers:{"content-type":"application/json",...auth},
      body:body===undefined?undefined:JSON.stringify(body),
    }),f.env,"customer-sync-test");
    return {status:response.status, ...(await response.json())};
  };
  const agent = (path,body)=>request(code.handleErpItemQueryRoute,"/api/erp-agent/item-queries/"+path,"POST",body,agentAuth);
  const customers = (path="",method="GET",body)=>request(code.handleBusinessApiRoute,"/api/business/customers"+path,method,body,userAuth);
  const claim = async (queryTypes=["CUSTOMER_SYNC"])=>(await agent("claim",{queryTypes,agentVersion:"1.4.8",erpState:"BROWSE"})).data.job;
  const complete = (job,body)=>agent(job.id+"/complete",{elapsedMs:1000,...body});
  const page = (job,rows,truncated=false)=>complete(job,{
    outcome:rows.length?"FOUND":"NOT_FOUND",fields:[],warehouses:[],...(job.codes?{codes:job.codes}:{codeFrom:job.codeFrom,codeTo:job.codeTo}),
    total:rows.length,truncated,items:rows.map(fields=>({fields})),
  });
  return {...f,customers,claim,complete,page,agent};
}
const row = (f,no)=>f.sql.prepare("SELECT * FROM customers WHERE customer_no=?").get(no);

test("欄位解析：103 欄全到、空值不存、客戶描述保留換行；缺欄或未知欄整批不收",()=>{
  assert.equal(code.ERP_CUSTOMER_SYNC_FIELDS.length,103);
  const profile=code.parseErpCustomerProfile(customer("T00001",{客戶描述:" 第一行\r\n第二行 ",通路別:"KHH"}));
  assert.equal(profile.fields.客戶描述,"第一行\n第二行");
  assert.equal(profile.fields.TEL_NO,undefined);
  assert.equal(code.customerRegionCode(profile),"KHH");
  assert.equal(code.salespersonEmployeeNo({version:1,fields:{業務人員:"CY0002"}}),"3002");
  assert.equal(code.customerRegionCode({version:1,fields:{通路別:"CYI","登記地址(一)":"600 嘉義市東區"}}),"CYI");
  assert.equal(code.customerRegionCode({version:1,fields:{通路別:"CYI","登記地址(一)":"嘉義縣民雄鄉"}}),"CYQ");
  assert.equal(code.customerRegionCode({version:1,fields:{通路別:"E"}}),null);
  assert.throws(()=>code.parseErpCustomerProfile(customer("T00001").slice(1)));
  assert.throws(()=>code.parseErpCustomerProfile([...customer("T00001"),{name:"版次",value:"1"}]));
  assert.throws(()=>code.parseErpCustomerProfile(customer("T 01")));
});

test("分頁全量：新增、同代號網站客戶併入、只改有變動的；網站欄位與網站自建客戶不動",async()=>{
  const f=setup();
  try{
    // A site customer that already carries the ERP code (the owner's test record), and a site-only one.
    f.sql.prepare(`INSERT INTO customers(customer_no,short_name,full_name,customer_status_id,created_at,updated_at)
      VALUES('T00001','網站測試',NULL,(SELECT id FROM customer_statuses WHERE code='S02'),?1,?1)`).run(at);
    f.sql.prepare("INSERT INTO customers(customer_no,short_name,created_at,updated_at) VALUES(NULL,'只在網站',?1,?1)").run(at);
    assert.equal((await f.customers("/erp-sync","POST")).status,202);
    assert.equal((await f.customers("/erp-sync","POST")).status,409);
    const a=await f.claim();
    assert.equal(a.queryType,"CUSTOMER_SYNC");
    assert.equal(a.codeFrom,"0");
    assert.equal((await f.page(a,[customer("T00001",{型態別:"AC1",型態簡稱:"中醫診所",通路別:"KHH",業務人員:"CY0001"})],true)).data.status,"DONE");
    const b=await f.claim();
    assert.equal(b.codeFrom,"T00001");
    assert.equal((await f.page(b,[customer("T00001"),customer("T00002",{客戶描述:"多行\n描述"})])).data.status,"DONE");
    const run=f.sql.prepare("SELECT * FROM customer_erp_sync_runs").get();
    assert.deepEqual([run.status,run.read_count,run.added_count,run.updated_count],["succeeded",2,1,1]);
    const merged=row(f,"T00001");
    assert.equal(merged.short_name,"測試客戶T00001");
    assert.equal(merged.full_name,"測試客戶全名T00001");
    assert.equal(merged.region_id,f.sql.prepare("SELECT id FROM regions WHERE code='KHH'").get().id);
    assert.equal(f.sql.prepare("SELECT name FROM customer_categories WHERE id=?").get(merged.customer_category_id).name,"中醫診所");
    assert.equal(merged.customer_status_id,f.sql.prepare("SELECT id FROM customer_statuses WHERE code='S02'").get().id);
    assert.ok(merged.erp_synced_at);
    assert.equal(JSON.parse(row(f,"T00002").erp_profile_json).fields.客戶描述,"多行\n描述");
    const siteOnly=f.sql.prepare("SELECT * FROM customers WHERE customer_no IS NULL").get();
    assert.equal(siteOnly.erp_synced_at,null);
    // Same data again: nothing is written.
    const before=f.sql.prepare("SELECT * FROM customers ORDER BY id").all();
    await f.customers("/erp-sync","POST");
    await f.page(await f.claim(),[customer("T00001",{型態別:"AC1",型態簡稱:"中醫診所",通路別:"KHH",業務人員:"CY0001"}),customer("T00002",{客戶描述:"多行\n描述"})]);
    assert.deepEqual(f.sql.prepare("SELECT * FROM customers ORDER BY id").all(),before);
    assert.deepEqual(f.sql.prepare("PRAGMA foreign_key_check").all(),[]);
  }finally{f.sql.close()}
});

test("ERP 刪除：先以代號再查一次，仍查無才標成 ERP 已刪除；平常不列出，再出現恢復同一位",async()=>{
  const f=setup();
  try{
    f.sql.prepare("INSERT INTO customers(customer_no,short_name,created_at,updated_at) VALUES('W00001','網站有代號未同步',?1,?1)").run(at);
    await f.customers("/erp-sync","POST");
    await f.page(await f.claim(),[customer("T00001"),customer("T00002")]);
    const keep=row(f,"T00001").id;
    await f.customers("/erp-sync","POST");
    await f.page(await f.claim(),[customer("T00002")]);
    assert.equal(row(f,"T00001").erp_missing_since,null);
    const verify=await f.claim();
    assert.deepEqual(verify.codes,["T00001"]);
    assert.equal((await f.page(verify,[])).data.status,"NOT_FOUND");
    assert.ok(row(f,"T00001").erp_missing_since);
    // A customer that was never synced from ERP is never marked deleted.
    assert.equal(row(f,"W00001").erp_missing_since,null);
    const run=f.sql.prepare("SELECT status,retired_count FROM customer_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get();
    assert.deepEqual({...run},{status:"succeeded",retired_count:1});
    const listed=(await f.customers("")).data.items.map(item=>item.customerNo).sort();
    assert.deepEqual(listed,["T00002","W00001"]);
    assert.deepEqual((await f.customers("?erpDeleted=1")).data.items.map(item=>item.customerNo),["T00001"]);
    // 篩選可複選（V0.34.26）：同一欄位之間是「或」；「ERP 已刪除」與狀態一起勾也是「或」。
    const statuses=f.sql.prepare("SELECT id FROM customer_statuses ORDER BY id LIMIT 2").all().map(r=>r.id);
    f.sql.prepare("UPDATE customers SET customer_status_id=?1 WHERE customer_no='T00002'").run(statuses[0]);
    f.sql.prepare("UPDATE customers SET customer_status_id=?1 WHERE customer_no='W00001'").run(statuses[1]);
    const codes=async q=>(await f.customers(q)).data.items.map(item=>item.customerNo).sort();
    assert.deepEqual(await codes("?customerStatusId="+statuses[0]),["T00002"]);
    assert.deepEqual(await codes("?customerStatusId="+statuses[0]+"&customerStatusId="+statuses[1]),["T00002","W00001"]);
    assert.deepEqual(await codes("?customerStatusId="+statuses[1]+"&erpDeleted=1"),["T00001","W00001"]);
    await f.customers("/erp-sync","POST");
    await f.page(await f.claim(),[customer("T00001"),customer("T00002")]);
    assert.deepEqual({...f.sql.prepare("SELECT id,erp_missing_since FROM customers WHERE customer_no='T00001'").get()},{id:keep,erp_missing_since:null});
    assert.equal(f.sql.prepare("SELECT restored_count FROM customer_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get().restored_count,1);
  }finally{f.sql.close()}
});

test("中途失敗或格式不符：整次失敗，不標任何客戶為已刪除",async()=>{
  const f=setup();
  try{
    await f.customers("/erp-sync","POST");
    await f.page(await f.claim(),[customer("T00001"),customer("T00002")]);
    await f.customers("/erp-sync","POST");
    await f.page(await f.claim(),[customer("T00002")],true);
    const fail=await f.claim();
    await f.complete(fail,{outcome:"FAILED",errorCode:"EXPORT_FAILED",fields:[],warehouses:[]});
    assert.equal(f.sql.prepare("SELECT status FROM customer_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get().status,"failed");
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM customers WHERE erp_missing_since IS NOT NULL").get().n,0);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM customer_erp_sync_pages").get().n,0);
    await f.customers("/erp-sync","POST");
    const bad=await f.claim();
    const response=await f.page(bad,[customer("T00001").slice(0,50)]);
    assert.equal(response.data.status,"FAILED");
    assert.equal(f.sql.prepare("SELECT status FROM customer_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get().status,"failed");
  }finally{f.sql.close()}
});

test("舊版 query 程式不會領到客戶同步；排程：公司電腦更新後才自動開始，沒成功過就補跑，不重複開",async()=>{
  const f=setup();
  try{
    const noon=Date.parse("2026-12-27T04:00:00.000Z");
    const agent=v=>f.sql.prepare("INSERT INTO erp_item_agent_status(id,last_seen_at,agent_version,erp_state) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET agent_version=excluded.agent_version").run(at,v,"READY");
    await code.scheduleCustomerSync(f.env.DB,noon);
    agent("V1.4.7");
    await code.scheduleCustomerSync(f.env.DB,noon);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM customer_erp_sync_runs").get().n,0);
    assert.equal(code.agentSupportsCustomerSync("1.4.10"),true);assert.equal(code.agentSupportsCustomerSync("1.10.0"),true);assert.equal(code.agentSupportsCustomerSync("1.3.99"),false);
    // 公司電腦的 query 程式回報的版本是「V1.4.7」大寫開頭（2026-12-27 正式站）。
    assert.equal(code.agentSupportsCustomerSync("V1.4.8"),true);assert.equal(code.agentSupportsCustomerSync("V1.4.7"),false);
    agent("V1.4.8");
    await code.scheduleCustomerSync(f.env.DB,noon);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM customer_erp_sync_runs").get().n,1);
    await code.scheduleCustomerSync(f.env.DB,noon+60000);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM customer_erp_sync_runs").get().n,1);
    const job=f.sql.prepare("SELECT expires_at FROM erp_item_queries WHERE query_type='CUSTOMER_SYNC'").get();
    assert.ok(Date.parse(job.expires_at)-Date.parse(at)>20*3600000);
    assert.equal(await f.claim(["ITEM_NO","ITEM_SYNC"]),null);
    assert.equal((await f.claim()).queryType,"CUSTOMER_SYNC");
  }finally{f.sql.close()}
});

test("ERP 客戶：ERP 來的欄位網站不能改，網站欄位可以改；客戶代號由 ERP 管",async()=>{
  const f=setup();
  try{
    await f.customers("/erp-sync","POST");
    await f.page(await f.claim(),[customer("T00001",{統一編號:"1234",型態別:"AC1",通路別:"KHH"})]);
    const id=row(f,"T00001").id;
    const status=f.sql.prepare("SELECT id FROM customer_statuses WHERE code='S02'").get().id;
    const other=f.sql.prepare("SELECT id FROM regions WHERE code='TPE'").get().id;
    const saved=await f.customers("/"+id,"PATCH",{expectedRevision:row(f,"T00001").revision,customerNo:"T00001",shortName:"改名",fullName:"改全名",
      taxId:null,customerCategoryId:1,regionId:other,customerStatusId:status,phones:[],contacts:[],addresses:[],notes:[]});
    assert.equal(saved.status,200,JSON.stringify(saved));
    const after=row(f,"T00001");
    assert.equal(after.short_name,"測試客戶T00001");
    assert.equal(after.tax_id,"1234");
    assert.equal(after.region_id,f.sql.prepare("SELECT id FROM regions WHERE code='KHH'").get().id);
    assert.equal(after.customer_status_id,status);
    const changed=await f.customers("/"+id+"/number","POST",{newCustomerNo:"T00009",expectedRevision:after.revision});
    assert.notEqual(changed.status,200);
  }finally{f.sql.close()}
});

test("ERP 電話、地址排第一；網站與 ERP 完全相同的電話、傳真、地址同步時自動刪掉，其他網站資料保留",async()=>{
  const f=setup();
  try{
    const id=Number(f.sql.prepare("INSERT INTO customers(customer_no,short_name,created_at,updated_at) VALUES('T00003','網站',?1,?1)").run(at).lastInsertRowid);
    const phone=f.sql.prepare("INSERT INTO customer_phones(customer_id,phone_number,extension,kind,sort_order,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?6)");
    phone.run(id,"(05)123-4567",null,"PHONE",0,at);
    phone.run(id,"02-9999999",null,"PHONE",1,at);
    phone.run(id,"05-1234567","12","PHONE",2,at);
    phone.run(id,"05 7654321",null,"FAX",3,at);
    const address=f.sql.prepare("INSERT INTO customer_addresses(customer_id,postal_code,address,sort_order,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?5)");
    address.run(id,"600","台灣嘉義市東區民族路 1 號",0,at);
    address.run(id,"600","嘉義市東區民族路2號",1,at);
    const revision=row(f,"T00003").revision;
    await f.customers("/erp-sync","POST");
    await f.page(await f.claim(),[customer("T00003",{TEL_NO:"05-1234567","FAX NO":"05-7654321","送貨郵遞區號":"600","送貨地址(一)":"嘉義市東區民族路1號"})]);
    assert.deepEqual(f.sql.prepare("SELECT phone_number,extension,kind FROM customer_phones WHERE customer_id=? ORDER BY sort_order").all(id).map(r=>({...r})),
      [{phone_number:"02-9999999",extension:null,kind:"PHONE"},{phone_number:"05-1234567",extension:"12",kind:"PHONE"}]);
    assert.deepEqual(f.sql.prepare("SELECT address FROM customer_addresses WHERE customer_id=?").all(id).map(r=>r.address),["嘉義市東區民族路2號"]);
    assert.ok(row(f,"T00003").revision>revision);
    // 網站之後又補一筆一樣的：下次同步（ERP 沒變）也會收掉。
    phone.run(id,"051234567",null,"PHONE",4,at);
    await f.customers("/erp-sync","POST");
    await f.page(await f.claim(),[customer("T00003",{TEL_NO:"05-1234567","FAX NO":"05-7654321","送貨郵遞區號":"600","送貨地址(一)":"嘉義市東區民族路1號"})]);
    assert.equal(f.sql.prepare("SELECT count(*) n FROM customer_phones WHERE customer_id=? AND kind='PHONE'").get(id).n,2);
  }finally{f.sql.close()}
});

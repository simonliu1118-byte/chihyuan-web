import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { botCenterFixture } from "./test-support/bot-center-fixture.mjs";

// 客戶由 ERP 同步（V0.34.22，使用者 2026-12-27）。全部為合成資料。
const bundle = await build({
  stdin:{contents:`
    export * from "./worker/customer/customer-erp-sync";
    export * from "./worker/item/erp-missing";
    export * from "./shared/customer-erp-sync";
    export {handleBusinessApiRoute} from "./worker/http/business-api-routes";
    export {handleErpItemQueryRoute} from "./worker/http/erp-item-query-routes";
    export {handleErpSyncRoute} from "./worker/http/erp-sync-routes";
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
  const sync = (path="",method="GET",body)=>request(code.handleErpSyncRoute,"/api/erp/sync"+(path?"/"+path:""),method,body,userAuth);
  const claim = async (queryTypes=["CUSTOMER_SYNC"])=>(await agent("claim",{queryTypes,agentVersion:"1.4.8",erpState:"BROWSE"})).data.job;
  const complete = (job,body)=>agent(job.id+"/complete",{elapsedMs:1000,...body});
  const page = (job,rows,truncated=false)=>complete(job,{
    outcome:rows.length?"FOUND":"NOT_FOUND",fields:[],warehouses:[],...(job.codes?{codes:job.codes}:{codeFrom:job.codeFrom,codeTo:job.codeTo}),
    total:rows.length,truncated,items:rows.map(fields=>({fields})),
  });
  return {...f,customers,sync,claim,complete,page,agent};
}
const row = (f,no)=>f.sql.prepare("SELECT * FROM customers WHERE customer_no=?").get(no);

test("欄位解析：103 欄全到、空值不存、客戶描述保留換行；缺欄或未知欄整批不收",()=>{
  assert.equal(code.ERP_CUSTOMER_SYNC_FIELDS.length,103);
  const profile=code.parseErpCustomerProfile(customer("T00001",{客戶描述:" 第一行\r\n第二行 ",通路別:"34",通路簡稱:"高雄市"}));
  assert.equal(profile.fields.客戶描述,"第一行\n第二行");
  assert.equal(profile.fields.TEL_NO,undefined);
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
    assert.equal((await f.sync("CUSTOMER","POST")).status,202);
    assert.equal((await f.sync("CUSTOMER","POST")).status,409);
    const a=await f.claim();
    assert.equal(a.queryType,"CUSTOMER_SYNC");
    assert.equal(a.codeFrom,"0");
    assert.equal((await f.page(a,[customer("T00001",{型態別:"AC1",型態簡稱:"中醫診所",通路別:"34",通路簡稱:"高雄市",業務人員:"SA01"})],true)).data.status,"DONE");
    const b=await f.claim();
    assert.equal(b.codeFrom,"T00001");
    assert.equal((await f.page(b,[customer("T00001",{型態別:"AC1",型態簡稱:"中醫診所",通路別:"34",通路簡稱:"高雄市",業務人員:"SA01"}),customer("T00002",{客戶描述:"多行\n描述"})])).data.status,"DONE");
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
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00001",{型態別:"AC1",型態簡稱:"中醫診所",通路別:"34",通路簡稱:"高雄市",業務人員:"SA01"}),customer("T00002",{客戶描述:"多行\n描述"})]);
    assert.deepEqual(f.sql.prepare("SELECT * FROM customers ORDER BY id").all(),before);
    assert.deepEqual(f.sql.prepare("PRAGMA foreign_key_check").all(),[]);
  }finally{f.sql.close()}
});

test("地區、分類的名稱直接用 ERP 簡稱（使用者 2026-12-30）：台＝臺，網站沒有的照建，ERP 改名跟著改",async()=>{
  const f=setup();
  try{
    const sync=async rows=>{assert.equal((await f.sync("CUSTOMER","POST")).status,202);assert.equal((await f.page(await f.claim(),rows)).data.status,"DONE")};
    const region=no=>f.sql.prepare("SELECT r.code,r.name FROM customers c JOIN regions r ON r.id=c.region_id WHERE c.customer_no=?").get(no);
    const category=no=>f.sql.prepare("SELECT k.name FROM customers c JOIN customer_categories k ON k.id=c.customer_category_id WHERE c.customer_no=?").get(no).name;
    const rows=name=>[customer("T00001",{通路別:"22",通路簡稱:"台中市",型態別:"AC1",型態簡稱:name}),customer("T00002",{通路別:"99",通路簡稱:"測試區"}),customer("T00003",{通路別:"98"})];
    await sync(rows("中醫診所"));
    assert.deepEqual({...region("T00001")},{code:"TXG",name:"臺中市"});assert.deepEqual({...region("T00002")},{code:"99",name:"測試區"});assert.equal(region("T00003"),undefined);
    assert.equal(category("T00001"),"中醫診所");
    await sync(rows("中醫院所"));assert.equal(category("T00001"),"中醫院所");
    assert.deepEqual({...f.sql.prepare("SELECT count(*) n FROM regions WHERE name='測試區'").get()},{n:1});
  }finally{f.sql.close()}
});

test("負責部門照 ERP 部門別（使用者 2026-12-30）：新代號先建一筆，改名後留著；沒變動的客戶也補上；網站不能改",async()=>{
  const f=setup();
  try{
    const sync=async rows=>{assert.equal((await f.sync("CUSTOMER","POST")).status,202);assert.equal((await f.page(await f.claim(),rows)).data.status,"DONE")};
    const rows=[customer("T00001",{部門別:"ZX"}),customer("T00002")];
    const dept=no=>f.sql.prepare("SELECT d.code,d.name FROM customers c JOIN departments d ON d.id=c.owner_department_id WHERE c.customer_no=?").get(no);
    await sync(rows);
    assert.deepEqual({...dept("T00001")},{code:"ZX",name:"ZX"});assert.equal(dept("T00002"),undefined);
    f.sql.exec("UPDATE departments SET name='測試部門' WHERE code='ZX'");
    // 上線前同步過的客戶：負責部門空白、資料沒變，下一次同步補上。
    f.sql.exec("UPDATE customers SET owner_department_id=NULL");
    await sync(rows);
    assert.deepEqual({...dept("T00001")},{code:"ZX",name:"測試部門"});
    // 部門還沒建（先前同步過、代號是新的）也會建。
    f.sql.exec("UPDATE customers SET owner_department_id=NULL");f.sql.exec("DELETE FROM departments WHERE code='ZX'");
    await sync(rows);
    assert.deepEqual({...dept("T00001")},{code:"ZX",name:"ZX"});
    const page=readFileSync(new URL("../src/runtime/modules/CustomerOperationalPage.tsx",import.meta.url),"utf8"),repo=readFileSync(new URL("../worker/customer/customer-repository.ts",import.meta.url),"utf8");
    assert.match(page,/department: true/);assert.match(repo,/locked\.ownerDepartmentId = row\.owner_department_id/);
  }finally{f.sql.close()}
});

test("ERP 查不到：先以代號再查一次，仍查無列為待確認，超級管理員決定後才標已刪除；平常不列出，再出現恢復同一位",async()=>{
  const f=setup();
  try{
    f.sql.prepare("INSERT INTO customers(customer_no,short_name,created_at,updated_at) VALUES('W00001','網站有代號未同步',?1,?1)").run(at);
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00001"),customer("T00002")]);
    const keep=row(f,"T00001").id;
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00002")]);
    assert.equal(row(f,"T00001").erp_missing_since,null);
    const verify=await f.claim();
    assert.deepEqual(verify.codes,["T00001","T00002"]);
    assert.equal((await f.page(verify,[customer("T00002")])).data.status,"DONE");
    assert.equal(row(f,"T00001").erp_missing_since,null);
    assert.deepEqual((await code.listErpMissing(f.db)).map(r=>[r.entity,r.code,r.kept]),[["CUSTOMER","T00001",false]]);
    assert.equal(await code.erpMissingPending(f.db,false),0,"只提醒超級管理員");
    await code.decideErpMissing(f.db,"DELETED",[{entity:"CUSTOMER",id:keep}],{actor:null,now:at,requestId:"r"});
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
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00001"),customer("T00002")]);
    assert.deepEqual({...f.sql.prepare("SELECT id,erp_missing_since FROM customers WHERE customer_no='T00001'").get()},{id:keep,erp_missing_since:null});
    assert.equal(f.sql.prepare("SELECT restored_count FROM customer_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get().restored_count,1);
  }finally{f.sql.close()}
});

test("中途失敗或格式不符：整次失敗，不標任何客戶為已刪除",async()=>{
  const f=setup();
  try{
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00001"),customer("T00002")]);
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00002")],true);
    const fail=await f.claim();
    await f.complete(fail,{outcome:"FAILED",errorCode:"EXPORT_FAILED",fields:[],warehouses:[]});
    assert.equal(f.sql.prepare("SELECT status FROM customer_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get().status,"failed");
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM customers WHERE erp_missing_since IS NOT NULL").get().n,0);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM customer_erp_sync_pages").get().n,0);
    await f.sync("CUSTOMER","POST");
    const bad=await f.claim();
    const response=await f.page(bad,[customer("T00001").slice(0,50)]);
    assert.equal(response.data.status,"FAILED");
    assert.equal(f.sql.prepare("SELECT status FROM customer_erp_sync_runs ORDER BY started_at DESC LIMIT 1").get().status,"failed");
  }finally{f.sql.close()}
});

test("舊版 query 程式不會領到客戶同步；排程：公司電腦更新後才自動開始，沒成功過就補跑，不重複開",async()=>{
  const f=setup();
  try{
    // 明天台灣中午：工作的期限用真實時間判斷，寫死日期過了那天就會失敗。
    const noon=Date.parse(new Date(Date.now()+86400000).toISOString().slice(0,10)+"T04:00:00.000Z");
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
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00001",{統一編號:"1234",型態別:"AC1",通路別:"34",通路簡稱:"高雄市"})]);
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
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00003",{TEL_NO:"05-1234567","FAX NO":"05-7654321","送貨郵遞區號":"600","送貨地址(一)":"嘉義市東區民族路1號"})]);
    assert.deepEqual(f.sql.prepare("SELECT phone_number,extension,kind FROM customer_phones WHERE customer_id=? ORDER BY sort_order").all(id).map(r=>({...r})),
      [{phone_number:"02-9999999",extension:null,kind:"PHONE"},{phone_number:"05-1234567",extension:"12",kind:"PHONE"}]);
    assert.deepEqual(f.sql.prepare("SELECT address FROM customer_addresses WHERE customer_id=?").all(id).map(r=>r.address),["嘉義市東區民族路2號"]);
    assert.ok(row(f,"T00003").revision>revision);
    // 網站之後又補一筆一樣的：下次同步（ERP 沒變）也會收掉。
    phone.run(id,"051234567",null,"PHONE",4,at);
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00003",{TEL_NO:"05-1234567","FAX NO":"05-7654321","送貨郵遞區號":"600","送貨地址(一)":"嘉義市東區民族路1號"})]);
    assert.equal(f.sql.prepare("SELECT count(*) n FROM customer_phones WHERE customer_id=? AND kind='PHONE'").get(id).n,2);
  }finally{f.sql.close()}
});

test("V0.34.29 分類、地區、負責業務一律照 ERP：ERP 空白網站也空白且不能填；網站對照改了，沒變動的客戶下次同步也會重算",async()=>{
  const f=setup();
  try{
    const ac1=f.sql.prepare("INSERT INTO customer_categories(code,name,sort_order,is_active,updated_at) VALUES('AC1','中醫診所',0,1,?) RETURNING id").get(at).id;
    const tpe=f.sql.prepare("SELECT id FROM regions WHERE code='TPE'").get().id;
    // A site customer with its own 分類／地區 gets the ERP code; ERP leaves those fields empty.
    f.sql.prepare("INSERT INTO customers(customer_no,short_name,customer_category_id,region_id,created_at,updated_at) VALUES('T00001','網站',?2,?3,?1,?1)").run(at,ac1,tpe);
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00001"),customer("T00002",{通路別:"91",通路簡稱:"網路",業務人員:"WEB02"}),customer("T00003",{通路別:"31",通路簡稱:"嘉義市",業務人員:"SA02"})]);
    const a=row(f,"T00001"), b=row(f,"T00002");
    assert.deepEqual([a.customer_category_id,a.region_id,a.owner_employee_id],[null,null,null]);
    assert.equal(b.region_id,f.sql.prepare("SELECT id FROM regions WHERE code='NET'").get().id);
    assert.equal(row(f,"T00003").region_id,f.sql.prepare("SELECT id FROM regions WHERE code='CYI'").get().id);
    assert.equal(b.owner_employee_id,null);
    // Locked even while empty: the site cannot fill 分類／地區／負責業務 for an ERP customer.
    const status=f.sql.prepare("SELECT id FROM customer_statuses WHERE code='S01'").get().id;
    const saved=await f.customers("/"+a.id,"PATCH",{expectedRevision:a.revision,customerNo:"T00001",shortName:"x",fullName:null,taxId:null,
      customerCategoryId:ac1,regionId:tpe,ownerEmployeeId:null,customerStatusId:status,phones:[],contacts:[],addresses:[],notes:[]});
    assert.equal(saved.status,200,JSON.stringify(saved));
    assert.deepEqual([row(f,"T00001").customer_category_id,row(f,"T00001").region_id],[null,null]);
    // The list carries the ERP 業務人員 code so 888／WEB 客戶 are not 待補 for 負責人員.
    const list=await f.customers("?limit=50");
    assert.equal(list.data.items.find(item=>item.customerNo==="T00002").erpSalesperson,"WEB02");
    // A member with the code appears later: the next sync maps the unchanged customer too, and writes nothing else.
    const member=f.sql.prepare("INSERT INTO app_members(identity_employee_id,employee_no,display_name,is_active,created_at,updated_at) VALUES(?,?,?,?,?,?) RETURNING id")
      .get("emp-test-3002","3002","測試業務",1,at,at).id;
    // 代號和工號不同：在 客戶設定 › 業務代號 對到成員，馬上套用。
    const linked=await f.customers("/erp-salespeople","PUT",{code:"sa02",name:"",memberId:member});
    assert.equal(linked.status,200,JSON.stringify(linked));
    assert.equal(row(f,"T00003").owner_employee_id,member);
    const before=row(f,"T00002");
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00001"),customer("T00002",{通路別:"91",通路簡稱:"網路",業務人員:"WEB02"}),customer("T00003",{通路別:"31",通路簡稱:"嘉義市",業務人員:"SA02"})]);
    assert.equal(row(f,"T00003").owner_employee_id,member);
    assert.deepEqual(row(f,"T00002"),before);
  }finally{f.sql.close()}
});

test("V0.34.29 每次同步記下代號：對不到的標出來，與上一次比多出來的是新的代號",async()=>{
  const f=setup();
  try{
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00001",{型態別:"AC1",通路別:"34",通路簡稱:"高雄市",業務人員:"888"}),customer("T00002",{型態別:"AC1",通路別:"34",通路簡稱:"高雄市",業務人員:"888"})]);
    let runs=(await code.customerSyncRuns(f.db,10));
    assert.deepEqual(runs[0].codes,[
      {field:"型態別",code:"AC1",count:2,mapped:true},
      {field:"業務人員",code:"888",count:2,mapped:false},
      {field:"通路別",code:"34",count:2,mapped:true}]);
    assert.deepEqual(code.newCustomerSyncCodes(runs[0].codes,null),[]);
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00001",{型態別:"AC1",通路別:"34",通路簡稱:"高雄市",業務人員:"888"}),customer("T00002",{型態別:"ZZ",通路別:"QQ",業務人員:"888"})]);
    runs=(await code.customerSyncRuns(f.db,10));
    assert.deepEqual(code.newCustomerSyncCodes(runs[0].codes,runs[1].codes).map(c=>c.field+c.code+c.mapped),["型態別ZZtrue","通路別QQfalse"]);
  }finally{f.sql.close()}
});

test("V0.34.29 地區另加的兩筆與 migration 0117、備份種子一致",async()=>{
  const {readFileSync}=await import("node:fs");
  const sql=readFileSync("migrations/0117_customer_erp_sync_codes.sql","utf8");
  const regions=await build({stdin:{contents:`export * from "./shared/taiwan-regions"; export * from "./shared/backup-migration-seeds";`,resolveDir:process.cwd()},bundle:true,write:false,platform:"node",format:"esm"});
  const r=await import("data:text/javascript;base64,"+Buffer.from(regions.outputFiles[0].text).toString("base64"));
  for(const x of r.ERP_EXTRA_REGIONS){
    assert.ok(sql.includes(`(${x.id}, '${x.code}', '${x.name}', '${x.group}', ${x.sortOrder}, 1)`),x.code);
    assert.ok(r.MIGRATION_SEEDS.regions.predicate.includes(`id=${x.id} AND code='${x.code}' AND name='${x.name}' AND group_code='${x.group}' AND sort_order=${x.sortOrder}`),x.code);
  }
  // 0117 另外建立的「嘉義縣/市」由 0130 移除。
  assert.ok(!r.MIGRATION_SEEDS.regions.predicate.includes("CYX"));
  assert.equal(r.MIGRATION_SEEDS.regions.count,22+r.ERP_EXTRA_REGIONS.length);
  assert.equal(r.shortRegionName("臺北市"),"臺北市");
});

test("V0.34.29 單一客戶立即更新：用客戶代號問 ERP 一位，寫入並更新同步時間；查無不標刪除",async()=>{
  const f=setup();
  try{
    f.sql.prepare("INSERT INTO customers(customer_no,short_name,created_at,updated_at) VALUES(NULL,'只在網站',?1,?1)").run(at);
    const siteOnly=f.sql.prepare("SELECT id FROM customers WHERE customer_no IS NULL").get().id;
    // The query program must support customer sync first.
    assert.equal((await f.customers("/"+siteOnly+"/erp-refresh","POST")).status,409);
    await f.claim(); // the query program reports V1.4.8 when it asks for work
    assert.equal((await f.customers("/"+siteOnly+"/erp-refresh","POST")).error.code,"CUSTOMER_NO_CODE");
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00001",{通路別:"34",通路簡稱:"高雄市"})]);
    const id=row(f,"T00001").id;
    f.sql.prepare("UPDATE customers SET erp_synced_at='2000-01-01T00:00:00.000Z' WHERE id=?").run(id);
    const queued=await f.customers("/"+id+"/erp-refresh","POST");
    assert.equal(queued.status,202,JSON.stringify(queued));
    // Asking again while it waits reuses the same job.
    assert.equal((await f.customers("/"+id+"/erp-refresh","POST")).data.id,queued.data.id);
    const job=await f.claim();
    assert.deepEqual(job.codes,["T00001"]);
    const done=await f.page(job,[customer("T00001",{通路別:"91",通路簡稱:"網路",客戶描述:"改過"})]);
    assert.equal(done.status,200,JSON.stringify(done));
    const after=row(f,"T00001");
    assert.equal(JSON.parse(after.erp_profile_json).fields.客戶描述,"改過");
    assert.equal(after.region_id,f.sql.prepare("SELECT id FROM regions WHERE code='NET'").get().id);
    assert.notEqual(after.erp_synced_at,"2000-01-01T00:00:00.000Z");
    // NOT_FOUND leaves the customer for the daily full sync to confirm.
    await f.customers("/"+id+"/erp-refresh","POST");
    await f.page(await f.claim(),[]);
    assert.equal(row(f,"T00001").erp_missing_since,null);
  }finally{f.sql.close()}
});

test("V0.34.29 客戶清單照客戶代號 A→Z，沒代號的放最下面（新建的在前）；可只列有／無客戶代號",async()=>{
  const f=setup();
  try{
    const insert=f.sql.prepare("INSERT INTO customers(customer_no,short_name,created_at,updated_at) VALUES(?,?,?4,?4)");
    for(const [no,name] of [[null,"網站一"],["B002","乙"],["A001","甲"],[null,"網站二"],["C003","丙"]]) insert.run(no,name,null,at);
    const names=async query=>{
      const out=[];let cursor="";
      for(;;){
        const page=await f.customers("?limit=2"+query+(cursor?"&cursor="+cursor:""));
        out.push(...page.data.items.map(item=>item.shortName));
        if(!page.data.nextCursor)return out;
        cursor=page.data.nextCursor;
      }
    };
    assert.deepEqual(await names(""),["甲","乙","丙","網站二","網站一"]);
    assert.deepEqual(await names("&hasCode=yes"),["甲","乙","丙"]);
    assert.deepEqual(await names("&hasCode=no"),["網站二","網站一"]);
  }finally{f.sql.close()}
});

test("V0.35.11 業務代號設定：不是個人的代號給名稱，算對得到；取消就回到對不到，都不寫死在程式",async()=>{
  const f=setup();
  try{
    await f.sync("CUSTOMER","POST");
    await f.page(await f.claim(),[customer("T00001",{業務人員:"WEBX"}),customer("T00002",{業務人員:"WEBX"})]);
    const codes=async()=>(await code.customerSyncRuns(f.db,10))[0].codes.filter(c=>c.field==="業務人員");
    assert.deepEqual(await codes(),[{field:"業務人員",code:"WEBX",count:2,mapped:false}]);
    let set=(await f.customers("/erp-salespeople")).data;
    assert.deepEqual(set.rows,[{code:"WEBX",name:null,memberId:null,count:2,label:null,automatic:false}]);
    set=await f.customers("/erp-salespeople","PUT",{code:"WEBX",name:" 測試賣場 ",memberId:null});
    assert.equal(set.status,200,JSON.stringify(set));
    assert.equal(set.data.rows[0].label,"測試賣場");
    // 只給名稱：網站的負責業務仍空白，查詢選項帶名稱給明細顯示。
    assert.equal(row(f,"T00001").owner_employee_id,null);
    assert.deepEqual({...(await f.customers("/lookups")).data.erpSalespeople},{WEBX:"測試賣場"});
    assert.equal((await codes())[0].mapped,true,"不用等下一次同步");
    assert.equal((await f.customers("/erp-salespeople","PUT",{code:"NOPE",name:"x",memberId:null})).status,422);
    assert.equal((await f.customers("/erp-salespeople","PUT",{code:"WEBX",name:"",memberId:null})).data.rows[0].label,null);
    assert.equal((await codes())[0].mapped,false);
    assert.equal(f.sql.prepare("SELECT count(*) n FROM audit_events WHERE entity_type='erp_salesperson_code'").get().n,2);
  }finally{f.sql.close()}
});

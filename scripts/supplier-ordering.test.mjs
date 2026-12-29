import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { botCenterFixture } from "./test-support/bot-center-fixture.mjs";

// 供應商加入叫貨廠商（V0.34.43，使用者 2026-12-28）。全部為合成資料。
const bundle = await build({ stdin:{contents:`
  export {handleSupplierRoute} from "./worker/http/supplier-routes";
  export {handleOrderingRoute} from "./worker/http/ordering-routes";
  export {supplierMasterStatements} from "./worker/supplier/supplier-erp-sync";
`,resolveDir:process.cwd()}, bundle:true,write:false,platform:"node",format:"esm" });
const code = await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const at="2026-12-28T00:00:00.000Z";
function setup(role="SUPER_ADMIN"){
  const f=botCenterFixture(role);
  const add=(no,name,fields={},missing=null)=>f.sql.prepare(`INSERT INTO suppliers(supplier_no,short_name,erp_profile_json,erp_synced_at,erp_missing_since,created_at,updated_at) VALUES(?,?,?,?,?,?,?)`)
    .run(no,name,JSON.stringify({version:1,fields:{廠商代號:no,簡稱:name,...fields}}),at,missing,at,at);
  add("X0001","示範印刷",{付款條件:"P01",付款條件名稱:"月結30天",聯絡人:"示範聯絡人",TEL:"02-0000-0000"});add("X0002","示範包材");add("X0003","已刪廠商",{},at);
  const call=async(path,method="GET",body)=>{const request=()=>new Request("https://fixture.invalid/api/business/ordering"+path,{method,
      headers:{"content-type":"application/json",cookie:"cyweb_identity_session=cyid_"+"a".repeat(64)},body:body===undefined?undefined:JSON.stringify(body)});
    const response=await code.handleSupplierRoute(request(),f.env,"t")??await code.handleOrderingRoute(request(),f.env,"t");return {status:response.status,...await response.json()}};
  const act=(id,action)=>call("/suppliers/"+id+"/ordering","POST",{action});
  const source=async id=>(await call("/sources")).data.find(x=>x.supplier?.id===id);
  return {...f,call,act,source};
}
const audits=f=>f.sql.prepare("SELECT action FROM audit_events WHERE action LIKE 'supplier.ordering_%' ORDER BY id").all().map(x=>x.action.slice(18));

test("加入後才出現在叫貨的廠商；名稱、付款條件、聯絡人、備註來自供應商，叫貨頁改不了",async()=>{
  const f=setup();try{
    assert.equal((await f.call("/suppliers/1")).data.ordering,null);
    assert.equal(await f.source(1),undefined);
    const added=await f.act(1,"add");assert.equal(added.status,200,JSON.stringify(added));
    assert.deepEqual([added.data.ordering.active,added.data.ordering.hasHistory],[true,false]);
    assert.equal((await f.act(1,"add")).status,409);
    const saved=await f.call("/suppliers/1","PATCH",{revision:1,siteNote:"急件先打電話",orderingConditions:"滿 3000 免運"});assert.equal(saved.status,200,JSON.stringify(saved));
    assert.equal((await f.call("/suppliers/1","PATCH",{revision:1,siteNote:"舊",orderingConditions:"舊"})).status,409);
    const s=await f.source(1);
    assert.deepEqual([s.name,s.kind,s.paymentTerms,s.conditions,s.note,s.supplier],["示範印刷","VENDOR","月結30天","滿 3000 免運","急件先打電話",
      {id:1,supplierNo:"X0001",contact:"示範聯絡人",phone:"02-0000-0000",erpMissing:false}]);
    assert.equal((await f.call("/sources/"+s.id,"PATCH",{name:"亂改"})).status,422);
    assert.equal((await f.call("/sources/"+s.id,"PATCH",{isActive:false})).status,422);
    assert.equal((await f.act(3,"add")).status,409,"ERP 已刪除的不能加入");
    assert.equal((await f.act(99,"add")).status,404);assert.equal((await f.act(1,"other")).status,422);
    assert.deepEqual(audits(f),["added"]);
    assert.throws(()=>f.sql.prepare("INSERT INTO ordering_sources(name,kind,created_at,updated_at,supplier_id) VALUES('重複','VENDOR',?,?,1)").run(at,at),/UNIQUE/);
  }finally{f.sql.close()}
});

test("只有超級管理員能加入、移除、停止、恢復叫貨廠商；畫面也只給超管按鈕",async()=>{
  for(const role of ["ADMIN","USER"]){
    const f=setup(role);try{
      f.sql.prepare("INSERT INTO app_member_module_access(member_id,module_code,enabled,updated_at,updated_by) VALUES(1,'ORDERING',1,?,1)").run(at);
      assert.equal((await f.call("/suppliers/1")).status,200,"有叫貨權限，看得到供應商");
      for(const action of ["add","remove","stop","resume"]){const r=await f.act(1,action);assert.equal(r.status,403,role+action);assert.match(r.error.message,/超級管理員/)}
      assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM ordering_sources WHERE supplier_id IS NOT NULL").get().n,0);
    }finally{f.sql.close()}
  }
  assert.match(readFileSync("src/runtime/modules/supplier/SupplierPage.tsx","utf8"),/!selected \|\| role !== "SUPER_ADMIN" \? null/);
});

test("沒叫過貨（含空白草稿）可移除；草稿有內容就不能移除也不能停止",async()=>{
  const f=setup();try{
    await f.act(1,"add");let s=await f.source(1);
    const blank=(await f.call("/orders","POST",{sourceId:s.id})).data;
    assert.equal((await f.call("/suppliers/1")).data.ordering.hasHistory,false);
    // 商品頁填過這家的廠商品號：移除會連帶刪掉，所以只能停止叫貨（V0.35.7）。
    f.sql.exec("INSERT INTO items(id,item_no,name,base_unit,created_at,updated_at) VALUES(9001,'T9001','示範商品','個','t','t')");
    f.sql.prepare("INSERT INTO item_vendor_codes(item_id,source_id,vendor_item_code,updated_at) VALUES(9001,?,'C1','t')").run(s.id);
    assert.equal((await f.call("/suppliers/1")).data.ordering.hasHistory,true);
    assert.equal((await f.act(1,"remove")).status,409);assert.equal((await f.call("/orders/"+blank.id)).status,200);
    f.sql.exec("DELETE FROM item_vendor_codes");
    assert.equal((await f.act(1,"remove")).data.ordering,null);
    assert.equal((await f.call("/orders/"+blank.id)).status,404);
    assert.equal((await f.act(1,"remove")).status,409);
    await f.act(1,"add");s=await f.source(1);
    const draft=(await f.call("/orders","POST",{sourceId:s.id})).data;
    await f.call("/orders/"+draft.id+"/lines","POST",{expectedVersion:draft.version,line:{vendorItemName:"示範品",quantityText:"3"}});
    assert.equal((await f.act(1,"remove")).status,409);
    const stop=await f.act(1,"stop");assert.equal(stop.status,409);assert.match(stop.error.message,/草稿/);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM ordering_orders").get().n,1);
    assert.deepEqual(audits(f),["added","removed","added"]);
  }finally{f.sql.close()}
});

test("有叫貨紀錄：不能移除；未到貨時不能停止，到齊後可停止與恢復，舊單照樣查得到",async()=>{
  const f=setup();try{
    await f.act(1,"add");const s=await f.source(1);
    let o=(await f.call("/orders","POST",{sourceId:s.id})).data;
    o=(await f.call("/orders/"+o.id+"/lines","POST",{expectedVersion:o.version,line:{vendorItemName:"示範品",quantityText:"3"}})).data;
    o=(await f.call("/orders/"+o.id+"/send","POST",{expectedVersion:o.version})).data;assert.equal(o.status,"SENT");
    assert.equal((await f.call("/suppliers/1")).data.ordering.hasHistory,true);
    assert.equal((await f.act(1,"remove")).status,409);assert.equal((await f.act(1,"stop")).status,409);
    const got=await f.call("/receipts/batch","POST",{erpPurchaseNo:"20261228001",receivedDate:"2026-12-28",orders:[{orderId:o.id,expectedVersion:o.version,lines:[{lineId:o.lines[0].id,quantity:3}]}]});
    assert.equal(got.status,200,JSON.stringify(got));
    const stopped=await f.act(1,"stop");assert.equal(stopped.status,200,JSON.stringify(stopped));assert.equal(stopped.data.ordering.active,false);
    assert.equal((await f.call("/orders","POST",{sourceId:s.id})).status,422);
    assert.equal((await f.call("/orders/"+o.id)).status,200);
    assert.equal((await f.act(1,"remove")).status,409);assert.equal((await f.act(1,"stop")).status,409);
    assert.equal((await f.act(1,"resume")).data.ordering.active,true);
    assert.deepEqual(audits(f),["added","stopped","resumed"]);
  }finally{f.sql.close()}
});

test("ERP 簡稱改了，叫貨廠商跟著改名；和別的來源同名時不中斷同步；同名加入時加廠商代號",async()=>{
  const f=setup();try{
    await f.act(1,"add");await f.act(2,"add");
    const sync=async(no,name)=>f.env.DB.batch((await code.supplierMasterStatements(f.env.DB,[{version:1,fields:{廠商代號:no,簡稱:name}}],at)).statements);
    await sync("X0001","新簡稱");assert.equal((await f.source(1)).name,"新簡稱");
    await sync("X0001","示範包材");assert.equal((await f.source(1)).name,"新簡稱");
    await sync("X0004","示範包材");assert.equal((await f.act(4,"add")).status,200);assert.equal((await f.source(4)).name,"示範包材（X0004）");
  }finally{f.sql.close()}
});

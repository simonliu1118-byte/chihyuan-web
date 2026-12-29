import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { botCenterFixture } from "./test-support/bot-center-fixture.mjs";

// 異動紀錄看得懂改了哪一筆、哪個欄位（V0.34.45，使用者 2026-12-28）。全部為合成資料。
const load=async contents=>{const out=await build({stdin:{contents,resolveDir:process.cwd()},bundle:true,write:false,platform:"node",format:"esm"});
  return import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"))};
const L=await load('export * from "./src/runtime/modules/change-log-labels";export {changeRows,changeParts,CHANGE_LOG_MODULES} from "./src/runtime/modules/change-log-rows";export {formatDateTimeSeconds} from "./src/ui/foundation/format";');
const server=await load('export {handleSettingsAuditRoute} from "./worker/http/settings-audit-routes";export {AuditService} from "./worker/audit/audit-service";export {handleOrderingRoute} from "./worker/http/ordering-routes";');
const event=over=>({id:1,entityType:"item",entityKey:"1",action:"item.price.changed",actor:null,actorEmployeeId:null,occurredAt:"2026-12-28T05:02:03.045Z",statusFrom:null,statusTo:null,requestId:null,before:null,after:null,metadata:null,...over});

// Every field and action the whole test suite made the server write; add new ones here with their label.
const written={
  "application_order":"order",
  "bom_recipe":"isActive recipeRef revision",
  "bot_draft":"choice name reason",
  "bot_review_push":"configured enabled",
  "contractor":"displayName isActive revision",
  "contractor_price":"effectiveDate note pricingUnit unitPriceScaled4",
  "customer":"customerNo",
  "erp_sync_schedule":"nightlyLimit startTime",
  "customer_visit":"contactId contentLength contentPreview contentTruncated customerId employeeId personSnapshot revision subject visitDate",
  "hr_assignment_change":"created_at effectiveDate effective_date employee_id employment_type field handled_by id job_title_id next_value previous_value reason schedule_mode store_id",
  "hr_attendance":"days out1 out2 reason revision",
  "hr_attendance_grant":"enabled is_active reason revision",
  "hr_bank_account":"accountMasked accountName acknowledged bankCode branchCode",
  "hr_bonus":"category count payDate reason status total",
  "hr_employee":"asOf bytes education employeeNo employment_type gender height job_title_id kind name nationalIdMasked profileDetails replaced revision rosterSort skipRosterChecks status store_id termination_date termination_reason width",
  "hr_leave":"advanceHolidayDate dates employeeId minutes payrollProtection reason replacements roster typeId",
  "hr_legal_proposal":"legalSource note status",
  "hr_month_close":"closedAt closedBy month reason storeId",
  "hr_payroll":"gross issues net reason revision sourceHash status",
  "hr_payroll_correction":"amount consentReference kind reason reference sourceRunId targetMonth",
  "hr_payroll_legal":"active averageDaily event from kind monthlyBasis offsets reason reference to version",
  "hr_payroll_profile":"effectiveDate reason settings",
  "hr_payroll_rule":"agentVersion downloadSha256 downloadedAt downloadedBy effectiveDate finalUrl hash source validUntil",
  "hr_payroll_transfer":"changed employees month withoutAccount",
  "hr_roster":"approved days month notesChanged reason rulesChanged storeId",
  "hr_salary_record":"allowanceTotal allowances attendanceAmount baseAmount effectiveDate netGuaranteed paymentType reason",
  "hr_setting":"active break_end break_start code count date dates effectiveDate end_time field hourly id ids isActive is_active is_flexible itemTypeId kind legalSource monthly name normal_minutes note proposalId reviewRequired revision sort sort_order source start_time title value",
  "hr_status_change":"created_at effectiveDate effective_date employee_id handled_by id next_status previous_status reason status",
  "item":"added count removed reordered replaced",
  "item_margin_rules":"revision",
  "module_access":"enabled",
  "module_access_group":"applications modules name",
  "ordering":"bytes count fields fromStoreOrder height items lineId lines reason removedLine revision sourceId storeOrderId summary version width",
  "setting.customer_category":"isActive name parentId sortOrder",
  "setting.department":"isActive name parentId sortOrder",
  "setting.item_category":"isActive name parentId sortOrder",
  "stocktake_record":"content firstPerson note recordDate recountPerson sheetNo",
  "store_blacklist":"action actionDetail from joinedDate orderId reason to",
  "store_equipment":"assetNumbers brand category categoryOther customerCode customerName machines maintenance model months quantity saleDate warrantyEnd warrantyStart",
  "store_maintenance":"equipment",
  "store_monthly_row":"completed completionDate itemName",
  "store_order":"items kind lines orderingOrderId",
  "store_repair":"accessories bytes cancelReason cancelled cancelledAt carrier closedAt closed_at createdAt customerCode customerName date dates fault height honorific id inspectProblem inspectResult inspect_problem inspect_result inspected_date lineName mobile note notifiedAt notified_at notified_date phone photoId productKind productText purchaseDate receivedDate repairId repaired_date returnCarrier returnMethod returnTracking return_carrier return_method return_tracking returned_date sendCarrier sendTracking send_carrier send_tracking sentAt sent_at sent_date sequence serialNo status step tracking updatedAt version width",
  "finance_receipt":"accountTail amount bank billNo branch checkNo customerId dueDate message method note receiptNo receivedDate",
  "finance_payable":"method note paidDate payableNos",
  "supplier":"orderingConditions siteNote supplierNo",
  "work_log":"revision statusCode",
  "work_log_category":"code ids inputMode isActive name sortOrder unitLabel",
  "work_log_platform":"color ids isActive name sortOrder",
  "work_log_scoring":"categoryId customName description ids isActive note scoreValue sortOrder",
  "work_log_type":"ids isActive name sortOrder",
};
const actions="finance_receipt.created finance_receipt.updated finance_receipt.remind finance_receipt.reply finance_receipt.reconcile finance_receipt.clear finance_receipt.bounce finance_receipt.represent finance_receipt.close finance_receipt.undo finance_receipt.withdraw finance_payable.taipei_paid finance_payable.reconciled finance_payable.paid finance_payable.unmarked application_order.updated backup.copy.failed backup.copy.verified backup.failed backup.rehearsal.failed backup.rehearsal.started backup.rehearsal.verified backup.retention.deleted backup.started bom.deleted bom.disabled bom.enabled bot_draft.approved bot_draft.item_approved bot_draft.item_rejected bot_draft.rejected bot_ingest.credential_revoked bot_ingest.credential_rotated bot_review_push.configured bot_review_push.retried contractor.deleted contractor.disabled contractor.enabled contractor_price.adjusted customer.number.changed erp_agent_control.close erp_agent_control.force_close erp_agent_control.resume hr_attendance.corrected hr_attendance.updated hr_attendance_grant.updated hr_bank_account.acknowledged hr_bank_account.self_updated hr_bank_account.self_viewed hr_bank_account.updated hr_bank_account.viewed hr_bonus.pay hr_bonus.saved hr_bonus.void hr_employee.assignment_change_deleted hr_employee.assignment_changed hr_employee.attachment_saved hr_employee.created hr_employee.current_values_rolled hr_employee.deleted hr_employee.national_id.viewed hr_employee.status_change_deleted hr_employee.status_changed hr_employee.updated hr_leave.cancelled hr_leave.created hr_legal_proposal.rejected hr_month_close.closed hr_month_close.reopened hr_payroll.calculated hr_payroll.confirm hr_payroll.pay hr_payroll.reopen hr_payroll_correction.created hr_payroll_legal.recorded hr_payroll_profile.created hr_payroll_rule.imported hr_payroll_transfer.viewed hr_roster.amended hr_roster.confirmed hr_roster.updated hr_salary_record.created hr_salary_record.deleted hr_salary_record.updated hr_setting.deleted hr_setting.updated hub_notice.revoked hub_notice.sent item.photos_changed item.price.changed item_category_group.renamed item_margin_rules.changed item_name_tag.confirmed item_name_tag.detected item_name_tag.kind_changed module_access.updated module_access_group.created ordering.closed ordering.cn_completed ordering.cn_discontinued ordering.cn_ordered_items ordering.cn_reconciled ordering.cn_restored ordering.cn_returns ordering.cn_shipping ordering.cn_tax ordering.created ordering.deleted ordering.line_deleted ordering.line_photo_replaced ordering.line_photo_uploaded ordering.line_photos_removed ordering.line_saved ordering.lines_reordered ordering.receipt_deleted ordering.receipt_updated ordering.received ordering.revised ordering.sent ordering.source_reordered ordering.source_updated ordering.store_order_added ordering.store_order_removed ordering.voided outsourcing.closed outsourcing.created outsourcing.inspected outsourcing.inspection_cancelled outsourcing.inspection_updated outsourcing.issued outsourcing.payment_added outsourcing.payment_deleted outsourcing.reopened outsourcing.statement_confirmed outsourcing.statement_created outsourcing.statement_edited outsourcing.statement_line_released outsourcing.statement_unconfirmed outsourcing.stock_adjust outsourcing.stock_in_cancelled outsourcing.stock_in_created outsourcing.stock_return setting.changed setting.created setting.reordered stocktake.erp_confirmed stocktake.first_confirmed stocktake.location_changed stocktake.manual_location_verified stocktake.manual_record_created stocktake.manual_record_deleted stocktake.manual_record_updated stocktake.records_archived stocktake.second_confirmed stocktake.sheet_synced stocktake.sync_ignored stocktake.sync_unignored stocktake.write_failed stocktake.write_requested store_blacklist.cancel_reverted store_blacklist.created store_blacklist.created_from_order store_blacklist.removed store_blacklist.restored store_blacklist.restored_from_order store_blacklist.saved store_blacklist.updated store_equipment.asset_number_updated store_equipment.created store_equipment.updated store_maintenance.updated store_monthly.cell_updated store_monthly.settings_updated store_order.auto_ordered store_order.changed store_order.created store_order.ordering_linked store_order.ordering_unlinked store_repair.advanced store_repair.cancel_undone store_repair.cancelled store_repair.created store_repair.date store_repair.photo_deleted store_repair.photo_uploaded store_repair.rollback supplier.note_updated supplier.ordering_added supplier.ordering_removed supplier.ordering_resumed supplier.ordering_stopped work_log.deleted work_log.review.returned work_log.review.submitted".split(" ");
test("伺服器寫過的欄位都有中文名稱，不會出現「其他欄位」",()=>{
  const missing=[];
  for(const [entityType,keys] of Object.entries(written))for(const key of keys.split(" "))
    for(const row of L.auditChanges(event({entityType,after:{[key]:"X"}}),{}))if(row.label==="其他欄位")missing.push(entityType+"."+key);
  assert.deepEqual(missing,[]);
});
test("伺服器寫過的動作都有中文名稱，資料種類不會只寫「資料」",()=>{
  assert.deepEqual(actions.filter(code=>!L.actionLabels[code]),[]);
  assert.deepEqual(Object.keys(written).filter(type=>L.entityLabel(type)==="資料"),[]);
});
test("價格欄位照原本的中文寫出來；平台編號換成平台名稱",()=>{
  const labels=(after,lookups={})=>L.auditChanges(event({after}),lookups).map(x=>x.label+"："+x.after);
  assert.deepEqual(labels({"網路價/示範平台":"500"}),["網路價（示範平台）：500"]);
  assert.deepEqual(labels({"網路價/平台3":"500"},{platforms:{3:"示範平台"}}),["網路價（示範平台）：500"]);
  assert.deepEqual(labels({"批發價/300個以上/個":"160"}),["批發價（300個以上／個）：160"]);
  assert.deepEqual(labels({"成本稅別":"exclusive"}),["成本稅別：未稅（外加）"]);
});
test("內部編號不顯示；時間到毫秒；維修進度只列這一步改的欄位",()=>{
  assert.deepEqual(L.auditChanges(event({entityType:"supplier",after:{sourceId:31,supplierNo:"B0001",siteNote:"備註"}})).map(x=>x.label),["供應商代號","網站備註"]);
  assert.equal(L.formatDateTimeSeconds("2026-12-28T05:02:03.045Z"),"2026/12/28 13:02:03");
  const repair=L.auditChanges(event({entityType:"store_repair",before:{customerName:"示範",status:"SENT",sendCarrier:"SELF",sendTracking:"A"},after:{step:"SENT",carrier:"POST",tracking:"A"}}));
  assert.deepEqual(repair.map(x=>[x.label,x.before,x.after]),[["貨運","自送","郵局"],["步驟","—","送廠維修"]]);
});
test("技術細節已移除",()=>{
  assert.doesNotMatch(readFileSync("src/runtime/modules/AuditOperationalPage.tsx","utf8"),/技術細節|JSON\.stringify\(\{id/);
});

function setup(){
  const f=botCenterFixture("SUPER_ADMIN"),at="2026-12-28T05:02:03.045Z";
  const audit=async rows=>{for(const row of rows)await new server.AuditService(f.env.DB).record({actorEmployeeId:1,occurredAt:at,...row})};
  const list=async(query="")=>{const r=await server.handleSettingsAuditRoute(new Request("https://fixture.invalid/api/admin/audit?limit=100"+query,
    {headers:{cookie:"cyweb_identity_session=cyid_"+"a".repeat(64)}}),f.env,"t");const body=await r.json();assert.equal(r.status,200,JSON.stringify(body));return body.data};
  return {...f,at,audit,list};
}
test("調整商品價格會帶出品號品名，用品號也搜得到；商品刪除後不會亂填",async()=>{
  const f=setup();try{
    f.sql.prepare("INSERT INTO items(id,item_no,name,base_unit,created_at,updated_at) VALUES(71,'X00071','示範商品','個',?,?)").run(f.at,f.at);
    f.sql.prepare("INSERT INTO item_web_platforms(id,name,updated_at) VALUES(93,'示範平台',?)").run(f.at);
    await f.audit([{entityType:"item",entityKey:"71",action:"item.price.changed",after:{"網路價/平台93":"500"}},
      {entityType:"item",entityKey:"999",action:"item.price.changed",after:{"網路價/示範平台":"1"}}]);
    const data=await f.list(),row=data.events.find(x=>x.entityKey==="71");
    assert.equal(row.subject,"X00071 示範商品");
    assert.equal(L.recordName(row),"X00071 示範商品");
    assert.equal(L.auditChanges(row,data.names)[0].label,"網路價（示範平台）");
    assert.equal(data.events.find(x=>x.entityKey==="999").subject,null);
    assert.deepEqual((await f.list("&q=X00071")).events.map(x=>x.entityKey),["71"]);
    assert.deepEqual(data.actors.map(x=>x.id),[1]);
  }finally{f.sql.close()}
});
test("每一種資料的名稱查詢都能在正式的資料表結構上執行",async()=>{
  const f=setup();try{
    const composite={contractor_price:"1:1",module_access:"x:ORDERING",hr_payroll_review:"1|2026-10-01",setting:"worklog-scoring-1"};
    const types=[...readFileSync("worker/audit/audit-names.ts","utf8").split("const SUBJECTS")[1].split("};")[0].matchAll(/"?([a-z_.]+)"?: "/g)].map(m=>m[1]);
    assert.ok(types.length>45);
    const extra=["ordering","hr_employee","hr_leave_attachment","hr_attendance","hr_attendance_grant","hr_roster","hr_payroll","hr_payroll_transfer","stocktake","hr_comp_time",...Object.keys(composite)];
    await f.audit([...types,...extra].map(entityType=>({entityType,entityKey:composite[entityType]??"1",action:"synthetic.test",after:{typeId:1,store_id:1,job_title_id:1,sourceId:1,groupId:1,customerId:1,contractorId:1,employeeId:1}})));
    await f.audit([{entityType:"hr_leave",entityKey:"batch-a",action:"hr_leave.created",after:{employeeId:1}},{entityType:"hr_leave",entityKey:"7",action:"hr_leave.payroll_protection"},
      {entityType:"ordering",entityKey:"1",action:"ordering.source_updated"},{entityType:"hr_comp_time",entityKey:"1",action:"hr_comp_time.settled"},
      {entityType:"hr_comp_time",entityKey:"1",action:"hr_comp_time.granted"},{entityType:"hr_employee",entityKey:"1",action:"hr_employee.updated",after:{rosterSort:1}}]);
    const data=await f.list();
    assert.ok(data.events.length>60);
    assert.ok(data.events.find(x=>x.entityType==="setting").subject,"計分人員有姓名");
  }finally{f.sql.close()}
});
test("改叫貨來源時，紀錄寫的是改了什麼，不是資料庫語法",async()=>{
  const f=setup();try{
    const id=901;f.sql.prepare("INSERT INTO ordering_sources(id,name,kind,created_at,updated_at) VALUES(901,'示範來源','GENERAL',?,?)").run(f.at,f.at);
    const r=await server.handleOrderingRoute(new Request("https://fixture.invalid/api/business/ordering/sources/"+id,{method:"PATCH",headers:{"content-type":"application/json",cookie:"cyweb_identity_session=cyid_"+"a".repeat(64)},body:JSON.stringify({conditions:"滿 3000 免運"})}),f.env,"t");
    assert.equal(r.status,200,await r.text());
    assert.deepEqual(JSON.parse(f.sql.prepare("SELECT after_json j FROM audit_events WHERE action='ordering.source_updated'").get().j),{conditions:"滿 3000 免運"});
  }finally{f.sql.close()}
});

test("V0.35.11 商品照片異動只列真的有變的，舊紀錄也一樣",()=>{
  const photo=after=>L.auditChanges(event({action:"item.photos_changed",after})).map(x=>[x.label,x.before,x.after]);
  const none={added:0,replaced:0,removed:0,reordered:false};
  assert.deepEqual(photo({...none,added:1,count:1}),[["照片張數","0","1"]]);
  assert.deepEqual(photo({...none,removed:2,count:1}),[["照片張數","3","1"]]);
  assert.deepEqual(photo({...none,replaced:1,reordered:true,count:3}),[["更換照片","—","1 張"],["照片順序","—","已調整"]]);
});

test("V0.35.11 使用權異動寫出是哪個功能",()=>{
  const row=event({entityType:"module_access",entityKey:"E1:CUSTOMERS",action:"module_access.updated",before:{enabled:false},after:{enabled:true},metadata:{moduleCode:"CUSTOMERS"}});
  assert.deepEqual(L.auditChanges(row).map(x=>[x.label,x.before,x.after]),[["客戶","未開放","開放"]]);
});

test("V0.35.12 變更內容：有改前的寫舊→新；新增只寫有填的；叫貨修改直接寫出品項和數量",()=>{
  const parts=over=>L.changeParts(event(over),{});
  assert.deepEqual(parts({entityType:"customer",action:"customer.updated",before:{note:"甲",phone:"1"},after:{note:"乙",phone:"1"}}),[{label:"備註",before:"甲",after:"乙"}]);
  assert.deepEqual(parts({entityType:"customer",action:"customer.created",after:{note:"甲",isImportant:false,amount:0,phone:""}}),[{label:"備註",after:"甲"}]);
  assert.deepEqual(parts({entityType:"customer",action:"customer.deleted",before:{note:"甲",isImportant:false}}),[{label:"備註",after:"甲"}]);
  assert.deepEqual(parts({entityType:"ordering",action:"ordering.revised",after:{summary:"示範品：數量 10 → 12；刪除 示範乙",revision:2,version:5}}),[{label:"示範品：數量 10 → 12"},{label:"刪除 示範乙"}]);
});
test("V0.35.12 同一個人對同一筆一分鐘內的同一種動作合成一列；改回原樣的不列；換人、隔太久、系統的不合併",()=>{
  const access=(id,at,code,enabled,actor=1)=>event({id,entityType:"module_access",entityKey:"E1:"+code,action:"module_access.updated",actorEmployeeId:actor,occurredAt:"2026-12-28T05:"+at+".000Z",subject:"員工乙",before:{enabled:!enabled},after:{enabled}});
  const rows=L.changeRows([access(5,"10:00","ITEMS",true),access(4,"02:30","ITEMS",false),access(3,"02:10","ITEMS",true),access(2,"02:00","CUSTOMERS",true),access(1,"02:00","CUSTOMERS",true,2)],{});
  assert.deepEqual(rows.map(row=>[row.id,row.module,row.action,row.target,row.parts.map(part=>part.label+part.before+part.after)]),
    [[5,"使用權","修改","員工乙",["商品未開放開放"]],[4,"使用權","修改","員工乙",["客戶未開放開放"]],[1,"使用權","修改","員工乙",["客戶未開放開放"]]]);
  const system=event({actorEmployeeId:null,action:"item.updated",after:{note:"x"}});
  assert.equal(L.changeRows([system,{...system,id:2}],{}).length,2);
});
test("V0.35.12 每一種資料都屬於一個模組，篩選得到；模組欄寫過的字不重複",()=>{
  const types=new Set(L.CHANGE_LOG_MODULES.flatMap(row=>row.types));
  assert.deepEqual(Object.keys(written).filter(type=>!types.has(type)),[]);
  const row=(entityType,action)=>{const r=L.changeRows([event({entityType,action})],{})[0];return r.module+"・"+r.action};
  assert.deepEqual([row("customer","customer.updated"),row("ordering","ordering.sent"),row("ordering","ordering.revised"),row("finance_receipt","finance_receipt.created"),row("item","item.photos_changed")],
    ["客戶・修改","叫貨・送出","叫貨・修改已送出","財務・新增收款通知","商品・調整照片"]);
});
test("V0.35.12 草稿自動儲存的舊紀錄不列；送出後的修改、送出都還在；可選多個模組與多個人",async()=>{
  const f=setup();try{
    await f.audit([{entityType:"ordering",entityKey:"1",action:"ordering.line_saved",after:{summary:"草稿",revision:0,version:2}},{entityType:"ordering",entityKey:"1",action:"ordering.sent",after:{sourceId:1,items:2}},
      {entityType:"ordering",entityKey:"1",action:"ordering.lines_reordered",after:{summary:"送出後",revision:2,version:9}},{entityType:"hr_roster",entityKey:"1|2026-12",action:"hr_roster.updated",after:{days:[],approved:[]}},
      {entityType:"hr_roster",entityKey:"1|2026-12",action:"hr_roster.updated",after:{days:[],approved:[{employeeId:1}]}},{entityType:"backup",entityKey:"b",action:"backup.completed",after:{x:1}}]);
    assert.deepEqual((await f.list()).events.map(x=>x.action).sort(),["backup.completed","hr_roster.updated","ordering.lines_reordered","ordering.sent"]);
    assert.equal((await f.list("&entityTypes=ordering,backup&actorEmployeeIds=1,2")).events.length,3);
    assert.equal((await f.list("&actorEmployeeIds=2")).events.length,0);
    assert.equal((await f.list("&entityTypes="+L.CHANGE_LOG_MODULES.flatMap(row=>row.types).join(","))).events.length,4,"全部模組都勾也能查");
  }finally{f.sql.close()}
});

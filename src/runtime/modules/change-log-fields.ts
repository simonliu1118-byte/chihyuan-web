import { PAYMENT_METHODS, RECEIPT_STATUS_LABELS } from "../../../shared/finance";
import { SALES_ORDER_STATUS_LABELS } from "../../../shared/sales-work-order";
import { CLOSED_AS_LABELS } from "../../../shared/ordering";
import { STOCKTAKE_LABELS } from "../../../shared/stocktake";
import { ITEM_NAME_TAG_KIND_LABELS } from "../../../shared/item-name-tag";
import { STORE_BLACKLIST_ACTION_LABELS, STORE_ORDER_STATUS_LABELS } from "../../../shared/store";
import { STORE_REPAIR_CARRIERS, STORE_REPAIR_PRODUCTS, STORE_REPAIR_STATUS_LABELS } from "../../../shared/store-repairs";

/**
 * 異動紀錄 field names added in V0.34.45, checked by scripts/change-log-readable.test.mjs.
 * snake_case keys are written by the HR and store routes; they mean the same as their camelCase twin.
 */
export const moreFields: Record<string, string> = {
  accessories:"配件備註",accountMasked:"帳號（遮罩）",accountName:"戶名",acknowledged:"確認筆數",actionDetail:"處置方式",
  active:"啟用",is_active:"啟用",added:"新增張數",advanceHolidayDate:"預先調移假日",affected:"影響筆數",agentVersion:"公司電腦程式版本",
  allowances:"津貼項目",approved:"主管同意項目",asOf:"計算日期",assetNumbers:"財產編號",attendanceAmount:"全勤獎金",
  averageDaily:"平均日薪",bankCode:"銀行代碼",branchCode:"分行代碼",break_end:"休息結束",break_start:"休息開始",
  cancelReason:"取消原因",cancelled:"已取消",cancelledAt:"取消時間",carrier:"貨運",category:"類別",categoryOther:"其他類別",
  changed:"有異動人數",choice:"選擇的版本",closedAt:"結案時間",closed_at:"結案時間",closedBy:"結案人",configured:"已設定連線",
  consentReference:"同意依據",contentPreview:"內容",count:"筆數",created_at:"建立時間",customName:"名稱",date:"日期",dates:"日期",
  days:"日期明細",deducted:"扣款",deductionAmount:"扣款金額",directStockIn:"直接入庫",downloadedAt:"下載時間",effective_date:"生效日",
  employees:"人數",employment_type:"僱用型態",employmentType:"僱用型態",end_time:"結束時間",erpNo:"ERP 單號",event:"事件日期",
  expiresOn:"到期日",failures:"失敗筆數",fault:"故障狀況",field:"異動項目",firstPerson:"初盤人員",from:"原值",gross:"應發合計",
  holidayDate:"假日日期",holidayName:"假日名稱",honorific:"稱謂",hourly:"時薪",hourlyAmount:"時薪",inspectProblem:"檢測補充說明",
  inspect_problem:"檢測補充說明",inspectResult:"檢測結果",inspect_result:"檢測結果",inspected_date:"檢測日期",is_flexible:"彈性時段",
  isImportantHoliday:"重要假日",issues:"待確認項目",itemCode:"品號",itemCount:"品項數",itemName:"項目",items:"品項數",
  job_title_id:"職稱",joinedDate:"加入日期",kind:"種類",legalSource:"法規依據",lineCount:"明細筆數",lineName:"LINE 名稱",lines:"品項",
  locationCells:"庫位數",method:"付款方式",minutes:"分鐘數",mismatches:"不符筆數",month:"月份",monthly:"月薪",monthlyAmount:"月薪",
  monthlyBasis:"月投保基準",net:"實發合計",netGuaranteed:"保障實領",next_status:"新狀態",next_value:"新值",normal_minutes:"正常工時（分鐘）",
  notesChanged:"備註有修改",notifiedAt:"通知時間",notified_at:"通知時間",notified_date:"通知日期",notifiedOn:"通知日期",offsets:"抵充金額",
  order:"排序",orderingConditions:"叫貨條件",conditions:"叫貨條件",out1:"下班時間",out2:"第二段下班時間",parentId:"上層分類",payDate:"發放日",
  payrollProtection:"法定全勤保護",protection:"法定全勤保護",previous_status:"原狀態",previous_value:"原值",productCount:"品項數",
  productKind:"產品類別",productText:"產品",profileDetails:"其他人事資料",purchaseDate:"購買日期",recipientCount:"收件人數",
  recordDate:"盤點日期",recountPerson:"複盤人員",reference:"依據資料",removed:"移除張數",removedLine:"移除品項",reordered:"調整順序",
  repaired_date:"完修日期",replaced:"取代舊檔",replacements:"代班安排",returnCarrier:"歸還貨運",return_carrier:"歸還貨運",
  returnMethod:"歸還方式",return_method:"歸還方式",returnTracking:"歸還編號",return_tracking:"歸還編號",returned_date:"歸還日期",
  reviewRequired:"需要確認",rework:"需要重工",roster:"影響班表日期",rosterSort:"班表順序",rows:"筆數",rulesChanged:"班表規則有修改",
  schedule_mode:"排班方式",sendCarrier:"寄送貨運",send_carrier:"寄送貨運",sendTracking:"寄送編號",send_tracking:"寄送編號",
  sentAt:"送廠時間",sent_at:"送廠時間",sent_date:"送廠日期",serialNo:"產品機號",settings:"投保設定",sheetNo:"盤點單號",siteNote:"網站備註",
  skipRosterChecks:"不檢查班表",sort:"排序",sort_order:"排序",sourceLines:"盤點品項數",start_time:"開始時間",step:"步驟",
  store_id:"門市",storeId:"門市",summary:"內容",supplierNo:"供應商代號",targetMonth:"入帳月份",termination_date:"離職日",
  termination_reason:"離職原因",text:"文字",title:"標題",to:"新值",total:"合計",tracking:"寄送編號",typeId:"假別",unitPriceScaled4:"單價",
  validUntil:"有效期限",value:"設定值",warehouse:"庫別",erpLocation:"ERP 庫位",webLocation:"盤點庫位",withoutAccount:"未填帳戶人數",
  startTime:"每天開始",nightlyLimit:"每晚個數",
  employeeCount:"人數",paymentMethod:"付款方式",closedReason:"結案原因",minuteOverride:"調整分鐘數",monthlyLimit:"每月上限",
};
/** The same key means different things in these records. */
export const typeFields: Record<string, Record<string, string>> = {
  finance_receipt:{method:"付款方式",receivedDate:"收款日期",accountTail:"帳號末五碼",checkNo:"支票號碼",bank:"銀行",branch:"分行",dueDate:"到期日",billNo:"結帳單號",receiptNo:"收款單號",difference:"差額",message:"說明"},
  finance_setting:{documentKinds:"單別"},
  sales_order_setting:{workDays:"工作日",workTime:"上下班時間",overdueDays:"超時天數",documentKind:"銷貨單別"},
  sales_work_order:{erpNo:"銷貨單號"},
  finance_payable:{method:"付款方式",paidDate:"付款日期",payableNos:"應付單號"},
  store_blacklist:{name:"客戶姓名",action:"處置",reason:"理由",from:"原處置",to:"新處置"},
  store_repair:{date:"作業日期",closed_at:"結案時間",receivedDate:"送修日期"},
  item:{replaced:"更換張數",count:"目前張數"},
  bot_draft:{name:"標題"},hr_employee:{name:"姓名"},hr_payroll:{status:"狀態"},
  hr_payroll_legal:{from:"起日",to:"迄日",kind:"案件類別"},
  hr_comp_time:{from:"原到期日",to:"新到期日",kind:"補休來源"},
  stocktake:{from:"原庫位",to:"新庫位"},
  hr_setting:{hourly:"最低時薪",monthly:"最低月薪",hourlyAmount:"最低時薪",monthlyAmount:"最低月薪"},
  hr_assignment_change:{store_id:"門市"},
  ordering:{isActive:"顯示",lines:"品項數",name:"名稱",sourceId:"叫貨廠商"},
};
/** Row ids, file hashes, picture sizes and record versions: nothing a person can use. */
export const hiddenFields = new Set([
  "id","ids","sourceId","photoId","lineId","orderId","repairId","storeOrderId","orderingOrderId","proposalId","itemTypeId","employee_id",
  "sourceRunId","sourceHash","hash","downloadSha256","downloadedBy","finalUrl","url","bytes","width","height","version","revision","handled_by",
  "recipeRef","fields","contentLength","contentTruncated","fromStoreOrder","sequence","jobId","requestKey","fromVersion","toVersion",
  "targetGeneration","safetyBackupId","phase","target","contractorId","customerId","inspectionId","stockInId","paymentId","batchId",
  "locationCountId","sourceLineKey","lockedSourceLines","refresh","retry","consumptionRounded","onlinePlatformId","exclusionId","blacklistId",
  "requestId","botCode","itemRef","expectedRevision","source",
]);
/** 供應商 records carry the 叫貨廠商 row in sourceId; an 叫貨單 is created for one, so that one is worth showing. */
export const shownIds: Record<string, readonly string[]> = { ordering:["sourceId"] };

const CLOCK = { full:"正職",half:"半職",casual:"兼職" };
const SCHEDULE = { shift:"班別",hours:"時段或時數",none:"不排班" };
const TAX = { no_tax:"不計稅",exclusive:"未稅（外加）",inclusive:"含稅" };
const CARRIERS: Record<string, string> = STORE_REPAIR_CARRIERS;
const RETURN = { SHIPPING:"寄送",PICKUP:"自取" };
const DOCUMENT = { draft:"草稿",confirmed:"已確認",paid:"已付款",void:"已作廢" };
const RESULT = { GOOD:"無異常",BAD:"異常" };
const BLACKLIST: Record<string, string> = STORE_BLACKLIST_ACTION_LABELS;
/** Internal codes by field; `type.field` wins over `field`. */
const PAY_METHODS = Object.fromEntries(PAYMENT_METHODS.map(m => [m.value, m.label]));
export const codeLabels: Record<string, Record<string, string>> = {
  employment_type:CLOCK,employmentType:CLOCK,schedule_mode:SCHEDULE,成本稅別:TAX,costTaxMode:TAX,
  gender:{ M:"男",F:"女" },paymentType:{ monthly:"月薪",hourly:"時薪" },honorific:{ MR:"先生",MS:"小姐" },
  carrier:CARRIERS,sendCarrier:CARRIERS,send_carrier:CARRIERS,returnCarrier:CARRIERS,return_carrier:CARRIERS,
  returnMethod:RETURN,return_method:RETURN,inspectResult:RESULT,inspect_result:RESULT,productKind:STORE_REPAIR_PRODUCTS,
  step:STORE_REPAIR_STATUS_LABELS,"store_repair.status":STORE_REPAIR_STATUS_LABELS,"stocktake.status":STOCKTAKE_LABELS,
  "hr_payroll.status":DOCUMENT,"hr_bonus.status":DOCUMENT,"statement.status":DOCUMENT,"item_name_tag.status":{ pending:"待確認",confirmed:"已確認" },
  "hr_employee.kind":{ "personnel-form":"人事資料表",photo:"照片" },"store_monthly_settings.kind":{ stores:"門市",items:"項目" },
  "store_order.status":STORE_ORDER_STATUS_LABELS,
  "finance_receipt.method":PAY_METHODS,"finance_payable.method":PAY_METHODS,"finance_receipt.status":RECEIPT_STATUS_LABELS,"sales_work_order.status":SALES_ORDER_STATUS_LABELS,
  "store_blacklist.action":BLACKLIST,"store_blacklist.from":BLACKLIST,"store_blacklist.to":BLACKLIST,
  "store_equipment.category":{ OTHER:"其他" },closedAs:CLOSED_AS_LABELS,分類:ITEM_NAME_TAG_KIND_LABELS,
  method:{ cash:"現金",transfer:"匯款",cheque:"支票",other:"其他" },provider:{ r2:"主要備份",gcs:"異地備份" },
  previous_status:{ probation:"試用",active:"在職",leave:"留職停薪",terminated:"離職" },
  next_status:{ probation:"試用",active:"在職",leave:"留職停薪",terminated:"離職" },
  field:{ store_id:"門市",job_title_id:"職稱",employment_type:"僱用型態",schedule_mode:"排班方式",
    quota_days:"額度",quota_period:"期間",event_quota_options:"事件額度選項",legal_basis:"法定依據" },
  previous_value:{ ...CLOCK,...SCHEDULE },next_value:{ ...CLOCK,...SCHEDULE },
  reason:{ line_deleted:"刪除品項",closed:"已結案",AGENT_TIMEOUT:"公司電腦逾時",ERP_CLEARED:"ERP 已清除盤點單" },
  "hr_payroll_legal.kind":{ maternity:"產假",occupational:"公傷病" },"hr_comp_time.kind":{ holiday:"國定假日",grant:"人工給予",overtime:"加班" },
  "hr_payroll_correction.kind":{ salary_topup:"補發工資",salary_recovery:"追回溢領工資",insurance_charge:"補扣個人保費",
    insurance_refund:"退還個人保費",tax_charge:"補扣扣繳稅款",tax_refund:"退還扣繳稅款" },
  "hr_setting.kind":{ allowance:"津貼",bonus:"獎金",rule:"班表規則",note:"班表備註" },
  "ordering.kind":{ GENERAL:"一般",VENDOR:"廠商",CN_REGULAR:"定期中國貨",CN_CUSTOM:"自訂中國貨" },
  "hub_notice.kind":{ personal:"個人",company:"公司" },
};
/** `hr_setting` keys are areas, not records. */
export function settingArea(key: string): string {
  const [area, detail] = key.split(":");
  const name = { "salary_item_types":"薪資項目","minimum_wages":"最低工資","leave-types":"假別","holidays":"國定假日","roster-text":"班表文字",
    "bank":"銀行代碼表","legal-schedule":"法規施行日","stores":"門市","job-titles":"職稱","job_titles":"職稱","shift-types":"班別","shift_types":"班別" }[area] ?? "";
  return name && detail && /^\d{4}-\d{2}-\d{2}$/.test(detail) ? `${name} ${detail.replaceAll("-", "/")}` : name;
}
export const ruleNames: Record<string, string> = { labor:"勞保／就保",pension:"勞退",health:"健保",tax:"薪資扣繳",health_supplement:"健保補充保費" };
/**
 * A repair step records the whole repair before and only the step after; compare the fields the step has,
 * against the 寄送 or 歸還 value it replaces.
 */
export function repairBefore(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, unknown> {
  const side = after.step === "RETURNED" ? "return" : "send";
  const values: Record<string, unknown> = { ...before, carrier:before[side + "Carrier"], tracking:before[side + "Tracking"] };
  return Object.fromEntries(Object.keys(after).filter(key => values[key] !== undefined && key !== "step").map(key => [key, values[key]]));
}

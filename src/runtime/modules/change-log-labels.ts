import { ERP_QUERY_TYPES, ERP_QUERY_TYPE_LABELS, type ErpQueryType } from "../../../shared/erp-item-query";
import { moduleLabel, type CyWebModuleCode } from "../../../shared/modules";
import { formatDate, formatDateTime, formatItem } from "../../ui/foundation/format";
import { codeLabels, hiddenFields, moreFields, repairBefore, ruleNames, settingArea, shownIds, typeFields } from "./change-log-fields";
import type { AuditEvent } from "../api/settings-audit-client";

const entityNames: Record<string,string> = {
  hr_bonus:"獎金發放",finance_receipt:"收款通知",finance_payable:"應付帳款",finance_setting:"財務設定",
  customer:"客戶",supplier:"供應商",customer_visit:"拜訪紀錄",customer_item_quote:"報價紀錄",customer_frequent_item:"常用商品",
  item:"商品",item_margin_rules:"平台費用與優惠",defect:"瑕疵",sales_work_order:"銷售工單",sales_order_setting:"銷售工單設定",outsourcing_order:"代工單",
  outsourcing:"代工單",contractor:"協力廠商",contractor_price:"代工單價",bom_recipe:"材料清單",
  work_log:"工作日誌",setting:"設定",item_category_group:"商品大類",erp_salesperson_code:"業務代號",erp_sync_schedule:"ERP 同步時間",customer_category:"客戶分類",customer_status:"客戶狀態",
  department:"部門",item_category:"商品分類",work_log_category:"工作類型",work_log_type:"日誌類型",
  work_log_platform:"日誌平台",work_log_scoring_row:"計分參考列",work_log_scoring_config:"計分門檻",
  module_access:"使用權",module_access_group:"權限群組",application_order:"系統排序",app_tag:"標籤",
  hr_leave:"請假紀錄",hr_leave_attachment:"請假證明",hr_annual_leave:"特休通知",hr_overtime:"加班紀錄",hr_comp_time:"補休帳戶",hr_employee:"人事員工",hr_roster:"人事排班",hr_month_close:"人事月結",hr_attendance:"出勤紀錄",hr_status_change:"人事狀態異動",hr_assignment_change:"人事任用異動",hr_salary_record:"薪資異動",hr_seniority_exclusion:"年資不計期間",hr_setting:"人事設定",hr_bank_account:"薪資帳戶",hr_payroll_transfer:"薪資匯款資料",
  ordering:"叫貨單",stocktake:"門市庫存盤點",stocktake_sync:"盤點同步",stocktake_record:"盤點紀錄",store_equipment:"出機紀錄",store_maintenance:"定期維護",
  store_monthly_settings:"月度待辦設定",store_repair_print_settings:"維修單列印設定",store_monthly_row:"月度待辦",
  backup:"備份",erp_item_query:"ERP 查詢",erp_item_agent:"ERP 連線服務",
  store_order:"門市訂購",store_repair:"維修單",store_blacklist:"黑名單",statement:"代工對帳單",item_name_tag:"品名標籤",
  hub_notice:"通知",erp_agent_control:"ERP 連線程式",hr_payroll:"薪資單",hr_payroll_rule:"薪資費率",hr_payroll_profile:"投保設定",
  hr_payroll_legal:"產假與公傷病",hr_payroll_correction:"薪資更正",hr_payroll_review:"特殊出勤",hr_attendance_grant:"出勤補登權限",
  hr_legal_proposal:"法規修訂建議",work_log_scoring:"計分參考列",
  "setting.customer_category":"客戶分類","setting.customer_status":"客戶狀態","setting.item_category":"商品分類","setting.department":"部門","setting.item_platform":"網路平台",
  bot_draft:"審稿",bot_profile:"BOT",bot_ingest:"BOT 連線",bot_review_push:"BOT 推播",
};
export const entityLabel = (type: string): string => entityNames[type] ?? "資料";
export const actionLabels: Record<string,string> = {
  "finance_receipt.created":"新增收款通知","finance_receipt.updated":"修改收款通知","finance_receipt.remind":"提醒業務","finance_receipt.reply":"回覆會計",
  "finance_receipt.reconcile":"收款對帳","finance_receipt.difference":"處理差額","finance_receipt.clear":"票據兌現","finance_receipt.bounce":"票據跳票","finance_receipt.represent":"票據重新提示","finance_receipt.close":"跳票結案",
  "finance_receipt.undo":"收款通知回上一步","finance_receipt.withdraw":"撤回收款通知",
  "finance_setting.updated":"修改財務設定",
  "item.erp_missing_kept":"ERP 查不到，保留商品","item.erp_missing_deleted":"標為 ERP 已刪除","item.erp_missing_restored":"復原誤標的 ERP 已刪除","customer.erp_missing_kept":"ERP 查不到，保留客戶","customer.erp_missing_deleted":"標為 ERP 已刪除",
  "supplier.erp_missing_kept":"ERP 查不到，保留供應商","supplier.erp_missing_deleted":"標為 ERP 已刪除",
  "finance_payable.taipei_paid":"標記台北代付","finance_payable.reconciled":"標記已對帳","finance_payable.paid":"標記已付款","finance_payable.unmarked":"取消標記",
  "store_equipment.created":"新增出機紀錄","store_equipment.updated":"修改出機紀錄","store_maintenance.updated":"修改維護紀錄",
  "store_monthly.settings_updated":"修改月度待辦設定","store_order.auto_ordered":"叫貨單送出自動登記已叫貨","store_order.ordering_linked":"門市訂購加入叫貨單","store_order.ordering_unlinked":"門市訂購移出叫貨單","store_repair.print_settings_updated":"修改維修單列印設定",
  "store_monthly.cell_updated":"修改月度待辦辦理紀錄",
  "stocktake.sheet_synced":"更新盤點底稿",
  "stocktake.records_archived":"ERP 清除盤點單，轉入盤點紀錄",
  "stocktake.ignored":"忽略盤點底稿",
  "stocktake.unignored":"恢復盤點底稿",
  "stocktake.first_confirmed":"第一次確認盤點",
  "stocktake.second_confirmed":"第二次確認並送出盤點寫回",
  "stocktake.write_requested":"重新要求 ERP 盤點寫回",
  "stocktake.write_failed":"ERP 盤點寫回失敗",
  "stocktake.erp_confirmed":"ERP 盤點確認完成",
  "stocktake.manual_record_created":"新增手動盤點紀錄",
  "stocktake.manual_record_updated":"修改手動盤點紀錄",
  "stocktake.manual_record_deleted":"刪除手動盤點紀錄",
  "ordering.source_created":"新增叫貨來源","ordering.source_updated":"修改叫貨來源","ordering.created":"新增叫貨草稿","ordering.updated":"修改叫貨單","ordering.sent":"送出叫貨單","ordering.store_order_added":"門市訂購加入叫貨單","ordering.store_order_removed":"門市訂購移出叫貨單","ordering.voided":"作廢叫貨單","ordering.line_saved":"儲存叫貨品項","ordering.line_deleted":"刪除叫貨品項","ordering.received":"登記叫貨到貨","ordering.closed":"指定結案叫貨餘額",
  "hr_leave.created":"新增正式假單","hr_leave.cancelled":"銷假",
  "hr_leave_attachment.uploaded":"上傳請假證明","hr_annual_leave.notified":"記錄特休書面通知","hr_annual_leave.adjusted":"調整特休應給時數",
  "hr_overtime.updated":"修改加班標記","hr_comp_time.granted":"給予補休或換休",
  "hr_comp_time.extended":"延長補休到期日","hr_comp_time.settled":"到期補休轉加班費",
  "hr_roster.updated":"更新月排班表","hr_roster.confirmed":"確認班表","hr_roster.amended":"班表異動","hr_month_close.closed":"人事月結鎖定","hr_month_close.reopened":"解除人事月結","hr_attendance.updated":"更新打卡紀錄",
  "hr_attendance.corrected":"更正誤打下班卡","hr_attendance_grant.updated":"調整指定管理員出勤更正授權",
  "hr_employee.attachment_saved":"儲存人事附件",
  "hr_payroll_correction.created":"建立前期薪資更正","hr_payroll_correction.voided":"撤銷未套用薪資更正","hr_payroll_legal.recorded":"核對法定假別計薪基準","hr_payroll_rule.imported":"導入官方薪資級距","hr_payroll_profile.created":"新增生效計薪與投保設定",
  "hr_payroll.calculated":"計算每月薪資草稿","hr_payroll.confirm":"確認薪資","hr_payroll.pay":"標記已發薪","hr_payroll.reopen":"撤回薪資確認",
  "hr_bonus.saved":"儲存獎金草稿","hr_bonus.pay":"確認獎金已發放","hr_bonus.void":"作廢獎金發放",
  "hr_payroll_review.updated":"確認特殊出勤原因","hr_leave.payroll_protection":"設定假單法定全勤保護",
  "hr_employee.created":"新增人事資料","hr_employee.updated":"修改人事資料",
  "hr_employee.status_changed":"異動人事狀態","hr_employee.current_values_rolled":"每日更新人事目前值","hr_employee.assignment_changed":"修改任用資料","hr_employee.national_id.viewed":"查看完整身分證字號",
  "hr_salary_record.created":"新增薪資異動","hr_salary_record.updated":"修改薪資異動","hr_salary_record.deleted":"刪除薪資異動","hr_seniority_exclusion.created":"新增年資不計期間",
  "hr_seniority_exclusion.deleted":"刪除年資不計期間","hr_setting.updated":"修改人事設定","hr_legal_proposal.rejected":"退回人事法規更新提案","hr_bank_account.updated":"修改薪資帳戶","hr_bank_account.self_updated":"本人修改薪資帳戶","hr_bank_account.viewed":"查看完整薪資帳號","hr_bank_account.self_viewed":"本人查看完整薪資帳號","hr_bank_account.acknowledged":"確認本人薪資帳戶變更","hr_payroll_transfer.viewed":"顯示薪資匯款資料","hr_setting.deleted":"刪除人事設定",
  "customer.created":"新增客戶","customer.updated":"修改客戶","customer.deleted":"刪除客戶","supplier.note_updated":"修改供應商網站欄位","supplier.ordering_added":"加入叫貨廠商","supplier.ordering_removed":"移除叫貨廠商","supplier.ordering_stopped":"停止叫貨","supplier.ordering_resumed":"恢復叫貨",
  "customer.number.changed":"更改客戶編號",
  "customer_visit.created":"新增拜訪紀錄","customer_visit.updated":"修改拜訪紀錄",
  "customer_visit.deleted":"刪除拜訪紀錄","customer_visit.corrected":"修正拜訪紀錄",
  "customer_item_quote.created":"新增報價紀錄","customer_item_quote.corrected":"修正報價紀錄",
  "customer_item_quote.deleted":"刪除報價紀錄",
  "customer_frequent_item.created":"加入常用商品","customer_frequent_item.deleted":"移除常用商品",
  "customer.visit.created":"新增拜訪紀錄","customer.visit.updated":"修改拜訪紀錄",
  "customer.visit.deleted":"刪除拜訪紀錄","customer.quote.created":"新增報價紀錄",
  "customer.quote.corrected":"修正報價紀錄","customer.frequent_item.created":"加入常用商品",
  "customer.frequent_item.deleted":"移除常用商品",
  "erp_sync_schedule.updated":"修改 ERP 同步時間",
  "item_category_group.renamed":"修改商品大類名稱",
  "erp_salesperson_code.updated":"修改業務代號對應",
  "item.created":"新增商品","item.updated":"修改商品","item.deleted":"刪除商品",
  "item_margin_rules.changed":"調整平台費用與優惠",
  "item.number.changed":"更改品號","item.price.changed":"調整商品價格","item.photos_changed":"調整商品照片","item.vendor_codes_changed":"調整廠商品號",
  "item.erp.changed":"高雄 ERP 同步","item.erp.cost_changed":"高雄 ERP 成本同步",
  "defect.created":"新增瑕疵","defect.updated":"修改瑕疵","defect.processing":"開始處理瑕疵",
  "defect.resolved":"完成瑕疵處理","defect.reopened":"重新開啟瑕疵",
  "defect.invalidated":"作廢瑕疵","defect.deleted":"刪除瑕疵",
  "sales_work_order.created":"新增銷售工單","sales_work_order.updated":"修改銷售工單",
  "sales_work_order.waiting_stock":"等待備貨","sales_work_order.picked":"完成備貨",
  "sales_work_order.shipped":"已出貨","sales_work_order.voided":"作廢銷售工單",
  "sales_work_order.deleted":"刪除銷售工單","sales_work_order.erp.filled":"填入 ERP 單號",
  "sales_work_order.erp.corrected":"更正 ERP 單號",
  "sales_work_order.erp_no":"填銷貨單號","sales_work_order.reread":"重新讀取 ERP","sales_work_order.accept_erp":"以 ERP 為準",
  "sales_work_order.confirm":"確認價格","sales_work_order.request_price":"要求改價","sales_work_order.withdraw_price":"取消改價",
  "sales_work_order.printed":"已列印","sales_work_order.ready":"可出貨","sales_work_order.sent":"已寄出",
  "sales_work_order.cancel":"取消訂單","sales_work_order.undo":"回上一步","sales_order_setting.updated":"修改銷售工單設定",
  "outsourcing.created":"新增代工單","outsourcing.updated":"修改代工單",
  "outsourcing.outbound.confirmed":"確認出庫","outsourcing.outbound.corrected":"更正出庫",
  "outsourcing.outbound.cancelled":"取消出庫","outsourcing.received":"確認入庫",
  "outsourcing.receipt.cancelled":"取消入庫","outsourcing.priced":"完成計價",
  "outsourcing.pricing.cancelled":"取消計價","outsourcing.paid":"確認付款",
  "outsourcing.payment.cancelled":"取消付款","outsourcing.deleted":"刪除代工單",
  "contractor.created":"新增協力廠商","contractor.updated":"修改協力廠商",
  "contractor.deleted":"刪除協力廠商","contractor.disabled":"停用協力廠商","contractor.enabled":"啟用協力廠商","contractor_price.adjusted":"調整代工單價","bom.deleted":"刪除材料清單","bom.disabled":"停用材料清單","bom.enabled":"啟用材料清單","contractor_price.created":"新增代工單價",
  "contractor_price.changed":"修改代工單價","bom.created":"新增材料清單",
  "bom.changed":"修改材料清單","bom_recipe.created":"新增材料清單","bom_recipe.changed":"修改材料清單",
  "work_log.scoring.member":"調整日誌計分人員","work_log.scoring.changed":"計分設定變更",
  "work_log.created":"新增工作日誌","work_log.updated":"修改工作日誌",
  "work_log.submitted":"送出工作日誌","work_log.withdrawn":"撤回工作日誌",
  "work_log.review.submitted":"送出工作日誌","work_log.review.withdrawn":"撤回工作日誌","work_log.review.returned":"退回工作日誌",
  "work_log.reviewed":"確認工作日誌","work_log.review.cancelled":"取消工作日誌確認",
  "work_log.deleted":"刪除工作日誌",
  "setting.created":"新增設定","setting.changed":"修改設定","setting.reordered":"調整排序","setting.deleted":"刪除設定",
  "app_tag.created":"新增標籤","app_tag.changed":"修改標籤",
  "module_access.updated":"修改使用權","module_access.group_assigned":"指派權限群組",
  "module_access_group.created":"新增權限群組","module_access_group.updated":"修改權限群組",
  "module_access_group.deleted":"刪除權限群組","application_order.updated":"調整系統排序",
  "erp_item_query.created":"送出 ERP 查詢","erp_item_query.completed":"完成 ERP 查詢",
  "erp_item_query.failed":"ERP 查詢失敗","erp_item_query.expired":"ERP 查詢逾時",
  "erp_item_query.daily_summary":"ERP 自動同步每日摘要",
  "erp_item_agent.credential_rotated":"更新 ERP 連線密鑰",
  "erp_item_agent.credential_revoked":"撤銷 ERP 連線密鑰",
  "bot_draft.approved":"通過審稿","bot_draft.rejected":"退回審稿","bot_draft.item_approved":"通過審稿（單則）","bot_draft.item_rejected":"退回審稿（單則）",
  "bot_profile.created":"新增 BOT",
  "bot_ingest.credential_rotated":"輪換 BOT 連線憑證",
  "bot_ingest.credential_revoked":"撤銷 BOT 連線憑證",
  "bot_review_push.configured":"設定 BOT 推播","bot_review_push.retried":"重送審核結果推播",
  "backup.started":"開始備份","backup.completed":"完成備份","backup.failed":"備份失敗",
  "backup.rehearsal.started":"開始還原演練","backup.rehearsal.verified":"還原演練驗證成功",
  "backup.rehearsal.failed":"還原演練失敗","backup.copy.failed":"備份副本失敗",
  "backup.exported":"備份匯出完成","backup.copy.progress":"備份副本分批驗證中",
  "backup.copy.verified":"備份副本完成","backup.retention.deleted":"刪除過期備份","backup.retention.failed":"刪除過期備份失敗",
  "erp_agent_control.close":"關閉 ERP 連線程式","erp_agent_control.force_close":"強制關閉 ERP 連線程式","erp_agent_control.resume":"恢復 ERP 連線程式",
  "hr_employee.deleted":"刪除員工","hr_employee.assignment_change_deleted":"刪除任用異動","hr_employee.status_change_deleted":"刪除狀態異動",
  "hub_notice.sent":"發送通知","hub_notice.revoked":"收回通知",
  "item_name_tag.detected":"發現新標籤","item_name_tag.confirmed":"確認標籤","item_name_tag.kind_changed":"修改標籤分類",
  "ordering.cn_ordered_items":"登記實際訂購","ordering.cn_reconciled":"確認對帳","ordering.cn_completed":"完成中國貨叫貨","ordering.cn_shipping":"登記運費",
  "ordering.cn_tax":"登記稅金","ordering.cn_returns":"登記退貨","ordering.cn_discontinued":"標示停產","ordering.cn_restored":"取消停產標示",
  "ordering.line_photo_uploaded":"新增品項照片","ordering.line_photo_replaced":"更換品項照片","ordering.line_photo_deleted":"刪除品項照片","ordering.line_photos_removed":"清除品項照片",
  "ordering.source_reordered":"調整叫貨廠商排序","ordering.deleted":"刪除叫貨單","ordering.revised":"修改已送出叫貨單","ordering.lines_reordered":"調整品項順序",
  "ordering.receipt_updated":"修改到貨紀錄","ordering.receipt_deleted":"刪除到貨紀錄",
  "outsourcing.issued":"發料","outsourcing.inspected":"登記驗收","outsourcing.inspection_updated":"修改驗收","outsourcing.inspection_cancelled":"取消驗收",
  "outsourcing.stock_in_created":"登記入庫","outsourcing.stock_in_cancelled":"取消入庫","outsourcing.closed":"代工單結案","outsourcing.reopened":"代工單取消結案",
  "outsourcing.statement_created":"新增對帳單","outsourcing.statement_edited":"修改對帳單","outsourcing.statement_confirmed":"確認對帳單",
  "outsourcing.statement_unconfirmed":"取消確認對帳單","outsourcing.statement_line_released":"移出對帳單明細",
  "outsourcing.stock_adjust":"調整廠商庫存","outsourcing.stock_return":"廠商退料","outsourcing.payment_added":"登記付款","outsourcing.payment_deleted":"刪除付款",
  "stocktake.sync_ignored":"忽略盤點單","stocktake.sync_unignored":"取消忽略盤點單","stocktake.location_changed":"更改盤點庫位","stocktake.manual_location_verified":"確認手動庫位",
  "store_equipment.asset_number_updated":"修改財產編號",
  "store_order.created":"新增門市訂購","store_order.changed":"修改門市訂購",
  "store_repair.created":"新增維修單","store_repair.advanced":"登記維修進度","store_repair.cancelled":"取消維修","store_repair.cancel_undone":"撤回取消維修",
  "store_repair.rollback":"退回維修進度","store_repair.photo_uploaded":"新增維修照片","store_repair.photo_deleted":"刪除維修照片","store_repair.date":"修改維修日期",
  "store_blacklist.created":"加入黑名單","store_blacklist.created_from_order":"加入黑名單","store_blacklist.updated":"修改黑名單","store_blacklist.saved":"修改黑名單",
  "store_blacklist.removed":"移出黑名單","store_blacklist.restored":"加回黑名單","store_blacklist.restored_from_order":"加回黑名單","store_blacklist.cancel_reverted":"撤回列入黑名單",
};
export function actionLabel(action: string, type = ""): string {
  if (actionLabels[action]) return actionLabels[action];
  const suffix = action.split(".").at(-1) ?? "";
  const verb = /^(created|added)$/.test(suffix) ? "新增"
    : /^(deleted|removed)$/.test(suffix) ? "刪除"
    : /^(updated|changed|corrected|modified)$/.test(suffix) ? "修改" : "異動";
  return verb + entityLabel(type || action.split(".")[0]);
}
const fields:Record<string,string> = {
  customerCode:"客戶編號",customerName:"客戶名稱",brand:"品牌",model:"機型",manufacturedMonth:"製造日期",saleDate:"銷售日期",warrantyStart:"保固起日",warrantyEnd:"保固迄日",maintenance:"需要維護",months:"預計維護年月",machines:"機身資料",completed:"維護狀態",completionDate:"維護日期",
  nationalIdMasked:"身分證字號（遮罩）",baseAmount:"本薪",allowanceTotal:"津貼合計",paymentType:"計薪方式",effectiveDate:"生效日",
  nextStatus:"新狀態",startDate:"起日",endDate:"迄日",employeeNo:"員工編號",memberId:"綁定使用者",
  birthDate:"出生日期",gender:"性別",mailingAddress:"通訊地址",registeredAddress:"戶籍地址",hireDate:"到職日",
  seniorityStartDate:"年資起算日",contacts:"緊急聯絡人",education:"學歷",workHistory:"工作經歷",relationship:"關係",
  salary:"薪資待遇",leaveReason:"離職原因",jobTitle:"職稱",startMonth:"開始年月",endMonth:"結束年月",name:"名稱",
  shortName:"簡稱",fullName:"完整名稱",displayName:"姓名",code:"代碼",customerNo:"客戶編號",
  itemNo:"品號",workOrderRef:"工單編號",outsourcingRef:"代工單號",customerNameSnapshot:"客戶名稱",itemNameSnapshot:"商品名稱",
  taxId:"統一編號",paymentTerms:"付款條件",invoiceType:"發票開立",light:"燈號",isImportant:"重要",pin:"固定位置",ids:"順序",phone:"電話",mobile:"手機",fax:"傳真",address:"地址",
  equipment:"維護機器",equipmentId:"出機紀錄",note:"備註",description:"說明",content:"內容",reason:"原因",quantity:"數量",
  unit:"單位",unitPrice:"單價",totalAmount:"總金額",amount:"金額",scoreValue:"分數",
  categoryId:"分類",customerCategoryId:"客戶分類",customerStatusId:"客戶狀態",regionId:"地區",ownerDepartmentId:"負責部門",
  departmentId:"部門",ownerEmployeeId:"負責人",operatorEmployeeId:"作業人員",itemCategoryId:"商品分類",itemId:"商品",
  customerId:"客戶",status:"狀態",statusCode:"狀態",statusFrom:"原狀態",statusTo:"新狀態",
  isActive:"啟用",enabled:"開放使用",sortOrder:"排序",revision:"資料版本",visitDate:"拜訪日期",
  quoteDate:"報價日期",orderDate:"工單日期",logDate:"日誌日期",reportedDate:"回報日期",outboundDate:"出庫日期",
  receivedDate:"入庫日期",shippedDate:"出貨日期",paidAt:"付款時間",updatedAt:"最後修改",createdAt:"建立時間",
  targetEmployeeId:"使用者",moduleCode:"模組",modules:"模組使用權",applications:"系統使用權",groupId:"權限群組",
  inputMode:"輸入方式",unitLabel:"數量單位",minimumAverageDailyScore:"最低日平均分數",targetAverageDailyScore:"目標日平均分數",priceBreaks:"報價級距",
  phones:"電話",addresses:"地址",notes:"備註",parts:"出庫料件",spec:"規格",
  baseUnit:"基準單位",cost:"成本",costTaxMode:"成本稅別",storePrice:"門市價",clinicPrice:"診所價",
  unitConversions:"單位換算",defectDescription:"瑕疵內容",handling:"處理方式",employeeId:"人員",contractorId:"協力廠商",
  pricingUnit:"計價單位",subject:"主旨",personSnapshot:"拜訪對象",contactId:"聯絡人",scoringEnabled:"計分",color:"顏色",
  profileNotes:"客戶描述",prospectItems:"潛在銷售品項",fullNameSnapshot:"客戶全稱",
};
// An unmapped key is never shown raw (BD-054 readability); add it to change-log-fields.ts instead.
// Price keys are written in Chinese already, e.g. 「網路價/蝦皮」 or 「批發價/300個以上/個」.
export function fieldLabel(entityType:string,key:string,lookups:FieldLookup={}):string {
  const platform=/^網路價\/平台(\d+)$/.exec(key);
  if(platform)return "網路價（"+(lookups.platforms?.[platform[1]]??"平台已刪除")+"）";
  if(/[\u4e00-\u9fff]/.test(key)){const [name,...rest]=key.split("/");return rest.length?name+"（"+rest.join("／")+"）":name;}
  return typeFields[entityType]?.[key] ?? fields[key] ?? moreFields[key] ?? "其他欄位";
}
export type FieldLookup = Record<string,Record<string,string>>;
const statusText:Record<string,string> = {
  probation:"試用",active:"在職",leave:"留職停薪",terminated:"離職",
  created:"已建檔",processing:"處理中",resolved:"已完成",voided:"已作廢",
  issued:"已開單",waiting_stock:"待貨",picked:"已撿貨",shipped:"已出貨",
  pending_outbound:"待出庫",outbound:"已出庫",received:"已入庫",priced:"已計價",paid:"已付款",
  pending_review:"待審核",reviewed:"已審核",QUEUED:"排隊中",RUNNING:"查詢中",DONE:"已完成",
  FAILED:"失敗",EXPIRED:"逾時",NOT_FOUND:"查無資料",
  pending:"待審",approved:"通過",rejected:"退回",
};
const lookupKey:Record<string,string> = {
  categoryId:"customerCategories",customerCategoryId:"customerCategories",
  customerStatusId:"customerStatuses",regionId:"regions",departmentId:"departments",
  ownerDepartmentId:"departments",itemCategoryId:"itemCategories",
  ownerEmployeeId:"employees",operatorEmployeeId:"employees",itemId:"items",
  groupId:"groups",storeId:"stores",store_id:"stores",job_title_id:"jobTitles",typeId:"leaveTypes",sourceId:"sources",
  employeeId:"employees",closedBy:"employees",contractorId:"contractors",customerId:"customers",
};
// Stored ×10000 or as 0/1.
const scaled=new Set(["unitPriceScaled4"]);
const flags=new Set(["is_active","is_flexible","active","skipRosterChecks"]);
export function fieldValue(type:string,key:string,value:unknown,lookups:FieldLookup = {}):string {
  if(value===null || value===undefined || value==="")return "—";
  if(typeof value==="boolean")return value?"是":"否";
  if(key==="inputMode")return value==="quantity"?"數量":"是否完成";
  if(flags.has(key)&&(value===0||value===1))return value?"是":"否";
  if(scaled.has(key)&&typeof value==="number")return String(value/10000);
  const code=typeof value==="string"?(codeLabels[type+"."+key]??codeLabels[key])?.[value]:undefined;
  if(code)return code;
  if((key==="status"||key==="statusCode") && typeof value==="string")return statusText[value] ?? "未定義狀態";
  if(typeof value==="string"&&/^\d{4}-\d{2}$/.test(value))return value.replace("-","/");
  // HR records name employees by their HR row, the others by their CY Web member row.
  const category=key==="employeeId"&&type.startsWith("hr_")?"hrEmployees":lookupKey[key];
  if(category && (typeof value==="number"||typeof value==="string"))return lookups[category]?.[String(value)] ?? String(value);
  if(/(?:At|Time|_at)$/.test(key) && typeof value==="string")return formatDateTime(value);
  if(typeof value==="string" && (/Date$/.test(key) || /^\d{4}-\d{2}-\d{2}$/.test(value)))return formatDate(value);
  if(typeof value==="number")return String(value);
  if(typeof value==="string")return value;
  if(Array.isArray(value)&&value.length&&value.length<=10&&value.every(row=>typeof row==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(row)))
    return value.map(row=>formatDate(row as string)).join("、");
  if(Array.isArray(value))return "共 " + value.length + " 筆";
  if(typeof value==="object")return "資料內容";
  return String(value);
}
const names = ["名稱", "itemName", "title", "customName", "shortName", "name", "displayName", "customerNameSnapshot", "itemNameSnapshot", "subject",
  "fullName", "workOrderRef", "outsourcingRef", "itemNo", "customerNo", "code"];
const uuidPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;
// UPPER_SNAKE enum codes and bare ids are internal; business numbers such as AC0001 are not.
const internalToken = /^(?:[A-Z]+(?:_[A-Z0-9]+)+|#?\d+)$/;
function safeDisplay(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || uuidPattern.test(text) || internalToken.test(text)) return null;
  return text;
}
/** Names must be real business labels, never database keys or internal UUIDs. */
export function recordName(event: AuditEvent): string {
  if (event.subject) return event.subject;
  if (event.entityType === "hr_setting") return settingArea(event.entityKey) || entityLabel(event.entityType);
  if (event.entityType === "hr_payroll_rule") return ruleNames[event.entityKey] ?? entityLabel(event.entityType);
  for (const payload of [event.after, event.before, event.metadata]) {
    if (!payload) continue;
    // Items read as 「A00001 志遠拔罐杯#1」, the same label as everywhere else.
    const itemNo = safeDisplay(payload.itemNo ?? payload.itemNoSnapshot);
    const itemName = safeDisplay(payload.itemNameSnapshot ?? (payload.itemNo ? payload.name : undefined));
    // Records that also carry a customer (defects, orders) keep the customer as their name.
    if (itemNo && itemName && !payload.customerNameSnapshot) return formatItem(itemNo, itemName);
    for (const name of names) {
      const value = safeDisplay(payload[name]);
      if (value) return value;
    }
  }
  return entityLabel(event.entityType);
}
function erpQuerySentence(event: AuditEvent): string {
  const meta = event.metadata ?? event.after ?? event.before ?? {};
  if (event.action === "erp_item_query.daily_summary") {
    const counts = meta.counts && typeof meta.counts === "object" ? meta.counts as Record<string, unknown> : {};
    const parts = ERP_QUERY_TYPES.filter(type => typeof counts[type] === "number")
      .map(type => `${ERP_QUERY_TYPE_LABELS[type]} ${String(counts[type])}`);
    return `ERP 自動同步成功 ${String(meta.total ?? 0)} 次：${parts.join("、")}`;
  }
  const code = meta.queryType;
  const kind = typeof code === "string" && ERP_QUERY_TYPES.some(type => type === code)
    ? ERP_QUERY_TYPE_LABELS[code as ErpQueryType] : "資料";
  const query = [meta.itemNo, meta.keyword, meta.code, meta.targetCode, meta.orderNo]
    .find(value => typeof value === "string" && value.trim() && !uuidPattern.test(value));
  const safeQuery = typeof query === "string" ? query.trim().replace(/[「」]/g, "") : "查詢內容未保留";
  const status = event.statusTo === "EXPIRED" || event.action.endsWith(".expired")
    ? "逾時" : event.statusTo === "FAILED" || event.action.endsWith(".failed")
      ? "失敗" : "成功";
  return `查詢 ERP ${kind}「${safeQuery}」：${status}`;
}
/** 照片異動只列真的有變的（使用者 2026-12-30）；紀錄只存改後的張數，改前由新增、移除推回去。 */
function photoChanges(event:AuditEvent) {
  const after=event.after??{},n=(key:string)=>Number(after[key]??0),count=n("count"),old=count-n("added")+n("removed");
  return [
    ...(old!==count?[{key:"count",label:"照片張數",before:String(old),after:String(count)}]:[]),
    ...(n("replaced")?[{key:"replaced",label:"更換照片",before:"—",after:n("replaced")+" 張"}]:[]),
    ...(after.reordered?[{key:"reordered",label:"照片順序",before:"—",after:"已調整"}]:[]),
  ];
}
export function auditChanges(event:AuditEvent, lookups:FieldLookup={}):
  {key:string;label:string;before:string;after:string}[] {
  if(event.action==="item.photos_changed") return photoChanges(event);
  // 使用權寫出是哪個功能（使用者 2026-12-30）；功能代碼在 entityKey「帳號:代碼」，舊紀錄也有。
  if(event.action==="module_access.updated"&&event.after) {
    const code=event.entityKey.split(":").pop()??"",state=(row:Record<string,unknown>|null)=>row?.enabled?"開放":"未開放";
    return [{key:"enabled",label:moduleLabel(code as CyWebModuleCode),before:state(event.before),after:state(event.after)}];
  }
  // Events without a before/after pair keep what they did in metadata; only its named fields are shown.
  const loose=!event.before&&!event.after?event.metadata??{}:{};
  const b=event.after??loose;
  const a=event.before&&event.after&&event.entityType==="store_repair"?repairBefore(event.before,event.after):event.before??{};
  // A deleted assignment change names its field beside the two values.
  const value=(key:string,row:Record<string,unknown>)=>fieldValue(event.entityType,
    /^(previous|next)_value$/.test(key)&&(row.field==="store_id"||row.field==="job_title_id")?row.field:key,row[key],lookups);
  const keys=new Set([...Object.keys(a),...Object.keys(b)]);
  const results=[...keys].filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k]))
    .filter(k=>event.entityType!=="store_repair"||k!=="dates")
    .filter(k=>!hiddenFields.has(k)||shownIds[event.entityType]?.includes(k))
    // Both sides empty (null, "" or missing) is no change to a person.
    .filter(k=>(a[k]??"")!==""||(b[k]??"")!=="")
    .filter(k=>b!==loose||fieldLabel(event.entityType,k,lookups)!=="其他欄位").map(key=>({
    key,label:fieldLabel(event.entityType,key,lookups),
    before:value(key,a),
    after:value(key,b),
  })).filter(row=>row.before!==row.after||typeof a[row.key]==="object"||typeof b[row.key]==="object");
  if(event.statusFrom!==event.statusTo && (event.statusFrom || event.statusTo)){
    results.push({key:"status",label:"狀態",before:fieldValue(event.entityType,"status",event.statusFrom,lookups),
      after:fieldValue(event.entityType,"status",event.statusTo,lookups)});
  }
  return results;
}
/** Sentence only: the shared list supplies its own time and actor prefix. */
export function auditSentence(event: AuditEvent, lookups: FieldLookup = {}): string {
  if (event.entityType === "erp_item_query") return erpQuerySentence(event);
  const label = actionLabel(event.action, event.entityType);
  const name = recordName(event);
  const target = name === entityLabel(event.entityType) ? "" : `「${name}」`;
  const changes = auditChanges(event, lookups);
  // Name the changed fields; a status change also shows its old and new value.
  const fields = changes.slice(0, 5).map(row => row.key === "status" || row.key === "statusCode"
    ? `${row.label}：${row.before} → ${row.after}` : row.label);
  const shown = fields.length ? "：" + [...new Set(fields)].join("、") : "";
  return label + target + shown;
}

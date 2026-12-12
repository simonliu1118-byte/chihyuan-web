export const BONUS_CATEGORIES=['年終獎金','開工獎金','端午禮金','中秋禮金','生日禮金','其他'] as const;
export interface BonusResult {
 gross:number;deductions:number;net:number;taxRegular:number;taxBonus:number;
 bonusGross:number;regularTaxable:number;nhiPremium:number;nhiIncome:number;nhiUnitKey:string;
 issues:string[];profileId:number|null;taxRuleId:number|null;policyId:number|null;
}
export interface BonusPayment {
 id:number;employee_id:number;employee_no:string;name:string;amount:number;note:string;result:BonusResult;
}
export interface BonusBatch {
 id:number;pay_date:string;category:string;attribution_year:number|null;status:'draft'|'paid'|'void';
 revision:number;void_reason:string;payments:BonusPayment[];
}
export interface BonusHistoryRow extends BonusPayment {
 batch_id:number;pay_date:string;category:string;attribution_year:number|null;status:BonusBatch['status'];
}
/** 隨薪資發放的獎金（每月薪資「本月加給」，已確認或已發薪）；唯讀，在獎金卡與獎金發放並列顯示。 */
export interface SalaryBonusRow {run_id:number;month:string;pay_date:string;status:'confirmed'|'paid';item_type_id:number;item_name:string;amount:number}
/** 年度累計＝已發放獎金＋隨薪資發放的獎金；門檻＝投保金額×補充保費倍數，投保金額未知時為 null。 */
export interface BonusSummary {year:number;cumulative:number;threshold:number|null}

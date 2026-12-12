import type {PayrollProfile,TaxTable} from './hr-payroll';
export interface NhiSupplementPolicy {id:number;effectiveDate:string;rate:number;cap:number;multiple:number;source:string;validUntil?:string}
export const NHI_SUPPLEMENT_REVIEW='補充保費待核對';
export const LEGACY_NHI_POLICY_END='2026-12-31';
export function supplementCovers(policy:NhiSupplementPolicy,at:string){
 return policy.effectiveDate<=at&&(policy.validUntil??LEGACY_NHI_POLICY_END)>=at;
}
export interface PayrollPaidIncome {date:string;regular:number;bonus:number;taxRegular:number;taxBonus:number;nhiIncome:number;nhiPremium?:number}
/**
 * 隨薪資發放的獎金性質加給（每月薪資「本月加給」），屬同一年度獎金累計。稅額仍併入當月薪資扣繳，只有補充保費把它當獎金。
 * `premium` 只放尚未進入 paidIncome 的已確認（未發薪）薪資已扣的補充保費；已發薪的薪資其保費已在 paidIncome，不可重複扣除。
 */
export interface PayrollBonusExtra {date:string;amount:number;premium?:number}
export interface PaymentTaxContext {policy?:NhiSupplementPolicy|null;paymentProfile?:PayrollProfile;paidIncome?:readonly PayrollPaidIncome[];requirePaymentFacts?:boolean;paymentMinimum?:number;
 /** 本次給付中已含在 regular 的獎金性質加給：稅依一般薪資扣繳，補充保費依獎金累計。 */
 bonusInRegular?:number;
 /** 其他已確認／已發薪薪資的獎金性質加給（同員工、不含正在計算的這一筆）。 */
 bonusExtras?:readonly PayrollBonusExtra[]}
export function paymentTaxes(at:string,regular:number,bonus:number,baseProfile:PayrollProfile,table:TaxTable|undefined,ctx:PaymentTaxContext,issue:(s:string)=>void){
 const p=ctx.paymentProfile??baseProfile,paid=ctx.paidIncome??[],prior=paid.filter(r=>r.date.slice(0,7)===at.slice(0,7)),sameDay=prior.filter(r=>r.date===at),category=p.nhiSupplementCategory??(p.healthEnabled?'own':null),salaryKind=p.taxSalaryKind??'primary';
 if(ctx.requirePaymentFacts&&!p.nhiUnitKey?.trim())issue('請先核對本公司投保單位代碼，以便公司補充保費彙總');
 if(ctx.requirePaymentFacts&&!p.taxSalaryKind)issue('請先核對給付日的本職／兼職所得性質');
 if(ctx.requirePaymentFacts&&!category)issue('請先核對給付日的補充保費身分及免扣證明');
 if(category==='exempt'&&!p.nhiExemptionReference?.trim())issue('補充保費免扣須有可追溯的身分／證明資料');
 let taxRegular=0,taxBonus=0,nhiPremium=0;
 const threshold=table?.nonMonthlyThreshold??table?.rows.find(r=>r.amounts[0]>0)?.from??Infinity;
 if(table){
  if(p.taxResidence==='nonresident'){
   const priorTotal=prior.reduce((n,r)=>n+r.regular+r.bonus,0),total=priorTotal+regular+bonus,totalTax=Math.floor(total*(total<=table.nonresidentThreshold?0.06:0.18)+1e-8);
   taxRegular=Math.max(0,totalTax-prior.reduce((n,r)=>n+r.taxRegular+r.taxBonus,0));
  }else if(salaryKind==='secondary'){
   const total=regular+bonus+sameDay.reduce((n,r)=>n+r.regular+r.bonus,0);taxRegular=Math.max(0,(total>=threshold?Math.floor(total*0.05+1e-8):0)-sameDay.reduce((n,r)=>n+r.taxRegular+r.taxBonus,0));
  }else{
   const total=regular+prior.reduce((n,r)=>n+r.regular,0);let due=0;
   // 每月應扣不超過2,000元免扣（薪資所得扣繳辦法§7Ⅰ）。
   // Company decision (user 2026-11-16): every employee is withheld by the 扣繳稅額表; the 5% option is not offered.
   {const row=table.rows.find(r=>total>=r.from&&total<=r.to);if(row&&p.taxDependents<row.amounts.length)due=row.amounts[p.taxDependents];else if(total>=table.rows[0].from)issue('薪資／扶養人數超過官方扣繳表，請核對法定公式');}
   if(due<=2000)due=0;
   taxRegular=Math.max(0,due-prior.reduce((n,r)=>n+r.taxRegular,0));const sameBonus=bonus+sameDay.reduce((n,r)=>n+r.bonus,0);taxBonus=Math.max(0,(sameBonus>=threshold?Math.floor(sameBonus*0.05+1e-8):0)-sameDay.reduce((n,r)=>n+r.taxBonus,0));
  }
 }
 const income=regular+bonus;
 const policy=ctx.policy&&supplementCovers(ctx.policy,at)?ctx.policy:null;
 const missingPolicy=()=>issue(NHI_SUPPLEMENT_REVIEW+'：缺少給付日有效的官方規則，請於發薪前核對');
 const extra=ctx.bonusInRegular??0,nhiBonus=bonus+extra,year=+at.slice(0,4),extras=(ctx.bonusExtras??[]).filter(r=>r.date.slice(0,4)===String(year)),sameDayExtras=extras.filter(r=>r.date===at);
 if(category==='own'&&nhiBonus>0){
  const through=p.bonusOpeningThrough;
  if(p.bonusOpeningYear!==year||!through||(through.slice(0,4)!==String(year)&&through!==String(year-1)+'-12-31')||through>=at||p.bonusOpeningAmount==null||!p.bonusOpeningReference?.trim())issue('本年獎金需先核對系統外期初累計／截止日及來源，不預設過去獎金為0');
  else{
   const earlier=(p.bonusOpeningAmount??0)+paid.filter(r=>r.date<at&&r.date.slice(0,4)===String(year)).reduce((n,r)=>n+r.bonus,0)+extras.filter(r=>r.date<at).reduce((n,r)=>n+r.amount,0);
   if(!p.healthBasis)issue('獎金補充保費缺少給付時（離職者為離職月）投保金額');
   const todayBonus=nhiBonus+sameDay.reduce((n,r)=>n+r.bonus,0)+sameDayExtras.reduce((n,r)=>n+r.amount,0);
   const excess=earlier+todayBonus-p.healthBasis*(policy?.multiple??4);
   if(excess>0&&p.healthBasis>0){
    if(!policy)missingPolicy();
    else nhiPremium=Math.max(0,Math.floor(Math.min(todayBonus,excess,policy.cap)*policy.rate/100+0.5+1e-8)-sameDay.reduce((n,r)=>n+(r.nhiPremium??0),0)-sameDayExtras.reduce((n,r)=>n+(r.premium??0),0));
   }
  }
 }else if(category==='other'&&income>0){
  if(!ctx.paymentMinimum)issue('缺少給付日有效的最低工資，不能判定兼職補充保費門檻');
  else if(income+sameDay.reduce((n,r)=>n+r.regular+r.bonus,0)>=ctx.paymentMinimum){if(!policy)missingPolicy();else nhiPremium=Math.max(0,Math.floor(Math.min(income+sameDay.reduce((n,r)=>n+r.regular+r.bonus,0),policy.cap)*policy.rate/100+0.5+1e-8)-sameDay.reduce((n,r)=>n+(r.nhiPremium??0),0));}
 }
 return {taxRegular,taxBonus,nhiPremium,nhiIncome:income,bonusGross:bonus,regularTaxable:regular};
}

/**
 * 待施行的法規修正（V0.33.46）：法律已公布、施行日期由行政院定之時，新規定先寫好，施行日期留空。
 * 施行日期空著＝一律照舊規定；超級管理員在「人事法規」填上施行日期後，事件日期（或請假日期）在那天以後的假單改用新規定。
 */
/**
 * `waiting`：新規定還無法先寫進系統（例如分級表未公布）時的說明。這種列只是提醒（使用者 2026-12-16），不能填施行日期、不會自動套用；
 * 正式內容公布後改程式，再拿掉 `waiting` 改為可填施行日期。
 */
export interface LegalScheduleDefinition {key:string;lawKey:string;title:string;changes:string[];waiting?:string}
export interface LegalScheduleState {key:string;effective_date:string|null;updated_at:string|null}
export const LEGAL_SCHEDULE_ROOT="/api/business/hr/settings/legal-schedules";
export const GENDER_EQUALITY_2026="gender-equality-2026";
export const EMPLOYMENT_INSURANCE_2026="employment-insurance-2026";
export const LEGAL_SCHEDULES:readonly LegalScheduleDefinition[]=[{
 key:GENDER_EQUALITY_2026,lawKey:"law:gender",title:"性別平等工作法（115/12/02 修正）",
 changes:[
  "產假：分娩 8 週改 14 週（98 日）；流產妊娠 2～3 個月 1 週改 2 週（14 日）、未滿 2 個月 5 日改 10 日，均改為給薪（滿 6 個月全薪，未滿減半）；妊娠 3 個月以上流產 4 週不變",
  "陪產檢及陪產假：7 日改 14 日（薪資照給）",
  "新增育兒假：子女 8 歲以下（滿 9 歲前），每名子女 60 日，不給薪、不影響全勤",
 ],
},{
 key:EMPLOYMENT_INSURANCE_2026,lawKey:"law:employment",title:"就業保險法（115/12/02 修正）",
 changes:[
  "就業保險改用自己的投保薪資分級表（勞動部草案上限 50,600）；投保薪資 45,800 以下的人不受影響",
  "正式分級表公布後改程式算就保保費，再改為可填施行日期",
 ],
 waiting:"等正式分級表與施行日期公布，不會自動套用",
}];
export const LEGAL_SCHEDULE_WAITING_TEXT="已準備，施行日期尚未公布";
export const legalScheduleText=(effective:string|null,definition?:LegalScheduleDefinition)=>definition?.waiting??(effective?"已排定 "+effective.replaceAll("-","/")+" 施行":LEGAL_SCHEDULE_WAITING_TEXT);
/** 施行日期空著永遠是舊規定；有日期時，日期當天以後才用新規定。 */
export const newRuleApplies=(effective:string|null|undefined,date:string|null|undefined)=>!!effective&&!!date&&date>=effective;
export const MATERNITY_DAYS_OLD=[56,28,7,5] as const;
export const MATERNITY_DAYS_NEW=[98,28,14,10] as const;
/** 所有曾經或將來合法的產假曆日數（薪資核對用）。 */
export const MATERNITY_DAYS_ALL=[98,56,28,14,10,7,5] as const;
/** 舊法妊娠未滿 3 個月流產的 7／5 日不給薪；其餘（含新法 14／10 日）依勞基法第 50 條：滿 6 個月全薪、未滿減半。 */
export const maternityUnpaid=(days:number)=>days===7||days===5;
export interface StatutoryRuleInput {code:string;quotaDays:number|null;eventQuotaOptions:string|null}
/**
 * 依事件日期與施行日期得出本張假單適用的法定額度。產假的天數選項一律由此提供（不看資料表）。
 * 育兒假在施行前不可請（allowed=false）。
 */
export function statutoryLeaveRule(type:StatutoryRuleInput,eventDate:string|null|undefined,effective:string|null|undefined):{quotaDays:number|null;eventQuotaOptions:string|null;allowed:boolean}{
 const next=newRuleApplies(effective,eventDate);
 if(type.code==="產")return {quotaDays:next?98:56,eventQuotaOptions:(next?MATERNITY_DAYS_NEW:MATERNITY_DAYS_OLD).join(","),allowed:true};
 if(type.code==="陪")return {quotaDays:next?14:type.quotaDays,eventQuotaOptions:type.eventQuotaOptions,allowed:true};
 if(type.code==="育")return {quotaDays:type.quotaDays,eventQuotaOptions:type.eventQuotaOptions,allowed:!!effective};
 return {quotaDays:type.quotaDays,eventQuotaOptions:type.eventQuotaOptions,allowed:true};
}
/** 子女滿 9 歲的前一天（育兒假最後可請日）。 */
export function childcareLastDay(birth:string){
 const [y,m,d]=birth.split("-").map(Number),nine=new Date(Date.UTC(y+9,m-1,d));
 if(nine.getUTCDate()!==d)nine.setUTCDate(0);// 2/29 生日：非閏年 3/1 滿 9 歲，最後可請日為 2/28
 else nine.setUTCDate(nine.getUTCDate()-1);
 return nine.toISOString().slice(0,10);
}

/** 人事法規修改提案（V0.33.34）：AI 提案、超級管理員或「人事－法規更新確認」持有人只按確認或退回。 */
export const LEGAL_CHANGE_TARGET="leave_type";
export const LEGAL_CHANGE_FIELDS=["quota_days","quota_period","event_quota_options","legal_basis"] as const;
export type LegalChangeField=(typeof LEGAL_CHANGE_FIELDS)[number];
export const LEGAL_QUOTA_PERIODS=["calendar_year","month","event","two_years"] as const;
export const LEGAL_FIELD_LABELS:Record<LegalChangeField,string>={quota_days:"額度",quota_period:"期間",event_quota_options:"事件額度選項",legal_basis:"法定依據"};
export const LEGAL_PERIOD_LABELS:Record<string,string>={calendar_year:"每年",month:"每月",event:"每事件",two_years:"近兩年"};
export type LegalChange={target:typeof LEGAL_CHANGE_TARGET;code:string;field:LegalChangeField;from:string|number|null;to:string|number|null;/** Filled by the server for display. */name?:string};
export type LegalProposal={id:number;lawKey:string|null;lawName:string|null;lawUrl:string|null;title:string;summary:string;legalSource:string;changes:LegalChange[];invalid:boolean;proposedBy:string;proposedAt:string;
 status:"pending"|"applied"|"rejected";decidedBy:number|null;decidedByName:string|null;decidedAt:string|null;decisionNote:string|null};
const show=(field:LegalChangeField,v:string|number|null)=>v==null||v===""?"不限":field==="quota_days"?v+" 天":field==="quota_period"?LEGAL_PERIOD_LABELS[String(v)]??String(v):String(v);
/** 「婚假 額度 8 天 → 14 天」 */
export const describeLegalChange=(c:LegalChange)=>(c.name??c.code)+" "+LEGAL_FIELD_LABELS[c.field]+" "+show(c.field,c.from)+" → "+show(c.field,c.to);
export const LEGAL_PROPOSAL_ROOT="/api/business/hr/settings/legal-proposals";

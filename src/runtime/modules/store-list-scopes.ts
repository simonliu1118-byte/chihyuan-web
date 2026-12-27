/** 門市顧客訂購、售後維修共用的範圍切換；打開頁面時是「全部」（使用者 2026-12-28）。 */
export const STORE_LIST_SCOPES=[{value:"all",label:"全部"},{value:"open",label:"未結案"}] as const;
/** 期間由伺服器篩選：清單一次最多 500 筆，更早的單也要找得到。 */
export const periodQuery=({from,to}:{from:string;to:string})=>(from?"&from="+from:"")+(to?"&to="+to:"");

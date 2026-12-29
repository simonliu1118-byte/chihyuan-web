/** ERP 同步查不到、等超級管理員決定的資料（使用者 2026-12-29）。 */
export type ErpMissingEntity = "ITEM" | "CUSTOMER" | "SUPPLIER";
export const ERP_MISSING_ENTITIES: Record<ErpMissingEntity, string> = { ITEM: "商品", CUSTOMER: "客戶", SUPPLIER: "供應商" };
export type ErpMissingDecision = "DELETED" | "KEEP";
export interface ErpMissingRow { entity: ErpMissingEntity; id: number; code: string; name: string; missingSince: string; kept: boolean }
export const ERP_MISSING_LIMIT = 500;

/** ERP 業務人員代號對照（使用者 2026-12-30）：對到網站成員，或給名稱。資料在 erp_salesperson_codes，不寫在程式裡。 */
export const ERP_SALESPERSON_NAME_LIMIT = 20;
export interface ErpSalespersonCode { code: string; name: string | null; memberId: number | null }
export interface ErpSalespersonRow extends ErpSalespersonCode {
  /** 最近一次同步用這個代號的客戶數。 */ count: number;
  /** 顯示的名稱：設定的名稱、指定的成員，或工號相同的成員；都沒有是 null。 */ label: string | null;
  /** 工號和代號相同，自動對到，不用設定。 */ automatic: boolean;
}
export interface ErpSalespersonSettings { rows: ErpSalespersonRow[]; members: { id: number; name: string }[] }

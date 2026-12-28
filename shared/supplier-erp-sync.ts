import type { ErpField } from "./erp-item-query";
import { ERP_SALESPERSON_ALIASES } from "./customer-erp-sync";
import { ErpSyncInputError, ITEM_SYNC_COMPARE_LIMIT, ITEM_SYNC_FIRST_CODE, ITEM_SYNC_LAST_CODE, ITEM_SYNC_PAGE_LIMIT,
  validItemSyncCode, type ItemSyncTarget } from "./item-erp-sync";

/**
 * 供應商由高雄 ERP 同步（V0.34.30，使用者 2026-12-27）：PURI01「資料瀏覽 → 轉出全部」的欄位，依匯出順序。
 * 欄名＝匯出欄名去掉空白、全形冒號改半形；三個「個月逢」依出現順序為 結帳日期／付款日期／票期 個月逢
 * （CYapps SupplierSync.cs）。「版次」不同步。Agent 與 CY Web 各持一份，必須一起改。
 */
export const ERP_SUPPLIER_SYNC_FIELDS = [
  "廠商代號", "簡稱", "公司全名", "統一編號", "TEL", "FAXNO", "E_MAIL", "總公司收款", "總公司", "廠商簡稱", "負責人", "聯絡人",
  "行動電話", "採購人員", "人員名稱", "備註", "廠商分類", "廠商分類名稱", "交易幣別", "幣別名稱", "付款方式", "原付款條件",
  "付款條件", "付款條件名稱", "價格條件", "匯款銀行", "銀行名稱", "匯款帳號", "發票聯數", "課稅別", "應付帳款科目", "帳款科目名稱",
  "加工費用科目", "費用科目名稱", "應付票據科目", "票據科目名稱", "交貨評等", "郵遞區號(一)", "聯絡地址(一)", "聯絡地址(二)",
  "郵遞區號(二)", "帳單地址(一)", "帳單地址(二)", "結帳日期:驗收後", "結帳日期 個月逢", "付款日期:結帳後", "付款日期 個月逢",
  "票期:付款日起", "票期 個月逢", "廠商描述", "使用加值中心寄送發票功能", "發票寄送E-MAIL", "啟動電子發票自動對帳", "買方開立折讓單",
  "上傳類型", "進項發票處理人員", "進項發票處理人員E-MAIL",
] as const;
export type ErpSupplierFieldName = typeof ERP_SUPPLIER_SYNC_FIELDS[number];
const FIELD_SET = new Set<string>(ERP_SUPPLIER_SYNC_FIELDS);

/** 畫面上的欄名：ERP 匯出的縮寫改成好讀的字，「廠商簡稱」是總公司的簡稱。 */
export const ERP_SUPPLIER_LABELS: Partial<Record<ErpSupplierFieldName, string>> = {
  TEL: "電話", FAXNO: "傳真", E_MAIL: "E-Mail", 廠商簡稱: "總公司簡稱",
  "結帳日期:驗收後": "結帳日期 驗收後", "付款日期:結帳後": "付款日期 結帳後", "票期:付款日起": "票期 付款日起",
};

export type ErpSupplierProfile = { version: 1; fields: Partial<Record<ErpSupplierFieldName, string>> };

export type SupplierSyncRun = {
  id: string; kind: "SUPPLIER_SYNC"; trigger_type: "scheduled" | "manual"; started_at: string; completed_at: string | null;
  status: "running" | "succeeded" | "failed"; read_count: number; added_count: number; updated_count: number;
  retired_count: number; restored_count: number; failed_count: number; error_message: string | null;
};

/** 供應商清單一列：清單篩選（廠商分類／付款條件／採購人員）在畫面上做，供應商只有幾百家。 */
export type SupplierSummary = {
  id: number; supplierNo: string; shortName: string; fullName: string | null; taxId: string | null;
  category: string | null; categoryName: string | null; paymentTerm: string | null; paymentTermName: string | null;
  purchaser: string | null; purchaserName: string | null; erpMissingSince: string | null;
};
export type SupplierDetail = SupplierSummary & {
  erpProfile: ErpSupplierProfile; erpSyncedAt: string; siteNote: string; revision: number;
  /** 叫貨廠商（V0.34.43）；null＝還沒加入。 */ ordering: SupplierOrdering | null;
  updatedAt: string; updatedBy: string | null;
};

export type SupplierOrdering = { sourceId: number; active: boolean; hasHistory: boolean; conditions: string };
export const SUPPLIER_ORDERING_ACTIONS = ["add", "remove", "stop", "resume"] as const;
export type SupplierOrderingAction = typeof SUPPLIER_ORDERING_ACTIONS[number];
export const ORDERING_CONDITIONS_LIMIT = 500;

export const SUPPLIER_SYNC_PAGE_LIMIT = ITEM_SYNC_PAGE_LIMIT;
export const SUPPLIER_SYNC_COMPARE_LIMIT = ITEM_SYNC_COMPARE_LIMIT;
export const SUPPLIER_SYNC_FIRST_CODE = ITEM_SYNC_FIRST_CODE;
export const SUPPLIER_SYNC_LAST_CODE = ITEM_SYNC_LAST_CODE;
/**
 * 每天接在客戶的排程同步（台灣 01:30）之後跑，客戶成功或失敗都照跑（使用者 2026-12-27：「供應商跟客戶連在一起跑」）。
 * 當天客戶沒排到時 03:00 起自己跑；沒排到或失敗時，最近一次成功超過 26 小時就補（最多每 3 小時一次）。
 */
export const SUPPLIER_SYNC_FALLBACK_TIME = "03:00";
export const SUPPLIER_NOTE_LIMIT = 1000;
/** The first query program version that can run SUPPLIER_SYNC; runs wait until the Agent reports it. */
export const SUPPLIER_SYNC_MIN_AGENT_VERSION = "1.4.9";
export function agentSupportsSupplierSync(version: string | null | undefined) {
  const parts = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(version?.trim() ?? "");
  if (!parts) return false;
  const min = SUPPLIER_SYNC_MIN_AGENT_VERSION.split(".").map(Number);
  for (let i = 0; i < 3; i++) { const n = Number(parts[i+1]); if (n !== min[i]) return n > min[i]; }
  return true;
}

/** 採購人員的網站員工編號：跟客戶的業務人員用同一份舊編號對照（使用者 2026-12-27：CY0001＝3001、CY0002＝3002）。 */
export function purchaserEmployeeNo(profile: ErpSupplierProfile): string | null {
  const code = (profile.fields.採購人員 ?? "").trim();
  if (!code) return null;
  return ERP_SALESPERSON_ALIASES[code.toUpperCase()] ?? code;
}

export const supplierCodeOf = (profile: ErpSupplierProfile) => profile.fields.廠商代號 ?? "";

/** One supplier's fields as the Agent sends them: every name known, none twice, text only. Empty values are not kept. */
export function parseErpSupplierProfile(fields: readonly ErpField[]): ErpSupplierProfile {
  const profile: ErpSupplierProfile = { version: 1, fields: {} };
  const seen = new Set<string>();
  for (const field of fields) {
    if (!field || typeof field.name !== "string" || !FIELD_SET.has(field.name)) throw new ErpSyncInputError("ERP 廠商欄位不正確");
    if (seen.has(field.name)) throw new ErpSyncInputError("ERP 廠商欄位重複");
    seen.add(field.name);
    const raw = field.value;
    if (typeof raw !== "string" || raw.length > 4096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw))
      throw new ErpSyncInputError("ERP 廠商欄位內容或長度不正確");
    // 廠商描述是多行文字：保留換行，只去掉頭尾空白。
    const value = raw.replace(/\r\n?/g, "\n").trim();
    if (value) profile.fields[field.name as ErpSupplierFieldName] = value;
  }
  if (seen.size !== ERP_SUPPLIER_SYNC_FIELDS.length) throw new ErpSyncInputError("ERP 廠商欄位不齊全");
  if (!validItemSyncCode(supplierCodeOf(profile))) throw new ErpSyncInputError("ERP 廠商代號不正確");
  return profile;
}

export function parseSupplierSyncTarget(raw: Record<string, unknown>): ItemSyncTarget {
  if (Array.isArray(raw.codes) && raw.codeFrom === undefined && raw.codeTo === undefined
      && raw.codes.length <= SUPPLIER_SYNC_COMPARE_LIMIT && raw.codes.length > 0 && raw.codes.every(validItemSyncCode))
    return { codes: [...new Set(raw.codes as string[])] };
  if (raw.codes === undefined && validItemSyncCode(raw.codeFrom) && validItemSyncCode(raw.codeTo) && raw.codeFrom <= raw.codeTo)
    return { codeFrom: raw.codeFrom, codeTo: raw.codeTo };
  throw new ErpSyncInputError("ERP 廠商代號範圍不正確");
}

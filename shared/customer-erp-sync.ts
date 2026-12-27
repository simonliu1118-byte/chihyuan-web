import type { ErpField } from "./erp-item-query";
import { ErpSyncInputError, ITEM_SYNC_COMPARE_LIMIT, ITEM_SYNC_FIRST_CODE, ITEM_SYNC_LAST_CODE, ITEM_SYNC_PAGE_LIMIT,
  validItemSyncCode, type ItemSyncTarget } from "./item-erp-sync";

/**
 * 客戶由高雄 ERP 同步（V0.34.22，使用者 2026-12-27）：COPI01「資料瀏覽 → 轉出全部」的欄位，依匯出順序。
 * 欄名＝匯出欄名，只有兩處改名：重複四次的「郵遞區號」依出現順序為 登記／發票／送貨／文件郵遞區號
 * （CYapps PartyQuery.cs），欄名中的連續空白收成一個。「版次」不同步。Agent 與 CY Web 各持一份，必須一起改。
 */
export const ERP_CUSTOMER_SYNC_FIELDS = [
  "客戶代號", "客戶簡稱", "客戶全名", "負責人", "連絡人", "TEL_NO", "總店號", "總公司請款", "發票號碼依總公司控管", "分店數",
  "FAX NO", "E-Mail", "統一編號", "客戶分類", "行動電話", "交易幣別", "部門別", "業務人員",
  "登記郵遞區號", "登記地址(一)", "登記地址(二)", "發票郵遞區號", "發票地址(一)", "發票地址(二)", "送貨郵遞區號",
  "未兌現應收票據比率", "應收帳款比率", "未結帳銷貨金額比率", "未出貨訂單金額比率", "未歸還暫出金額比率",
  "交易條件", "交易條件簡稱", "送貨地址(一)", "送貨地址(二)", "文件郵遞區號", "文件地址(一)", "文件地址(二)",
  "價格條件", "原付款條件", "付款條件", "付款條件名稱", "信用額度依總公司控管", "信用額度管制", "信用額度",
  "訂單信用查核方式", "銷貨信用查核方式", "暫出單信用查核方式", "通路別", "通路簡稱", "型態別", "型態簡稱",
  "取價順序", "折扣率", "發票聯數", "課稅別", "單據發送方式", "結帳日期 每月", "預計收款日 結帳後", "資金實現日 收款後",
  "收入遞延天數", "付款銀行", "銀行帳號", "帳款科目", "帳款科目名稱", "票據科目", "票據科目名稱", "備註", "客戶描述",
  "運輸方式", "品牌", "目的地", "海運港口", "空運機場", "海運公司", "海運公司簡稱", "空運公司", "空運公司簡稱",
  "代理商", "代理商簡稱", "報關行", "報關行簡稱", "驗貨公司", "驗貨公司簡稱", "佣金比率", "其它比率", "保險費率",
  "客戶核准日", "加值中心代號", "加值中心名稱", "發票寄送E-MAIL", "上傳類型", "使用加值中心寄送發票功能", "賣方開立折讓單",
  "B2B列印電子發票類別(開立)", "B2B電子發票憑證列印格式(銷貨單)", "B2B電子發票憑證列印格式(結帳單)",
  "B2B折讓證明單憑證列印格式(銷退單)", "B2B折讓證明單憑證列印格式(結帳單)", "發票單價上傳依據", "列印客戶品號",
  "B2B列印電子發票類別(銷退/折讓)", "機關團體", "買受人簽署適用零稅率註記",
] as const;
export type ErpCustomerFieldName = typeof ERP_CUSTOMER_SYNC_FIELDS[number];
const FIELD_SET = new Set<string>(ERP_CUSTOMER_SYNC_FIELDS);

/**
 * 客戶頁「ERP 資料」的分組（V0.34.22）：常用的放前面；其餘多半空白的收在「其他 ERP 欄位」，需要才展開
 * （使用者 2026-12-27：跟商品一樣同步但收起來）。ERP 的「客戶分類」是自然人／法人，網站叫「法人別」，
 * 避免與網站「客戶分類」（＝ERP 型態別）混淆。
 */
export const ERP_CUSTOMER_LABELS: Partial<Record<ErpCustomerFieldName, string>> = {
  客戶分類: "法人別", TEL_NO: "電話", "FAX NO": "傳真", 通路別: "地區（通路別）", 型態別: "客戶分類（型態別）",
};
export const ERP_CUSTOMER_MAIN_GROUPS: readonly { title: string; fields: readonly ErpCustomerFieldName[] }[] = [
  { title: "基本", fields: ["客戶代號", "客戶簡稱", "客戶全名", "統一編號", "客戶分類", "負責人", "連絡人", "TEL_NO", "行動電話", "FAX NO", "E-Mail"] },
  { title: "分類與業務", fields: ["型態別", "型態簡稱", "通路別", "通路簡稱", "部門別", "業務人員"] },
  { title: "地址", fields: ["登記郵遞區號", "登記地址(一)", "登記地址(二)", "發票郵遞區號", "發票地址(一)", "發票地址(二)",
    "送貨郵遞區號", "送貨地址(一)", "送貨地址(二)", "文件郵遞區號", "文件地址(一)", "文件地址(二)"] },
  { title: "交易", fields: ["付款條件", "付款條件名稱", "交易條件", "交易條件簡稱", "發票聯數", "課稅別", "結帳日期 每月", "單據發送方式", "取價順序", "折扣率"] },
  { title: "客戶描述與備註", fields: ["客戶描述", "備註"] },
];

export type ErpCustomerProfile = { version: 1; fields: Partial<Record<ErpCustomerFieldName, string>> };

export type CustomerSyncRun = {
  id: string; kind: "CUSTOMER_SYNC"; trigger_type: "scheduled" | "manual"; started_at: string; completed_at: string | null;
  status: "running" | "succeeded" | "failed"; read_count: number; added_count: number; updated_count: number;
  retired_count: number; restored_count: number; failed_count: number; error_message: string | null;
  /** V0.34.29：同步成功時記下的代號；之前的同步沒有紀錄（null）。 */
  codes: CustomerSyncCode[] | null;
};

export const CUSTOMER_SYNC_PAGE_LIMIT = ITEM_SYNC_PAGE_LIMIT;
export const CUSTOMER_SYNC_COMPARE_LIMIT = ITEM_SYNC_COMPARE_LIMIT;
export const CUSTOMER_SYNC_FIRST_CODE = ITEM_SYNC_FIRST_CODE;
export const CUSTOMER_SYNC_LAST_CODE = ITEM_SYNC_LAST_CODE;
/** 每天台灣 01:30 全量（早於商品 02:30）；沒排到或失敗時，最近一次成功超過 26 小時就每 30 分鐘補一次。 */
export const CUSTOMER_SYNC_TIME = "01:30";
/** The first query program version that can run CUSTOMER_SYNC; scheduled runs wait until the Agent reports it. */
export const CUSTOMER_SYNC_MIN_AGENT_VERSION = "1.4.8";
export function agentSupportsCustomerSync(version: string | null | undefined) {
  const parts = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(version?.trim() ?? "");
  if (!parts) return false;
  const min = CUSTOMER_SYNC_MIN_AGENT_VERSION.split(".").map(Number);
  for (let i = 0; i < 3; i++) { const n = Number(parts[i+1]); if (n !== min[i]) return n > min[i]; }
  return true;
}

/**
 * 業務人員舊編號對照（使用者 2026-12-27）：CY0001＝3001、CY0002＝3002。
 * TODO：ERP 業務人員編號改成 3001／3002 後移除這個對照（TODO.md 同步記載）。
 */
export const ERP_SALESPERSON_ALIASES: Readonly<Record<string, string>> = { CY0001: "3001", CY0002: "3002" };

/**
 * ERP 通路別 → 網站地區代碼（shared/taiwan-regions.ts），一個代號對一個地區（使用者 2026-12-27：規則一致）。
 * E 網路、INT 國際、CYI 嘉義縣/市 對到 0117 另加的地區。migration 0117 用同一份對照重算既有客戶，測試核對兩邊一致。
 */
export const ERP_CHANNEL_REGION: Readonly<Record<string, string>> = {
  KEL: "KEE", TPC: "TPE", NTPC: "NWT", TYN: "TAO", ILA: "ILA", ZMI: "MIA", TCC: "TXG", CHW: "CHA", NTO: "NAN",
  YUN: "YUN", CYI: "CYX", TNN: "TNN", KHH: "KHH", PIF: "PIF", HUN: "HUA", TTT: "TTT", E: "NET", INT: "INTL",
  // 新的數字代號（使用者 2026-12-27）：第一碼是區域，22 縣市各一碼。ERP 換號期間新舊代號都認得；
  // 舊代號全部停用後，上面兩列與 CYX「嘉義縣/市」再一起移除。
  11: "KEE", 12: "TPE", 13: "NWT", 14: "TAO", 15: "HSZ", 16: "HSQ", 17: "ILA",
  21: "MIA", 22: "TXG", 23: "CHA", 24: "NAN", 25: "YUN",
  31: "CYI", 32: "CYQ", 33: "TNN", 34: "KHH", 35: "PIF",
  41: "HUA", 42: "TTT", 51: "PEN", 52: "KIN", 53: "LIE", 91: "NET", 92: "INTL",
};

export function customerRegionCode(profile: ErpCustomerProfile): string | null {
  return ERP_CHANNEL_REGION[(profile.fields.通路別 ?? "").trim().toUpperCase()] ?? null;
}

const sqlText = (value: string) => "'" + value.replace(/'/g, "''") + "'";
/** SQL CASE that turns an ERP 通路別 expression into the site region code (NULL when unknown). */
export function erpChannelRegionSql(expr: string) {
  return `CASE upper(trim(${expr})) ${Object.entries(ERP_CHANNEL_REGION).map(([erp, site]) => `WHEN ${sqlText(erp)} THEN ${sqlText(site)}`).join(" ")} END`;
}
/** SQL CASE that turns an ERP 業務人員 expression into the site 員工編號 (舊編號對照見 ERP_SALESPERSON_ALIASES). */
export function erpSalespersonSql(expr: string) {
  return `CASE upper(trim(${expr})) ${Object.entries(ERP_SALESPERSON_ALIASES).map(([erp, site]) => `WHEN ${sqlText(erp)} THEN ${sqlText(site)}`).join(" ")} ELSE trim(${expr}) END`;
}

/** 每次同步成功時記下的代號（V0.34.29）：業務人員／型態別／通路別各代號、客戶數、對不對得到網站資料。 */
export type CustomerSyncCode = { field: "業務人員" | "型態別" | "通路別"; code: string; count: number; mapped: boolean };
export const CUSTOMER_SYNC_CODE_FIELDS = ["業務人員", "型態別", "通路別"] as const;

/** 這次有、上一次沒有的代號（上一次沒有紀錄時不算新的）。 */
export function newCustomerSyncCodes(latest: readonly CustomerSyncCode[], previous: readonly CustomerSyncCode[] | null) {
  if (!previous) return [];
  const seen = new Set(previous.map(row => row.field + "\u0000" + row.code));
  return latest.filter(row => !seen.has(row.field + "\u0000" + row.code));
}

export function salespersonEmployeeNo(profile: ErpCustomerProfile): string | null {
  const code = (profile.fields.業務人員 ?? "").trim();
  if (!code) return null;
  return ERP_SALESPERSON_ALIASES[code.toUpperCase()] ?? code;
}

export const customerCodeOf = (profile: ErpCustomerProfile) => profile.fields.客戶代號 ?? "";

/** One customer's fields as the Agent sends them: every name known, none twice, text only. Empty values are not kept. */
export function parseErpCustomerProfile(fields: readonly ErpField[]): ErpCustomerProfile {
  const profile: ErpCustomerProfile = { version: 1, fields: {} };
  const seen = new Set<string>();
  for (const field of fields) {
    if (!field || typeof field.name !== "string" || !FIELD_SET.has(field.name)) throw new ErpSyncInputError("ERP 客戶欄位不正確");
    if (seen.has(field.name)) throw new ErpSyncInputError("ERP 客戶欄位重複");
    seen.add(field.name);
    const raw = field.value;
    if (typeof raw !== "string" || raw.length > 4096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw))
      throw new ErpSyncInputError("ERP 客戶欄位內容或長度不正確");
    // 客戶描述是多行文字：保留換行，只去掉頭尾空白；其餘欄位一律頭尾去空白。
    const value = raw.replace(/\r\n?/g, "\n").trim();
    if (value) profile.fields[field.name as ErpCustomerFieldName] = value;
  }
  // 缺欄代表 ERP 匯出格式改了：整批不採用（比照商品）。
  if (seen.size !== ERP_CUSTOMER_SYNC_FIELDS.length) throw new ErpSyncInputError("ERP 客戶欄位不齊全");
  if (!validItemSyncCode(customerCodeOf(profile))) throw new ErpSyncInputError("ERP 客戶代號不正確");
  return profile;
}

export function parseCustomerSyncTarget(raw: Record<string, unknown>): ItemSyncTarget {
  if (Array.isArray(raw.codes) && raw.codeFrom === undefined && raw.codeTo === undefined
      && raw.codes.length <= CUSTOMER_SYNC_COMPARE_LIMIT && raw.codes.length > 0 && raw.codes.every(validItemSyncCode))
    return { codes: [...new Set(raw.codes as string[])] };
  if (raw.codes === undefined && validItemSyncCode(raw.codeFrom) && validItemSyncCode(raw.codeTo) && raw.codeFrom <= raw.codeTo)
    return { codeFrom: raw.codeFrom, codeTo: raw.codeTo };
  throw new ErpSyncInputError("ERP 客戶代號範圍不正確");
}

/**
 * 網站電話、地址與 ERP「完全相同」的判斷（使用者 2026-12-27：ERP 的排第一，網站填的排後面；碰到完全相同的自動取代）。
 * 電話只比數字（分機也算進去），地址去掉郵遞區號、空白並把「台」當「臺」。同步時刪掉網站那筆，畫面上也不重複顯示。
 */
export const ERP_CUSTOMER_ADDRESS_KINDS = ["登記", "發票", "送貨", "文件"] as const;
export const customerPhoneKey = (number: string, extension = "") => (number + extension).replace(/\D/g, "");
export const customerAddressKey = (value: string) =>
  value.trim().replace(/^\d+\s*/, "").replace(/^(?:臺灣|台灣)/, "").replace(/台/g, "臺").replace(/\s/g, "");
export function erpCustomerAddress(profile: ErpCustomerProfile, kind: typeof ERP_CUSTOMER_ADDRESS_KINDS[number]) {
  const f = profile.fields as Partial<Record<string, string>>;
  return { postalCode: f[`${kind}郵遞區號`] ?? "", address: [f[`${kind}地址(一)`], f[`${kind}地址(二)`]].filter(Boolean).join("") };
}
export function erpCustomerContactKeys(profile: ErpCustomerProfile) {
  const f = profile.fields;
  const keys = (values: (string | undefined)[]) => new Set(values.map(value => value ?? "").filter(Boolean));
  return {
    phones: keys([customerPhoneKey(f.TEL_NO ?? ""), customerPhoneKey(f.行動電話 ?? "")]),
    faxes: keys([customerPhoneKey(f["FAX NO"] ?? "")]),
    addresses: keys(ERP_CUSTOMER_ADDRESS_KINDS.map(kind => customerAddressKey(erpCustomerAddress(profile, kind).address))),
    names: keys([f.連絡人?.trim(), f.負責人?.trim()]),
  };
}

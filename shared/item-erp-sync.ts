import { ERP_ITEM_COST_FIELDS, ERP_ITEM_FIELDS, type ErpField } from "./erp-item-query";

export class ErpSyncInputError extends Error {}

export const ITEM_SYNC_PAGE_LIMIT = 500;
export const ITEM_SYNC_COMPARE_LIMIT = 100;
/** 「重查查不到的」分批送，一批幾筆（使用者 2026-12-29）。 */
export const ITEM_RECHECK_LIMIT = 50;
export const ITEM_SYNC_FIRST_CODE = "0";
export const ITEM_SYNC_LAST_CODE = "z".repeat(40);
export const ITEM_DETAIL_DEFAULT_LIMIT = 300;
export const ITEM_DETAIL_DEFAULT_TIME = "03:30";

export const ERP_PROFILE_GROUPS = {
  基本: ["品號", "品名", "規格", "單位", "商品描述", "條碼編號"],
  分類: ["會計分類", "會計分類名稱", "POS分類", "POS分類名稱", "商品分類", "商品分類名稱"],
  管理: ["庫存管理", "品號屬性", "批號管理", "有效天數", "複檢天數"],
  採購: ["應稅否", "採購人員", "採購人員名稱", "主供應商", "主供應商名稱", "補貨政策", "最低補量", "補貨倍量", "領料碼", "檢驗方式"],
  售價: ["標準售價", "售價定價一", "售價定價二", "售價定價三", "售價定價四", "售價定價五", "售價定價六", "零售價", "零售價含稅", "關稅率", "貨物稅率"],
  進價與成本: ERP_ITEM_COST_FIELDS,
} as const;

type ProfileKey = typeof ERP_ITEM_FIELDS[number];
type ProfileValue = string | { raw: string; code: string; label: string };
export type ErpItemProfile = { version: 1; fields: Partial<Record<ProfileKey, ProfileValue>> };
export const ERP_WAREHOUSE_SETTING_FIELDS = ["庫別", "庫別名稱", "庫性", "儲位", "安全存量", "補貨點", "經濟批量",
  "上次盤點日", "最近入庫日", "最近出庫日"] as const;
export type ErpWarehouseSettings = Partial<Record<typeof ERP_WAREHOUSE_SETTING_FIELDS[number], string>> & { 庫別: string };
export type ItemSyncTarget = { codes: string[] } | { codeFrom: string; codeTo: string };

const OPTIONS = new Set<string>(["品號屬性", "批號管理", "應稅否", "補貨政策", "領料碼", "檢驗方式"]);
const FLAGS = new Set<string>(["庫存管理", "零售價含稅"]);
const PERCENT = new Set<string>(["關稅率", "貨物稅率"]);
const NUMBERS = new Set<string>([
  "庫存數量", "標準售價", "零售價", "有效天數", "複檢天數", "最低補量", "補貨倍量",
  "安全存量", "補貨點", "經濟批量", ...ERP_PROFILE_GROUPS.售價.filter(key => key.startsWith("售價定價")),
  ...ERP_ITEM_COST_FIELDS.filter(key => key !== "最近進價幣別"),
]);
const EXPORT_NAMES: Record<string, string> = {
  會計: "會計分類", 料件分類一名稱: "會計分類名稱", POS介面: "POS分類", 料件分類二名稱: "POS分類名稱",
  商品: "商品分類", 料件分類三名稱: "商品分類名稱", "最近進價幣別-原幣別": "最近進價幣別",
  "最近進價-原幣單價": "最近進價原幣單價", NTD: "最近進價本國幣",
};

export function erpProfileValue(value: ProfileValue | undefined): string {
  return typeof value === "string" ? value : value?.raw ?? "";
}

export function publicErpProfile(profile: ErpItemProfile): ErpItemProfile {
  const fields = { ...profile.fields };
  for (const key of ERP_ITEM_COST_FIELDS) delete fields[key];
  return { version: 1, fields };
}

export function validItemSyncCode(value: unknown): value is string {
  return typeof value === "string" && /^[!-~]{1,40}$/.test(value) && !value.includes("'");
}

export function parseItemSyncTarget(raw: Record<string, unknown>): ItemSyncTarget {
  if (Array.isArray(raw.codes) && raw.codeFrom === undefined && raw.codeTo === undefined
      && raw.codes.length <= ITEM_SYNC_COMPARE_LIMIT && raw.codes.length > 0 && raw.codes.every(validItemSyncCode))
    return { codes: [...new Set(raw.codes as string[])] };
  if (raw.codes === undefined && validItemSyncCode(raw.codeFrom) && validItemSyncCode(raw.codeTo) && raw.codeFrom <= raw.codeTo)
    return { codeFrom: raw.codeFrom, codeTo: raw.codeTo };
  throw new ErpSyncInputError("ERP 品號範圍不正確");
}

function fieldValue(key: string, raw: unknown): ProfileValue {
  if (typeof raw !== "string" || raw.length > 4096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw))
    throw new ErpSyncInputError("ERP 欄位內容或長度不正確");
  const value = raw.trim();
  if (!value) return "";
  if (NUMBERS.has(key) || PERCENT.has(key)) {
    const numeric = PERCENT.has(key) ? /^[+-]?(?:\d{1,15}|\d{1,3}(?:,\d{3}){1,4})(?:\.\d{1,12})?%?$/
      : /^[+-]?(?:\d{1,15}|\d{1,3}(?:,\d{3}){1,4})(?:\.\d{1,12})?$/;
    if (!numeric.test(value)) throw new ErpSyncInputError("ERP 數字格式不正確");
  }
  if (FLAGS.has(key) && !/^[YN]$/i.test(value)) throw new ErpSyncInputError("ERP 選項代碼不正確");
  if (OPTIONS.has(key)) {
    const match = /^([A-Za-z0-9]{1,8})(?:\s*[:：.．]\s*(.*))?$/.exec(value);
    if (!match) throw new ErpSyncInputError("ERP 選項代碼不正確");
    return { raw: value, code: match[1].toUpperCase(), label: match[2] ?? "" };
  }
  return value;
}

export function parseErpItemProfile(fields: readonly ErpField[], fromExport = false): ErpItemProfile {
  const profile: ErpItemProfile = { version: 1, fields: {} };
  for (const field of fields) {
    const trimmed = field.name.trim().replace(/@$/, "");
    const key = (fromExport ? EXPORT_NAMES[trimmed] ?? trimmed : field.name) as ProfileKey;
    if (!ERP_ITEM_FIELDS.includes(key)) {
      if (fromExport) continue;
      throw new ErpSyncInputError("ERP 單頭欄位不正確");
    }
    if (Object.hasOwn(profile.fields, key)) throw new ErpSyncInputError("ERP 單頭欄位重複");
    profile.fields[key] = fieldValue(key, field.value);
  }
  const code = erpProfileValue(profile.fields.品號);
  if (!validItemSyncCode(code)) throw new ErpSyncInputError("ERP 品號不正確");
  return profile;
}

export function parseWarehouseSettings(fields: readonly ErpField[]): ErpWarehouseSettings {
  const row = {} as ErpWarehouseSettings;
  for (const field of fields) {
    const key = field.name as typeof ERP_WAREHOUSE_SETTING_FIELDS[number];
    if (ERP_WAREHOUSE_SETTING_FIELDS.includes(key)) row[key] = String(fieldValue(key, field.value));
  }
  if (!row.庫別 || row.庫別.length > 40) throw new ErpSyncInputError("ERP 庫別代碼不正確");
  return row;
}

export function erpComparable(key: string, value: ProfileValue | undefined): string {
  if (value != null && typeof value !== "string") return JSON.stringify([value.code, value.label]);
  const text = value ?? "";
  if (FLAGS.has(key)) return text.toUpperCase();
  if (!text || !(NUMBERS.has(key) || PERCENT.has(key))) return text;
  const [units, decimals = ""] = text.replace(/[,+%]/g, "").split(".");
  const digits = units.replace(/^-0*(?=\d)/, "-").replace(/^0+(?=\d)/, "");
  const tail = decimals.replace(/0+$/, "");
  return (digits === "-0" && !tail ? "0" : digits) + (tail ? "." + tail : "");
}

export interface ItemSyncRun {
  id: string;
  kind: "ITEM_SYNC" | "ITEM_DETAIL_SYNC" | "ITEM_NO";
  /** 1＝只重查查不到的商品。 */ recheck?: number;
  trigger_type: "scheduled" | "manual" | "single";
  started_at: string;
  completed_at: string | null;
  status: "running" | "succeeded" | "failed";
  read_count: number;
  added_count: number;
  updated_count: number;
  retired_count: number;
  restored_count: number;
  failed_count: number;
  error_message: string | null;
}

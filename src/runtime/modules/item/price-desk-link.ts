import type { ProgramEntry } from "../../../../shared/program-catalog";

/**
 * 商品頁「價格觀測室」按鈕：價格觀測室的網址來自已驗證程式目錄（id price-desk），
 * 是否有 App Access 則看 /api/sso/applications 是否列出同一個 origin。
 * loading 時不顯示按鈕；沒有權限時按鈕停用並顯示「沒有價格觀測室權限」。
 */
export interface PriceDeskLink { origin: string; state: "loading" | "allowed" | "denied" }

export const PRICE_DESK_PROGRAM_ID = "price-desk";
export const PRICE_DESK_NO_ACCESS = "沒有價格觀測室權限";

export function priceDeskLink(
  programs: readonly ProgramEntry[],
  applications: readonly { origin: string }[] | null,
): PriceDeskLink | null {
  const program = programs.find(p => p.id === PRICE_DESK_PROGRAM_ID && p.platform === "web");
  let origin: string;
  try { origin = new URL(program?.websiteUrl ?? "").origin; } catch { return null; }
  if (applications === null) return { origin, state: "loading" };
  return { origin, state: applications.some(app => app.origin === origin) ? "allowed" : "denied" };
}

/** 價格觀測室打開這個品號：已追蹤就到明細，沒有就開新增追蹤並帶入 CY Web 資料。 */
export function priceDeskItemUrl(origin: string, itemNo: string): string {
  return origin + "/?cyweb=" + encodeURIComponent(itemNo.trim());
}

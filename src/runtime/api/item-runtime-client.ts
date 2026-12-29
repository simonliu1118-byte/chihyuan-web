import type { ItemMarginResult } from "../../../shared/item-margin";
import type { ItemModuleLookups } from "../../../shared/business-lookups";
import type {
  ItemDetail,
  ItemListResult,
  ItemNumberHistoryRecord,
  ItemSearchQuery,
  ItemPriceHistoryRecord,
  ItemWebPlatform,
  ItemVendorSource,
  UpdateItemWebsiteRequest,
} from "../../../shared/item";
import { apiRequest } from "../../api/client";

function itemSearchPath(query: ItemSearchQuery): string {
  const params = new URLSearchParams();
  if (query.q?.trim()) params.set("q", query.q.trim());
  if (query.itemCategoryId != null) params.set("itemCategoryId", String(query.itemCategoryId));
  for (const code of query.erpCategories ?? []) params.append("erpCategory", code);
  if (query.isActive != null) params.set("isActive", query.isActive ? "true" : "false");
  for (const tag of query.nameTags ?? []) params.append("nameTag", tag);
  if (query.limit != null) params.set("limit", String(query.limit));
  if (query.cursor) params.set("cursor", query.cursor);
  const encoded = params.toString();
  return encoded ? `/api/business/items?${encoded}` : "/api/business/items";
}

/** `listOptions` 只有完整清單載入失敗時才要：分類與使用中的標籤平常由完整清單算出。 */
export function loadItemLookups(listOptions = false): Promise<ItemModuleLookups> {
  return apiRequest<ItemModuleLookups>("/api/business/items/lookups" + (listOptions ? "" : "?listOptions=0"), { method: "GET" });
}

export function searchItems(query: ItemSearchQuery): Promise<ItemListResult> {
  return apiRequest<ItemListResult>(itemSearchPath(query), { method: "GET" });
}

export function loadItemDetail(itemId: number): Promise<ItemDetail> {
  return apiRequest<ItemDetail>(`/api/business/items/${encodeURIComponent(String(itemId))}`, { method: "GET" });
}

export function updateItem(itemId: number, input: UpdateItemWebsiteRequest): Promise<ItemDetail> {
  return apiRequest<ItemDetail>(`/api/business/items/${encodeURIComponent(String(itemId))}`, {
    method: "PATCH",
    json: input,
  });
}

export function loadItemNumberHistory(itemId: number, limit = 100): Promise<readonly ItemNumberHistoryRecord[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  return apiRequest<readonly ItemNumberHistoryRecord[]>(
    `/api/business/items/${encodeURIComponent(String(itemId))}/number-history?${params.toString()}`,
    { method: "GET" },
  );
}

export function loadItemPlatforms():Promise<readonly ItemWebPlatform[]> {
 return apiRequest<readonly ItemWebPlatform[]>("/api/business/items/platforms",{method:"GET"});
}
/** 商品頁能選的廠商（使用中的叫貨來源）；按「修改」時才問。 */
export function loadItemVendorSources():Promise<readonly ItemVendorSource[]> {
 return apiRequest<readonly ItemVendorSource[]>("/api/business/items/vendor-sources",{method:"GET"});
}
export function loadItemPriceHistory(itemId:number):Promise<readonly ItemPriceHistoryRecord[]> {
 return apiRequest<readonly ItemPriceHistoryRecord[]>(`/api/business/items/${encodeURIComponent(String(itemId))}/price-history`,{method:"GET"});
}

export function loadItemMargin(itemId: number): Promise<ItemMarginResult> {
  return apiRequest<ItemMarginResult>(`/api/business/items/${encodeURIComponent(String(itemId))}/margin`, { method: "GET" });
}

export function loadPlatformMarginRules(platformId:number):Promise<import('../../../shared/item-online-margin').PlatformMarginRules>{
 return apiRequest(`/api/business/items/platform-margin-rules/${platformId}`,{method:'GET'});
}
export function savePlatformMarginRules(rules:import('../../../shared/item-online-margin').PlatformMarginRules):Promise<import('../../../shared/item-online-margin').PlatformMarginRules>{
 return apiRequest(`/api/business/items/platform-margin-rules/${rules.platformId}`,{method:'PUT',json:rules});
}

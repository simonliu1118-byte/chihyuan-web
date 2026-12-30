import type { ItemPhoto } from "./item-photo";
import type {ItemPlatformFeeSelection, PlatformFeeCategoryOption} from './item-platform-fee-categories';
import type { ItemMarginResult } from "./item-margin";
import type { ErpItemProfile } from "./item-erp-sync";
export type ItemCostTaxMode = "no_tax" | "inclusive" | "exclusive";

export interface ItemCategoryRef {
  id: number;
  code: string | null;
  name: string;
  parentId: number | null;
}

export interface ItemSummary {
  id: number;
  itemNo: string;
  name: string;
  spec: string | null;
  baseUnit: string;
  category: ItemCategoryRef | null;
  cost: string | null;
  costTaxMode: ItemCostTaxMode | null;
  storePrice: string | null;
  clinicPrice: string | null;
  isActive: boolean;
  revision: number;
  updatedAt: string;
  plannedItemNo?: string | null;
  erpCategoryName?: string | null;
}

export interface ItemUnitConversion {
  id: number;
  fromUnit: string;
  quantity: string;
  toUnit: string;
  sortOrder: number;
}

/** `condition` is free text (「300個以上」); `unit` is a real sale unit: the base unit or one of the item's converted units. */
export interface ItemWholesalePrice { condition: string; unit: string; price: string; sortOrder: number; }
export interface ItemOnlinePrice { platformId: number; price: string; }
/** 商品 × 廠商對照（V0.35.7）：一個商品在一個叫貨來源最多一組。 */
/** supplierId：叫貨廠商對到的供應商；沒有對到時是空的。 */
export interface ItemVendorCode { sourceId: number; sourceName: string; code: string; name: string; supplierId?: number | null }
export interface ItemVendorSource { id: number; name: string }
export interface ItemWebPlatform { id: number; name: string; sortOrder: number; isActive: boolean; updatedAt: string; feeCategories?: readonly PlatformFeeCategoryOption[]; }
export interface ItemPriceHistoryRecord { id: number; occurredAt: string; action: string; before: Record<string,string|null>; after: Record<string,string|null>; }

export interface ItemDetail extends ItemSummary {
  erpProfile?: ErpItemProfile | null;
  /** ERP 主供應商對到的供應商；供應商資料裡沒有這個代號時是空的。 */
  mainSupplierId?: number | null;
  erpSyncedAt?: string | null;
  erpSingleCheckedAt?: string | null;
  erpWarehouseCheckedAt?: string | null;
  erpLatestSuccessfulSyncAt?: string | null;
  erpWarehouses?: readonly ItemErpWarehouse[];
  /** 批號庫存（V0.34.48）：最近一次讀到的結果；沒讀過或非批號管理為 null。 */
  erpBatches?: ItemErpBatches | null;
  margin?: ItemMarginResult;
  platformFeeCategories: readonly ItemPlatformFeeSelection[];
  notes: string | null;
  createdAt: string;
  unitConversions: readonly ItemUnitConversion[];
  wholesalePrices: readonly ItemWholesalePrice[];
  onlinePrices: readonly ItemOnlinePrice[];
  vendorCodes?: readonly ItemVendorCode[];
  /** 照片清單（不含圖檔）跟著商品一起回來，商品頁不另外再讀一次（V0.35.9）。 */
  photos?: readonly ItemPhoto[];
}

export interface ItemErpWarehouse {
  warehouse_code: string;
  warehouse_name: string | null;
  warehouse_kind: string | null;
  location: string | null;
  safety_stock: string | null;
  reorder_point: string | null;
  economic_quantity: string | null;
  last_count_date?: string | null;
  last_in_date?: string | null;
  last_out_date?: string | null;
  read_at: string;
}

export interface ItemErpBatch { batchNo: string; quantity: string; inDate: string; expiryDate: string }
export interface ItemErpBatches { readAt: string; rows: readonly ItemErpBatch[] }

/** 商品大類（V0.34.35）：ERP 商品分類代號第一碼的名稱；name 為 null＝還沒命名。 */
export interface ItemCategoryGroupRow { prefix: string; name: string | null; /** 底下的 ERP 分類名稱，依代號排序。 */ categories: readonly string[] }
export const ITEM_CATEGORY_GROUP_NAME_LIMIT = 10;

export interface ItemSearchQuery {
  q?: string;
  itemCategoryId?: number;
  /** ERP 商品分類代碼，可複選（V0.34.35）；空＝全部。 */
  erpCategories?: readonly string[];
  isActive?: boolean;
  /** 品名標籤複選（V0.34.21）：標籤文字；ITEM_NAME_TAG_NONE＝正常（沒有顯示任何標籤）。空＝全部。 */
  nameTags?: readonly string[];
  limit?: number;
  cursor?: string;
}

export interface ItemListResult {
  items: readonly ItemSummary[];
  nextCursor: string | null;
}

export interface ItemUnitConversionInput {
  fromUnit: string;
  quantity: string;
  toUnit: string;
  sortOrder?: number;
}

export interface ItemProfileInput {
  name: string;
  spec?: string | null;
  baseUnit: string;
  itemCategoryId?: number | null;
  cost?: string | null;
  costTaxMode?: ItemCostTaxMode | null;
  storePrice?: string | null;
  clinicPrice?: string | null;
  notes?: string | null;
  isActive?: boolean;
  unitConversions?: readonly ItemUnitConversionInput[];
  wholesalePrices?: readonly ItemWholesalePrice[];
  onlinePrices?: readonly ItemOnlinePrice[];
  platformFeeCategories?: readonly ItemPlatformFeeSelection[];
  vendorCodes?: readonly Pick<ItemVendorCode, "sourceId" | "code" | "name">[];
}

export interface CreateItemRequest extends ItemProfileInput {
  /** Existing SMART ERP Item number. CY Web never generates this value. */
  itemNo: string;
}

export interface UpdateItemRequest extends ItemProfileInput {
  expectedRevision: number;
}
export type UpdateItemWebsiteRequest = Pick<UpdateItemRequest,
  "expectedRevision"|"costTaxMode"|"clinicPrice"|"notes"|"unitConversions"|"wholesalePrices"|"onlinePrices"|"platformFeeCategories"|"vendorCodes">;

export interface ChangeItemNumberRequest {
  newItemNo: string;
  expectedRevision: number;
  changeSource?: string | null;
}

export interface ItemNumberHistoryRecord {
  id: number;
  itemId: number;
  itemNo: string;
  validFrom: string;
  validTo: string | null;
  changeSource: string | null;
  isSearchable: boolean;
  createdAt: string;
}

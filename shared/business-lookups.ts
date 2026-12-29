import type { ItemNameTagMap } from "./item-name-tag";
import type { LookupSetting, RegionSetting } from "./settings";

export interface BusinessActorRef {
  appMemberId: number;
  employeeNo: string | null;
  displayName: string;
}

export interface CustomerModuleLookups {
  actor: BusinessActorRef;
  departments: readonly LookupSetting[];
  customerCategories: readonly LookupSetting[];
  customerStatuses: readonly LookupSetting[];
  regions: readonly RegionSetting[];
  /** Active members for 負責業務; a customer's current owner is always included in its own list. */
  owners: readonly DefectOwnerOption[];
  /** 不是網站成員的 ERP 業務人員代號 → 名稱（客戶設定 › 業務代號）。 */
  erpSalespeople: Readonly<Record<string, string>>;
}

export interface ItemModuleLookups {
  actor: BusinessActorRef;
  itemCategories: readonly LookupSetting[];
  /** Distinct ERP 商品分類 on synced items, for the list filter. */
  erpCategories: readonly { code: string; name: string | null }[];
  /** 商品大類名稱：分類代號第一碼 → 名稱；沒有的開頭還沒命名，畫面先顯示代號。 */
  erpCategoryGroups: Readonly<Record<string, string>>;
  /** 已確認要顯示成標籤的品名開頭標籤（標籤文字 → 分類），一次送出，畫面不逐列查詢。 */
  nameTags: ItemNameTagMap;
  /** 目前商品清單真的有在用的已確認標籤；篩選只列這些，ERP 拿掉後自動消失。 */
  nameTagsInUse: readonly string[];
}

export interface CustomerItemOption {
  id: number;
  itemNo: string;
  name: string;
  spec: string | null;
  baseUnit: string;
}

export interface DefectCustomerOption {
  id: number;
  customerNo: string | null;
  shortName: string;
}

export interface DefectItemOption {
  id: number;
  itemNo: string;
  name: string;
  spec: string | null;
  isActive: boolean;
}

export interface DefectOwnerOption {
  id: number;
  employeeNo: string | null;
  displayName: string | null;
  isActive: boolean;
}

export interface DefectModuleLookups {
  actor: BusinessActorRef;
  customers: readonly DefectCustomerOption[];
  items: readonly DefectItemOption[];
  owners: readonly DefectOwnerOption[];
}

export interface SalesWorkOrderCustomerOption {
  id: number;
  customerNo: string | null;
  shortName: string;
}

export interface SalesWorkOrderItemOption {
  id: number;
  itemNo: string;
  name: string;
  spec: string | null;
  baseUnit: string;
  allowedUnits: readonly string[];
  isActive: boolean;
}

export interface SalesWorkOrderOperatorOption {
  id: number;
  employeeNo: string | null;
  displayName: string | null;
  isActive: boolean;
}

export interface SalesWorkOrderModuleLookups {
  actor: BusinessActorRef;
  customers: readonly SalesWorkOrderCustomerOption[];
  items: readonly SalesWorkOrderItemOption[];
  operators: readonly SalesWorkOrderOperatorOption[];
}

export interface OutsourcingItemOption {
  id: number;
  itemNo: string;
  name: string;
  spec: string | null;
  baseUnit: string;
  allowedUnits: readonly string[];
  /** 單位下拉顯示用：非基準單位為「箱（100 盒）」。 */
  unitLabels: Readonly<Record<string, string>>;
  isActive: boolean;
}

export interface OutsourcingModuleLookups {
  actor: BusinessActorRef;
  items: readonly OutsourcingItemOption[];
}

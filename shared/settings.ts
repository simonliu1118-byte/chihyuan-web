export type SettingsAuthority = "USER" | "ADMIN" | "SUPER_ADMIN";

export type StructuralLookupKind =
  | "department"
  | "customer_category"
  | "customer_status"
  | "item_category";

export interface LookupSetting {
  id: number;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  updatedAt: string;
  parentId?: number | null;
  /** Customer statuses only: the light shown beside the name (shared/taiwan-regions.ts). */
  light?: string;
  /** Customer statuses only: 正常 is pinned first and 已歇業 last; pinned rows are not dragged. */
  pin?: "TOP" | "BOTTOM";
  /** Settings snapshot only: how many records use it; 0 means it can be deleted. */
  usageCount?: number;
}

export interface RegionSetting extends Omit<LookupSetting, "updatedAt"> {
  groupCode: string | null;
}

/** Drag order for one structural lookup: every unpinned id, in the new order. */
export interface ReorderLookupSettingsRequest { ids: number[] }

export interface CreateLookupSettingRequest {
  /** 省略時由伺服器產生（使用者不填代碼）。 */
  code?: string;
  light?: string;
  name: string;
  sortOrder?: number;
  parentId?: number | null;
}

export interface UpdateLookupSettingRequest {
  name: string;
  light?: string;
  sortOrder: number;
  isActive: boolean;
  expectedUpdatedAt: string;
  parentId?: number | null;
}

export interface AppTagSetting {
  id: number;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  moduleCodes: readonly string[];
  updatedAt: string;
}

export interface CreateAppTagRequest {
  code: string;
  name: string;
  sortOrder?: number;
  moduleCodes?: readonly string[];
}

export interface UpdateAppTagRequest {
  name: string;
  sortOrder: number;
  isActive: boolean;
  moduleCodes: readonly string[];
  expectedUpdatedAt: string;
}

export interface WorkLogCategorySetting {
  id: number;
  code: string;
  name: string;
  inputMode: "boolean" | "quantity";
  unitLabel: string | null;
  sortOrder: number;
  isActive: boolean;
  updatedAt: string;
}

export interface CreateWorkLogCategorySettingRequest {
  /** 省略時由伺服器產生。 */
  code?: string;
  name: string;
  inputMode: "boolean" | "quantity";
  unitLabel?: string | null;
  sortOrder?: number;
}

export interface UpdateWorkLogCategorySettingRequest {
  name: string;
  inputMode: "boolean" | "quantity";
  unitLabel?: string | null;
  sortOrder: number;
  isActive: boolean;
  expectedUpdatedAt: string;
}

export interface WorkLogPlatformSetting {
  id: number;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  updatedAt: string;
  color: string | null;
}

/** 日誌平台可選的顯示顏色（通用色盤，不對應任何平台）；null＝中性色。 */
export const WORK_LOG_PLATFORM_COLORS: readonly { value: string; label: string }[] = [
  { value: "#ee4d2d", label: "橘紅" }, { value: "#d6006f", label: "桃紅" }, { value: "#00a0e9", label: "天藍" },
  { value: "#2e7d32", label: "綠" }, { value: "#1877f2", label: "藍" }, { value: "#8a3ab9", label: "紫" }, { value: "#222222", label: "黑" }, { value: "#6b7280", label: "灰" },
];

export interface CreateWorkLogPlatformSettingRequest {
  /** 省略時由伺服器產生。 */
  code?: string;
  name: string;
  sortOrder?: number;
  /** 只有日誌平台使用。 */
  color?: string | null;
}

export interface UpdateWorkLogPlatformSettingRequest {
  /** 只有日誌平台使用；省略＝不變。 */
  color?: string | null;
  name: string;
  sortOrder: number;
  isActive: boolean;
  expectedUpdatedAt: string;
}

export interface WorkLogTypeSetting {
  id: number;
  code: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  updatedAt: string;
}

export type CreateWorkLogTypeSettingRequest = CreateWorkLogPlatformSettingRequest;
export type UpdateWorkLogTypeSettingRequest = UpdateWorkLogPlatformSettingRequest;

export interface WorkLogScoringRowSetting {
  id: number;
  workLogCategoryId: number | null;
  customName: string | null;
  scoreValue: string | null;
  description: string | null;
  note: string | null;
  sortOrder: number;
  isActive: boolean;
  updatedAt: string;
}

export interface UpsertWorkLogScoringRowRequest {
  id?: number;
  workLogCategoryId?: number | null;
  customName?: string | null;
  scoreValue?: string | null;
  description?: string | null;
  note?: string | null;
  sortOrder?: number;
  isActive?: boolean;
  expectedUpdatedAt?: string;
}

export interface UpdateWorkLogScoringConfigRequest {
  targetAverageDailyScore?: string | null;
  minimumAverageDailyScore?: string | null;
  expectedRevision?: number | null;
}

export interface SettingsSnapshot {
  departments: readonly LookupSetting[];
  customerCategories: readonly LookupSetting[];
  customerStatuses: readonly LookupSetting[];
  regions: readonly RegionSetting[];
  itemCategories: readonly LookupSetting[];
  itemPlatforms: readonly LookupSetting[];
  appTags: readonly AppTagSetting[];
  workLogCategories: readonly WorkLogCategorySetting[];
  workLogPlatforms: readonly WorkLogPlatformSetting[];
  workLogTypes: readonly WorkLogTypeSetting[];
  workLogScoringRows: readonly WorkLogScoringRowSetting[];
  workLogScoringConfig: {
    targetAverageDailyScore: string | null;
    minimumAverageDailyScore: string | null;
    revision: number;
    updatedAt: string;
  } | null;
}

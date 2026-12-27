import { StatusChip } from "../primitives/StatusChip";
import { FilterMenu } from "./FilterMenu";
import type { StatusFilterOption } from "./StatusFilter";

/** 清單工具區的「狀態」：可複選，每個狀態保留顏色、右邊是筆數（`counts` 還沒載入時不顯示）。沒有勾時列哪些由各模組決定。 */
export function StatusMenu<T extends string>({ label = "狀態", options, counts, value, onChange }: {
  label?: string; options: readonly (StatusFilterOption & { code: T })[]; counts?: Partial<Record<string, number>> | null;
  value: readonly T[]; onChange: (value: T[]) => void;
}) {
  return <FilterMenu label={label} value={value} onChange={codes => onChange(codes as T[])}
    sections={[{ key: "status", label, groups: [{ key: "all", options: options.map(option => ({ value: option.code, label: option.label,
      view: <><StatusChip tone={option.tone}>{option.label}</StatusChip>{counts ? <span className="cy-filter-menu-count">{counts[option.code] ?? 0}</span> : null}</> })) }] }]} />;
}

/** 有「停用」的主檔清單：使用中 → 已停用 → 全部。 */
export type ActiveScope = "active" | "inactive" | "all";
export const ACTIVE_SCOPES = [{ value: "active", label: "使用中" }, { value: "inactive", label: "已停用" }, { value: "all", label: "全部" }] as const;
export const inActiveScope = (scope: ActiveScope, isActive: boolean) => scope === "all" || isActive === (scope === "active");

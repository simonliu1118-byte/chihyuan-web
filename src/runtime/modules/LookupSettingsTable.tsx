import type { ReactNode } from "react";
import type { LookupSetting } from "../../../shared/settings";
import { STATUS_LIGHTS } from "../../../shared/taiwan-regions";
import { IconButton } from "../../ui/actions/IconButton";
import { ColorDot } from "../../ui/forms/ColorSwatches";
import { Field } from "../../ui/forms/Field";
import { StatusChip } from "../../ui/primitives/StatusChip";
import { StatusPill } from "./customer/StatusName";
import { SortableSettingsTable, type SettingsColumn } from "./SortableSettingsTable";

/** One row being edited inline; `id` is absent for a new row. 代碼由伺服器產生，畫面上沒有。 */
export interface LookupDraft {
  id?: number; name: string; isActive: boolean; light: string; parentId: number | null; expectedUpdatedAt?: string;
  inputMode: "boolean" | "quantity"; unitLabel: string;
}
export const blankLookup = (): LookupDraft => ({ name: "", isActive: true, light: "GREEN", parentId: null, inputMode: "boolean", unitLabel: "" });

/** A lookup row plus the extra fields some kinds have. */
export type LookupRow = LookupSetting & { color?: string | null; inputMode?: "boolean" | "quantity"; unitLabel?: string | null };

/** Customer status names fit the pill (user 2026-11-03). */
export const STATUS_NAME_LIMIT = 7;
const INPUT_MODES = { boolean: "是否完成", quantity: "數量" } as const;

/**
 * 名稱型設定清單（客戶分類、客戶狀態、負責部門、商品分類、網路平台、日誌類型、工作類型、日誌平台）：
 * 共用 `SortableSettingsTable`，在列上直接改名稱與該類型的欄位（狀態燈號、上層分類、輸入方式／單位）；
 * 日誌平台的顏色是另一顆按鈕（使用者 2026-12-22），由呼叫端開小視窗選色。
 * 刪除只給結構性清單裡沒人使用的列；固定狀態（正常、已歇業）不移動、不停用、不刪除。
 */
export function LookupSettingsTable({ kind, label, rows, editable, busy, draft, setDraft, onSave, onReorder, onToggle, onDelete, onColor, colorOpenId, colorPopover }: {
  kind: string;
  label: string;
  rows: readonly LookupRow[];
  editable: boolean;
  busy: boolean;
  draft: LookupDraft | null;
  setDraft: (draft: LookupDraft | null) => void;
  onSave: () => void;
  onReorder: (ids: number[]) => Promise<boolean>;
  onToggle: (row: LookupRow) => void;
  onDelete?: (row: LookupRow) => void;
  /** 只有日誌平台使用。 */
  onColor?: (row: LookupRow) => void;
  /** 顏色浮動視窗：開在該列的顏色按鈕下方（比照門市訂購選日期），不用置中視窗。 */
  colorOpenId?: number | null;
  colorPopover?: ReactNode;
}) {
  const status = kind === "customer_status", platform = kind === "worklog-platforms";
  const current = draft ?? blankLookup();
  const change = (patch: Partial<LookupDraft>) => setDraft({ ...current, ...patch });
  const input = "cy-sheet-input";
  const columns: SettingsColumn<LookupRow>[] = [{
    key: "name", header: "名稱",
    view: row => status ? <StatusPill status={row} /> : platform ? <StatusChip color={row.color}>{row.name}</StatusChip> : row.name,
    edit: () => <div className="cy-lookup-name-edit">
      <Field label="名稱" required presentation="cell">
        <input className={input} maxLength={status ? STATUS_NAME_LIMIT : 200} value={current.name} disabled={busy} autoFocus
          placeholder={status ? `最多 ${STATUS_NAME_LIMIT} 字` : "名稱"} onChange={event => change({ name: event.target.value })} /></Field>
      {status ? <div className="cy-lookup-colors" role="radiogroup" aria-label="顏色">
        {STATUS_LIGHTS.map(light => <button key={light.code} type="button" role="radio" aria-checked={current.light === light.code}
          aria-label={light.label} title={light.label} disabled={busy} className={"cy-lookup-color " + light.code.toLowerCase()}
          onClick={() => change({ light: light.code })} />)}
      </div> : null}
    </div>,
  }];
  if (kind === "item_category") columns.push({
    key: "parent", header: "上層分類", width: "9em",
    view: row => rows.find(other => other.id === row.parentId)?.name ?? "",
    edit: () => <Field label="上層分類" presentation="cell">
      <select className={input} value={current.parentId ?? ""} disabled={busy} onChange={event => change({ parentId: event.target.value ? Number(event.target.value) : null })}>
        <option value="">無上層</option>
        {rows.filter(row => row.id !== current.id).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select></Field>,
  });
  if (kind === "worklog-categories") columns.push({
    key: "mode", header: "輸入方式", width: "8em",
    view: row => INPUT_MODES[row.inputMode ?? "boolean"],
    edit: () => <Field label="輸入方式" presentation="cell">
      <select className={input} value={current.inputMode} disabled={busy} onChange={event => change({ inputMode: event.target.value as LookupDraft["inputMode"] })}>
        <option value="boolean">{INPUT_MODES.boolean}</option><option value="quantity">{INPUT_MODES.quantity}</option>
      </select></Field>,
  }, {
    key: "unit", header: "數量單位", width: "6.5em",
    view: row => row.unitLabel ?? "",
    edit: () => <Field label="數量單位" presentation="cell">
      <input className={input} value={current.unitLabel} disabled={busy} placeholder="單位" onChange={event => change({ unitLabel: event.target.value })} /></Field>,
  });
  return <SortableSettingsTable label={label} rows={rows} rowName={row => row.name} columns={columns} editable={editable} busy={busy}
    editingId={draft ? draft.id ?? null : undefined} onSave={onSave} onCancel={() => setDraft(null)}
    onEdit={row => setDraft({ ...blankLookup(), id: row.id, name: row.name, isActive: row.isActive, light: row.light ?? "GREEN", parentId: row.parentId ?? null,
      inputMode: row.inputMode ?? "boolean", unitLabel: row.unitLabel ?? "", expectedUpdatedAt: row.updatedAt })}
    onReorder={onReorder} onToggle={onToggle} onDelete={onDelete} canDelete={row => !row.pin && (row.usageCount ?? 1) === 0}
    rowAction={platform && onColor ? (row, disabled) => <span className="cy-color-anchor"><IconButton variant="table" icon={<ColorDot color={row.color} />} tooltip="顏色"
      label={`修改顏色「${row.name}」`} disabled={disabled} expanded={colorOpenId === row.id} onClick={() => onColor(row)} />
      {colorOpenId === row.id ? colorPopover : null}</span> : undefined} />;
}

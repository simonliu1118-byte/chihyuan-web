import { useEffect, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { IconButton } from "../../ui/actions/IconButton";
import { Icons } from "../../ui/actions/icons";
import { ReorderHandle } from "../../ui/actions/ReorderHandle";
import { RowActions, RowActionSlot, rowActionsWidth } from "../../ui/actions/RowActions";
import { StatusChip } from "../../ui/primitives/StatusChip";

export interface SortableRow { id: number; isActive: boolean; pin?: string | null }

export interface SettingsColumn<Row> {
  key: string;
  header: string;
  width?: string;
  /** null／空字串：手機第二行不佔位置。 */
  view: (row: Row) => ReactNode;
  edit: () => ReactNode;
}

/**
 * 可拖拉排序、表格內編輯的設定清單（使用者 2026-12-22）：握把｜項次｜欄位…｜操作（↑↓、修改、停用／啟用、刪除）。
 * 第一個欄位是名稱；手機仍是一列一筆（不轉卡片），其他欄位排在名稱下面第二行。沒有數字「排序」欄：
 * 順序就是畫面順序，拖放、握把上的 ↑↓ 或操作欄的上移／下移立即儲存。固定列（pin）不移動。
 */
export function SortableSettingsTable<Row extends SortableRow>({ label, rows, rowName, columns, editingId, editable, busy, onEdit, onSave, onCancel, onReorder, onToggle, canDelete, onDelete }: {
  label: string;
  rows: readonly Row[];
  rowName: (row: Row) => string;
  columns: readonly SettingsColumn<Row>[];
  /** undefined：沒有列在編輯；null：正在新增（表尾）；數字：正在編輯該列。 */
  editingId: number | null | undefined;
  editable: boolean;
  busy: boolean;
  onEdit: (row: Row) => void;
  onSave: () => void;
  onCancel: () => void;
  /** Resolves false when the save failed, so the table puts the old order back. */
  onReorder: (ids: number[]) => Promise<boolean>;
  onToggle: (row: Row) => void;
  canDelete?: (row: Row) => boolean;
  onDelete?: (row: Row) => void;
}) {
  const movable = rows.filter(row => !row.pin);
  const [order, setOrder] = useState<number[] | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  // The saved order arrives as new rows; until then the dropped order stays on screen.
  useEffect(() => { setOrder(null); }, [rows]);
  const ids = order ?? movable.map(row => row.id);
  const byId = new Map(rows.map(row => [row.id, row]));
  const shown = [...rows.filter(row => row.pin === "TOP"), ...ids.map(id => byId.get(id)).filter((row): row is Row => !!row), ...rows.filter(row => row.pin === "BOTTOM")];
  const editing = editingId !== undefined;
  const canMove = editable && !busy && !editing && movable.length > 1;

  function move(list: number[], id: number, to: number) {
    const next = list.filter(value => value !== id);
    next.splice(Math.max(0, Math.min(to, next.length)), 0, id);
    return next;
  }
  function commit(next: number[]) {
    setDragging(null);
    if (next.join() === movable.map(row => row.id).join()) { setOrder(null); return; }
    setOrder(next);
    void onReorder(next).then(saved => { if (!saved) setOrder(null); });
  }
  function step(id: number, by: -1 | 1) { if (canMove) commit(move(ids, id, ids.indexOf(id) + by)); }
  function over(event: DragEvent, id: number) {
    if (dragging === null || dragging === id) return;
    event.preventDefault();
    setOrder(move(ids, dragging, ids.indexOf(id)));
  }
  function handleKeys(event: KeyboardEvent, id: number) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    step(id, event.key === "ArrowUp" ? -1 : 1);
  }
  // Enter 跳到同列下一欄，最後一欄才儲存；Esc 取消。按鈕保留自己的 Enter。
  function editKeys(event: KeyboardEvent<HTMLTableRowElement>) {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); return; }
    const target = event.target as HTMLElement;
    if (event.key !== "Enter" || event.nativeEvent.isComposing || !target.matches("input:not([type=color]), select")) return;
    event.preventDefault();
    const fields = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("input:not([type=color]):not(:disabled), select:not(:disabled)"));
    const next = fields[fields.indexOf(target) + 1];
    if (next) next.focus(); else onSave();
  }

  const actions = editable ? (onDelete ? 5 : 4) : 0;
  const cellClass = (index: number) => index === 0 ? "cy-lookup-main" : "cy-lookup-sub";
  const editRow = (number: number | null) => <tr key={editingId ?? "new"} className="editing" onKeyDown={editKeys}>
    <td className="cy-lookup-grip" />
    <td className="cy-sheet-seq">{number ?? ""}</td>
    {columns.map((column, index) => <td key={column.key} className={cellClass(index)} data-label={column.header}>{column.edit()}</td>)}
    <td className="cy-sheet-ops"><RowActions>
      <IconButton variant="table" icon={Icons.check} label="儲存" disabled={busy} onClick={onSave} />
      <IconButton variant="table" icon={Icons.close} label="取消" disabled={busy} onClick={onCancel} />
    </RowActions></td>
  </tr>;

  return <div className="cy-lookup-table-wrap">
    <table className="cy-sheet-table cy-lookup-table cy-sortable-table" aria-label={label}
      style={{ "--cy-settings-ops": actions ? `${actions * 30 + (actions - 1) * 2 + 4}px` : "0px" } as CSSProperties}>
      <colgroup>
        <col className="cy-lookup-grip" />
        <col className="cy-sheet-seq" />
        {columns.map(column => <col key={column.key} style={column.width ? { width: column.width } : undefined} />)}
        {editable ? <col style={{ width: rowActionsWidth(actions) }} /> : null}
      </colgroup>
      <thead><tr>
        <th scope="col" className="cy-lookup-grip"><span className="cy-visually-hidden">拖拉排序</span></th>
        <th scope="col" className="cy-sheet-seq">項次</th>
        {columns.map((column, index) => <th key={column.key} scope="col" className={cellClass(index)}>{column.header}</th>)}
        {editable ? <th scope="col" className="cy-sheet-ops">操作</th> : null}
      </tr></thead>
      <tbody>
        {shown.map((row, index) => {
          if (editingId === row.id) return editRow(index + 1);
          const name = rowName(row), at = ids.indexOf(row.id);
          return <tr key={row.id} data-setting-row={row.id} className={(row.isActive ? "" : "inactive") + (dragging === row.id ? " dragging" : "")}
            onDragOver={event => { if (!row.pin) over(event, row.id); }} onDrop={event => { event.preventDefault(); commit(ids); }}>
            <td className="cy-lookup-grip">{row.pin || !editable ? null
              : <ReorderHandle draggable={canMove} disabled={!canMove} label={`拖拉調整「${name}」的順序（↑↓ 也可移動）`}
                onDragStart={event => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", String(row.id)); setDragging(row.id); }}
                onDragEnd={() => { if (dragging !== null) commit(ids); }} onKeyDown={event => handleKeys(event, row.id)}
                onPointerUp={event => {
                  if (event.pointerType === "mouse" || !canMove) return;
                  const target = Number(document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-setting-row]")?.getAttribute("data-setting-row"));
                  if (ids.includes(target)) commit(move(ids, row.id, ids.indexOf(target)));
                }} />}</td>
            <td className="cy-sheet-seq">{index + 1}</td>
            {columns.map((column, position) => {
              const content = column.view(row);
              return <td key={column.key} className={cellClass(position) + (position && (content === null || content === "") ? " blank" : "")} data-label={column.header}>
                <span className="cy-sheet-value">{content}{position === 0 && !row.isActive ? <> <StatusChip tone="neutral">停用</StatusChip></> : null}</span></td>;
            })}
            {editable ? <td className="cy-sheet-ops"><RowActions>
              {row.pin ? <><RowActionSlot /><RowActionSlot /></> : <>
                <IconButton variant="table" icon={Icons.triangleUp} label={`上移「${name}」`} disabled={!canMove || at <= 0} onClick={() => step(row.id, -1)} />
                <IconButton variant="table" icon={Icons.triangleDown} label={`下移「${name}」`} disabled={!canMove || at >= ids.length - 1} onClick={() => step(row.id, 1)} />
              </>}
              <IconButton variant="table" icon={Icons.edit} label={`修改「${name}」`} disabled={busy || editing} onClick={() => onEdit(row)} />
              {row.pin ? <RowActionSlot /> : <IconButton variant="table" icon={row.isActive ? Icons.disable : Icons.enable}
                label={`${row.isActive ? "停用" : "啟用"}「${name}」`} disabled={busy || editing} onClick={() => onToggle(row)} />}
              {!onDelete ? null : canDelete?.(row) ? <IconButton variant="table" tone="danger" icon={Icons.remove}
                label={`刪除「${name}」`} disabled={busy || editing} onClick={() => onDelete(row)} /> : <RowActionSlot />}
            </RowActions></td> : null}
          </tr>;
        })}
        {editingId === null ? editRow(null) : null}
        {!shown.length && editingId !== null ? <tr><td colSpan={columns.length + 2 + (editable ? 1 : 0)} className="cy-lookup-empty">尚無設定資料。</td></tr> : null}
      </tbody>
    </table>
  </div>;
}

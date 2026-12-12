/**
 * 班表確認：確認當下的格子快照與目前班表的比對（Worker 與前端共用）。
 * 比對只看格子「顯示的內容」：類型、班別、假別、休假記號、時數與時段、註記（居／擺攤）、支援門市。
 * 格子備註與例／休標籤（由前後格推算）不算異動。
 */
export interface ConfirmCell {
  employee_id: number;
  work_date: string;
  kind: "shift" | "hours" | "off" | "leave";
  off_mark?: string | null;
  shift_type_id?: number | null;
  leave_type_id?: number | null;
  hours?: number | null;
  start_time?: string | null;
  end_time?: string | null;
  marker?: string | null;
  store_support?: number | null;
}
export const cellKey = (employeeId: number, date: string) => employeeId + "|" + date;
/** Stable text for one cell's displayed value; null means no cell. */
export function cellSignature(cell: ConfirmCell | null | undefined): string | null {
  if (!cell) return null;
  return JSON.stringify([cell.kind, cell.off_mark ?? null, cell.shift_type_id ?? null, cell.leave_type_id ?? null,
    cell.hours ?? null, cell.start_time ?? null, cell.end_time ?? null, cell.marker ?? null, cell.store_support ? 1 : 0]);
}
/**
 * Keys ("employeeId|date") of every cell in [first,last] whose current value differs from the snapshot:
 * edited, added after confirmation, or deleted since.
 */
export function changedCellKeys(snapshot: readonly ConfirmCell[], current: readonly ConfirmCell[], first: string, last: string): Set<string> {
  const inRange = (c: ConfirmCell) => c.work_date >= first && c.work_date <= last;
  const before = new Map(snapshot.filter(inRange).map(c => [cellKey(c.employee_id, c.work_date), cellSignature(c)]));
  const after = new Map(current.filter(inRange).map(c => [cellKey(c.employee_id, c.work_date), cellSignature(c)]));
  const changed = new Set<string>();
  for (const key of new Set([...before.keys(), ...after.keys()])) if ((before.get(key) ?? null) !== (after.get(key) ?? null)) changed.add(key);
  return changed;
}
export interface CellNames { shifts: readonly { id: number; name: string }[]; leaveTypes: readonly { id: number; name: string }[] }
/** 「原排」text for a snapshot cell: 早班、特休、例休日、不用來、8 小時、空白. */
export function describeCell(cell: ConfirmCell | null | undefined, names: CellNames): string {
  if (!cell) return "空白";
  if (cell.kind === "shift") return names.shifts.find(x => x.id === cell.shift_type_id)?.name ?? "班別";
  if (cell.kind === "leave") return names.leaveTypes.find(x => x.id === cell.leave_type_id)?.name ?? "請假";
  if (cell.kind === "off") return cell.off_mark === "x" ? "不用來" : "例休日";
  return (cell.hours ?? 0) + " 小時";
}

import {AuditService} from "../audit/audit-service";
import {changedCellKeys,type ConfirmCell} from "../../shared/hr-roster-confirm";
import {HrValidationError} from "./hr-validation";
import {closeMonth,guardedBatch,monthLabel} from "./hr-month-lock";
import type {HrContext} from "./hr-service";
import {HrRosterService} from "./hr-roster-service";

/**
 * 班表確認 (V0.33.24)：(門市, 月份) 一列即已確認，沒有取消確認。確認當下的每一格存成快照，
 * 之後班表與快照不同的格子顯示紅字。確認後的班表只能走「班表異動」（PUT 帶異動原因）。
 * 月結仍然優先：已月結的月份不能確認，也不能異動、請假或銷假。
 */
export interface SnapshotCell extends ConfirmCell {rest_label: string | null; note: string}
export interface ConfirmationState {confirmed: boolean; confirmedAt: string | null; confirmedBy: string | null}
const SNAPSHOT_COLUMNS = "employee_id,work_date,kind,off_mark,shift_type_id,leave_type_id,hours,start_time,end_time,marker,rest_label,note,store_support";
export const monthRange = (month: string) => ({first: month + "-01", last: month + "-31"});

export async function confirmationState(db: D1Database, storeId: number, month: string): Promise<ConfirmationState> {
  const row = await db.prepare("SELECT c.confirmed_at,m.display_name FROM hr_roster_confirmations c LEFT JOIN app_members m ON m.id=c.confirmed_by WHERE c.store_id=? AND c.month=?")
    .bind(storeId, month).first<{confirmed_at: string; display_name: string | null}>();
  return {confirmed: !!row, confirmedAt: row?.confirmed_at ?? null, confirmedBy: row?.display_name ?? null};
}
export async function isRosterConfirmed(db: D1Database, storeId: number, month: string) {
  return !!(await db.prepare("SELECT 1 FROM hr_roster_confirmations WHERE store_id=? AND month=?").bind(storeId, month).first());
}
export async function snapshotCells(db: D1Database, storeId: number, month: string): Promise<SnapshotCell[]> {
  return (await db.prepare("SELECT " + SNAPSHOT_COLUMNS + " FROM hr_roster_confirm_cells WHERE store_id=? AND month=? ORDER BY employee_id,work_date LIMIT 10001")
    .bind(storeId, month).all<SnapshotCell>()).results ?? [];
}
/** Cells of the store in the month as they are now, same columns as the snapshot. */
export async function currentCells(db: D1Database, storeId: number, month: string): Promise<SnapshotCell[]> {
  const {first, last} = monthRange(month);
  return (await db.prepare("SELECT " + SNAPSHOT_COLUMNS + " FROM hr_schedule_days WHERE store_id=? AND work_date BETWEEN ? AND ? ORDER BY employee_id,work_date LIMIT 10001")
    .bind(storeId, first, last).all<SnapshotCell>()).results ?? [];
}
/** "employeeId|date" keys whose current value differs from the confirm snapshot; empty before confirmation. */
export async function changedKeys(db: D1Database, storeId: number, month: string): Promise<string[]> {
  const snapshot = await snapshotCells(db, storeId, month);
  if (!snapshot.length && !(await isRosterConfirmed(db, storeId, month))) return [];
  const {first, last} = monthRange(month);
  return [...changedCellKeys(snapshot, await currentCells(db, storeId, month), first, last)].sort();
}
/** Conditional statement for the write's own batch: aborts it when the month became confirmed in between. */
export function notConfirmedGuard(db: D1Database, storeId: number, month: string): D1PreparedStatement {
  return db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM hr_roster_confirmations WHERE store_id=? AND month=?) THEN json('') ELSE 1 END AS roster_open").bind(storeId, month);
}
export const CONFIRMED_MESSAGE = "班表已確認，請按「班表異動」並填寫異動原因";

export class HrRosterConfirmService {
  constructor(private db: D1Database) {}
  async confirm(storeId: number, month: string, ctx: HrContext) {
    closeMonth(month);
    if (!Number.isSafeInteger(storeId) || storeId <= 0 || !(await this.db.prepare("SELECT id FROM hr_stores WHERE id=?").bind(storeId).first()))
      throw new HrValidationError("storeId", "門市不存在", 404);
    if (await isRosterConfirmed(this.db, storeId, month)) throw new HrValidationError("month", monthLabel(month) + " 班表已確認", 409);
    await new HrRosterService(this.db).assertConfirmable(storeId, month, ctx);
    const {first, last} = monthRange(month);
    // The snapshot is copied inside the same batch that records the confirmation, so it is exactly the roster at that moment.
    const statements = [
      this.db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM hr_roster_confirmations WHERE store_id=? AND month=?) THEN json('') ELSE 1 END").bind(storeId, month),
      this.db.prepare("INSERT INTO hr_roster_confirmations(store_id,month,confirmed_at,confirmed_by) VALUES(?,?,?,?)").bind(storeId, month, ctx.now, ctx.actor),
      this.db.prepare("INSERT INTO hr_roster_confirm_cells(store_id,month," + SNAPSHOT_COLUMNS + ") SELECT store_id,?," + SNAPSHOT_COLUMNS + " FROM hr_schedule_days WHERE store_id=? AND work_date BETWEEN ? AND ?")
        .bind(month, storeId, first, last),
      new AuditService(this.db).prepareRecord({entityType: "hr_roster", entityKey: storeId + "|" + month, action: "hr_roster.confirmed", actorEmployeeId: ctx.actor, requestId: ctx.requestId, after: {storeId, month}})
    ];
    await guardedBatch(this.db, {storeId}, [month], statements);
    const cells = (await this.db.prepare("SELECT COUNT(*) AS n FROM hr_roster_confirm_cells WHERE store_id=? AND month=?").bind(storeId, month).first<{n: number}>())?.n ?? 0;
    return {...(await confirmationState(this.db, storeId, month)), cells};
  }
}

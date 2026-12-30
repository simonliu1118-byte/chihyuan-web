import { AuditService } from "../audit/audit-service";
import { clockMinutes, DEFAULT_SALES_ORDER_SETTINGS, OVERDUE_STEPS, type SalesOrderSettings, type WorkClock } from "../../shared/sales-work-order";
import { FinanceError as SalesOrderError, text } from "../finance/input";

/** 只有一列，每次讀取一列；還沒設定過就是預設值。 */
export async function readSettings(db: D1Database): Promise<{ settings: SalesOrderSettings; revision: number }> {
  const row = await db.prepare("SELECT settings_json,revision FROM sales_order_settings WHERE id=1").first<{ settings_json: string; revision: number }>();
  return row ? { settings: { ...DEFAULT_SALES_ORDER_SETTINGS, ...JSON.parse(row.settings_json) as Partial<SalesOrderSettings> }, revision: row.revision } : { settings: DEFAULT_SALES_ORDER_SETTINGS, revision: 0 };
}

/** 畫面計時要用的工作時間，和從 `from` 到今天的國定假日。 */
export async function readClock(db: D1Database, from: string, now: string, settings?: SalesOrderSettings): Promise<WorkClock> {
  const { workDays, start, end, overdueDays } = settings ?? (await readSettings(db)).settings;
  const rows = (await db.prepare("SELECT date FROM hr_holidays WHERE date BETWEEN ? AND ?")
    .bind(from.slice(0, 10), new Date(Date.parse(now) + 2 * 86400000).toISOString().slice(0, 10)).all<{ date: string }>()).results;
  return { workDays, start, end, overdueDays, holidays: rows.map(row => row.date) };
}

const time = (value: unknown, label: string) => {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new SalesOrderError(label + "不正確");
  return value;
};
const shown = (value: SalesOrderSettings) => ({ workDays: value.workDays.map(day => "日一二三四五六"[day]).join("、"), workTime: `${value.start}～${value.end}`,
  overdueDays: OVERDUE_STEPS.map(step => value.overdueDays[step]).join("／"), documentKind: value.documentKind });

export async function saveSettings(db: D1Database, body: Record<string, unknown>, ctx: { actor: number; now: string; requestId: string }) {
  const old = await readSettings(db);
  if (body.revision !== old.revision) throw new SalesOrderError("設定剛被更新過，請重新整理", "VERSION_CONFLICT", 409);
  const days = body.workDays, overdue = (body.overdueDays ?? {}) as Record<string, unknown>;
  if (!Array.isArray(days) || !days.length || !days.every(day => Number.isInteger(day) && day >= 0 && day <= 6)) throw new SalesOrderError("請至少選一個工作日");
  const start = time(body.start, "上班時間"), end = time(body.end, "下班時間");
  if (clockMinutes(end) - clockMinutes(start) < 60) throw new SalesOrderError("下班時間要比上班時間晚至少一小時");
  if (!OVERDUE_STEPS.every(step => typeof overdue[step] === "number" && overdue[step] >= 0.5 && overdue[step] <= 30)) throw new SalesOrderError("超時天數請填 0.5～30");
  const documentKind = text(body.documentKind, "銷貨單別", 4).normalize("NFKC").toUpperCase();
  if (documentKind && !/^23[A-Z0-9]{1,2}$/.test(documentKind)) throw new SalesOrderError("銷貨單別請填 23 開頭的 3～4 碼");
  const next: SalesOrderSettings = { workDays: [...new Set(days as number[])].sort((a, b) => a - b), start, end,
    overdueDays: Object.fromEntries(OVERDUE_STEPS.map(step => [step, overdue[step]])) as SalesOrderSettings["overdueDays"], documentKind };
  const result = await db.batch([
    db.prepare(`INSERT INTO sales_order_settings(id,settings_json,revision,updated_at,updated_by) VALUES(1,?1,1,?2,?3)
      ON CONFLICT(id) DO UPDATE SET settings_json=?1,revision=revision+1,updated_at=?2,updated_by=?3 WHERE revision=?4`).bind(JSON.stringify(next), ctx.now, ctx.actor, old.revision),
    new AuditService(db).prepareRecord({ entityType: "sales_order_setting", entityKey: "銷售工單設定", action: "sales_order_setting.updated", actorEmployeeId: ctx.actor,
      occurredAt: ctx.now, requestId: ctx.requestId, before: shown(old.settings), after: shown(next) }, { sql: "changes()=1" }),
  ]);
  if (result[0]!.meta.changes !== 1) throw new SalesOrderError("設定剛被更新過，請重新整理", "VERSION_CONFLICT", 409);
  return readSettings(db);
}

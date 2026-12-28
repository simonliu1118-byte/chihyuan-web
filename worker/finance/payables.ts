import { AuditService } from "../audit/audit-service";
import { FINANCE_NOTE_LIMIT, PAYABLE_MARK_LIMIT, PAYMENT_METHODS, type PayableRow, type PaymentMethod } from "../../shared/finance";
import { day, FinanceError, oneOf, text } from "./input";

const METHODS = PAYMENT_METHODS.map(m => m.value);
type Row = { payable_no: string; supplier_no: string; supplier_name: string; document_date: string; invoice_no: string; amount: number };
type MarkRow = Row & { mark: "TAIPEI" | "PLANNED"; method: PaymentMethod | null; paid_date: string | null; note: string; marked_at: string; marked_by_name: string | null };

/** ERP 最新的未付清單，加上人工標記；ERP 已無此單的只留台北代付的標記。 */
export async function readPayables(db: D1Database): Promise<PayableRow[]> {
  const [erp, marks] = await db.batch([
    db.prepare("SELECT * FROM finance_payables"),
    db.prepare("SELECT k.*,(SELECT COALESCE(m.display_name,m.employee_no) FROM app_members m WHERE m.id=k.marked_by) marked_by_name FROM finance_payable_marks k"),
  ]) as [D1Result<Row>, D1Result<MarkRow>];
  const marked = new Map(marks.results.map(row => [row.payable_no, row]));
  const mark = (row: MarkRow | undefined) => row ? { mark: row.mark, method: row.method, paidDate: row.paid_date, note: row.note, amount: row.amount,
    markedAt: row.marked_at, markedBy: row.marked_by_name ?? "" } : null;
  const base = (row: Row) => ({ payableNo: row.payable_no, supplierNo: row.supplier_no, supplierName: row.supplier_name, documentDate: row.document_date,
    invoiceNo: row.invoice_no, amount: row.amount });
  const present = new Set(erp.results.map(row => row.payable_no));
  return [
    ...erp.results.map(row => ({ ...base(row), inErp: true, mark: mark(marked.get(row.payable_no)) })),
    ...marks.results.filter(row => row.mark === "TAIPEI" && !present.has(row.payable_no)).map(row => ({ ...base(row), inErp: false, mark: mark(row) })),
  ].sort((a, b) => a.supplierNo.localeCompare(b.supplierNo) || a.documentDate.localeCompare(b.documentDate) || a.payableNo.localeCompare(b.payableNo));
}

function numbers(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > PAYABLE_MARK_LIMIT) throw new FinanceError(`請選擇應付單（一次最多 ${PAYABLE_MARK_LIMIT} 張）`);
  const out = [...new Set(value.map(no => text(no, "應付單號", 60, true)))];
  return out;
}
type Context = { actor: number; now: string; requestId: string };
const title = (nos: readonly string[]) => nos[0] + (nos.length > 1 ? ` 等 ${nos.length} 張` : "");

/** 標記或修改標記；重新標記會以 ERP 現在的金額為準。ERP 已無此單的只改付款日期、方式與備註。 */
export async function markPayables(db: D1Database, body: Record<string, unknown>, ctx: Context) {
  const nos = numbers(body.payableNos), mark = oneOf(body.mark, ["TAIPEI", "PLANNED"] as const, "標記");
  const method = body.method === null || body.method === undefined || body.method === "" ? null : oneOf(body.method, METHODS, "付款方式");
  if (mark === "PLANNED" && !method) throw new FinanceError("請選擇付款方式");
  const paidDate = mark === "TAIPEI" ? day(body.paidDate, "付款日期") : null, note = text(body.note, "備註", FINANCE_NOTE_LIMIT);
  const list = JSON.stringify(nos);
  const known = await db.prepare(`SELECT COUNT(*) n FROM json_each(?1) j WHERE EXISTS(SELECT 1 FROM finance_payables p WHERE p.payable_no=j.value)
    OR EXISTS(SELECT 1 FROM finance_payable_marks k WHERE k.payable_no=j.value)`).bind(list).first<{ n: number }>();
  if (known?.n !== nos.length) throw new FinanceError("部分應付單已不在 ERP 未付清單，請重新整理", "VERSION_CONFLICT", 409);
  await db.batch([
    db.prepare(`UPDATE finance_payable_marks SET mark=?2,method=?3,paid_date=?4,note=?5,marked_at=?6,marked_by=?7
      WHERE payable_no IN (SELECT value FROM json_each(?1))`).bind(list, mark, method, paidDate, note, ctx.now, ctx.actor),
    db.prepare(`INSERT INTO finance_payable_marks(payable_no,mark,method,paid_date,note,supplier_no,supplier_name,document_date,invoice_no,amount,marked_at,marked_by)
      SELECT p.payable_no,?2,?3,?4,?5,p.supplier_no,p.supplier_name,p.document_date,p.invoice_no,p.amount,?6,?7 FROM finance_payables p
      WHERE p.payable_no IN (SELECT value FROM json_each(?1))
      ON CONFLICT(payable_no) DO UPDATE SET supplier_no=excluded.supplier_no,supplier_name=excluded.supplier_name,
        document_date=excluded.document_date,invoice_no=excluded.invoice_no,amount=excluded.amount`)
      .bind(list, mark, method, paidDate, note, ctx.now, ctx.actor),
    new AuditService(db).prepareRecord({ entityType: "finance_payable", entityKey: title(nos), action: mark === "TAIPEI" ? "finance_payable.taipei_paid" : "finance_payable.planned",
      actorEmployeeId: ctx.actor, requestId: ctx.requestId, occurredAt: ctx.now, after: { payableNos: nos.slice(0, 200).join("、"), method, paidDate, note } }),
  ]);
}

export async function clearPayableMarks(db: D1Database, body: Record<string, unknown>, ctx: Context) {
  const nos = numbers(body.payableNos), list = JSON.stringify(nos);
  await db.batch([
    db.prepare("DELETE FROM finance_payable_marks WHERE payable_no IN (SELECT value FROM json_each(?))").bind(list),
    new AuditService(db).prepareRecord({ entityType: "finance_payable", entityKey: title(nos), action: "finance_payable.unmarked", actorEmployeeId: ctx.actor,
      requestId: ctx.requestId, occurredAt: ctx.now, before: { payableNos: nos.slice(0, 200).join("、") } }, { sql: "changes()>0" }),
  ]);
}

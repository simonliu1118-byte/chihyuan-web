import { compareCustomers, customerListRow, filterCustomers } from "../../shared/customer-list";
import { shortBankName } from "../../shared/bank-names";
import { readSnapshotRows } from "../lists/list-snapshot";
import { bankOptions, branchOptions } from "../hr/hr-bank-directory";
import { AuditService } from "../audit/audit-service";
import { inspectJpeg, JpegUploadError } from "../files/jpeg-upload";
import {
  FINANCE_NOTE_LIMIT, FINANCE_PHOTO_BYTES, FINANCE_PHOTO_SIDE, nextReceiptStatus, PAYMENT_METHODS, RECEIPT_LIST_LIMIT, RECEIPT_OPEN_STATUSES,
  type CheckBank, type DocumentKind, type FinanceBankOption, type FinanceCustomerOption, type PaymentMethod, type ReceiptAction, type ReceiptDetail, type ReceiptList, type ReceiptNotice, type ReceiptStatus,
  checkErpNumbers, differenceOptions, differenceText, RECEIPT_BILL_LIMIT, receiptDifference, splitErpNumbers, type DifferenceAs, type ReceiptBillOption, type SettledBill,
} from "../../shared/finance";
import { erpNumber } from "../../shared/erp-sales-links";
import type { ErpReceivableBill } from "../../shared/erp-item-query";
import { readDocumentKinds } from "./document-kinds";
import { day, FinanceError, oneOf, optionalDay, text } from "./input";

/** 目前這個人能做什麼：submit＝收款通知、reconcile＝對帳、receivable＝看得到未收款。 */
export interface ReceiptViewer { id: number; submit: boolean; reconcile: boolean; receivable: boolean }
interface Context { viewer: ReceiptViewer; now: string; requestId: string }
type Row = {
  id: number; customer_id: number | null; customer_no: string; customer_name: string; method: PaymentMethod; amount: number; received_date: string;
  account_tail: string; check_no: string; bank: string; bank_code: string; branch_code: string; branch: string; due_date: string | null; bill_no: string; receipt_no: string; note: string; status: ReceiptStatus;
  attention: "REMINDED" | "REPLIED" | null; owner_unread: number; photo_id: string | null; created_at: string; created_by: number; revision: number;
  created_by_name: string | null; customer_unpaid: number | null;
  bills_json: string | null; difference_as: DifferenceAs | null; erp_check: "WAIT" | "OVERDUE" | null; erp_left: number | null;
  bounce_count: number; replaces_id: number | null; old_check_no: string | null; old_receipt_no: string | null; new_id: number | null; new_method: PaymentMethod | null;
};
const SELECT = `SELECT n.*,COALESCE(m.display_name,m.employee_no) created_by_name,r.unpaid customer_unpaid,
    o.check_no old_check_no,o.receipt_no old_receipt_no,p.id new_id,p.method new_method FROM finance_receipt_notices n
  LEFT JOIN app_members m ON m.id=n.created_by LEFT JOIN finance_receivables r ON r.customer_code=n.customer_no AND n.customer_no<>''
  LEFT JOIN finance_receipt_notices o ON o.id=n.replaces_id LEFT JOIN finance_receipt_notices p ON p.replaces_id=n.id AND p.status<>'WITHDRAWN'`;
const OPEN = RECEIPT_OPEN_STATUSES.map(status => `'${status}'`).join(",");
/** 還要處理：狀態還沒走完，對帳後 ERP 還沒沖帳，或差額還沒決定。 */
const TODO = `(n.status IN (${OPEN}) OR n.erp_check='OVERDUE' OR n.difference_as='OPEN')`;
const METHODS = PAYMENT_METHODS.map(m => m.value);
const ACTIONS = ["remind", "reply", "reconcile", "difference", "clear", "bounce", "represent", "close", "undo", "withdraw"] as const satisfies readonly ReceiptAction[];
const REPLACED: Record<PaymentMethod, string> = { CHECK: "換票，另開新的收款通知", TRANSFER: "改匯款，另開新的收款通知", CASH: "改現金，另開新的收款通知" };
const photoKey = (id: string) => `finance/receipts/${id}.jpg`;
const missing = () => new FinanceError("找不到這筆收款通知", "NOT_FOUND", 404);
const conflict = () => new FinanceError("這筆通知剛被更新過，請重新整理", "VERSION_CONFLICT", 409);

const view = (row: Row, viewer: ReceiptViewer): ReceiptNotice => ({
  id: row.id, customerId: row.customer_id, customerNo: row.customer_no, customerName: row.customer_name, method: row.method, amount: row.amount,
  receivedDate: row.received_date, accountTail: row.account_tail, checkNo: row.check_no, bankCode: row.bank_code, bank: row.bank, branchCode: row.branch_code, branch: row.branch, dueDate: row.due_date, billNo: row.bill_no, receiptNo: row.receipt_no,
  note: row.note, status: row.status, attention: row.attention, unread: row.created_by === viewer.id && row.owner_unread === 1, photoId: row.photo_id,
  createdAt: row.created_at, createdBy: row.created_by, createdByName: row.created_by_name ?? "", mine: row.created_by === viewer.id, revision: row.revision,
  bills: row.bills_json ? JSON.parse(row.bills_json) as SettledBill[] : [], differenceAs: row.difference_as, unsettled: row.erp_check === "OVERDUE" ? row.erp_left : null,
  bounceCount: row.bounce_count, replaces: row.replaces_id === null ? null : { id: row.replaces_id, checkNo: row.old_check_no ?? "", receiptNo: row.old_receipt_no ?? "" },
  replacedBy: row.new_id === null ? null : { id: row.new_id, method: row.new_method! },
  customerUnpaid: viewer.receivable ? row.customer_unpaid : null,
});

/** 業務只看自己的，有對帳權限的看全部。 */
export async function listReceipts(db: D1Database, viewer: ReceiptViewer, scope: string | null, from: string | null, to: string | null): Promise<ReceiptList> {
  const where = ["(?1=1 OR n.created_by=?2)", "(?3 IS NULL OR n.received_date>=?3)", "(?4 IS NULL OR n.received_date<=?4)"];
  if (scope === "open") where.push(TODO);
  else if (scope === "done") where.push(`n.status NOT IN (${OPEN}) AND n.erp_check IS NOT 'OVERDUE' AND n.difference_as IS NOT 'OPEN'`);
  const rows = (await db.prepare(`${SELECT} WHERE ${where.join(" AND ")} ORDER BY n.received_date DESC,n.id DESC LIMIT ${RECEIPT_LIST_LIMIT + 1}`)
    .bind(viewer.reconcile ? 1 : 0, viewer.id, from, to).all<Row>()).results;
  return { rows: rows.slice(0, RECEIPT_LIST_LIMIT).map(row => view(row, viewer)), more: rows.length > RECEIPT_LIST_LIMIT };
}
async function find(db: D1Database, viewer: ReceiptViewer, id: number): Promise<Row> {
  const row = await db.prepare(`${SELECT} WHERE n.id=?`).bind(id).first<Row>();
  if (!row || !viewer.reconcile && row.created_by !== viewer.id) throw missing();
  return row;
}
export async function readReceipt(db: D1Database, viewer: ReceiptViewer, id: number): Promise<ReceiptDetail> {
  const row = await find(db, viewer, id);
  const events = (await db.prepare(`SELECT e.id,e.action,e.status_to,e.body,e.occurred_at,COALESCE(m.display_name,m.employee_no) name FROM finance_receipt_events e
    LEFT JOIN app_members m ON m.id=e.member_id WHERE e.notice_id=? ORDER BY e.id`).bind(id)
    .all<{ id: number; action: string; status_to: ReceiptStatus; body: string; occurred_at: string; name: string | null }>()).results;
  return { ...view(row, viewer), events: events.map(e => ({ id: e.id, action: e.action, statusTo: e.status_to, body: e.body, by: e.name ?? "", at: e.occurred_at })) };
}
export async function seenReceipt(db: D1Database, viewer: ReceiptViewer, id: number) {
  await db.prepare("UPDATE finance_receipt_notices SET owner_unread=0 WHERE id=? AND created_by=? AND owner_unread=1").bind(id, viewer.id).run();
}

/** 查整理好的客戶清單，不掃整張客戶表；只回傳編號、簡稱與上次票據的銀行。 */
export async function searchCustomers(db: D1Database, query: string, now: string): Promise<FinanceCustomerOption[]> {
  const q = text(query, "搜尋文字", 60);
  if (!q) return [];
  const all = (await readSnapshotRows(db, "customers", now)).map(customerListRow);
  const rows = filterCustomers(all, { q, categoryIds: [], regionIds: [], statusIds: [], ownerIds: [], erpDeleted: false, hasCode: "all" }).sort(compareCustomers).slice(0, 20);
  if (!rows.length) return [];
  const banks = (await db.prepare(`SELECT j.value id,(SELECT json_object('bankCode',n.bank_code,'bank',n.bank,'branchCode',n.branch_code,'branch',n.branch) FROM finance_receipt_notices n
      WHERE n.customer_id=j.value AND n.method='CHECK' AND n.bank<>'' AND n.status<>'WITHDRAWN' ORDER BY n.id DESC LIMIT 1) bank FROM json_each(?) j`)
    .bind(JSON.stringify(rows.map(row => row.id))).all<{ id: number; bank: string | null }>()).results;
  const last = new Map(banks.map(row => [row.id, row.bank ? JSON.parse(row.bank) as CheckBank : null]));
  return rows.map(row => ({ id: row.id, customerNo: row.customerNo, shortName: row.shortName, lastBank: last.get(row.id) ?? null }));
}

/** 官方銀行清單（和薪資共用），名稱用簡稱。 */
export async function searchBanks(db: D1Database): Promise<FinanceBankOption[]> {
  return (await bankOptions(db)).map(bank => ({ code: bank.code, name: shortBankName(bank.code, bank.name), fullName: bank.name }));
}
async function officialBank(db: D1Database, code: string, name: string) {
  const bank = (await searchBanks(db)).find(option => option.code === code && option.name === name);
  if (!bank) throw new FinanceError("請從清單選擇銀行");
  return bank;
}
export async function searchBranches(db: D1Database, code: string, name: string): Promise<FinanceBankOption[]> {
  return branchOptions(db, code, (await officialBank(db, code, name)).fullName!);
}
/** 有代碼的要對得上清單；沒有代碼是清單還沒下載時手動輸入，或舊資料。 */
async function checkBank(db: D1Database, body: Record<string, unknown>): Promise<CheckBank> {
  const bankCode = text(body.bankCode, "銀行代碼", 3), bank = text(body.bank, "銀行", 60), branchCode = text(body.branchCode, "分行代碼", 4), branch = text(body.branch, "分行", 60);
  if (!bank) return { bankCode: "", bank: "", branchCode: "", branch: "" };
  if (!bankCode) return { bankCode: "", bank, branchCode: "", branch };
  const official = await officialBank(db, bankCode, bank);
  if (!branchCode) return { bankCode, bank, branchCode: "", branch: "" };
  const row = await db.prepare("SELECT branch_name FROM hr_bank_directory WHERE bank_code=? AND branch_code=? AND bank_name=?").bind(bankCode, branchCode, official.fullName!).first<{ branch_name: string }>();
  if (!row) throw new FinanceError("請從清單選擇分行");
  return { bankCode, bank, branchCode, branch: row.branch_name };
}

async function fields(db: D1Database, body: Record<string, unknown>) {
  const customer = Number.isSafeInteger(body.customerId) ? await db.prepare("SELECT id,customer_no,short_name FROM customers WHERE id=?").bind(body.customerId)
    .first<{ id: number; customer_no: string | null; short_name: string }>() : null;
  if (!customer) throw new FinanceError("請選擇客戶");
  const method = oneOf(body.method, METHODS, "付款方式"), amount = body.amount;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 1 || amount > 999_999_999) throw new FinanceError("金額請填 1 以上的整數");
  const tail = method === "TRANSFER" ? text(body.accountTail, "帳號末五碼", 5) : "";
  if (tail && !/^\d{5}$/.test(tail)) throw new FinanceError("帳號末五碼請填 5 個數字");
  const check = method === "CHECK";
  return { customerId: customer.id, customerNo: customer.customer_no ?? "", customerName: customer.short_name, method, amount,
    receivedDate: day(body.receivedDate, method === "TRANSFER" ? "匯款日期" : "收款日期"), accountTail: tail,
    checkNo: check ? text(body.checkNo, "支票號碼", 40, true) : "", ...await checkBank(db, check ? body : {}),
    dueDate: check ? day(body.dueDate, "到期日") : null, note: text(body.note, "備註", FINANCE_NOTE_LIMIT) };
}
async function photo(value: unknown) {
  if (!value || typeof value === "string") return null;
  const file = value as { type: string; arrayBuffer(): Promise<ArrayBuffer> }, bytes = new Uint8Array(await file.arrayBuffer());
  try { inspectJpeg(bytes, file.type || null, FINANCE_PHOTO_BYTES, FINANCE_PHOTO_SIDE); }
  catch (error) { if (error instanceof JpegUploadError) throw new FinanceError(error.message); throw error; }
  return bytes;
}
/** 表單一律是 multipart：`payload` 是 JSON，`photo` 是選填的 JPEG。 */
export async function readReceiptForm(request: Request) {
  if (Number(request.headers.get("content-length")) > FINANCE_PHOTO_BYTES + 65536) throw new FinanceError("照片超過大小限制", "PAYLOAD_TOO_LARGE", 413);
  let form: FormData, body: unknown;
  try { form = await request.formData(); body = JSON.parse(String(form.get("payload") ?? "")); } catch { throw new FinanceError("通知內容不正確"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new FinanceError("通知內容不正確");
  return { body: body as Record<string, unknown>, photo: await photo(form.get("photo")) };
}
/** 先存照片再寫資料庫；資料庫沒寫成就把照片刪掉。 */
async function withPhoto(bucket: R2Bucket | undefined, bytes: Uint8Array | null, write: (photoId: string | null) => Promise<void>) {
  if (!bytes) return write(null);
  if (!bucket) throw new FinanceError("照片儲存尚未設定", "STORAGE_UNAVAILABLE", 503);
  const id = crypto.randomUUID();
  await bucket.put(photoKey(id), bytes, { httpMetadata: { contentType: "image/jpeg" } });
  try { await write(id); } catch (error) { await bucket.delete(photoKey(id)); throw error; }
}
const audited = (f: Awaited<ReturnType<typeof fields>>) => ({ customerId: f.customerId, method: f.method, amount: f.amount, receivedDate: f.receivedDate, accountTail: f.accountTail,
  checkNo: f.checkNo, bank: f.bank, branch: f.branch, dueDate: f.dueDate, note: f.note });

/** 補收跳票：填原票的業務，或會計，才能替它開新的通知。 */
async function bouncedOriginal(db: D1Database, value: unknown, ctx: Context): Promise<Row | null> {
  if (value === undefined || value === null) return null;
  const { id, revision } = value as { id?: unknown; revision?: unknown };
  if (!Number.isSafeInteger(id)) throw missing();
  const old = await find(db, ctx.viewer, id as number);
  if (!ctx.viewer.reconcile && !(ctx.viewer.submit && old.created_by === ctx.viewer.id)) throw missing();
  if (old.revision !== revision) throw conflict();
  if (old.status !== "BOUNCED") throw new FinanceError("這張票據目前不是跳票狀態", "RECEIPT_STATE", 409);
  return old;
}

/** 補收跳票時，同一批把原票結案並連在一起；新通知仍屬於原本的業務。 */
export async function createReceipt(db: D1Database, bucket: R2Bucket | undefined, input: Awaited<ReturnType<typeof readReceiptForm>>, ctx: Context) {
  const old = await bouncedOriginal(db, input.body.replaces, ctx), owner = old?.created_by ?? ctx.viewer.id;
  if (!old && !ctx.viewer.submit) throw new FinanceError("沒有收款通知權限", "ACCESS_DENIED", 403);
  const f = await fields(db, old ? { ...input.body, customerId: old.customer_id } : input.body);
  if (input.body.confirmDuplicate !== true) {
    const same = await db.prepare(`SELECT received_date FROM finance_receipt_notices WHERE customer_no=?1 AND customer_name=?2 AND amount=?3 AND status<>'WITHDRAWN' AND id<>?5
      AND abs(julianday(received_date)-julianday(?4))<=7 ORDER BY id DESC LIMIT 1`).bind(f.customerNo, f.customerName, f.amount, f.receivedDate, old?.id ?? 0).first<{ received_date: string }>();
    if (same) throw new FinanceError(`${same.received_date.replaceAll("-", "/")} 已有同一客戶、同金額的收款通知`, "RECEIPT_DUPLICATE", 409);
  }
  let id = 0;
  await withPhoto(bucket, input.photo, async photoId => {
    const closing = old ? [
      db.prepare("UPDATE finance_receipt_notices SET status='CLOSED',attention=NULL,owner_unread=0,updated_at=?1,revision=revision+1 WHERE id=?2 AND revision=?3 AND status='BOUNCED'").bind(ctx.now, old.id, old.revision),
      db.prepare("INSERT INTO finance_receipt_events(notice_id,action,status_to,body,member_id,occurred_at) SELECT ?1,'close','CLOSED',?2,?3,?4 WHERE changes()=1")
        .bind(old.id, REPLACED[f.method], ctx.viewer.id, ctx.now),
      new AuditService(db).prepareRecord({ entityType: "finance_receipt", entityKey: String(old.id), action: "finance_receipt.close", actorEmployeeId: ctx.viewer.id, occurredAt: ctx.now,
        requestId: ctx.requestId, statusFrom: "BOUNCED", statusTo: "CLOSED", after: { message: REPLACED[f.method] } }, { sql: "changes()=1" }),
    ] : [];
    const result = await db.batch<{ id: number }>([...closing,
      db.prepare(`INSERT INTO finance_receipt_notices(customer_id,customer_no,customer_name,method,amount,received_date,account_tail,check_no,bank,due_date,note,photo_id,created_at,created_by,updated_at,bank_code,branch_code,branch,replaces_id)
        SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?13,?15,?16,?17,?18 WHERE ?18 IS NULL OR changes()=1 RETURNING id`)
        .bind(f.customerId, f.customerNo, f.customerName, f.method, f.amount, f.receivedDate, f.accountTail, f.checkNo, f.bank, f.dueDate, f.note, photoId, ctx.now, owner, f.bankCode, f.branchCode, f.branch, old?.id ?? null),
      db.prepare("INSERT INTO finance_receipt_events(notice_id,action,status_to,member_id,occurred_at) SELECT last_insert_rowid(),'create','PENDING',?1,?2 WHERE changes()=1").bind(ctx.viewer.id, ctx.now),
    ]);
    const made = result[closing.length].results[0];
    if (!made) throw conflict();
    id = made.id;
  });
  await new AuditService(db).record({ entityType: "finance_receipt", entityKey: String(id), action: "finance_receipt.created", actorEmployeeId: ctx.viewer.id,
    occurredAt: ctx.now, requestId: ctx.requestId, statusTo: "PENDING", after: audited(f) });
  return id;
}

/** 只有填寫的業務能改，而且只能在對帳前。提醒過的改完視同已回覆。 */
export async function editReceipt(db: D1Database, bucket: R2Bucket | undefined, id: number, input: Awaited<ReturnType<typeof readReceiptForm>>, ctx: Context) {
  const old = await find(db, ctx.viewer, id);
  if (old.created_by !== ctx.viewer.id) throw new FinanceError("只能修改自己的收款通知", "ACCESS_DENIED", 403);
  if (old.revision !== input.body.revision) throw conflict();
  if (old.status !== "PENDING") throw new FinanceError("已對帳的通知不能修改", "RECEIPT_STATE", 409);
  const f = await fields(db, input.body), drop = input.photo !== null || input.body.removePhoto === true;
  await withPhoto(bucket, input.photo, async photoId => {
    const result = await db.batch([
      db.prepare(`UPDATE finance_receipt_notices SET customer_id=?1,customer_no=?2,customer_name=?3,method=?4,amount=?5,received_date=?6,account_tail=?7,check_no=?8,bank=?9,bank_code=?17,branch_code=?18,branch=?19,due_date=?10,
        note=?11,photo_id=CASE WHEN ?12=1 THEN ?13 ELSE photo_id END,updated_at=?14,revision=revision+1,owner_unread=0,
        attention=CASE WHEN attention='REMINDED' THEN 'REPLIED' ELSE attention END WHERE id=?15 AND revision=?16 AND status='PENDING'`)
        .bind(f.customerId, f.customerNo, f.customerName, f.method, f.amount, f.receivedDate, f.accountTail, f.checkNo, f.bank, f.dueDate, f.note, drop ? 1 : 0, photoId, ctx.now, id, old.revision, f.bankCode, f.branchCode, f.branch),
      db.prepare("INSERT INTO finance_receipt_events(notice_id,action,status_to,member_id,occurred_at) SELECT ?1,'edit','PENDING',?2,?3 WHERE changes()=1").bind(id, ctx.viewer.id, ctx.now),
      new AuditService(db).prepareRecord({ entityType: "finance_receipt", entityKey: String(id), action: "finance_receipt.updated", actorEmployeeId: ctx.viewer.id, occurredAt: ctx.now,
        requestId: ctx.requestId, before: { customerId: old.customer_id, method: old.method, amount: old.amount, receivedDate: old.received_date, accountTail: old.account_tail,
          checkNo: old.check_no, bank: old.bank, branch: old.branch, dueDate: old.due_date, note: old.note }, after: audited(f) }, { sql: "changes()=1" }),
    ]);
    if (result[0].meta.changes !== 1) throw conflict();
  });
  if (drop && old.photo_id && bucket) await bucket.delete(photoKey(old.photo_id)).catch(() => undefined);
}

/** 對帳時可以勾的結帳單；只讀這位客戶一列。 */
export async function receiptBills(db: D1Database, viewer: ReceiptViewer, id: number): Promise<ReceiptBillOption[]> {
  return customerBills(db, (await find(db, viewer, id)).customer_no);
}
async function customerBills(db: D1Database, customerNo: string): Promise<ReceiptBillOption[]> {
  const row = customerNo ? await db.prepare("SELECT bills_json FROM finance_receivables WHERE customer_code=?").bind(customerNo).first<{ bills_json: string }>() : null;
  return row ? (JSON.parse(row.bills_json) as ErpReceivableBill[]).map(bill => ({ no: bill.billNo, unpaid: erpNumber(bill.unpaid), date: bill.date, invoiceNo: bill.invoiceNo })) : [];
}
/** 沒選就是 OPEN，掛在待處理等會計決定。 */
const handling = (value: unknown, difference: number): DifferenceAs => value === null || value === undefined || value === "" ? "OPEN"
  : oneOf(value, differenceOptions(difference).map(option => option.value), difference > 0 ? "溢收的處理方式" : "少收的處理方式");
/** 勾選的結帳單與差額處理方式。之前填過、已經不在未收款的單號保留。 */
async function settlement(db: D1Database, body: Record<string, unknown>, old: Row) {
  const picked = body.bills;
  if (!Array.isArray(picked) || picked.length > RECEIPT_BILL_LIMIT || !picked.every(no => typeof no === "string")) throw new FinanceError(`請重新整理後再對帳（結帳單一次最多 ${RECEIPT_BILL_LIMIT} 張）`);
  const options = await customerBills(db, old.customer_no), wanted = new Set(picked as string[]);
  const bills = options.filter(bill => wanted.has(bill.no)).map(({ no, unpaid }) => ({ no, unpaid }));
  if (bills.length !== wanted.size) throw new FinanceError("有結帳單已經不在 ERP 未收款，請重新整理", "VERSION_CONFLICT", 409);
  const difference = receiptDifference(old.amount, bills);
  return { bills, difference, as: difference ? handling(body.differenceAs, difference) : null,
    billNo: [...splitErpNumbers(old.bill_no).filter(no => !options.some(bill => bill.no === no)), ...bills.map(bill => bill.no)].join("、") };
}
/** 原值不重新檢查。 */
function erpNumbers(value: unknown, old: string, label: string, kinds: readonly string[]) {
  if (value === undefined || value === old) return old;
  // 原本就有的單號，單別後來停用也照樣留著。
  try { return checkErpNumbers(text(value, label, 300), label, [...kinds, ...splitErpNumbers(old).map(number => number.split("-")[0])]); }
  catch (error) { if (error instanceof FinanceError) throw error; throw new FinanceError((error as Error).message); }
}
export async function actOnReceipt(db: D1Database, id: number, body: Record<string, unknown>, ctx: Context) {
  const action = oneOf(body.action, ACTIONS, "操作"), old = await find(db, ctx.viewer, id), mine = old.created_by === ctx.viewer.id;
  const owner = action === "reply" || action === "withdraw";
  if (owner ? !mine : !ctx.viewer.reconcile) throw new FinanceError(owner ? "只有填寫這筆通知的人可以操作" : "沒有對帳權限", "ACCESS_DENIED", 403);
  if (old.revision !== body.revision) throw conflict();
  const status = nextReceiptStatus(action, old.status, old.method, old.bounce_count);
  if (!status) throw new FinanceError("目前的狀態不能做這個操作", "RECEIPT_STATE", 409);
  if (action === "undo" && old.new_id !== null) throw new FinanceError("這張跳票已改用另一筆通知補收，請先撤回那一筆", "RECEIPT_STATE", 409);
  const required = action === "remind" ? "提醒內容" : action === "reply" ? "回覆內容" : action === "close" ? "處理結果" : null;
  const typed = text(body.note, required ?? "說明", FINANCE_NOTE_LIMIT, required !== null);
  const dueDate = action === "represent" ? day(body.dueDate, "提示日期") : old.due_date;
  const message = action === "represent" ? [`提示日期 ${dueDate!.replaceAll("-", "/")}`, typed].filter(Boolean).join("　").slice(0, FINANCE_NOTE_LIMIT) : typed;
  const bounces = old.bounce_count + (action === "bounce" ? 1 : action === "undo" && old.status === "BOUNCED" ? -1 : 0);
  const kinds = action === "reconcile" ? await readDocumentKinds(db) : null, settled = action === "reconcile" ? await settlement(db, body, old) : null;
  const usable = (list: DocumentKind[]) => list.filter(kind => kind.isActive).map(kind => kind.code);
  const numbers = kinds ? { billNo: settled!.billNo, receiptNo: erpNumbers(body.receiptNo, old.receipt_no, "收款單號", usable(kinds.receipt)) } : null;
  if (numbers && !numbers.receiptNo) throw new FinanceError("請填寫收款單號");
  // 處理差額：扣匯費、折讓要等 ERP 沖掉，所以重新等下一次更新。
  const saved = view(old, ctx.viewer), oldGap = receiptDifference(old.amount, saved.bills), decided = action === "difference" ? handling(body.differenceAs, oldGap) : null;
  if (action === "difference" && old.difference_as !== "OPEN") throw new FinanceError("這筆的差額已經處理過了", "RECEIPT_STATE", 409);
  if (decided === "OPEN") throw new FinanceError("請選擇處理方式");
  // 兌現不影響沖帳檢查；跳票、回上一步要重新對帳，就不再檢查。
  const keep = action !== "bounce" && action !== "undo";
  const check = settled ? { bills: settled.bills.length ? JSON.stringify(settled.bills) : null, as: settled.as, state: settled.bills.length ? "WAIT" : null, left: null }
    : { bills: old.bills_json, as: decided ?? (keep ? old.difference_as : null), state: decided === "DEDUCT" ? "WAIT" : keep ? old.erp_check : null, left: keep ? old.erp_left : null };
  const changed = numbers && (numbers.billNo !== old.bill_no || numbers.receiptNo !== old.receipt_no);
  const attention = action === "remind" ? "REMINDED" : action === "reply" ? "REPLIED" : action === "undo" ? old.attention : null;
  const unread = action === "remind" || action === "bounce" ? 1 : owner ? 0 : old.owner_unread;
  const difference = settled?.difference ? { difference: differenceText(settled.difference, settled.as) } : decided ? { difference: differenceText(oldGap, decided) } : null;
  const result = await db.batch([
    db.prepare(`UPDATE finance_receipt_notices SET status=?1,attention=?2,owner_unread=?3,updated_at=?4,revision=revision+1,bill_no=?7,receipt_no=?8,due_date=?9,bounce_count=?10,
      bills_json=?11,difference_as=?12,erp_check=?13,erp_left=?14 WHERE id=?5 AND revision=?6`)
      .bind(status, attention, unread, ctx.now, id, old.revision, numbers?.billNo ?? old.bill_no, numbers?.receiptNo ?? old.receipt_no, dueDate, bounces, check.bills, check.as, check.state, check.left),
    db.prepare("INSERT INTO finance_receipt_events(notice_id,action,status_to,body,member_id,occurred_at) SELECT ?1,?2,?3,?4,?5,?6 WHERE changes()=1")
      .bind(id, action, status, [difference?.difference, message].filter(Boolean).join("　").slice(0, FINANCE_NOTE_LIMIT), ctx.viewer.id, ctx.now),
    new AuditService(db).prepareRecord({ entityType: "finance_receipt", entityKey: String(id), action: "finance_receipt." + action, actorEmployeeId: ctx.viewer.id, occurredAt: ctx.now,
      requestId: ctx.requestId, statusFrom: old.status, statusTo: status,
      before: changed ? { billNo: old.bill_no, receiptNo: old.receipt_no } : action === "represent" ? { dueDate: old.due_date } : null, after: action === "represent" ? { dueDate, ...(typed ? { message: typed } : {}) } : message || changed || difference ? { ...(message ? { message } : {}), ...(changed ? numbers : {}), ...difference } : null }, { sql: "changes()=1" }),
    // 撤回補收的通知，原本那張跳票要回來等處理。
    ...(action === "withdraw" && old.replaces_id !== null ? [
      db.prepare("UPDATE finance_receipt_notices SET status='BOUNCED',updated_at=?1,revision=revision+1 WHERE id=?2 AND status='CLOSED' AND changes()=1").bind(ctx.now, old.replaces_id),
      db.prepare("INSERT INTO finance_receipt_events(notice_id,action,status_to,body,member_id,occurred_at) SELECT ?1,'undo','BOUNCED','補收的通知已撤回',?2,?3 WHERE changes()=1").bind(old.replaces_id, ctx.viewer.id, ctx.now),
      new AuditService(db).prepareRecord({ entityType: "finance_receipt", entityKey: String(old.replaces_id), action: "finance_receipt.undo", actorEmployeeId: ctx.viewer.id, occurredAt: ctx.now,
        requestId: ctx.requestId, statusFrom: "CLOSED", statusTo: "BOUNCED", after: { message: "補收的通知已撤回" } }, { sql: "changes()=1" }),
    ] : []),
  ]);
  if (result[0].meta.changes !== 1) throw conflict();
}

export async function receiptPhoto(db: D1Database, bucket: R2Bucket | undefined, viewer: ReceiptViewer, id: number): Promise<Response> {
  const row = await find(db, viewer, id), blob = row.photo_id && bucket ? await bucket.get(photoKey(row.photo_id)) : null;
  if (!blob) throw new FinanceError("照片不存在", "NOT_FOUND", 404);
  return new Response(blob.body, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=300", "x-content-type-options": "nosniff" } });
}

/** 鈴鐺：會計看待對帳、到期票據、跳票；業務看會計的提醒與跳票。 */
export interface FinancePending { reconcile: number; replied: number; due: number; bounced: number; unsettled: number; difference: number; mine: string[] }
export async function financePending(db: D1Database, memberId: number, reconcile: boolean, submit: boolean, day: string): Promise<FinancePending> {
  const all = reconcile ? await db.prepare(`SELECT COALESCE(SUM(status='PENDING'),0) reconcile,COALESCE(SUM(attention='REPLIED'),0) replied,
      COALESCE(SUM(status='AWAITING' AND due_date<=date(?1,'+1 day')),0) due,COALESCE(SUM(status='BOUNCED'),0) bounced,
      (SELECT COUNT(*) FROM finance_receipt_notices WHERE erp_check='OVERDUE') unsettled,
      (SELECT COUNT(*) FROM finance_receipt_notices WHERE difference_as='OPEN' AND status<>'AWAITING') difference
    FROM finance_receipt_notices WHERE status IN (${OPEN})`).bind(day).first<Omit<FinancePending, "mine">>() : null;
  const mine = submit ? (await db.prepare("SELECT customer_name FROM finance_receipt_notices WHERE created_by=? AND owner_unread=1 ORDER BY id LIMIT 50")
    .bind(memberId).all<{ customer_name: string }>()).results.map(row => row.customer_name) : [];
  return { reconcile: all?.reconcile ?? 0, replied: all?.replied ?? 0, due: all?.due ?? 0, bounced: all?.bounced ?? 0, unsettled: all?.unsettled ?? 0, difference: all?.difference ?? 0, mine };
}
export { optionalDay };

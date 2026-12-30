import type { ErpSalesOrder } from "./erp-item-query";
import { erpNumber } from "./erp-sales-links";
import { parseErpOrderNo } from "./erp-name-search";

/**
 * 銷售工單（使用者 2026-12-29～30）：業務打單 → 內勤進 ERP、填回單號 → 讀回單價金額 → 業務確認價格 → 列印 → 撿貨 → 出貨。
 * 前後端共用的狀態、進度、計時與比對規則都在這裡。
 */
export const SALES_ORDER_STATUSES = ["waiting", "problem", "pricing", "price_fix", "cancelling", "printing", "picking", "ready", "shipped", "sent", "voided"] as const;
export type SalesOrderStatus = (typeof SALES_ORDER_STATUSES)[number];
export const SALES_ORDER_STATUS_LABELS: Readonly<Record<SalesOrderStatus, string>> = {
  waiting: "待輸入", problem: "待處理", pricing: "待核價", price_fix: "待改價", cancelling: "待作廢",
  printing: "待列印", picking: "撿貨中", ready: "可出貨", shipped: "已出貨", sent: "已寄出", voided: "已作廢",
};
export const isFinished = (status: SalesOrderStatus) => status === "shipped" || status === "sent" || status === "voided";

/** 進度條固定六步；每一步固定一個顏色，狀態標籤用同一組顏色。 */
export const SALES_ORDER_STEPS = [
  { key: "submit", label: "送出", color: "#2f6fde" }, { key: "erp", label: "ERP", color: "#2f6fde" }, { key: "price", label: "核價", color: "#d9363e" },
  { key: "print", label: "列印", color: "#f07c1c" }, { key: "pick", label: "撿貨", color: "#e8bd00" }, { key: "ship", label: "出貨", color: "#2f9e5b" },
] as const;
const STEP_OF: Readonly<Record<SalesOrderStatus, number | null>> = {
  waiting: 1, problem: 1, pricing: 2, price_fix: 2, cancelling: null, printing: 3, picking: 4, ready: 5, shipped: 5, sent: 5, voided: null,
};
export const statusColor = (status: SalesOrderStatus): string | null => status === "problem" || status === "cancelling" ? "#d9363e"
  : STEP_OF[status] === null ? null : SALES_ORDER_STEPS[STEP_OF[status]!]!.color;

export type InvoiceKind = "GENERAL" | "TAX_ID" | "NONE";
export const INVOICE_KINDS: readonly { value: InvoiceKind; label: string }[] = [{ value: "GENERAL", label: "開一般" }, { value: "TAX_ID", label: "開統編" }, { value: "NONE", label: "不開" }];
export const invoiceLabel = (kind: InvoiceKind) => INVOICE_KINDS.find(row => row.value === kind)?.label ?? kind;

export const SALES_ORDER_MAX_LINES = 60;
export const SALES_ORDER_NOTE_LIMIT = 200;
export const SALES_ORDER_REASON_LIMIT = 200;
/** 完成（已出貨、已寄出、已作廢）幾天後清掉原始內容。 */
export const SALES_ORDER_CONTENT_DAYS = 10;

/** 業務打的一列；price 空白＝由 ERP 帶入。stock 是送出當時的庫存（換算成這一列的單位），null＝沒有庫存資料。 */
export interface SalesOrderLine { itemNo: string; name: string; quantity: number; gift: number; unit: string; price: number | null; stock: number | null; short: boolean }
export type SalesOrderLineInput = Pick<SalesOrderLine, "itemNo" | "quantity" | "gift" | "unit" | "price">;
export interface SalesOrderInput {
  customerId: number; documentDate: string | null; invoiceKind: InvoiceKind; hidePrice: boolean; note: string; lines: SalesOrderLineInput[];
}
export interface SalesOrderStage { s: SalesOrderStatus; at: string; by: number | null }
/** 業務要求改的單價；line 是讀回單據的第幾列（從 0 起）。 */
export interface PriceRequest { line: number; itemCode: string; from: number; to: number }
export type SalesOrderProblem = "READ_FAILED" | "NOT_FOUND" | "CUSTOMER" | "LINES" | "PRICE";

export interface SalesOrderSummary {
  id: number; customerNo: string; customerName: string; ownerId: number; ownerName: string; status: SalesOrderStatus; erpNo: string | null;
  documentDate: string | null; createdAt: string; finishedAt: string | null; stockShort: boolean; invoiceKind: InvoiceKind; hidePrice: boolean;
  note: string; problemCode: SalesOrderProblem | null; problemText: string; cancelReason: string; reading: boolean; stages: SalesOrderStage[]; revision: number;
  /** 讀回的合計（ERP 顯示的字串）；還沒讀回是空字串。 */ total: string; /** 讀回單據的日期。 */ erpDate: string; /** 第一個品名與品項數；內容已清空是空字串和 0。 */ firstItem: string; lineCount: number;
  priceRequests: PriceRequest[];
}
export interface SalesOrderDetail extends SalesOrderSummary {
  /** null＝已超過保留天數，原始內容已清空。 */ lines: SalesOrderLine[] | null;
  erp: ErpSalesOrder | null; customerId: number; priceTax: string; createdById: number; createdByName: string; people: Record<number, string>; clock: WorkClock; /** 看的人現在能做的操作。 */ actions: (SalesOrderAction | "edit")[];
}
export interface SalesOrderListPage { rows: SalesOrderSummary[]; nextCursor: string | null; clock: WorkClock; /** 搜尋只往回找到這一天（沒有給期間時）。 */ searchedFrom: string | null }
export interface SalesOrderDesk { rows: SalesOrderSummary[]; clock: WorkClock; documentKind: string }
export interface SalesOrderCustomer { id: number; customerNo: string; shortName: string }
export interface SalesOrderCustomerInfo { ownerName: string; priceTax: string }
/** factor：1 個這個單位等於幾個基本單位。 */
export interface SalesOrderItemInfo { itemNo: string; name: string; units: { value: string; text: string; factor: number }[]; stock: number | null }

/** 依客戶 ERP 的課稅別，單價是含稅還是未稅；看不出來就不寫。 */
export function priceTaxLabel(taxType: string | null | undefined): string {
  const text = taxType ?? "";
  return /內含|含稅/.test(text) && !/外加|未稅/.test(text) ? "含稅" : /外加|未稅/.test(text) ? "未稅" : "";
}

// ───── 設定與計時 ─────

export type OverdueStep = "erp" | "price" | "print" | "pick" | "ship";
export const OVERDUE_STEPS: readonly OverdueStep[] = ["erp", "price", "print", "pick", "ship"];
export interface SalesOrderSettings {
  /** 0＝星期日。 */ workDays: number[]; start: string; end: string; overdueDays: Record<OverdueStep, number>;
  /** 銷貨單別，填單號時固定在前面；空白時要填完整單號。 */ documentKind: string;
}
export const DEFAULT_SALES_ORDER_SETTINGS: SalesOrderSettings = { workDays: [1, 2, 3, 4, 5], start: "09:00", end: "18:00", overdueDays: { erp: 2, price: 2, print: 2, pick: 2, ship: 2 }, documentKind: "" };
/** 畫面自己算時間要用的東西；holidays 是涵蓋清單上最早一張單的國定假日。 */
export interface WorkClock { workDays: number[]; start: string; end: string; overdueDays: Record<OverdueStep, number>; holidays: string[] }

const TAIPEI = 8 * 3600000, DAY = 86400000;
export const clockMinutes = (time: string) => { const [h, m] = time.split(":").map(Number); return h! * 60 + m!; };
export const workDayMinutes = (clock: Pick<WorkClock, "start" | "end">) => clockMinutes(clock.end) - clockMinutes(clock.start);

/** 兩個時間之間的工作分鐘數：只算工作日的工作時段，扣掉國定假日。 */
export function workMinutes(from: number, to: number, clock: WorkClock): number {
  if (!(to > from)) return 0;
  const start = clockMinutes(clock.start) * 60000, end = clockMinutes(clock.end) * 60000, holidays = new Set(clock.holidays);
  const a = from + TAIPEI, b = to + TAIPEI;
  let total = 0;
  for (let day = Math.floor(a / DAY) * DAY; day < b; day += DAY) {
    if (!clock.workDays.includes(new Date(day).getUTCDay()) || holidays.has(new Date(day).toISOString().slice(0, 10))) continue;
    total += Math.max(0, Math.min(b, day + end) - Math.max(a, day + start));
  }
  return Math.floor(total / 60000);
}
/** 13分、1時05分、2天3時；一天＝一個工作日。 */
export function formatWork(minutes: number, clock: Pick<WorkClock, "start" | "end">): string {
  const day = workDayMinutes(clock);
  if (minutes < 60) return minutes + "分";
  if (minutes < day) return `${Math.floor(minutes / 60)}時${String(minutes % 60).padStart(2, "0")}分`;
  const days = Math.floor(minutes / day), hours = Math.floor((minutes - days * day) / 60);
  return days + "天" + (hours ? hours + "時" : "");
}
/** 待作廢、已作廢不是進度的一步，時間算在當時那一步。 */
function stepsOf(stages: readonly SalesOrderStage[]): number[] {
  let step = 1;
  return stages.map(stage => step = STEP_OF[stage.s] ?? step);
}
export interface SalesOrderProgress { step: number; done: boolean; minutes: (number | null)[]; late: boolean[]; total: number }
/** 每一步花了多久（工作分鐘）；同一步來回多次就相加。完成後停在完成時間。 */
export function salesOrderProgress(stages: readonly SalesOrderStage[], clock: WorkClock, now: number): SalesOrderProgress {
  const steps = stepsOf(stages), last = stages.at(-1), done = !!last && isFinished(last.s), minutes: (number | null)[] = SALES_ORDER_STEPS.map(() => null);
  stages.forEach((stage, index) => {
    const next = stages[index + 1], step = steps[index]!;
    if (!next && done) { if (step === 5 && last.s === "shipped") minutes[5] ??= 0; return; }
    minutes[step] = (minutes[step] ?? 0) + workMinutes(Date.parse(stage.at), next ? Date.parse(next.at) : now, clock);
  });
  const limit = (step: number) => clock.overdueDays[OVERDUE_STEPS[step - 1]!] * workDayMinutes(clock);
  return { step: steps.at(-1) ?? 1, done, minutes, late: minutes.map((value, step) => step > 0 && value !== null && value > limit(step)), total: minutes.reduce<number>((sum, value) => sum + (value ?? 0), 0) };
}

// ───── 單號與讀回比對 ─────

/** 只打數字就接上設定的單別；貼完整單號也可以。只收銷貨單（23 開頭）。 */
export function salesOrderErpNo(value: string, documentKind: string): string | null {
  const text = value.normalize("NFKC").trim().toUpperCase();
  const no = parseErpOrderNo(/^\d{6,20}$/.test(text) && documentKind ? `${documentKind}-${text}` : text);
  return no?.startsWith("23") ? no : null;
}
const clean = (value: number) => Number(value.toFixed(4));
export const showQuantity = (value: number) => clean(value).toLocaleString("en-US", { maximumFractionDigits: 4 });
/** 工單與讀回單據的品項、單位、數量、贈品量是否一致；同品號同單位合併比對，順序不影響。 */
export function lineDifferences(lines: readonly SalesOrderLine[], erp: Pick<ErpSalesOrder, "lines">): string[] {
  type Side = { quantity: number; gift: number };
  const sum = (rows: { code: string; name: string; unit: string; quantity: number; gift: number }[]) => {
    const found = new Map<string, Side & { name: string; unit: string; code: string }>();
    for (const row of rows) {
      const key = row.code.toUpperCase() + "\n" + row.unit, old = found.get(key) ?? { code: row.code, name: row.name, unit: row.unit, quantity: 0, gift: 0 };
      old.quantity = clean(old.quantity + row.quantity); old.gift = clean(old.gift + row.gift); found.set(key, old);
    }
    return found;
  };
  const typed = sum(lines.map(line => ({ code: line.itemNo, name: line.name, unit: line.unit, quantity: line.quantity, gift: line.gift })));
  const read = sum(erp.lines.map(line => ({ code: line.itemCode.trim(), name: line.itemName, unit: line.unit.trim(), quantity: erpNumber(line.quantity), gift: erpNumber(line.giftQuantity) })));
  const amount = (side: { quantity: number; gift: number; unit: string } | undefined) => side ? `${showQuantity(side.quantity)} ${side.unit}${side.gift ? `＋贈 ${showQuantity(side.gift)}` : ""}` : "沒有";
  return [...new Set([...typed.keys(), ...read.keys()])].flatMap(key => {
    const a = typed.get(key), b = read.get(key);
    return a && b && a.quantity === b.quantity && a.gift === b.gift ? [] : [`${(a ?? b)!.code} ${(a ?? b)!.name}：工單 ${amount(a)}，ERP ${amount(b)}`];
  });
}
/** 讀回的每一列對應業務填的特殊單價；沒有填或和 ERP 一樣是 null。 */
export function typedPrices(lines: readonly SalesOrderLine[] | null, erp: Pick<ErpSalesOrder, "lines">): (number | null)[] {
  const left = (lines ?? []).filter(line => line.price !== null);
  return erp.lines.map(row => {
    if (!erpNumber(row.quantity)) return null;
    const same = (line: SalesOrderLine) => line.itemNo.toUpperCase() === row.itemCode.trim().toUpperCase() && line.unit === row.unit.trim();
    const exact = left.findIndex(line => same(line) && line.quantity === erpNumber(row.quantity)), at = exact >= 0 ? exact : left.findIndex(same);
    if (at < 0) return null;
    const [line] = left.splice(at, 1);
    return line!.price === erpNumber(row.unitPrice) ? null : line!.price;
  });
}
/** ERP 是否已經改成業務要求的單價。內勤可能動過明細順序，照品號找。 */
export function pricesApplied(requests: readonly PriceRequest[], erp: Pick<ErpSalesOrder, "lines">): boolean {
  return requests.every(request => {
    const at = erp.lines[request.line], rows = at?.itemCode.trim() === request.itemCode ? [at] : erp.lines.filter(line => line.itemCode.trim() === request.itemCode && erpNumber(line.quantity) > 0);
    return rows.length > 0 && rows.some(line => erpNumber(line.unitPrice) === request.to);
  });
}

// ───── 操作 ─────

export type SalesOrderAction = "confirm" | "requestPrice" | "withdrawPrice" | "cancel" | "undo" | "acceptErp" | "erpNo" | "reread" | "printed" | "ready" | "sent" | "shipped" | "voided";
/** 一次勾選多張的操作。 */
export type SalesOrderBatchAction = "printed" | "ready" | "sent" | "shipped";
export const BATCH_ACTIONS: Readonly<Record<SalesOrderBatchAction, { from: SalesOrderStatus; to: SalesOrderStatus; label: string }>> = {
  printed: { from: "printing", to: "picking", label: "已列印" }, ready: { from: "picking", to: "ready", label: "可出貨" },
  sent: { from: "picking", to: "sent", label: "已寄出" }, shipped: { from: "ready", to: "shipped", label: "已出貨" },
};
/** 按錯時退回哪一步；待作廢退回按取消之前的狀態。 */
export function undoTarget(status: SalesOrderStatus, stages: readonly SalesOrderStage[]): SalesOrderStatus | null {
  if (status === "picking") return "printing";
  if (status === "ready" || status === "sent") return "picking";
  if (status === "shipped") return "ready";
  return status === "cancelling" ? stages.filter(stage => stage.s !== "cancelling").at(-1)?.s ?? null : null;
}
export interface SalesOrderAccess { memberId: number; admin: boolean; orders: boolean; shipping: boolean }
/** 這個人對這張工單現在能做哪些事；畫面顯示與後端檢查用同一份。讀取 ERP 中不能改。 */
export function salesOrderActions(order: Pick<SalesOrderSummary, "status" | "erpNo" | "reading" | "ownerId" | "stages" | "problemCode"> & { createdById: number; hasContent: boolean }, who: SalesOrderAccess): Set<SalesOrderAction | "edit"> {
  const out = new Set<SalesOrderAction | "edit">();
  const mine = who.orders && (who.admin || order.ownerId === who.memberId || order.createdById === who.memberId), desk = who.shipping, status = order.status;
  if (order.reading || !order.hasContent) return out;
  if (mine) {
    if (status === "waiting") out.add("edit");
    if (status === "pricing") { out.add("confirm"); out.add("requestPrice"); }
    if (status === "price_fix") out.add("withdrawPrice");
    if (!isFinished(status) && status !== "cancelling") out.add("cancel");
  }
  if (desk) {
    if (status === "waiting" || status === "problem") out.add("erpNo");
    if (status === "problem" && order.problemCode === "LINES") out.add("acceptErp");
    if (status === "printing") out.add("printed");
    if (status === "picking") { out.add("ready"); out.add("sent"); }
    if (status === "ready") out.add("shipped");
    if (status === "cancelling") out.add("voided");
  }
  if ((mine || desk) && order.erpNo && !isFinished(status)) out.add("reread");
  if (undoTarget(status, order.stages) && (desk || mine && status === "cancelling")) out.add("undo");
  return out;
}

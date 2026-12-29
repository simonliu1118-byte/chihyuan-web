import type { ErpBehindSync, ErpReceivableBill } from "./erp-item-query";

/** 財務模組（使用者 2026-12-29）：契約見 docs/architecture/FINANCE_MODULE_CONTRACT.md。 */
export const FINANCE_NOTE_LIMIT = 500;
export const FINANCE_PHOTO_BYTES = 1024 * 1024;
export const FINANCE_PHOTO_SIDE = 1600;
/** 一次最多標記幾張應付單。 */
export const PAYABLE_MARK_LIMIT = 5000;
/** 收款通知一次列出的上限；更早的用期間篩選。 */
export const RECEIPT_LIST_LIMIT = 500;

export type PaymentMethod = "TRANSFER" | "CHECK" | "CASH";
export const PAYMENT_METHODS: readonly { value: PaymentMethod; label: string }[] = [
  { value: "TRANSFER", label: "匯款" }, { value: "CHECK", label: "票據" }, { value: "CASH", label: "現金" },
];
export const paymentMethodLabel = (value: string | null | undefined) => PAYMENT_METHODS.find(m => m.value === value)?.label ?? "";

/** ERP 複本目前的狀況；running 時畫面每幾秒問一次。 */
export interface FinanceSync { fetchedAt: string | null; running: boolean; error: string | null; /** 排在正在跑的全量同步後面。 */ behindSync?: ErpBehindSync | null }

export interface ReceivableCustomer {
  code: string; name: string; unpaid: number; bills: ErpReceivableBill[];
  /** 這位客戶還沒處理完的收款通知（待對帳、待兌現）張數。 */ noticed: number;
}
export interface ReceivableList { sync: FinanceSync; customers: ReceivableCustomer[] }

export type ReceiptStatus = "PENDING" | "RECONCILED" | "AWAITING" | "CLEARED" | "BOUNCED" | "CLOSED" | "WITHDRAWN";
export const RECEIPT_STATUS_LABELS: Record<ReceiptStatus, string> = {
  PENDING: "待對帳", RECONCILED: "已對帳", AWAITING: "待兌現", CLEARED: "已兌現", BOUNCED: "跳票", CLOSED: "跳票結案", WITHDRAWN: "已撤回",
};
/** 還要處理的狀態；跳票要等會計填處理結果結案。 */
export const RECEIPT_OPEN_STATUSES: readonly ReceiptStatus[] = ["PENDING", "AWAITING", "BOUNCED"];

export type ReceiptAction = "remind" | "reply" | "reconcile" | "difference" | "clear" | "bounce" | "represent" | "close" | "undo" | "withdraw";
/** 會計的處理步驟：從哪個狀態到哪個狀態。對帳依付款方式決定下一步；跳票後重新提示的票，回上一步是回到跳票。 */
export function nextReceiptStatus(action: ReceiptAction, status: ReceiptStatus, method: PaymentMethod, bounceCount = 0): ReceiptStatus | null {
  if (action === "remind" || action === "reply") return status === "WITHDRAWN" ? null : status;
  if (action === "withdraw") return status === "PENDING" ? "WITHDRAWN" : null;
  if (action === "reconcile") return status !== "PENDING" ? null : method === "CHECK" ? "AWAITING" : "RECONCILED";
  if (action === "difference") return status === "RECONCILED" || status === "CLEARED" ? status : null;
  if (action === "clear") return status === "AWAITING" ? "CLEARED" : null;
  if (action === "bounce") return status === "AWAITING" ? "BOUNCED" : null;
  if (action === "represent") return status === "BOUNCED" ? "AWAITING" : null;
  if (action === "close") return status === "BOUNCED" ? "CLOSED" : null;
  return status === "RECONCILED" || status === "AWAITING" ? (bounceCount > 0 ? "BOUNCED" : "PENDING")
    : status === "CLEARED" || status === "BOUNCED" ? "AWAITING" : status === "CLOSED" ? "BOUNCED" : null;
}

/** ERP 單別由財務設定維護（使用者 2026-12-29），不寫在程式裡；`name` 是對應的門市或用途。 */
export interface DocumentKind { code: string; name: string; isActive: boolean }
export interface DocumentKinds { receipt: DocumentKind[]; revision: number }
export type DocumentKindList = "receipt";
export const DOCUMENT_KIND_LABELS: Record<DocumentKindList, string> = { receipt: "收款單" };
export const DOCUMENT_KIND_LIMIT = 50;
export const DOCUMENT_KIND_NAME_LIMIT = 40;
export const isDocumentKindCode = (code: string) => /^[0-9A-Z]{3,4}$/.test(code);
export const splitErpNumbers = (value: string) => value.split("、").filter(Boolean);
/** 單別、連字號、年月日與三碼流水號；多張以「、」分開。`kinds` 是可用的單別。格式不對丟出 Error。 */
export function checkErpNumbers(value: string, label: string, kinds: readonly string[]): string {
  const numbers = splitErpNumbers(value);
  for (const number of numbers) {
    const match = /^([0-9A-Z]{3,4})-(\d{4})(\d{2})(\d{2})\d{3}$/.exec(number);
    const day = match ? new Date(Date.UTC(+match[2], +match[3] - 1, +match[4])) : null;
    if (!match || day!.getUTCMonth() + 1 !== +match[3] || day!.getUTCDate() !== +match[4]) throw new Error(`${label}「${number}」不正確，請填年月日加三碼流水號，共 11 碼`);
    if (!kinds.includes(match[1])) throw new Error(`${label}「${number}」的單別不在財務設定裡`);
  }
  return [...new Set(numbers)].join("、");
}

/** 票據的銀行（簡稱）與分行；代碼空白是手動輸入或舊資料。 */
export interface CheckBank { bankCode: string; bank: string; branchCode: string; branch: string }
/** 銀行清單的一家；`name` 是簡稱，`fullName` 只用來搜尋。 */
export interface FinanceBankOption { code: string; name: string; fullName?: string }
/** 收到的金額和結帳單不同時怎麼處理，由會計選，OPEN＝還沒決定、留在待處理（使用者 2026-12-30）；帳在 ERP，網站只記錄。 */
export type DifferenceAs = "OPEN" | "CREDIT" | "REFUND" | "PARTIAL" | "DEDUCT";
const DIFFERENCES: readonly { value: DifferenceAs; label: string; over: boolean }[] = [
  { value: "CREDIT", label: "溢收待抵", over: true }, { value: "REFUND", label: "退款", over: true },
  { value: "PARTIAL", label: "尾款還會再付", over: false }, { value: "DEDUCT", label: "扣匯費或折讓", over: false },
];
export const differenceOptions = (difference: number) => DIFFERENCES.filter(option => option.over === difference > 0);
/** 「溢收 500（退款）」；沒有差額是空字串。 */
export const differenceText = (difference: number, as: DifferenceAs | null) => !difference ? ""
  : `${difference > 0 ? "溢收" : "少收"} ${Math.abs(difference).toLocaleString("en-US")}${as ? `（${DIFFERENCES.find(option => option.value === as)?.label ?? "待處理"}）` : ""}`;
export interface SettledBill { no: string; unpaid: number }
/** 對帳時可以勾的結帳單：客戶目前在 ERP 的未收款。 */
export interface ReceiptBillOption extends SettledBill { date: string; invoiceNo: string }
export const RECEIPT_BILL_LIMIT = 40;
const cents = (value: number) => Math.round(value * 100) / 100;
export const billsTotal = (bills: readonly SettledBill[]) => cents(bills.reduce((sum, bill) => sum + bill.unpaid, 0));
/** 收到的減去勾選的結帳單：正數是溢收，負數是少收；沒勾結帳單不比。 */
export const receiptDifference = (amount: number, bills: readonly SettledBill[]) => bills.length ? cents(amount - billsTotal(bills)) : 0;
/** 未收款更新後還剩多少沒沖；null 是沒問題。尾款還會再付、或差額還沒決定的，金額有變少就算正常。 */
export function unsettledAmount(bills: readonly SettledBill[], differenceAs: DifferenceAs | null, current: ReadonlyMap<string, number>): number | null {
  const left = bills.filter(bill => current.has(bill.no));
  if (!left.length) return null;
  const now = cents(left.reduce((sum, bill) => sum + current.get(bill.no)!, 0));
  return (differenceAs === "PARTIAL" || differenceAs === "OPEN") && now < billsTotal(bills) ? null : now;
}

export interface ReceiptNotice extends CheckBank {
  id: number; customerId: number | null; customerNo: string; customerName: string; method: PaymentMethod; amount: number; receivedDate: string;
  accountTail: string; checkNo: string; dueDate: string | null; note: string;
  /** 會計對帳時填的 ERP 單號，多張以「、」分開。 */ billNo: string; receiptNo: string;
  status: ReceiptStatus; attention: "REMINDED" | "REPLIED" | null; unread: boolean; photoId: string | null;
  /** 對帳時勾的結帳單與當時的未收金額。 */ bills: SettledBill[]; differenceAs: DifferenceAs | null;
  /** 對帳後 ERP 未收款更新了卻還沒沖掉的金額；沒問題是 null。 */ unsettled: number | null;
  /** 跳票過幾次。 */ bounceCount: number;
  /** 這筆是補收哪一張跳票；`receiptNo` 是原票在 ERP 的收款單號，要沖回。 */ replaces: { id: number; checkNo: string; receiptNo: string } | null;
  /** 這張跳票改用哪一筆通知補收。 */ replacedBy: { id: number; method: PaymentMethod } | null;
  createdAt: string; createdBy: number; createdByName: string; mine: boolean; revision: number;
  /** 客戶目前的 ERP 未收款；沒有未收款權限或 ERP 沒有這位客戶的未收款時是 null。 */ customerUnpaid: number | null;
}
export interface ReceiptEvent { id: number; action: string; statusTo: ReceiptStatus; body: string; by: string; at: string }
export interface ReceiptDetail extends ReceiptNotice { events: ReceiptEvent[] }
export interface ReceiptList { rows: ReceiptNotice[]; more: boolean }
export interface ReceiptInput extends CheckBank {
  customerId: number; method: PaymentMethod; amount: number; receivedDate: string; accountTail: string; checkNo: string;
  dueDate: string | null; note: string;
  /** 補收跳票時：原票的編號與版本。 */ replaces?: { id: number; revision: number };
}
/** `lastBank`：這個客戶最近一張票據的銀行與分行，新增票據時自動帶入；沒有就是 null。 */
export interface FinanceCustomerOption { id: number; customerNo: string | null; shortName: string; lastBank?: CheckBank | null }

/** 已對帳＝還沒付；已付款＝等 ERP 沖帳，沖掉就跟單子一起消失；台北代付＝ERP 不會沖，網站一直記著（使用者 2026-12-30）。 */
export type PayableMarkKind = "RECONCILED" | "PAID" | "TAIPEI";
export const PAYABLE_MARKS: readonly { value: PayableMarkKind; label: string }[] = [
  { value: "RECONCILED", label: "已對帳" }, { value: "PAID", label: "已付款" }, { value: "TAIPEI", label: "台北代付" },
];
export const payableMarkLabel = (mark: PayableMarkKind | undefined) => PAYABLE_MARKS.find(option => option.value === mark)?.label ?? "";
/** 憑單包含的進貨單、退貨單：[號碼, 日期, 未稅, 稅額]。 */
export type PayableVoucher = [no: string, date: string, amount: number, tax: number];
/** 查詢程式從 ACPR12 讀回的一張應付憑單。 */
export interface ErpPayableBill { supplierNo: string; supplierName: string; date: string; payableNo: string; invoiceNo: string; tax: number; unpaid: number; vouchers: PayableVoucher[] }
export const PAYABLE_BILL_LIMIT = 3000;
/** 會查 ACPR12 的查詢程式版本；舊版不排工作，免得一直等。 */
export const PAYABLE_AGENT_VERSION = "1.4.10";
const versionParts = (version: string) => version.replace(/^v/i, "").split(".").map(part => Number.parseInt(part, 10) || 0);
export function agentSupportsPayables(version: string | null | undefined): boolean {
  const have = versionParts(version ?? ""), need = versionParts(PAYABLE_AGENT_VERSION), at = need.findIndex((part, i) => (have[i] ?? 0) !== part);
  return at < 0 || (have[at] ?? 0) > need[at];
}
export interface PayableMark { mark: PayableMarkKind; method: PaymentMethod | null; paidDate: string | null; note: string;
  /** 標記當時的金額。 */ amount: number; markedAt: string; markedBy: string }
export interface PayableRow {
  payableNo: string; supplierNo: string; supplierName: string; documentDate: string; invoiceNo: string;
  /** ERP 目前的未付金額（含稅）；ERP 已無此單時是標記當時的金額。 */ amount: number; /** 應付稅額。 */ tax: number; vouchers: PayableVoucher[];
  /** ERP 現在的未付清單裡還有這張。 */ inErp: boolean; mark: PayableMark | null;
}
export interface PayableList { sync: FinanceSync; rows: PayableRow[]; /** 跟一般廠商分開列的廠商編號。 */ separate: string[] }
export interface PayableMarkInput { payableNos: string[]; mark: PayableMarkKind; method: PaymentMethod | null; paidDate: string | null; note: string }

/** ERP 金額和標記時不同（重新標記一次就以新金額為準）。 */
export const payableChanged = (row: PayableRow) => row.inErp && row.mark !== null && row.mark.amount !== row.amount;
/** 已付款、台北代付都不算未付。 */
export const isPayablePaid = (row: PayableRow) => row.mark !== null && row.mark.mark !== "RECONCILED";

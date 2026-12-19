/**
 * 薪資匯款帳戶 shared contract (V0.33.31). One source for the Worker, the React UI and tests.
 * The bank list is downloaded in production from the official 財金公司 open data (never bundled in the repo);
 * BANK_DIRECTORY_URL is the single place to change the source host.
 */
export const BANK_DIRECTORY_URL = "https://www.fisc.com.tw/TC/OPENDATA/R2_Location.csv";
export const BANK_DIRECTORY_DATASET = "https://data.gov.tw/dataset/24323";
export const BANK_DIRECTORY_KEY = "bank:directory";
/** The payroll bank table hides itself after this long, like the ID reveal but longer. */
export const BANK_TRANSFER_REVEAL_SECONDS = 300;
export const BANK_ACCOUNT_REVEAL_SECONDS = 10;

export interface BankAccountInput { bankCode: string; bankName: string; branchCode: string; branchName: string; accountNo: string; accountName: string }
export interface BankAccountView {
 bankCode: string; bankName: string; branchCode: string; branchName: string; accountMasked: string; accountName: string;
 updatedAt: string; updatedVia: "self" | "hr";
}
export interface BankAccountResponse {
 account: BankAccountView | null;
 /** Rows in the downloaded official list; 0 means names are typed by hand. */
 directoryCount: number;
 /** HR view only: the employee changed it themselves and HR has not acknowledged yet. */
 pendingChange?: { changedAt: string } | null;
}
export interface BankOption { code: string; name: string }
export interface BankLookup { bankName: string | null; branchName: string | null; directoryCount: number }
export interface BankTransferRow {
 employeeId: number; employeeNo: string; name: string; net: number; changed: boolean;
 account: { bankCode: string; bankName: string; branchCode: string; branchName: string; accountNo: string; accountName: string } | null;
}

/** ****1234; an account of four digits or fewer is fully hidden. */
export function maskAccountNo(accountNo: string | null | undefined): string {
 if (!accountNo) return "";
 return "****" + (accountNo.length > 4 ? accountNo.slice(-4) : "");
}

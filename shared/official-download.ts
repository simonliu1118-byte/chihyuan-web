/**
 * 官方檔案經公司電腦（ERP Agent）代下載。info.nhi.gov.tw 拒絕雲端機房 IP（Cloudflare Worker 得到 HTTP 520），
 * 所以一般健保表由網站找出官方網址後，交給公司電腦的 Agent 下載，網站再驗證並匯入。
 * 協定全文見 docs/architecture/ERP_ITEM_QUERY_BRIDGE_CONTRACT.md「官方檔案經公司電腦代下載（OFFICIAL_DOWNLOAD）」。
 */
export const OFFICIAL_DOWNLOAD_PURPOSES = ["HR_HEALTH_PREMIUM", "HR_LAW_REVISION"] as const;
export type OfficialDownloadPurpose = typeof OFFICIAL_DOWNLOAD_PURPOSES[number];
/** The same whitelist the Agent enforces; a job or a result outside it is refused. */
export const OFFICIAL_DOWNLOAD_HOSTS: readonly string[] = ["info.nhi.gov.tw", "www.nhi.gov.tw", "laws.mol.gov.tw"];
/** Raw file size the Agent may return (the health table is a few KB). */
export const OFFICIAL_DOWNLOAD_MAX_BYTES = 2_000_000;
/** A job nobody claims within this time expires, and the health row says the company PC is offline. */
export const OFFICIAL_DOWNLOAD_WAIT_MS = 24 * 3600000;
export const HEALTH_DOWNLOAD_PURPOSE: OfficialDownloadPurpose = "HR_HEALTH_PREMIUM";
export const HEALTH_WAITING_TEXT = "等待公司電腦下載健保表";
export const HEALTH_OFFLINE_TEXT = "公司電腦未在線，健保表尚未下載";
/** 勞動部法規頁（laws.mol.gov.tw 拒絕雲端 IP）：公司電腦下載頁面，網站只取修正日期。 */
export const LAW_DOWNLOAD_PURPOSE: OfficialDownloadPurpose = "HR_LAW_REVISION";
export const LAW_DOWNLOAD_MAX_BYTES = 1_000_000;

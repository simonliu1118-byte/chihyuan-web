import { OFFICIAL_DOWNLOAD_HOSTS, OFFICIAL_DOWNLOAD_PURPOSES } from "../../shared/official-download";
import type { HealthDownloadEvidence, HealthDownloadParams } from "../hr/hr-payroll-import";

/** The downloaded file failed the site's own checks; the message is shown on the health row. */
export class OfficialDownloadInvalid extends Error {}

/** Request body room for a 2 MB file as base64 plus the envelope. */
export const OFFICIAL_DOWNLOAD_BODY_LIMIT = 2_900_000;

const whitelisted = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.port && !url.username && !url.password && OFFICIAL_DOWNLOAD_HOSTS.includes(url.hostname);
  } catch { return false; }
};
/** The parameters stored on the job; only this site writes them, but they are checked again before use. */
export function officialDownloadParams(keyword: string | null): HealthDownloadParams & { lawKey?: string; lawName?: string } {
  const value = JSON.parse(keyword ?? "{}") as Partial<HealthDownloadParams>;
  if (typeof value.url !== "string" || !whitelisted(value.url) || !(OFFICIAL_DOWNLOAD_PURPOSES as readonly string[]).includes(String(value.purpose))
    || !Number.isSafeInteger(value.maxBytes) || value.maxBytes! < 1) throw new OfficialDownloadInvalid("代下載工作的參數不正確");
  return value as HealthDownloadParams & { lawKey?: string; lawName?: string };
}
const hex = (bytes: Uint8Array) => [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
/**
 * What the Agent returned is accepted only when the body decodes, its length and SHA-256 match what
 * the Agent reported, the final URL stayed on the whitelist, the status is 2xx and the size is within maxBytes.
 */
export async function validateOfficialDownload(body: Record<string, unknown>, params: HealthDownloadParams, now: string):
  Promise<{ bytes: Uint8Array; evidence: HealthDownloadEvidence }> {
  const fail = (reason: string): never => { throw new OfficialDownloadInvalid("公司電腦回傳的官方檔案未通過驗證：" + reason); };
  if (body.purpose !== undefined && body.purpose !== params.purpose) fail("用途不符");
  const download = body.download;
  if (!download || typeof download !== "object" || Array.isArray(download)) return fail("缺少下載內容");
  const d = download as Record<string, unknown>;
  if (!Number.isInteger(d.httpStatus) || (d.httpStatus as number) < 200 || (d.httpStatus as number) > 299) return fail("HTTP 狀態不是 2xx");
  if (typeof d.finalUrl !== "string" || d.finalUrl.length > 2048 || !whitelisted(d.finalUrl)) return fail("最終網址不在官方網站許可清單");
  if (typeof d.contentType !== "string" || d.contentType.length > 200) return fail("內容類型不正確");
  if (!Number.isSafeInteger(d.byteLength) || (d.byteLength as number) < 1) return fail("檔案大小不正確");
  if ((d.byteLength as number) > params.maxBytes) return fail("檔案超過大小上限");
  if (typeof d.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(d.sha256)) return fail("雜湊格式不正確");
  const text = d.bodyBase64;
  if (typeof text !== "string" || text.length > Math.ceil(params.maxBytes / 3) * 4 || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return fail("檔案內容編碼不正確");
  const bytes = Uint8Array.from(atob(text), char => char.charCodeAt(0));
  if (bytes.byteLength !== d.byteLength) return fail("檔案大小與回報不符");
  if (hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))) !== d.sha256) return fail("雜湊與檔案內容不符");
  const agentVersion = typeof body.agentVersion === "string" ? body.agentVersion.slice(0, 40) : null;
  return { bytes, evidence: { agentVersion, finalUrl: d.finalUrl, contentType: d.contentType, byteLength: bytes.byteLength, sha256: d.sha256, downloadedAt: now } };
}
/** The Agent's own short Chinese message (at most 200 characters, no control characters), else null. */
export function agentDownloadMessage(value: unknown): string | null {
  return typeof value === "string" && value.trim() && value.length <= 200 && !/[\x00-\x1f\x7f]/u.test(value) ? value.trim() : null;
}

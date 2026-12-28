/** 財務模組的輸入錯誤：路由轉成 `status` 與中文訊息。 */
export class FinanceError extends Error {
  constructor(message: string, readonly code = "VALIDATION_FAILED", readonly status = 422) { super(message); }
}
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export function text(value: unknown, label: string, max: number, required = false): string {
  if (value !== undefined && value !== null && typeof value !== "string") throw new FinanceError(label + "不正確");
  const out = (value ?? "").replace(/\r\n?/g, "\n").trim();
  if (required && !out) throw new FinanceError("請填寫" + label);
  if (out.length > max || CONTROL.test(out)) throw new FinanceError(`${label}不正確（最多 ${max} 字）`);
  return out;
}
export function day(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new FinanceError("請填寫" + label);
  const time = new Date(value + "T00:00:00Z");
  if (Number.isNaN(time.getTime()) || time.toISOString().slice(0, 10) !== value) throw new FinanceError(label + "不正確");
  return value;
}
export const optionalDay = (value: unknown, label: string) => value === null || value === undefined || value === "" ? null : day(value, label);
export function oneOf<T extends string>(value: unknown, options: readonly T[], label: string): T {
  if (!options.includes(value as T)) throw new FinanceError(label + "不正確");
  return value as T;
}

// Display rules for the 毛利 area (user 2026-12-09): 「$1.53（1.16%）」, negatives with a true minus sign.
const MINUS = "−";
const trim = (value: string | null | undefined) => (value == null || value.trim() === "" ? null : value.trim());
export const isNegativeAmount = (value: string | null | undefined) => {
  const text = trim(value);
  return text != null && text.startsWith("-") && Number(text) !== 0;
};
const grouped = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
/** 「$1,234.50」／「−$1.12」／null → 「—」. */
export function formatMoney(value: string | null | undefined): string {
  const text = trim(value);
  if (text == null) return "—";
  const negative = isNegativeAmount(text);
  const [whole, fraction] = text.replace(/^[+-]/, "").split(".");
  return (negative ? MINUS : "") + "$" + grouped(whole) + (fraction ? "." + fraction : "");
}
/** 「1.16%」／「−0.85%」／null → 「—」. */
export function formatPercent(value: string | null | undefined): string {
  const text = trim(value);
  if (text == null) return "—";
  return (isNegativeAmount(text) ? MINUS : "") + text.replace(/^[+-]/, "") + "%";
}
/** Amount then the rate in full-width parentheses, no spaces: 「$1.53（1.16%）」. */
export function formatMargin(amount: string | null | undefined, percent: string | null | undefined): string {
  if (trim(amount) == null) return "—";
  return formatMoney(amount) + "（" + formatPercent(percent) + "）";
}

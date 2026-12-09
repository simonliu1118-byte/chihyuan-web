import type { ReactNode } from "react";
import "./grouped-number.css";

const PLAIN_NUMBER = /^(-?)(\d+)(\.\d+)?$/;
const NUMBER_TOKEN = /(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/;

/** 1234567 → ["1","234","567"]. */
export function digitGroups(whole: string): string[] {
  const groups: string[] = [];
  for (let end = whole.length; end > 0; end -= 3) groups.unshift(whole.slice(Math.max(0, end - 3), end));
  return groups;
}

/**
 * Thousands separators that are not part of the text: every group after the first draws its comma with
 * `::before`, so selecting and copying 「$1,234,567.50」 yields 「$1234567.50」. Sign, prefix and decimals are
 * real text; anything that is not a plain number is rendered unchanged.
 */
export function GroupedNumber({ value, prefix = "" }: { value: string | number | null | undefined; prefix?: string }) {
  const text = value == null ? "" : String(value);
  const match = PLAIN_NUMBER.exec(text);
  if (!match) return <>{text}</>;
  const [, sign, whole, decimals = ""] = match;
  return <span className="cy-gn">{sign}{prefix}{digitGroups(whole).map((group, index) =>
    <span key={index} className={index > 0 ? "cy-gn-g" : undefined}>{group}</span>)}{decimals}</span>;
}

/** Free text such as 「−$1,234.50（5.20%）」: every number inside gets the same copy-safe grouping. */
export function GroupedText({ text }: { text: string }): ReactNode {
  return <>{text.split(NUMBER_TOKEN).map((part, index) =>
    index % 2 === 1 ? <GroupedNumber key={index} value={part.replace(/,/g, "")} /> : part)}</>;
}

/** 完整清單（V0.34.41）：商品、客戶的清單一次送到畫面，搜尋與篩選在畫面上做，之後只補讀有變動的列。 */
export type ListSnapshotKind = "items" | "customers";

/** `GET /api/business/{items|customers}/list`：不帶 since 是打開頁面（要再拿 parts 段內容），帶 since 只回變動。 */
export interface ListSnapshotHead {
  /** 這份完整清單的版本；拿每一段時要帶。 */ version: string;
  parts: number;
  /** 伺服器時間；下次檢查變動時原樣帶回，不用裝置的時鐘。 */ at: string;
  changes: readonly unknown[];
}

/** SQLite LIKE 只把英文字母 A–Z 當成不分大小寫；全形與其他文字照原樣比對。 */
export const asciiLower = (value: string) => value.replace(/[A-Z]+/g, letters => letters.toLowerCase());

/** 與 SQLite BINARY 排序相同（依 Unicode 碼位）。 */
export function compareText(a: string, b: string): number {
  if (a === b) return 0;
  const left = [...a], right = [...b];
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const gap = left[i]!.codePointAt(0)! - right[i]!.codePointAt(0)!;
    if (gap) return gap;
  }
  return left.length - right.length;
}

/** 清單右欄分類分兩行（使用者 2026-12-27：上多下少）。欄寬預設 62px、字級 12px；放得下一行就不拆。 */
const WIDTH = 62;
const isWide = (char: string) => /[⺀-鿿豈-﫿︰-﹏＀-￯]/u.test(char);
const width = (text: string) => Array.from(text).reduce((sum, char) => sum + (isWide(char) ? 12 : 7), 0);

/** 回傳一行或兩行。先在「/、」等符號後斷開，否則取上下最接近、上行不短於下行的位置；兩行仍放不下時原樣交給瀏覽器折行。 */
export function categoryLines(text: string, limit = WIDTH): readonly [string] | readonly [string, string] {
  if (width(text) <= limit) return [text];
  const chars = Array.from(text);
  let best: readonly [string, string] | null = null, score = Infinity;
  for (let i = 1; i < chars.length; i++) {
    // 英數字的單字不從中間拆開。
    if (/[\w.]/.test(chars[i - 1]!) && /[\w.]/.test(chars[i]!)) continue;
    const top = chars.slice(0, i).join("").trimEnd(), bottom = chars.slice(i).join("").trimStart();
    const difference = width(top) - width(bottom);
    if (!bottom || difference < 0 || width(top) > limit) continue;
    const value = difference - (/[/／、・·\s-]/.test(chars[i - 1]!) ? 1000 : 0);
    if (value < score) { score = value; best = [top, bottom]; }
  }
  return best ?? [text];
}

/**
 * 要向資料庫查的搜尋框，打字停多久才送出（使用者 2026-12-28）：電腦 0.5 秒、手機 1 秒；還在組注音時 2 秒。
 * 各清單收到後還會等 `LIST_GATHER_MS`，把連續勾選的篩選合成一次，所以這裡先扣掉。
 */
export const LIST_GATHER_MS = 200;
const DESKTOP_MS = 500, PHONE_MS = 1000, BOPOMOFO_MS = 2000;
/** 注音符號（含閩南語、客家語擴充）與聲調。 */
const BOPOMOFO = /[\u3105-\u312F\u31A0-\u31BF\u02CA\u02C7\u02CB\u02D9]/;

/**
 * `composing` 是輸入法還沒確定的那一段，沒有在組字時為空字串。只看這一段有沒有注音：
 * Android 鍵盤打英文也算組字，不能因此多等；「ㄇ字枕」的ㄇ已確定後照一般時間搜。
 */
export function searchWait(composing: string, phone: boolean): number {
  return (BOPOMOFO.test(composing) ? BOPOMOFO_MS : phone ? PHONE_MS : DESKTOP_MS) - LIST_GATHER_MS;
}

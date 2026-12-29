import { suggestItems } from "../../../shared/item-list";
import { itemListStore } from "../lists/list-snapshot";

const CHECK_MS = 5 * 60000;
let checkedAt = 0;
/** 叫貨打品名的商品候選：和商品頁共用同一份清單，點進品號或品名格才載入，五分鐘內不再檢查。載不到就照原本方式自己打。 */
export function itemSuggestions(text: string) {
  // 還沒載到（例如剛才斷線）隔 10 秒可以再試。
  if (Date.now() - checkedAt > (itemListStore.current() ? CHECK_MS : 10000)) {
    checkedAt = Date.now();
    void itemListStore.refresh().catch(() => undefined);
  }
  return suggestItems(itemListStore.current() ?? [], text);
}

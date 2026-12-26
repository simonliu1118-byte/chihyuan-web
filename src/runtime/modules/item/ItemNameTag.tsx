import { createContext, useContext } from "react";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import { splitItemNameTag, type ItemNameTagKind, type ItemNameTagMap } from "../../../../shared/item-name-tag";
import "./item-name-tag.css";

const TONE: Record<ItemNameTagKind, "neutral" | "warning" | "danger" | "info"> = {
  ended: "neutral", outOfStock: "warning", lastFew: "danger", changed: "info", special: "neutral",
};

/** 已確認的品名標籤對照（隨商品查詢選項載入一次）；沒有對照時品名照原樣顯示。 */
export const ItemNameTagsContext = createContext<ItemNameTagMap | null>(null);

export function ItemNameTagChip({ tag, kind }: { tag: string; kind: ItemNameTagKind }) {
  return <StatusChip tone={TONE[kind]} className={`cy-item-name-tag cy-item-name-tag-${kind}`}>{tag}</StatusChip>;
}

/** 品名：已確認的開頭 <標籤> 顯示成彩色標籤（灰已結束、橘暫時沒貨、紅剩最後幾個、藍有變更、紫特殊處理）；待確認、不是標籤、未知的照原樣顯示。 */
export function ItemNameWithTag({ name }: { name: string }) {
  const tags = useContext(ItemNameTagsContext);
  const { tag, kind, rest } = splitItemNameTag(name, tags);
  if (!tag || !kind) return <>{name}</>;
  return <><ItemNameTagChip tag={tag} kind={kind} />{rest}</>;
}

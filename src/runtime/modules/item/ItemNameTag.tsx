import { StatusChip } from "../../../ui/primitives/StatusChip";
import { splitItemNameTag, type ItemNameTagKind } from "../../../../shared/item-name-tag";
import "./item-name-tag.css";

const TONE: Record<ItemNameTagKind, "neutral" | "warning" | "danger" | "info"> = {
  ended: "neutral", outOfStock: "warning", lastFew: "danger", changed: "info", special: "neutral",
};

/** 品名：白名單內的開頭 <標籤> 顯示成彩色標籤（灰已結束、橘暫時沒貨、紅剩最後幾個、藍有變更、紫特殊處理）。 */
export function ItemNameWithTag({ name }: { name: string }) {
  const { tag, kind, rest } = splitItemNameTag(name);
  if (!tag || !kind) return <>{name}</>;
  return <><StatusChip tone={TONE[kind]} className={`cy-item-name-tag cy-item-name-tag-${kind}`}>{tag}</StatusChip>{rest}</>;
}

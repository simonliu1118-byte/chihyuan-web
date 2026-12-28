import { splitCustomerNameTag } from "../../../../shared/customer-name-tag";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import "../item/item-name-tag.css";

const chip = (tag: string) => <StatusChip className="cy-item-name-tag">{tag}</StatusChip>;

/** 清單一列用：名稱與標籤分開給 `ResultRow`。 */
export function customerRowName(name: string) {
  const { tag, rest } = splitCustomerNameTag(name);
  return { name: rest, nameTag: tag ? chip(tag) : null };
}
/** 標題與表格用：標籤接在名稱前面。 */
export function CustomerName({ name }: { name: string }) {
  const { tag, rest } = splitCustomerNameTag(name);
  return tag ? <>{chip(tag)}{rest}</> : <>{name}</>;
}

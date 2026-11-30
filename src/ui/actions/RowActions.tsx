import type {ReactNode} from "react";
import "./row-actions.css";
/**
 * 操作欄（UI_COMPONENT_CATALOG §2「操作欄規範」）：表格最後一欄，只放 `IconButton variant="table"`，
 * 依固定順序排列；某列沒有的動作用 `RowActionSlot` 佔位，讓每列圖示上下對齊。
 * 欄寬用 `rowActionsWidth(圖示數)`，不要自己估。展開箭頭不放這裡，放在表格最左邊的獨立欄。
 */
export function RowActions({children}:{children:ReactNode}){
 return <div className="cy-row-actions">{children}</div>;
}
/** Keeps an empty position so the remaining icons stay aligned with other rows. */
export function RowActionSlot(){
 return <span className="cy-row-action-slot" aria-hidden="true"/>;
}
/** Desktop column width for `count` table icon buttons (26px each, 2px gaps, 6px cell padding). */
export function rowActionsWidth(count:number){
 return Math.max(1,count)*26+(Math.max(1,count)-1)*2+12;
}
/** Width of the leading expand column (one ExpandToggle). */
export const EXPAND_COLUMN_WIDTH=34;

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
export function RowActionSlot({text=false}:{text?:boolean}={}){
 return <span className={"cy-row-action-slot"+(text?" is-text":"")} aria-hidden="true"/>;
}
/** Compact text button for a heavy business action in the 操作欄 (e.g. 取消訂購). Keep it last (rightmost); use sparingly. */
export function RowTextButton({text,label,onClick,disabled=false,tone="danger"}:{text:string;label?:string;onClick:()=>void;disabled?:boolean;tone?:"default"|"danger"}){
 return <button type="button" className={"cy-op-button cy-row-text-button"+(tone==="danger"?" danger":"")} data-tooltip={label??text} aria-label={label??text} disabled={disabled} onClick={onClick}>{text}</button>;
}
/** Width reserved for one 4-character `RowTextButton`. */
export const ROW_TEXT_BUTTON_WIDTH=66;
/** Never narrower than the header text 「操作」 plus padding, so a one-icon column does not show 「操…」. */
export const MIN_ROW_ACTIONS_WIDTH=56;
/**
 * Desktop column width for `count` table icon buttons (26px each, 2px gaps, 6px cell padding),
 * plus `textButtons` compact text buttons. At least `MIN_ROW_ACTIONS_WIDTH`.
 */
export function rowActionsWidth(count:number,textButtons=0){
 const icons=textButtons>0?Math.max(0,count):Math.max(1,count);
 const parts=icons+textButtons;
 return Math.max(MIN_ROW_ACTIONS_WIDTH,icons*26+textButtons*ROW_TEXT_BUTTON_WIDTH+Math.max(0,parts-1)*2+12);
}
/** Width of the leading expand column (one ExpandToggle). */
export const EXPAND_COLUMN_WIDTH=34;

import {useRef,type DragEvent} from "react";
import {ReorderHandle} from "./ReorderHandle";
/**
 * 列排序的唯一操作：拖拉手把（滑鼠、觸控）與上下方向鍵，不另放上移／下移按鈕（使用者 2026-12-23）。
 * 順序與儲存仍由頁面負責；rowProps 掛在列（桌機 tr、手機緊密表格的 attributes）上當拖放目標。
 */
export function useRowReorder<K extends string|number>({ids,disabled,onMove}:{ids:readonly K[];disabled:boolean;onMove:(from:number,to:number)=>void}){
 const dragging=useRef<K|null>(null),off=disabled||ids.length<2;
 const move=(id:K,target:string|null|undefined)=>{const from=ids.indexOf(id),to=ids.findIndex(x=>String(x)===target);if(!off&&from>=0&&to>=0&&from!==to)onMove(from,to)};
 const target=(id:K)=>({"data-reorder-id":String(id)});
 return {
  target,
  rowProps:(id:K)=>({...target(id),
   onDragOver:(e:DragEvent)=>{if(!off&&dragging.current!==null){e.preventDefault();e.dataTransfer.dropEffect="move"}},
   onDrop:(e:DragEvent)=>{e.preventDefault();const from=dragging.current;dragging.current=null;if(from!==null)move(from,String(id))}}),
  handle:(id:K,name:string)=><ReorderHandle label={name+"，拖拉排序（上下方向鍵亦可）"} disabled={off} draggable={!off}
   onDragStart={e=>{dragging.current=id;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",String(id))}} onDragEnd={()=>{dragging.current=null}}
   onPointerDown={e=>{if(e.pointerType!=="mouse"&&!off)e.currentTarget.setPointerCapture(e.pointerId)}}
   onPointerUp={e=>{if(e.pointerType!=="mouse")move(id,document.elementFromPoint(e.clientX,e.clientY)?.closest("[data-reorder-id]")?.getAttribute("data-reorder-id"))}}
   onKeyDown={e=>{if(e.key!=="ArrowUp"&&e.key!=="ArrowDown")return;e.preventDefault();const next=ids[ids.indexOf(id)+(e.key==="ArrowUp"?-1:1)];if(next!==undefined)move(id,String(next))}}/>,
 };
}

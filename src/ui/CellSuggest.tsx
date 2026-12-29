import {useEffect,useRef} from "react";

export interface ItemSuggestion{itemNo:string;name:string}
export interface CellOption{value:string;code?:string;text:string}
/** 輸入格的候選選單（使用者 2026-12-29：品名找商品、單位）：沿用選擇器的樣式，浮在格子下方；格子照樣可以自己打，點選或按上下鍵加 Enter 帶入。 */
export function CellSuggest({label,minWidth,anchor,options,active,onPick,onClose}:{label:string;minWidth:number;anchor:HTMLElement;options:readonly CellOption[];active:number;onPick:(option:CellOption)=>void;onClose:()=>void}){
 const panel=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const popover=panel.current;if(!popover)return;
  popover.showPopover?.();
  const position=()=>{
   const box=anchor.getBoundingClientRect(),width=Math.min(Math.max(box.width,minWidth),window.innerWidth-16);
   popover.style.width=width+"px";popover.style.left=Math.max(8,box.left+width<=window.innerWidth-8?box.left:box.right-width)+"px";
   // 下面放得下就往下開，放不下才往上。
   popover.style.maxHeight="300px";
   const below=window.innerHeight-box.bottom-12,above=box.top-12,up=popover.offsetHeight>below&&above>below;
   popover.style.maxHeight=Math.min(300,Math.max(120,up?above:below))+"px";
   popover.style.top=up?Math.max(8,box.top-popover.offsetHeight-4)+"px":box.bottom+4+"px";
  };
  position();const observer=new ResizeObserver(position);observer.observe(popover);observer.observe(anchor);
  window.addEventListener("scroll",position,true);window.addEventListener("resize",position);
  return()=>{observer.disconnect();window.removeEventListener("scroll",position,true);window.removeEventListener("resize",position)};
 },[anchor,minWidth]);
 useEffect(()=>{
  const outside=(e:PointerEvent)=>{if(e.target!==anchor&&!panel.current?.contains(e.target as Node))onClose()};
  document.addEventListener("pointerdown",outside);return()=>document.removeEventListener("pointerdown",outside);
 });
 useEffect(()=>{panel.current?.querySelector('[data-active="true"]')?.scrollIntoView({block:"nearest"})},[active]);
 return <div ref={panel} popover="manual" className="cy-cell-suggest is-dense" role="listbox" aria-label={label}>
  {options.map((option,index)=><div key={option.value} className="cy-entity-picker-option" role="option" aria-selected={index===active} data-active={index===active||undefined}
   onMouseDown={e=>e.preventDefault()} onClick={()=>onPick(option)}>{option.code?<span className="cy-cell-suggest-code">{option.code}</span>:null}<span>{option.text}</span></div>)}
 </div>;
}

import {useLayoutEffect,useRef,useState} from "react";

/**
 * 金額欄：文字輸入、不出現上下微調鈕。未聚焦時顯示千分位（75,000），聚焦時顯示純數字；
 * onChange 與儲存的值一律是純數字字串。
 */
export function MoneyInput({value,onChange,disabled,className="cy-sheet-input cy-hr-salary-num",label}:{value:string;onChange:(digits:string)=>void;disabled?:boolean;className?:string;label?:string}){
 const [focused,setFocused]=useState(false),ref=useRef<HTMLInputElement>(null);
 // 切成純數字後立刻全選，下一個按鍵直接取代舊值。
 useLayoutEffect(()=>{if(focused)ref.current?.select();},[focused]);
 const shown=focused||value===""?value:Number(value).toLocaleString("zh-TW");
 return <input ref={ref} className={className} type="text" inputMode="numeric" autoComplete="off" aria-label={label} disabled={disabled} value={shown}
  onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)} onChange={e=>onChange(e.target.value.replace(/\D/g,"").replace(/^0+(?=\d)/,""))}/>;
}

import "./status-toggle.css";
/**
 * 狀態按鈕（設定表「狀態」欄共用）：啟用時顯示「啟用中」綠色，按一下變成「停用」灰色，再按一下恢復。
 * 按鈕文字就是目前狀態；寬度固定，切換時欄位不跳動。
 */
export function StatusToggle({checked,onChange,label,disabled=false,onText="啟用中",offText="停用"}:{
 checked:boolean;onChange:(checked:boolean)=>void;label:string;disabled?:boolean;onText?:string;offText?:string;
}){
 return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
  className="cy-status-toggle" onClick={()=>onChange(!checked)}>{checked?onText:offText}</button>;
}

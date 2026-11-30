import "./switch.css";
/**
 * Shared on/off switch for 啟用／停用 inside settings tables. The label beside the track states the
 * current value, so the control reads the same at a glance and to a screen reader.
 */
export function Switch({checked,onChange,label,disabled=false,onText="啟用",offText="停用"}:{
 checked:boolean;onChange:(checked:boolean)=>void;label:string;disabled?:boolean;onText?:string;offText?:string;
}){
 return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
  className="cy-switch" onClick={()=>onChange(!checked)}>
  <span className="cy-switch-track" aria-hidden="true"><span className="cy-switch-thumb"/></span>
  <span className="cy-switch-text">{checked?onText:offText}</span>
 </button>;
}

import "./switch.css";
/**
 * 開關（設定視窗內「開／關」一項權限或功能）：整列可按，右側是開關鈕。
 * 與 StatusToggle 不同：StatusToggle 是表格內的狀態文字鈕，Switch 用在視窗內的列表（一列一項）。
 * `hint` 顯示在標籤旁（例：停用原因）；`indent` 用於附屬於上一列的子項目。
 */
export function Switch({ checked, onChange, label, hint, disabled = false, busy = false, indent = false, title }: {
  checked: boolean; onChange: (checked: boolean) => void; label: string; hint?: string; disabled?: boolean; busy?: boolean; indent?: boolean; title?: string;
}) {
  return <button type="button" role="switch" aria-checked={checked} disabled={disabled || busy} title={title}
    className={"cy-switch-row" + (indent ? " is-indent" : "")} onClick={() => onChange(!checked)}>
    <span className="cy-switch-label">{indent ? <span className="cy-switch-branch" aria-hidden="true">└</span> : null}<span>{label}</span>{hint ? <small>{hint}</small> : null}</span>
    <span className="cy-switch-track" aria-hidden="true"><span className="cy-switch-thumb" /></span>
  </button>;
}

import { Icons } from "../actions/icons";
import "./color-swatches.css";

/**
 * 小畫家式的方格選色（使用者 2026-12-22）：只有色塊、沒有文字；第一格「無」畫斜線，最後一格「自訂」是原生
 * 顏色選擇器。顏色名稱放在 aria-label 與滑鼠提示，螢幕閱讀器與滑鼠使用者仍讀得到。
 */
export function ColorSwatches({ label, value, colors, onChange, disabled = false }: {
  label: string;
  value: string | null;
  colors: readonly { value: string; label: string }[];
  onChange: (value: string | null) => void;
  disabled?: boolean;
}) {
  const custom = value && !colors.some(color => color.value === value) ? value : null;
  const cells = [{ value: null as string | null, label: "無" }, ...colors];
  return <div className="cy-swatches" role="radiogroup" aria-label={label}>
    {cells.map(cell => <button key={cell.label} type="button" role="radio" aria-checked={value === cell.value} aria-label={cell.label}
      data-tooltip={cell.label} disabled={disabled} className={"cy-swatch" + (cell.value ? "" : " none")}
      style={cell.value ? { background: cell.value } : undefined} onClick={() => onChange(cell.value)} />)}
    <span className={"cy-swatch custom" + (custom ? " selected" : "")} data-tooltip="自訂" style={custom ? { background: custom } : undefined}>
      {custom ? null : Icons.add}
      <input type="color" aria-label="自訂顏色" disabled={disabled} value={custom ?? value ?? "#3d63d2"}
        onChange={event => onChange(event.target.value.toLowerCase())} />
    </span>
  </div>;
}

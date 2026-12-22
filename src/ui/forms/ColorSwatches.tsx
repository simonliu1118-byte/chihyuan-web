import { useEffect, useRef } from "react";
import { Icons } from "../actions/icons";
import "./color-swatches.css";

/** 列按鈕上的目前顏色；未設定畫斜線（與「無」格相同）。 */
export function ColorDot({ color }: { color?: string | null }) {
  return <span className={"cy-color-dot" + (color ? "" : " none")} style={color ? { background: color } : undefined} />;
}

/**
 * 小畫家式的方格選色（使用者 2026-12-22）：只有色塊、沒有文字；第一格「無」畫斜線，最後一格「自訂」是原生
 * 顏色選擇器。顏色名稱放在 aria-label 與滑鼠提示，螢幕閱讀器與滑鼠使用者仍讀得到。
 * `onChange` 只在選定時呼叫一次（自訂色在原生選擇器確定後，不是拖曳途中），呼叫端可以直接存檔。
 */
export function ColorSwatches({ label, value, colors, onChange, disabled = false }: {
  label: string;
  value: string | null;
  colors: readonly { value: string; label: string }[];
  onChange: (value: string | null) => void;
  disabled?: boolean;
}) {
  const custom = value && !colors.some(color => color.value === value) ? value : null;
  const input = useRef<HTMLInputElement>(null);
  const changed = useRef(onChange);
  changed.current = onChange;
  // React 的 onChange 在拖曳途中就觸發；原生 change 只在選定後觸發。
  useEffect(() => {
    const element = input.current;
    if (!element) return;
    const commit = () => changed.current(element.value.toLowerCase());
    element.addEventListener("change", commit);
    return () => element.removeEventListener("change", commit);
  }, []);
  const cells = [{ value: null as string | null, label: "無" }, ...colors];
  return <div className="cy-swatches" role="radiogroup" aria-label={label}>
    {cells.map(cell => <button key={cell.label} type="button" role="radio" aria-checked={value === cell.value} aria-label={cell.label}
      data-tooltip={cell.label} disabled={disabled} className={"cy-swatch" + (cell.value ? "" : " none")}
      style={cell.value ? { background: cell.value } : undefined} onClick={() => onChange(cell.value)} />)}
    <span className={"cy-swatch custom" + (custom ? " selected" : "")} data-tooltip="自訂" style={custom ? { background: custom } : undefined}>
      {custom ? null : Icons.add}
      <input ref={input} type="color" aria-label="自訂顏色" disabled={disabled} defaultValue={custom ?? value ?? "#3d63d2"} />
    </span>
  </div>;
}

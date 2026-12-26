import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CheckField } from "../forms/Field";
import "./check-filter.css";

export interface CheckFilterOption { value: string; label: string; /** 畫面上的樣子（例：彩色標籤）；不給就用 label。 */ view?: ReactNode }
export interface CheckFilterGroup { key: string; /** 有 label 的組可整組勾選。 */ label?: string; options: readonly CheckFilterOption[] }

/**
 * 可複選的清單篩選：外觀同下拉選單，點開是浮動勾選清單，勾了立即生效；沒有勾＝全部。
 * `inline` 用在手機「篩選」底部面板：直接攤開，不再疊一層浮動視窗。
 */
export function CheckFilter({ label, allLabel, groups, value, onChange, inline = false }: {
  label: string; allLabel: string; groups: readonly CheckFilterGroup[]; value: readonly string[]; onChange: (value: string[]) => void; inline?: boolean;
}) {
  const [box, setBox] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const open = box !== null;
  useEffect(() => {
    if (!open) return;
    const close = () => setBox(null);
    const outside = (event: PointerEvent) => { const at = event.target as Node; if (!panel.current?.contains(at) && !button.current?.contains(at)) close(); };
    const escape = (event: KeyboardEvent) => { if (event.key !== "Escape") return; event.stopPropagation(); event.preventDefault(); close(); button.current?.focus(); };
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape, true); window.addEventListener("resize", close);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape, true); window.removeEventListener("resize", close); };
  }, [open]);
  // 開啟後把鍵盤焦點移進清單，並把超出右邊的部分往左推。
  useLayoutEffect(() => {
    const node = panel.current;
    if (!open || !node) return;
    const over = node.getBoundingClientRect().right - (document.documentElement.clientWidth - 8);
    if (over > 0) node.style.left = Math.max(8, box.left - over) + "px";
    node.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }, [open]);
  const toggle = () => {
    if (open || !button.current) { setBox(null); return; }
    const at = button.current.getBoundingClientRect(), top = at.bottom + 4;
    setBox({ left: at.left, top, maxHeight: Math.max(200, window.innerHeight - top - 12) });
  };
  const picked = new Set(value), options = groups.flatMap(group => group.options);
  const set = (values: readonly string[], on: boolean) => {
    const next = new Set(value);
    for (const item of values) if (on) next.add(item); else next.delete(item);
    onChange(options.filter(option => next.has(option.value)).map(option => option.value));
  };
  const names = options.filter(option => picked.has(option.value)).map(option => option.label);
  const summary = !names.length ? allLabel : names.length <= 2 ? names.join("、") : `${names[0]} 等 ${names.length} 項`;
  const list = <div className="cy-check-filter-list">
    {groups.filter(group => group.options.length).map(group => {
      const values = group.options.map(option => option.value), count = values.filter(item => picked.has(item)).length;
      return <div key={group.key} className="cy-check-filter-group" role="group" aria-label={group.label ?? label}>
        {group.label ? <div className="cy-check-filter-head"><CheckField label={group.label} checked={count === values.length}
          ref={node => { if (node) node.indeterminate = count > 0 && count < values.length; }} onChange={event => set(values, event.target.checked)} /></div> : null}
        <div className="cy-check-filter-options">{group.options.map(option => <CheckField key={option.value} label={option.view ?? option.label}
          aria-label={option.label} checked={picked.has(option.value)} onChange={event => set([option.value], event.target.checked)} />)}</div>
      </div>;
    })}
    <button type="button" className="cy-op-button mini soft cy-check-filter-clear" disabled={!names.length} onClick={() => onChange([])}>清除</button>
  </div>;
  if (inline) return <div role="group" aria-label={label}>{list}</div>;
  return <>
    <button ref={button} type="button" className="cy-op-input cy-check-filter-button" aria-haspopup="dialog" aria-expanded={open} aria-label={`${label}：${summary}`} onClick={toggle}>
      <span>{summary}</span><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3.4" aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg>
    </button>
    {box ? createPortal(<div ref={panel} className="cy-check-filter-popover" role="dialog" aria-label={label} style={box}>{list}</div>, document.body) : null}
  </>;
}

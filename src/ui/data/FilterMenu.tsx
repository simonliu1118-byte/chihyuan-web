import { useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CheckField } from "../forms/Field";
import { useFilterPopover } from "./useFilterPopover";
import "./filter-menu.css";

export interface FilterOption { value: string; label: string; /** 畫面上的樣子（例：彩色標籤）；不給就用 label。 */ view?: ReactNode }
export interface FilterGroup { key: string; /** 有 label 的組可整組勾選。 */ label?: string; options: readonly FilterOption[] }
export interface FilterSection { key: string; label: string; /** 有 label 的組自成一列、可整組勾選（例：北部）。 */ groups: readonly FilterGroup[]; /** 上方多一個「…全選」勾選框。 */ selectAll?: string }

const chevron = <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3.4" aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg>;

/**
 * 選項多的清單篩選（使用者 2026-12-27）：一顆按鈕，點開左邊選類別、右邊只列那一類的選項，視窗不會太高。
 * 只有一個類別時不顯示左邊，各組直接往下排（例：商品標籤）；而且只有一組時一項一列，視窗較窄（例：工單狀態，右邊可放筆數）。可複選，勾了立即生效，沒有勾＝全部；按鈕與左邊類別都顯示已勾幾項。電腦與手機共用。
 */
export function FilterMenu({ label = "篩選", sections, value, onChange }: {
  label?: string; sections: readonly FilterSection[]; value: readonly string[]; onChange: (value: string[]) => void;
}) {
  const { box, open, button, panel, toggle } = useFilterPopover();
  const shown = sections.filter(section => section.groups.some(group => group.options.length));
  const [activeKey, setActiveKey] = useState("");
  const active = shown.find(section => section.key === activeKey) ?? shown[0];
  const picked = new Set(value);
  const optionsOf = (section: FilterSection) => section.groups.flatMap(group => group.options);
  const all = shown.flatMap(optionsOf);
  const countOf = (options: readonly FilterOption[]) => options.filter(option => picked.has(option.value)).length;
  const total = countOf(all);
  const set = (values: readonly string[], on: boolean) => {
    const next = new Set(value);
    for (const item of values) if (on) next.add(item); else next.delete(item);
    onChange(all.filter(option => next.has(option.value)).map(option => option.value));
  };
  const move = (event: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (at + step + shown.length) % shown.length;
    setActiveKey(shown[next]!.key);
    (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  };
  const check = (option: FilterOption) => <CheckField key={option.value} label={option.view ?? option.label} aria-label={option.label}
    checked={picked.has(option.value)} onChange={event => set([option.value], event.target.checked)} />;
  const checkAll = (text: string, options: readonly FilterOption[]) => { const count = countOf(options);
    return <CheckField label={text} checked={count === options.length} ref={node => { if (node) node.indeterminate = count > 0 && count < options.length; }}
      onChange={event => set(options.map(option => option.value), event.target.checked)} />; };
  const single = shown.length === 1;
  const longest = active ? Math.max(...optionsOf(active).map(option => Array.from(option.label).length + (option.view ? 1 : 0))) : 0;
  return <>
    <button ref={button} type="button" className={"cy-op-input cy-list-tool" + (total ? " is-on" : "")} aria-haspopup="dialog" aria-expanded={open}
      aria-label={total ? `${label}：已選 ${total} 項` : label} onClick={toggle}><span>{label}{total ? <b> {total}</b> : null}</span>{chevron}</button>
    {box && active ? createPortal(<div ref={panel} className={"cy-filter-menu" + (single ? " is-single" + (active.groups.length === 1 ? " is-list" : "") : "")} role="dialog" aria-label={label} style={box}>
      {single ? null : <div className="cy-filter-menu-tabs" role="tablist" aria-orientation="vertical" aria-label={label + "類別"}>
        {shown.map((section, at) => { const count = countOf(optionsOf(section));
          return <button key={section.key} type="button" role="tab" aria-selected={section === active} tabIndex={section === active ? 0 : -1}
            onClick={() => setActiveKey(section.key)} onKeyDown={event => move(event, at)}>{section.label}{count ? <b aria-label={`已選 ${count} 項`}>{count}</b> : null}</button>; })}
      </div>}
      <div className="cy-filter-menu-body" role={single ? "group" : "tabpanel"} aria-label={active.label}>
        {active.selectAll ? <div className="cy-filter-menu-all">{checkAll(active.selectAll, optionsOf(active))}</div> : null}
        {active.groups.filter(group => group.options.length).map(group => single && active.groups.length === 1
          ? <div key={group.key} className="cy-filter-menu-list">{group.options.map(check)}</div> : group.label || single
          ? <div key={group.key} className="cy-filter-menu-group" role="group" aria-label={group.label}>
            {group.label ? checkAll(group.label, group.options) : <span />}
            <div>{group.options.map(check)}</div></div>
          : <div key={group.key} className="cy-filter-menu-options" data-long={longest > 7 || undefined}>{group.options.map(check)}</div>)}
      </div>
      <div className="cy-filter-menu-foot"><button type="button" className="cy-op-button mini soft" disabled={!total} onClick={() => onChange([])}>清除全部</button></div>
    </div>, document.body) : null}
  </>;
}

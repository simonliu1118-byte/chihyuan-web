import { useRef, type InputHTMLAttributes } from "react";
import { Icons } from "../actions/icons";
import "./search-input.css";

type SearchInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange" | "className"> & {
  "aria-label": string; value: string; onChange: (value: string) => void;
  /** 加在外框上，控制寬度與排列。 */ className?: string;
};

/** 全站搜尋框（使用者 2026-12-28）：有字時最右邊有小 X，一按清空並留在框裡；電腦手機相同，不用瀏覽器內建的 X。 */
export function SearchInput({ value, onChange, className, ...input }: SearchInputProps) {
  const box = useRef<HTMLInputElement>(null);
  return <span className={"cy-search-input" + (className ? " " + className : "")}>
    <input {...input} ref={box} type="search" className="cy-op-input" value={value} onChange={event => onChange(event.target.value)} />
    {value && !input.disabled ? <button type="button" className="cy-search-clear" aria-label="清空搜尋" title="清空" tabIndex={-1}
      onMouseDown={event => event.preventDefault()} onClick={event => { event.preventDefault(); onChange(""); box.current?.focus(); }}>{Icons.close}</button> : null}
  </span>;
}

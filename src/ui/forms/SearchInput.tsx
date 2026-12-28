import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { Icons } from "../actions/icons";
import { searchWait } from "./search-wait";
import "./search-input.css";

type SearchInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange" | "className"> & {
  "aria-label": string; value: string; onChange: (value: string) => void;
  /** 加在外框上，控制寬度與排列。 */ className?: string;
  /** 搜尋會向資料庫查時給 true：停頓一下才呼叫 `onChange`（時間見 search-wait.ts）；按 Enter、按 X 或離開搜尋框立即送出。 */ wait?: boolean;
};

const isPhone = () => window.matchMedia("(pointer: coarse)").matches;

/** 全站搜尋框（使用者 2026-12-28）：有字時最右邊有小 X，一按清空並留在框裡；電腦手機相同，不用瀏覽器內建的 X。 */
export function SearchInput({ value, onChange, className, wait = false, onKeyDown, onBlur, onCompositionUpdate, onCompositionEnd, ...input }: SearchInputProps) {
  const box = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(value);
  /** 頁面目前的搜尋字；與它不同的 `value` 是頁面自己改的（例如換頁籤時清空）。 */ const sent = useRef(value);
  const timer = useRef(0), composing = useRef("");
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    if (value === sent.current) return;
    window.clearTimeout(timer.current);
    sent.current = value;
    setTyped(value);
  }, [value]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const send = (next: string) => {
    window.clearTimeout(timer.current);
    if (next === sent.current) return;
    sent.current = next;
    latest.current(next);
  };
  const schedule = (next: string) => {
    window.clearTimeout(timer.current);
    if (next === "") send(next);
    else timer.current = window.setTimeout(() => send(next), searchWait(composing.current, isPhone()));
  };
  const change = (next: string) => { setTyped(next); if (wait) schedule(next); else send(next); };
  const shown = wait ? typed : value;
  return <span className={"cy-search-input" + (className ? " " + className : "")}>
    <input enterKeyHint="search" {...input} ref={box} type="search" className="cy-op-input" value={shown} onChange={event => change(event.target.value)}
      onCompositionUpdate={event => { composing.current = event.data; onCompositionUpdate?.(event); }}
      onCompositionEnd={event => { composing.current = ""; if (wait) schedule(event.currentTarget.value); onCompositionEnd?.(event); }}
      onBlur={event => { if (wait) send(event.currentTarget.value); onBlur?.(event); }}
      onKeyDown={event => {
        onKeyDown?.(event);
        // 229＝這個 Enter 是給輸入法選字用的。
        if (!wait || event.key !== "Enter" || event.keyCode === 229) return;
        event.preventDefault();
        send(event.currentTarget.value);
        // 手機按搜尋鍵：收起鍵盤看結果。
        if (isPhone()) event.currentTarget.blur();
      }} />
    {shown && !input.disabled ? <button type="button" className="cy-search-clear" aria-label="清空搜尋" title="清空" tabIndex={-1}
      onMouseDown={event => event.preventDefault()} onClick={event => { event.preventDefault(); composing.current = ""; setTyped(""); send(""); box.current?.focus(); }}>{Icons.close}</button> : null}
  </span>;
}

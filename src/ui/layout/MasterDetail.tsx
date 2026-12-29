import { useCallback, useState, type ReactNode } from "react";
import { Loading } from "../feedback/Loading";

/**
 * List/detail workspace. Wide screens show both panes; phones (≤ 820px) show one pane at a time.
 * `open` is the person's explicit intent to look at a record (tap a row, 新增, 修改); automatic
 * first-row selection on wide screens never hides the list on a phone.
 */
export function useMasterDetailPane() {
  const [detailOpen, setDetailOpen] = useState(false);
  const open = useCallback(() => {
    setDetailOpen(true);
    if (window.matchMedia("(max-width: 820px)").matches) window.scrollTo({ top: 0 });
  }, []);
  const close = useCallback(() => setDetailOpen(false), []);
  return { pane: detailOpen ? "detail" as const : "list" as const, open, close };
}

/** Phone-only back link at the top of the detail pane. `trailing` (e.g. the ⋯ menu) sits at the far right of the same line. */
export function MasterDetailBack({ label, onBack, disabled, trailing }: { label: string; onBack: () => void; disabled?: boolean; trailing?: ReactNode }) {
  const back = <button type="button" className="cy-md-back" disabled={disabled} onClick={onBack}>
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>{label}
  </button>;
  return trailing ? <div className="cy-md-back-row">{back}{trailing}</div> : back;
}

/**
 * Detail pane without a record: 載入中 while the picked one is being read, otherwise what to do next.
 * `loading` is required so every module says which of the two it is (user 2026-12-30: switching must never flash 尚未選擇).
 */
export function MasterDetailEmpty({ title, hint, loading }: { title: string; hint?: ReactNode; loading: boolean }) {
  if (loading) return <Loading />;
  return <div className="cy-md-empty"><div><strong>{title}</strong>{hint ? <p>{hint}</p> : null}</div></div>;
}

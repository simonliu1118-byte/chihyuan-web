import { useId, useState, type FormEvent, type ReactNode } from "react";
import { FormSection } from "../../ui/forms/Field";
import { enterAdvancesFields } from "../../ui/foundation/enter-advance";
import { formatDateTime } from "../../ui/foundation/format";
import { Dialog, type DialogSize } from "../../ui/overlays/Dialog";
import "./hr-settings.css";

/** One category of 人事設定: a header (title, hint, 「＋ 新增…」) above a single table. */
export function SettingsPane({ title, hint, lastUpdate, schedule, running: externalRunning, actionLabel, busyLabel, onAction, actionDisabled, error, notice, extraActions, children }: {
  /** 最後更新 (ISO time, null = never) and the schedule hint: shown on two lines under the title (schedule, then 最後更新) (the four 官方更新 panes). */
  lastUpdate?: string | null; schedule?: string; /** A background update is running (spinner + busyLabel), e.g. after coming back to the pane. */ running?: boolean;
  extraActions?: ReactNode; title: string; hint?: ReactNode; actionLabel?: string; onAction?: () => void | Promise<unknown>; actionDisabled?: boolean;
  /** Shown with a spinner while an async onAction runs (e.g. 立即更新 → 更新中…), so a long download visibly runs (user 2026-12-14). */
  busyLabel?: string; error?: string | null; notice?: string | null; children: ReactNode;
}) {
  const [ownRunning, setRunning] = useState(false);
  const running = ownRunning || !!externalRunning;
  async function act() {
    const result = onAction?.();
    if (!(result instanceof Promise)) return;
    setRunning(true);
    try { await result; } finally { setRunning(false); }
  }
  return <section className="cy-hrs-pane" aria-label={title}>
    <header className="cy-hrs-pane-head">
      <div><h3>{title}</h3>{hint ? <p>{hint}</p> : null}</div>
      {actionLabel ? <div className="cy-hrs-pane-actions">{extraActions}<button type="button" className="cy-op-button primary" disabled={actionDisabled || running} aria-busy={running || undefined} onClick={() => void act()}>{running && busyLabel ? busyLabel : actionLabel}</button></div> : null}
      {schedule !== undefined ? <p className="cy-hrs-pane-meta"><span>{schedule}</span><span>最後更新：{lastUpdate ? formatDateTime(lastUpdate) : "尚未更新"}</span></p> : null}
    </header>
    {error ? <p role="alert" className="cy-notice cy-notice-danger">{error}</p> : null}
    {notice ? <p role="status" className="cy-notice">{notice}</p> : null}
    {children}
  </section>;
}

export function SettingsTable({ label, head, columns, empty, stacked = false, className, children }: { className?: string; label: string; head: ReactNode; columns?: ReactNode; empty?: string; stacked?: boolean; children: ReactNode }) {
  return <div className="cy-op-table-wrap cy-hrs-table-wrap"><table className={`cy-op-table cy-hrs-table${stacked ? " cy-rt" : ""}${className ? " " + className : ""}`} aria-label={label}>
    {columns?<colgroup>{columns}</colgroup>:null}<thead><tr>{head}</tr></thead><tbody>{children}</tbody></table>
    {empty ? <p className="cy-op-empty">{empty}</p> : null}</div>;
}

/** Add / edit opens here instead of turning a table row into inputs. */
export function SettingsEditor({ title, size = "medium", busy, error, submitLabel = "儲存", note, onClose, onSubmit, children }: {
  title: string; note?: ReactNode; size?: DialogSize; busy: boolean; error?: string | null; submitLabel?: string;
  onClose: () => void; onSubmit: (event: FormEvent) => void; children: ReactNode;
}) {
  const formId = useId();
  return <Dialog open title={title} size={size} dismissible={!busy} showCloseButton={false} onClose={onClose} footer={
    <div className="cy-dialog-action-row">
      <button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>取消</button>
      <button type="submit" form={formId} className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>{submitLabel}</button>
    </div>
  }>
    <form id={formId} className="cy-op-form" onKeyDown={enterAdvancesFields} onSubmit={onSubmit}>
      {error ? <p role="alert" className="cy-notice cy-notice-danger">{error}</p> : null}
      <FormSection>{children}</FormSection>
      {note}
    </form>
  </Dialog>;
}

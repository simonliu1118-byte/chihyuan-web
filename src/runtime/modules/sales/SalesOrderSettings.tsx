import { useEffect, useState, type FormEvent } from "react";
import { OVERDUE_STEPS, SALES_ORDER_STEPS, type OverdueStep } from "../../../../shared/sales-work-order";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { Loading } from "../../../ui/feedback/Loading";
import { CheckField } from "../../../ui/forms/Field";
import { RecordSheet } from "../../../ui/forms/RecordSheet";
import { enterAdvancesFields } from "../../../ui/foundation/enter-advance";
import { useUnsavedChangesGuard } from "../../../ui/foundation/useUnsavedChangesGuard";
import { Dialog } from "../../../ui/overlays/Dialog";
import { ModuleSettingsGear } from "../../../ui/shell/ModuleSettingsGear";
import { loadSalesOrderSettings, saveSalesOrderSettings, type SalesOrderSettingsState } from "../../api/sales-order-client";
import { errorText } from "../finance/finance-events";
import "./sales-order.css";

const label = (step: OverdueStep) => SALES_ORDER_STEPS.find(item => item.key === step)!.label;

/** 銷售工單設定：銷貨單別、計時用的工作時間、各步驟超時天數。 */
function SalesOrderSettingsDialog({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<SalesOrderSettingsState | null>(null), [days, setDays] = useState<Record<string, string>>({}), [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  useUnsavedChangesGuard({ active: dirty, blocked: busy });
  const open = (next: SalesOrderSettingsState) => { setState(next); setDays(Object.fromEntries(OVERDUE_STEPS.map(step => [step, String(next.settings.overdueDays[step])]))); setDirty(false); };
  useEffect(() => { loadSalesOrderSettings().then(open, error => reportError(errorText(error))); }, [reportError]);
  const patch = (next: Partial<SalesOrderSettingsState["settings"]>) => { setDirty(true); setState(old => old && { ...old, settings: { ...old.settings, ...next } }); };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!state || busy) return;
    setBusy(true); setMessage(null);
    try { open(await saveSalesOrderSettings({ ...state.settings, overdueDays: Object.fromEntries(OVERDUE_STEPS.map(step => [step, Number(days[step])])) as Record<OverdueStep, number> }, state.revision)); setMessage("已儲存"); }
    catch (error) { reportError(errorText(error)); } finally { setBusy(false); }
  }
  const settings = state?.settings, pair = "minmax(0,1fr) minmax(0,1fr)";
  const overdue = (step: OverdueStep) => ({ label: label(step) + "超過", required: true, view: "", editGroup: <span className="cy-order-days"><input className="cy-op-input" aria-label={label(step) + "超過幾天算超時"} inputMode="decimal" required maxLength={4} disabled={busy} value={days[step] ?? ""} data-enter-advance="true"
    onChange={event => { setDirty(true); setDays(old => ({ ...old, [step]: event.target.value.replace(/[^\d.]/g, "") })); }} />天</span> });
  return <Dialog open size="medium" className="cy-order-settings" title="銷售工單設定" showCloseButton={false} dismissible={false} onClose={onClose}
    footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>{dirty ? "取消" : "關閉"}</button><button type="submit" form="cy-order-settings" className="cy-op-button primary" disabled={busy || !dirty}>儲存</button></div>}>
    <FeedbackBanner message={message} tone={tone} />
    {!settings ? <Loading /> : <form id="cy-order-settings" onKeyDown={enterAdvancesFields} onSubmit={event => void submit(event)}>
      <RecordSheet label="銷售工單設定" editing labels="left" pairs rows={[
        { columns: pair, cells: [{ label: "銷貨單別", span: 2, view: "", edit: <input className="cy-op-input" maxLength={4} disabled={busy} value={settings.documentKind} onChange={event => patch({ documentKind: event.target.value.toUpperCase() })} /> }] },
        { columns: pair, cells: [{ label: "工作日", span: 2, required: true, view: "", editGroup: <div className="cy-order-weekdays">{[1, 2, 3, 4, 5, 6, 0].map(day => <CheckField key={day} label={"日一二三四五六"[day]} disabled={busy} checked={settings.workDays.includes(day)}
          onChange={() => patch({ workDays: settings.workDays.includes(day) ? settings.workDays.filter(value => value !== day) : [...settings.workDays, day] })} />)}</div> }] },
        { columns: pair, cells: [{ label: "上班", required: true, view: "", edit: <input type="time" className="cy-op-input" disabled={busy} value={settings.start} onChange={event => patch({ start: event.target.value })} /> },
          { label: "下班", required: true, view: "", edit: <input type="time" className="cy-op-input" disabled={busy} value={settings.end} onChange={event => patch({ end: event.target.value })} /> }] },
        { columns: pair, cells: [overdue("erp"), overdue("price")] }, { columns: pair, cells: [overdue("print"), overdue("pick")] }, { columns: pair, cells: [{ ...overdue("ship"), span: 2 }] }]} />
    </form>}
  </Dialog>;
}
export function SalesOrderSettingsButton() {
  const [open, setOpen] = useState(false);
  return <><ModuleSettingsGear moduleLabel="銷售工單" expanded={open} onClick={() => setOpen(true)} />{open ? <SalesOrderSettingsDialog onClose={() => setOpen(false)} /> : null}</>;
}

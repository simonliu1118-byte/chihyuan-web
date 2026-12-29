import { useEffect, useMemo, useState } from "react";
import { DOCUMENT_KIND_LABELS, DOCUMENT_KIND_NAME_LIMIT, type DocumentKind, type DocumentKindList, type DocumentKinds } from "../../../../shared/finance";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { Loading } from "../../../ui/feedback/Loading";
import { Field } from "../../../ui/forms/Field";
import { useUnsavedChangesGuard } from "../../../ui/foundation/useUnsavedChangesGuard";
import { Dialog } from "../../../ui/overlays/Dialog";
import { useConfirmation } from "../../../ui/overlays/useConfirmation";
import { SegmentedControl } from "../../../ui/primitives/SegmentedControl";
import { ModuleSettingsGear } from "../../../ui/shell/ModuleSettingsGear";
import { loadDocumentKinds, saveDocumentKinds } from "../../api/finance-client";
import { SortableSettingsTable, type SettingsColumn } from "../SortableSettingsTable";
import { errorText } from "./finance-events";
import "../module-settings.css";

type Row = DocumentKind & { id: number };
const LISTS = (Object.keys(DOCUMENT_KIND_LABELS) as DocumentKindList[]).map(value => ({ value, label: DOCUMENT_KIND_LABELS[value] + "單別" }));

/** 財務設定（使用者 2026-12-29）：結帳單、收款單的 ERP 單別；對帳時照這裡的順序選，第一個是預設。 */
function FinanceSettingsDialog({ onClose }: { onClose: () => void }) {
  const [kinds, setKinds] = useState<DocumentKinds | null>(null), [list, setList] = useState<DocumentKindList>("bill"), [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ id: number | null; code: string; name: string } | null>(null);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  const { confirm, confirmationDialog } = useConfirmation();
  useUnsavedChangesGuard({ active: draft !== null, blocked: busy });
  useEffect(() => { loadDocumentKinds().then(setKinds).catch(error => reportError(errorText(error))); }, [reportError]);
  const rows = useMemo<Row[]>(() => (kinds?.[list] ?? []).map((kind, index) => ({ ...kind, id: index + 1 })), [kinds, list]);
  async function save(next: readonly DocumentKind[]): Promise<boolean> {
    if (!kinds || busy) return false;
    setBusy(true); setMessage(null);
    try { setKinds(await saveDocumentKinds(list, next.map(({ code, name, isActive }) => ({ code, name, isActive })), kinds.revision)); setDraft(null); return true; }
    catch (error) { reportError(errorText(error)); return false; }
    finally { setBusy(false); }
  }
  function saveDraft() {
    if (!draft) return;
    if (!draft.code.trim()) { reportError("請填寫單別"); return; }
    const value = { code: draft.code, name: draft.name };
    void save(draft.id === null ? [...rows, { ...value, isActive: true }] : rows.map(row => row.id === draft.id ? { ...row, ...value } : row));
  }
  async function remove(row: Row) {
    if (await confirm({ title: "刪除單別", description: `確定刪除「${row.code}」？已經填好的單號不受影響。`, confirmLabel: "刪除", confirmTone: "danger" })) void save(rows.filter(other => other.id !== row.id));
  }
  async function close() {
    if (!draft || await confirm({ title: "放棄尚未儲存的設定？", description: "目前新增或修改的單別尚未儲存，確定關閉？", confirmLabel: "放棄並關閉", confirmTone: "danger" })) onClose();
  }
  const input = (key: "code" | "name", label: string, max: number) => () => <Field label={label} required={key === "code"} presentation="cell"><input className="cy-sheet-input" autoFocus={key === "code"} disabled={busy}
    maxLength={max} placeholder={label} value={draft?.[key] ?? ""} onChange={event => setDraft(current => current && { ...current, [key]: event.target.value })} /></Field>;
  const columns: SettingsColumn<Row>[] = [{ key: "code", header: "單別", width: "8em", view: row => row.code, edit: input("code", "單別", 4) },
    { key: "name", header: "門市／用途", view: row => row.name, edit: input("name", "門市／用途", DOCUMENT_KIND_NAME_LIMIT) }];
  return <Dialog open title="財務設定" size="medium" className="cy-module-settings-dialog" dismissible={false} showCloseButton={false} onClose={() => void close()}
    footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" onClick={() => void close()}>關閉設定</button></div>}>
    <FeedbackBanner message={message} tone={tone} />
    <div className="cy-page-toolbar">
      <SegmentedControl label="設定項目" value={list} disabled={busy} options={LISTS} onChange={next => { setList(next); setDraft(null); }} />
      <button type="button" className="cy-op-button primary compact cy-settings-add" disabled={busy || !kinds || draft !== null} onClick={() => setDraft({ id: null, code: "", name: "" })}>＋ 新增單別</button>
    </div>
    {!kinds ? <Loading /> : <SortableSettingsTable key={list} label={DOCUMENT_KIND_LABELS[list] + "單別"} rows={rows} rowName={row => row.code} columns={columns} editable busy={busy}
      editingId={draft ? draft.id : undefined} onEdit={row => setDraft({ id: row.id, code: row.code, name: row.name })} onSave={saveDraft} onCancel={() => setDraft(null)}
      onReorder={ids => save(ids.map(id => rows[id - 1]))} onToggle={row => void save(rows.map(other => other.id === row.id ? { ...other, isActive: !other.isActive } : other))}
      canDelete={() => true} onDelete={row => void remove(row)} />}
    {confirmationDialog}
  </Dialog>;
}
export function FinanceSettingsButton() {
  const [open, setOpen] = useState(false);
  return <><ModuleSettingsGear moduleLabel="財務" expanded={open} onClick={() => setOpen(true)} />{open ? <FinanceSettingsDialog onClose={() => setOpen(false)} /> : null}</>;
}

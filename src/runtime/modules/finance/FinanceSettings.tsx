import { useEffect, useMemo, useState } from "react";
import { DOCUMENT_KIND_LABELS, DOCUMENT_KIND_NAME_LIMIT, type DocumentKind, type DocumentKinds, type PayableList } from "../../../../shared/finance";
import type { CyWebModuleCode } from "../../../../shared/modules";
import { IconButton } from "../../../ui/actions/IconButton";
import { Icons } from "../../../ui/actions/icons";
import { RowActions, rowActionsWidth } from "../../../ui/actions/RowActions";
import { ListTable } from "../../../ui/data/ListTable";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { Loading } from "../../../ui/feedback/Loading";
import { Field } from "../../../ui/forms/Field";
import { useUnsavedChangesGuard } from "../../../ui/foundation/useUnsavedChangesGuard";
import { Dialog } from "../../../ui/overlays/Dialog";
import { useConfirmation } from "../../../ui/overlays/useConfirmation";
import { ModuleSettingsGear } from "../../../ui/shell/ModuleSettingsGear";
import { loadDocumentKinds, loadPayables, saveDocumentKinds, saveSeparateSuppliers } from "../../api/finance-client";
import { SortableSettingsTable, type SettingsColumn } from "../SortableSettingsTable";
import { errorText } from "./finance-events";
import "../module-settings.css";

type Row = DocumentKind & { id: number };
const list = "receipt", TITLE = DOCUMENT_KIND_LABELS[list] + "單別";

/** 財務設定（使用者 2026-12-29）：收款單的 ERP 單別；對帳時照這裡的順序選，第一個是預設。 */
function DocumentKindSettings({ onDraft }: { onDraft: (open: boolean) => void }) {
  const [kinds, setKinds] = useState<DocumentKinds | null>(null), [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ id: number | null; code: string; name: string } | null>(null);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  const { confirm, confirmationDialog } = useConfirmation();
  useUnsavedChangesGuard({ active: draft !== null, blocked: busy });
  const drafting = draft !== null;
  useEffect(() => { onDraft(drafting); }, [drafting, onDraft]);
  useEffect(() => { loadDocumentKinds().then(setKinds).catch(error => reportError(errorText(error))); }, [reportError]);
  const rows = useMemo<Row[]>(() => (kinds?.[list] ?? []).map((kind, index) => ({ ...kind, id: index + 1 })), [kinds]);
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
  const input = (key: "code" | "name", label: string, max: number) => () => <Field label={label} required={key === "code"} presentation="cell"><input className="cy-sheet-input" autoFocus={key === "code"} disabled={busy}
    maxLength={max} placeholder={label} value={draft?.[key] ?? ""} onChange={event => setDraft(current => current && { ...current, [key]: event.target.value })} /></Field>;
  const columns: SettingsColumn<Row>[] = [{ key: "code", header: "單別", width: "8em", view: row => row.code, edit: input("code", "單別", 4) },
    { key: "name", header: "門市／用途", view: row => row.name, edit: input("name", "門市／用途", DOCUMENT_KIND_NAME_LIMIT) }];
  return <section>
    <FeedbackBanner message={message} tone={tone} />
    <div className="cy-page-toolbar">
      <h3>{TITLE}</h3>
      <button type="button" className="cy-op-button primary compact cy-settings-add" disabled={busy || !kinds || draft !== null} onClick={() => setDraft({ id: null, code: "", name: "" })}>＋ 新增單別</button>
    </div>
    {!kinds ? <Loading /> : <SortableSettingsTable label={TITLE} rows={rows} rowName={row => row.code} columns={columns} editable busy={busy}
      editingId={draft ? draft.id : undefined} onEdit={row => setDraft({ id: row.id, code: row.code, name: row.name })} onSave={saveDraft} onCancel={() => setDraft(null)}
      onReorder={ids => save(ids.map(id => rows[id - 1]))} onToggle={row => void save(rows.map(other => other.id === row.id ? { ...other, isActive: !other.isActive } : other))}
      canDelete={() => true} onDelete={row => void remove(row)} />}
    {confirmationDialog}
  </section>;
}

/** 應付帳款分開列的廠商（使用者 2026-12-30）：另外列在最上面，不算進一般廠商的合計。加入、移除立即儲存。 */
function SeparateSupplierSettings() {
  const [list, setList] = useState<PayableList | null>(null), [busy, setBusy] = useState(false);
  const [message, , reportError, tone] = useFeedbackMessage<string | null>(null);
  useEffect(() => { loadPayables().then(setList).catch(error => reportError(errorText(error))); }, [reportError]);
  const names = useMemo(() => new Map((list?.rows ?? []).map(row => [row.supplierNo, row.supplierName])), [list]);
  async function save(next: string[]) {
    setBusy(true);
    try { const separate = await saveSeparateSuppliers(next); setList(current => current && { ...current, separate }); } catch (error) { reportError(errorText(error)); } finally { setBusy(false); }
  }
  const chosen = list?.separate ?? [];
  return <section>
    <FeedbackBanner message={message} tone={tone} />
    <div className="cy-page-toolbar"><h3>應付帳款分開列的廠商</h3>
      <select className="cy-op-input cy-finance-add-supplier" aria-label="加入廠商" value="" disabled={busy || !list} onChange={event => { if (event.target.value) void save([...chosen, event.target.value]); }}>
        <option value="">＋ 加入廠商</option>{[...names].filter(([no]) => !chosen.includes(no)).map(([no, name]) => <option key={no} value={no}>{no} {name}</option>)}</select></div>
    {!list ? <Loading /> : <ListTable label="應付帳款分開列的廠商" minWidth={0} className="cy-finance-bills cy-finance-codes" widths={[110, undefined, rowActionsWidth(1)]} heads={[{ key: "no", label: "廠商編號" }, { key: "name", label: "供應商" }, { key: "do", label: "操作", align: "center" }]}>
      <tbody>{chosen.map(no => <tr key={no}><td>{no}</td><td>{names.get(no) ?? "—"}</td><td><RowActions><IconButton variant="table" tone="danger" icon={Icons.remove} label={"移除 " + no} tooltip="移除" disabled={busy} onClick={() => void save(chosen.filter(other => other !== no))} /></RowActions></td></tr>)}
        {chosen.length ? null : <tr><td colSpan={3}>尚未選擇</td></tr>}</tbody></ListTable>}
  </section>;
}

function FinanceSettingsDialog({ kinds, payables, onClose }: { kinds: boolean; payables: boolean; onClose: () => void }) {
  const [drafting, setDrafting] = useState(false), { confirm, confirmationDialog } = useConfirmation();
  async function close() {
    if (!drafting || await confirm({ title: "放棄尚未儲存的設定？", description: "目前新增或修改的單別尚未儲存，確定關閉？", confirmLabel: "放棄並關閉", confirmTone: "danger" })) onClose();
  }
  return <Dialog open title="財務設定" size="medium" className="cy-module-settings-dialog" dismissible={false} showCloseButton={false} onClose={() => void close()}
    footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" onClick={() => void close()}>關閉設定</button></div>}>
    <div className="cy-finance-settings">{kinds ? <DocumentKindSettings onDraft={setDrafting} /> : null}{payables ? <SeparateSupplierSettings /> : null}</div>
    {confirmationDialog}
  </Dialog>;
}
export function FinanceSettingsButton({ allowedModules }: { allowedModules: ReadonlySet<CyWebModuleCode> }) {
  const [open, setOpen] = useState(false);
  return <><ModuleSettingsGear moduleLabel="財務" expanded={open} onClick={() => setOpen(true)} />{open ? <FinanceSettingsDialog kinds={allowedModules.has("FINANCE_RECONCILE")} payables={allowedModules.has("FINANCE_PAYABLE")} onClose={() => setOpen(false)} /> : null}</>;
}

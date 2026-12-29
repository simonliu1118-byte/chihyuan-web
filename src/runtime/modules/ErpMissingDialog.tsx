import { useEffect, useState } from "react";
import { ERP_MISSING_ENTITIES, type ErpMissingDecision, type ErpMissingRow } from "../../../shared/erp-missing";
import { apiRequest } from "../../api/client";
import { IconButton } from "../../ui/actions/IconButton";
import { RowActions, rowActionsWidth } from "../../ui/actions/RowActions";
import { Icons } from "../../ui/actions/icons";
import { CompactTable } from "../../ui/data/CompactTable";
import { FeedbackBanner, useFeedbackMessage } from "../../ui/feedback/FeedbackProvider";
import { Loading } from "../../ui/feedback/Loading";
import { formatDate } from "../../ui/foundation/format";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { Dialog } from "../../ui/overlays/Dialog";
import { useConfirmation } from "../../ui/overlays/useConfirmation";
import { StatusChip } from "../../ui/primitives/StatusChip";
import { signalHubUpdated } from "../api/home-hub-client";
import "./erp-missing.css";

const PATH = "/api/business/erp-missing";
const keyOf = (row: ErpMissingRow) => row.entity + row.id;
const errorText = (error: unknown) => error instanceof Error ? error.message : "操作失敗，請稍後再試";

/** ERP 同步查不到的商品、客戶、供應商（使用者 2026-12-29）：不自動標已刪除，由超級管理員勾選決定。從小鈴鐺打開。 */
export function ErpMissingDialog({ onClose }: { onClose: () => void }) {
  const compact = useCompactLayout();
  const [rows, setRows] = useState<ErpMissingRow[] | null>(null), [picked, setPicked] = useState<ReadonlySet<string>>(new Set()), [busy, setBusy] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  const { confirm, confirmationDialog } = useConfirmation();
  useEffect(() => { apiRequest<ErpMissingRow[]>(PATH).then(setRows).catch(error => { setRows([]); reportError(errorText(error)); }); }, [reportError]);
  const all = rows ?? [], chosen = all.filter(row => picked.has(keyOf(row)));
  async function decide(targets: readonly ErpMissingRow[], decision: ErpMissingDecision) {
    if (busy || !targets.length) return;
    const what = targets.length === 1 ? `${targets[0].code} ${targets[0].name}` : `${targets.length} 筆`;
    if (decision === "DELETED" && !await confirm({ title: "標為 ERP 已刪除", description: `${what}：清單平常不再顯示，資料保留；之後 ERP 又查得到會自動恢復。`, confirmLabel: "標為已刪除", confirmTone: "danger" })) return;
    setBusy(true); setMessage(null);
    try {
      setRows(await apiRequest<ErpMissingRow[]>(PATH, { method: "POST", json: { decision, rows: targets.map(({ entity, id }) => ({ entity, id })) } }));
      setPicked(new Set()); setMessage(`${what}：${decision === "KEEP" ? "已保留，不再提醒" : "已標為 ERP 已刪除"}`); signalHubUpdated();
    } catch (error) { reportError(errorText(error)); }
    finally { setBusy(false); }
  }
  const toggle = (key: string) => setPicked(current => { const next = new Set(current); if (!next.delete(key)) next.add(key); return next; });
  const everything = all.length > 0 && chosen.length === all.length;
  const checkAll = <input type="checkbox" aria-label="全選" checked={everything} disabled={busy || !all.length} onChange={() => setPicked(everything ? new Set() : new Set(all.map(keyOf)))} />;
  const check = (row: ErpMissingRow) => <input type="checkbox" aria-label={`選取 ${row.code} ${row.name}`} checked={picked.has(keyOf(row))} disabled={busy} onChange={() => toggle(keyOf(row))} />;
  const state = (row: ErpMissingRow) => <StatusChip tone={row.kept ? "neutral" : "warning"}>{row.kept ? "已保留" : "待確認"}</StatusChip>;
  const actions = (row: ErpMissingRow) => <RowActions>
    <IconButton variant="table" icon={Icons.check} label={`保留 ${row.code}`} tooltip="保留，不再提醒" disabled={busy || row.kept} onClick={() => void decide([row], "KEEP")} />
    <IconButton variant="table" icon={Icons.remove} tone="danger" label={`標為已刪除 ${row.code}`} tooltip="標為已刪除" disabled={busy} onClick={() => void decide([row], "DELETED")} />
  </RowActions>;
  return <Dialog open title="ERP 查不到的資料" size="large" showCloseButton={false} onClose={onClose}
    footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" onClick={onClose}>關閉</button></div>}>
    <FeedbackBanner message={message} tone={tone} />
    {confirmationDialog}
    {!rows ? <Loading /> : <>
      <div className="cy-erp-missing-bar"><span>已選 {chosen.length} 筆</span>
        <button type="button" className="cy-op-button" disabled={busy || !chosen.some(row => !row.kept)} onClick={() => void decide(chosen, "KEEP")}>保留</button>
        <button type="button" className="cy-op-button danger" disabled={busy || !chosen.length} onClick={() => void decide(chosen, "DELETED")}>標為已刪除</button></div>
      {compact ? <CompactTable label="ERP 查不到的資料" empty="沒有待處理的資料。" columns={[{ key: "on", label: "選取", head: checkAll, width: 34, align: "center" }, { key: "code", label: "編號", width: 84 }, { key: "name", label: "名稱" }, { key: "state", label: "狀態", width: 62, align: "center" }]}
        rows={all.map(row => ({ key: keyOf(row), label: row.code, cells: { on: check(row), code: row.code, name: row.name, state: state(row) },
          actions: <><span className="cy-ct-step">{ERP_MISSING_ENTITIES[row.entity]}　{formatDate(row.missingSince)} 起查不到</span>{actions(row)}</> }))} />
        : <div className="cy-op-table-wrap"><table className="cy-op-table cy-erp-missing-table" aria-label="ERP 查不到的資料">
          <colgroup>{[40, 48, 72, 120, undefined, 104, 76, rowActionsWidth(2)].map((width, index) => <col key={index} style={width ? { width } : undefined} />)}</colgroup>
          <thead><tr><th scope="col">{checkAll}</th>{["項次", "類別", "編號", "名稱", "查不到起日", "狀態", "操作"].map(head => <th key={head} scope="col">{head}</th>)}</tr></thead>
          <tbody>{all.map((row, index) => <tr key={keyOf(row)}><td>{check(row)}</td><td>{index + 1}</td><td>{ERP_MISSING_ENTITIES[row.entity]}</td><td>{row.code}</td><td>{row.name}</td>
            <td>{formatDate(row.missingSince)}</td><td>{state(row)}</td><td>{actions(row)}</td></tr>)}
            {all.length ? null : <tr><td colSpan={8}>沒有待處理的資料。</td></tr>}</tbody>
        </table></div>}
    </>}
  </Dialog>;
}

import { useEffect, useState } from "react";
import { ERP_SALESPERSON_NAME_LIMIT, type ErpSalespersonRow, type ErpSalespersonSettings as Settings } from "../../../../shared/erp-salesperson";
import { ApiClientError, apiRequest } from "../../../api/client";
import { IconButton } from "../../../ui/actions/IconButton";
import { Icons } from "../../../ui/actions/icons";
import { RowActions, rowActionsWidth } from "../../../ui/actions/RowActions";
import { CompactTable } from "../../../ui/data/CompactTable";
import { Loading } from "../../../ui/feedback/Loading";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { SETTINGS_SAVED_EVENT } from "../settings-events";

const PATH = "/api/business/customers/erp-salespeople";
type Draft = { code: string; name: string; memberId: string };

/** 客戶設定 › 業務代號（使用者 2026-12-30）：ERP 業務人員代號對到網站成員，或填名稱；ERP 有新的代號會自動多一列。 */
export function ErpSalespersonSettings() {
  const compact = useCompactLayout();
  const [data, setData] = useState<Settings | null>(null), [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const fail = (error: unknown, fallback: string) => setMessage((error instanceof ApiClientError && Object.values(error.fields ?? {})[0]) || (error instanceof Error ? error.message : fallback));
  useEffect(() => { apiRequest<Settings>(PATH).then(setData).catch(error => fail(error, "讀取業務代號失敗")); }, []);
  async function save() {
    if (!draft || busy) return;
    setBusy(true); setMessage("");
    try {
      setData(await apiRequest<Settings>(PATH, { method: "PUT", json: { code: draft.code, name: draft.memberId ? "" : draft.name, memberId: draft.memberId ? Number(draft.memberId) : null } }));
      setDraft(null);
      window.dispatchEvent(new CustomEvent(SETTINGS_SAVED_EVENT));
    } catch (error) { fail(error, "儲存失敗"); }
    finally { setBusy(false); }
  }
  if (!data) return <>{message ? <p role="alert" className="cy-notice cy-notice-error">{message}</p> : <Loading />}</>;
  const target = (row: ErpSalespersonRow) => draft?.code !== row.code ? row.label ?? "未設定" : <div className="cy-salesperson-edit">
    <select className="cy-op-input" aria-label={`「${row.code}」的網站成員`} disabled={busy} value={draft.memberId} onChange={event => setDraft({ ...draft, memberId: event.target.value })}>
      <option value="">填名稱</option>{data.members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select>
    {draft.memberId ? null : <input className="cy-op-input" aria-label={`「${row.code}」的名稱`} placeholder="名稱" autoFocus disabled={busy} maxLength={ERP_SALESPERSON_NAME_LIMIT}
      value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} />}
  </div>;
  return <>
    {message ? <p role="alert" className="cy-notice cy-notice-error">{message}</p> : null}
    <div onKeyDown={event => {
      if (!draft) return;
      if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) { event.preventDefault(); void save(); }
      if (event.key === "Escape") { event.stopPropagation(); setDraft(null); }
    }}>
      <CompactTable label="業務代號" empty="還沒有同步過客戶" columns={[{ key: "code", label: compact ? "代號" : "ERP 代號", width: compact ? 68 : 96 }, { key: "target", label: "對應", width: compact ? undefined : 300 },
        { key: "count", label: "客戶數", width: 60, align: "center" }, { key: "ops", label: "操作", width: rowActionsWidth(2), align: "center" }]}
        rows={data.rows.map(row => ({ key: row.code, label: row.code, cells: {
          code: row.code, target: target(row), count: row.count,
          ops: row.automatic ? null : <RowActions>{draft?.code === row.code
            ? <><IconButton variant="table" icon={Icons.check} label="儲存" disabled={busy} onClick={() => void save()} />
              <IconButton variant="table" icon={Icons.close} label="取消" disabled={busy} onClick={() => setDraft(null)} /></>
            : <IconButton variant="table" icon={Icons.edit} label={`修改「${row.code}」`} disabled={busy || draft !== null}
              onClick={() => setDraft({ code: row.code, name: row.name ?? "", memberId: row.memberId ? String(row.memberId) : "" })} />}</RowActions>,
        } }))} />
    </div>
  </>;
}

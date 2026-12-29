import { useEffect, useState } from "react";
import { ApiClientError, apiRequest } from "../../../api/client";
import { IconButton } from "../../../ui/actions/IconButton";
import { Icons } from "../../../ui/actions/icons";
import { RowActions, rowActionsWidth } from "../../../ui/actions/RowActions";
import { CompactTable } from "../../../ui/data/CompactTable";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { Loading } from "../../../ui/feedback/Loading";
import { ITEM_CATEGORY_GROUP_NAME_LIMIT, type ItemCategoryGroupRow } from "../../../../shared/item";
import { SETTINGS_SAVED_EVENT } from "../settings-events";

const PATH = "/api/business/items/category-groups";
type Groups = { groups: ItemCategoryGroupRow[] };

/** 商品設定 › 商品大類（V0.34.35）：ERP 分類代號第一碼的名稱；ERP 有新的開頭會自動多一列，補上名稱即可。 */
export function ItemCategoryGroupSettings() {
  const compact = useCompactLayout();
  const [rows, setRows] = useState<ItemCategoryGroupRow[] | null>(null);
  const [draft, setDraft] = useState<{ prefix: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const fail = (error: unknown, fallback: string) => setMessage((error instanceof ApiClientError && Object.values(error.fields ?? {})[0]) || (error instanceof Error ? error.message : fallback));
  useEffect(() => { apiRequest<Groups>(PATH).then(data => setRows(data.groups)).catch(error => fail(error, "讀取商品大類失敗")); }, []);
  async function save() {
    if (!draft || !draft.name.trim() || busy) return;
    setBusy(true); setMessage("");
    try {
      setRows((await apiRequest<Groups>(PATH, { method: "PUT", json: draft })).groups);
      setDraft(null);
      window.dispatchEvent(new CustomEvent(SETTINGS_SAVED_EVENT));
    } catch (error) { fail(error, "儲存失敗"); }
    finally { setBusy(false); }
  }
  if (!rows) return <>{message ? <p role="alert" className="cy-notice cy-notice-error">{message}</p> : <Loading />}</>;
  return <>
    {message ? <p role="alert" className="cy-notice cy-notice-error">{message}</p> : null}
    <div onKeyDown={event => {
      if (!draft) return;
      if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) { event.preventDefault(); void save(); }
      if (event.key === "Escape") { event.stopPropagation(); setDraft(null); }
    }}>
      <CompactTable label="商品大類" columns={[{ key: "prefix", label: "代號開頭", width: 72, align: "center" }, { key: "name", label: "名稱", width: compact ? undefined : 200 },
        compact ? { key: "count", label: "分類數", width: 60, align: "center" } : { key: "categories", label: "包含的分類" }, { key: "ops", label: "操作", width: rowActionsWidth(2), align: "center" }]}
        rows={rows.map(row => {
          const open = draft?.prefix === row.prefix, label = row.name ?? row.prefix;
          return { key: row.prefix, label, details: compact ? [{ label: "包含的分類", value: row.categories.join("、"), wide: true }] : undefined, cells: {
            prefix: row.prefix, count: row.categories.length, categories: row.categories.join("、"),
            name: open ? <input className="cy-sheet-input" aria-label={`「${row.prefix}」的名稱`} autoFocus value={draft.name} maxLength={ITEM_CATEGORY_GROUP_NAME_LIMIT} disabled={busy}
              onChange={event => setDraft({ prefix: row.prefix, name: event.target.value })} /> : row.name ?? "未命名",
            ops: <RowActions>{open
              ? <><IconButton variant="table" icon={Icons.check} label="儲存" disabled={busy || !draft.name.trim()} onClick={() => void save()} />
                <IconButton variant="table" icon={Icons.close} label="取消" disabled={busy} onClick={() => setDraft(null)} /></>
              : <IconButton variant="table" icon={Icons.edit} label={`修改「${label}」`} disabled={busy || draft !== null} onClick={() => setDraft({ prefix: row.prefix, name: row.name ?? "" })} />}</RowActions>,
          } };
        })} />
    </div>
  </>;
}

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { apiRequest } from "../../../api/client";
import { IconButton } from "../../../ui/actions/IconButton";
import { Icons } from "../../../ui/actions/icons";
import { RowActions, RowActionSlot, rowActionsWidth } from "../../../ui/actions/RowActions";
import { Field } from "../../../ui/forms/Field";
import { Loading } from "../../../ui/feedback/Loading";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import {
  ITEM_NAME_TAG_KINDS, ITEM_NAME_TAG_KIND_LABELS, type ItemNameTagKind, type ItemNameTagStatus, type ItemNameTagStoredKind,
} from "../../../../shared/item-name-tag";
import { SETTINGS_SAVED_EVENT } from "../settings-events";

const PATH = "/api/business/items/name-tags";
type TagRow = { tag: string; kind: ItemNameTagStoredKind; status: ItemNameTagStatus; suggestedKind: ItemNameTagKind | null; itemCount: number };
const KINDS: readonly ItemNameTagStoredKind[] = [...ITEM_NAME_TAG_KINDS, "notTag"];

/** 商品設定 › 品名標籤（V0.33.22）：ERP 同步發現的新標籤先待確認，確認分類後才在商品清單顯示成彩色標籤。 */
export function ItemNameTagSettings() {
  const [rows, setRows] = useState<TagRow[] | null>(null);
  const [picked, setPicked] = useState<Record<string, ItemNameTagStoredKind | "">>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    try { setRows((await apiRequest<{ tags: TagRow[] }>(PATH)).tags); }
    catch (error) { setMessage(error instanceof Error ? error.message : "讀取品名標籤失敗"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const kindOf = (row: TagRow): ItemNameTagStoredKind | "" => picked[row.tag] ?? (row.status === "pending" ? row.suggestedKind ?? "" : row.kind);
  async function save(row: TagRow) {
    const kind = kindOf(row);
    if (!kind || busy) return;
    setBusy(true); setMessage("");
    try {
      setRows((await apiRequest<{ tags: TagRow[] }>(PATH, { method: "PUT", json: { tag: row.tag, kind } })).tags);
      setPicked(({ [row.tag]: _, ...rest }) => rest);
      setEditing(null);
      window.dispatchEvent(new CustomEvent(SETTINGS_SAVED_EVENT));
    } catch (error) { setMessage(error instanceof Error ? error.message : "儲存失敗"); }
    finally { setBusy(false); }
  }
  function cancel(row: TagRow) { setPicked(({ [row.tag]: _, ...rest }) => rest); setEditing(null); }

  const select = (row: TagRow) => <Field label={`「${row.tag}」的分類`} presentation="cell">
    <select className="cy-sheet-input" value={kindOf(row)} disabled={busy} onChange={event => setPicked({ ...picked, [row.tag]: event.target.value as ItemNameTagStoredKind })}>
      {kindOf(row) === "" ? <option value="" disabled>請選擇</option> : null}
      {KINDS.map(kind => <option key={kind} value={kind}>{ITEM_NAME_TAG_KIND_LABELS[kind]}</option>)}
    </select></Field>;

  if (!rows) return <>{message ? <p role="alert" className="cy-notice cy-notice-error">{message}</p> : <Loading />}</>;
  return <>
    {message ? <p role="alert" className="cy-notice cy-notice-error">{message}</p> : null}
    <div className="cy-lookup-table-wrap">
      <table className="cy-sheet-table cy-lookup-table cy-name-tag-table" aria-label="品名標籤" style={{ "--cy-settings-ops": "70px" } as CSSProperties}>
        <colgroup><col /><col style={{ width: "9em" }} /><col style={{ width: 76 }} /><col style={{ width: 56 }} /><col style={{ width: rowActionsWidth(2) }} /></colgroup>
        <thead><tr>
          <th scope="col" className="cy-lookup-main">標籤</th><th scope="col" className="cy-lookup-sub">分類</th><th scope="col" className="cy-lookup-sub">狀態</th><th scope="col" className="cy-lookup-sub cy-name-tag-count">筆數</th><th scope="col" className="cy-sheet-ops">操作</th>
        </tr></thead>
        <tbody>
          {rows.map(row => {
            const open = row.status === "pending" || editing === row.tag;
            return <tr key={row.tag} className={open ? "editing" : ""}
              onKeyDown={event => { if (open && event.key === "Enter" && !(event.nativeEvent as globalThis.KeyboardEvent).isComposing) { event.preventDefault(); void save(row); } if (event.key === "Escape" && editing === row.tag) cancel(row); }}>
              <td data-label="標籤" className="cy-lookup-main"><span className="cy-sheet-value">{row.tag}</span></td>
              <td data-label="分類" className="cy-lookup-sub">{open ? select(row) : <span className="cy-sheet-value">{ITEM_NAME_TAG_KIND_LABELS[row.kind]}</span>}</td>
              <td data-label="狀態" className="cy-lookup-sub"><span className="cy-sheet-value"><StatusChip tone={row.status === "pending" ? "warning" : "success"}>{row.status === "pending" ? "待確認" : "已確認"}</StatusChip></span></td>
              <td data-label="筆數" className="cy-lookup-sub cy-name-tag-count"><span className="cy-sheet-value">{row.itemCount}<span className="cy-name-tag-unit"> 筆</span></span></td>
              <td className="cy-sheet-ops"><RowActions>
                {row.status === "pending"
                  ? <><IconButton variant="table" icon={Icons.check} label={`確認「${row.tag}」`} disabled={busy || !kindOf(row)} onClick={() => void save(row)} /><RowActionSlot /></>
                  : editing === row.tag
                    ? <><IconButton variant="table" icon={Icons.check} label="儲存" disabled={busy} onClick={() => void save(row)} />
                      <IconButton variant="table" icon={Icons.close} label="取消" disabled={busy} onClick={() => cancel(row)} /></>
                    : <><IconButton variant="table" icon={Icons.edit} label={`修改「${row.tag}」分類`} disabled={busy || editing !== null} onClick={() => setEditing(row.tag)} /><RowActionSlot /></>}
              </RowActions></td>
            </tr>;
          })}
          {!rows.length ? <tr><td colSpan={5} className="cy-lookup-empty">尚無品名標籤</td></tr> : null}
        </tbody>
      </table>
    </div>
  </>;
}

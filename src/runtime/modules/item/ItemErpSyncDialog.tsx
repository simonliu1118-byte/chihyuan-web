import { useEffect, useState } from "react";
import type { ItemSyncRun } from "../../../../shared/item-erp-sync";
import { apiRequest } from "../../../api/client";
import { Dialog } from "../../../ui/overlays/Dialog";
import { Field, FormSection } from "../../../ui/forms/Field";
import { TimeInput } from "../../../ui/forms/TimeInput";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import { Loading } from "../../../ui/feedback/Loading";
import { enterAdvancesFields } from "../../../ui/foundation/enter-advance";
import { formatDate, formatDateTime } from "../../../ui/foundation/format";

const PATH = "/api/business/items/erp-sync";
type Settings = { detailLimit:number; detailTime:string };
type Snapshot = { settings:Settings; runs:ItemSyncRun[]; oldestCheckedAt:string|null };
const status = {running:"同步中",succeeded:"完成",failed:"失敗"} as const;
const tone = {running:"info",succeeded:"success",failed:"danger"} as const;
const kinds = {ITEM_SYNC:"單頭全量",ITEM_DETAIL_SYNC:"庫別設定",ITEM_NO:"單筆"} as const;
const sources = {manual:"手動",scheduled:"排程",single:"單筆"} as const;

export function ItemErpSyncDialog({onClose,onUpdated}:{onClose:()=>void;onUpdated:()=>void}) {
  const [snapshot,setSnapshot] = useState<Snapshot|null>(null);
  const [draft,setDraft] = useState<Settings|null>(null);
  const [busy,setBusy] = useState<"start"|"save"|null>(null);
  const [message,setMessage] = useState("");
  const [epoch,setEpoch] = useState(0);
  const running = snapshot?.runs.some(run=>run.kind==="ITEM_SYNC"&&run.status==="running") ?? false;
  const anyRunning = snapshot?.runs.some(run=>run.status==="running") ?? false;
  useEffect(()=>{
    const abort = new AbortController();
    let timer:number|undefined;
    async function load() {
      try {
        const next = await apiRequest<Snapshot>(PATH,{signal:abort.signal});
        setSnapshot(next);
        setDraft(value=>value??next.settings);
        if (next.runs.some(run=>run.status==="running")) timer=window.setTimeout(load,5000);
      } catch (error) {
        if (!abort.signal.aborted) setMessage(error instanceof Error ? error.message : "讀取同步設定失敗");
      }
    }
    void load();
    return ()=>{abort.abort();window.clearTimeout(timer)};
  },[epoch]);
  useEffect(()=>{if (snapshot && !anyRunning) onUpdated()},[anyRunning]);

  async function submit(action:"start"|"save") {
    if (busy || (action==="start" && running)) return;
    setBusy(action);
    setMessage("");
    try {
      if (action==="start") await apiRequest(PATH,{method:"POST"});
      else {
        const settings = await apiRequest<Settings>(PATH,{method:"PUT",json:draft});
        setDraft(settings);
      }
      setEpoch(value=>value+1);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "儲存失敗");
    } finally { setBusy(null); }
  }
  const latest = snapshot?.runs.find(run=>run.kind==="ITEM_SYNC"&&run.status!=="running");
  return <Dialog open title="商品 ERP 同步設定" size="large" onClose={onClose} dismissible={false} showCloseButton={false}
    footer={<div className="cy-dialog-action-row cy-item-sync-actions">
      <button type="button" className="cy-op-button" onClick={onClose}>關閉</button>
      <button type="submit" form="cy-item-erp-settings" className="cy-op-button primary" disabled={!draft||!!busy}
        aria-busy={busy==="save"||undefined}>儲存設定</button>
    </div>}>
    {message?<p role="alert" className="cy-notice cy-notice-error">{message}</p>:null}
    {!snapshot||!draft?<Loading/>:<>
      <form id="cy-item-erp-settings" onKeyDown={enterAdvancesFields} onSubmit={event=>{event.preventDefault();void submit("save")}}>
        <FormSection>
          <Field label="每晚庫別設定筆數" size="m"><input type="number" min={1} max={1000}
            className="cy-op-input" value={draft.detailLimit||""}
            onChange={event=>setDraft({...draft,detailLimit:Number(event.target.value)})}/></Field>
          <Field label="執行時間（台灣）" size="m"><TimeInput className="cy-op-input" value={draft.detailTime} onChange={detailTime=>setDraft({...draft,detailTime})}/></Field>
        </FormSection>
      </form>
      <div className="cy-record-header cy-item-sync-toolbar">
        <div><p>庫別設定最舊為 <span className="cy-nowrap">{formatDate(snapshot.oldestCheckedAt)}</span></p>
          {latest?<p>最近一次全量同步　<StatusChip tone={tone[latest.status]}>{status[latest.status]}</StatusChip>　<span className="cy-nowrap">{formatDateTime(latest.completed_at)}</span></p>:null}
        </div>
        <button type="button" className="cy-op-button" disabled={running||!!busy}
          aria-busy={running||busy==="start"||undefined} onClick={()=>void submit("start")}>全系統立即同步（全部品號）</button>
      </div>
      <div className="cy-op-table-wrap"><table className="cy-op-table cy-rt">
        <thead><tr><th>同步類型</th><th>開始</th><th>完成</th><th>狀態</th><th>處理筆數</th><th>失敗原因</th></tr></thead>
        <tbody>{snapshot.runs.map(run=><tr key={run.id}>
          <td data-label="同步類型" data-priority="title">{kinds[run.kind]} · {sources[run.trigger_type]}</td>
          <td data-label="開始" className="cy-nowrap">{formatDateTime(run.started_at)}</td>
          <td data-label="完成" className="cy-nowrap">{formatDateTime(run.completed_at)}</td>
          <td data-label="狀態"><StatusChip tone={tone[run.status]}>{status[run.status]}</StatusChip></td>
          <td data-label="處理筆數">讀取 {run.read_count} ・ 新增 {run.added_count} ・ 更新 {run.updated_count} ・ 停用 {run.retired_count} ・ 恢復 {run.restored_count}{run.failed_count? ` ・ 失敗 ${run.failed_count}`:""}</td>
          <td data-label="失敗原因">{run.error_message||"—"}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </Dialog>;
}

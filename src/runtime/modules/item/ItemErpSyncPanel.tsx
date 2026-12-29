import { ErpSyncHistory } from "../ErpSyncHistory";
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import type { ItemSyncRun } from "../../../../shared/item-erp-sync";
import { apiRequest } from "../../../api/client";
import { Field, FormSection } from "../../../ui/forms/Field";
import { TimeInput } from "../../../ui/forms/TimeInput";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import { Loading } from "../../../ui/feedback/Loading";
import { enterAdvancesFields } from "../../../ui/foundation/enter-advance";
import { formatDate, formatDateTime } from "../../../ui/foundation/format";
import { SETTINGS_SAVED_EVENT } from "../settings-events";

const PATH = "/api/business/items/erp-sync";
type Settings = { detailLimit:number; detailTime:string };
type Snapshot = { settings:Settings; runs:ItemSyncRun[]; oldestCheckedAt:string|null; latestFull:ItemSyncRun|null; notFound:number };
const status = {running:"同步中",succeeded:"完成",failed:"失敗"} as const;
const tone = {running:"info",succeeded:"success",failed:"danger"} as const;
const kinds = {ITEM_SYNC:"全量同步",ITEM_DETAIL_SYNC:"庫別輪替",ITEM_NO:"單筆"} as const;
const sources = {manual:"手動",scheduled:"排程",single:"單筆"} as const;
/** Only the counts that happened, so a run reads 「讀取 3000・新增 6・更新 37」 in a 560px dialog (user 2026-12-09). */
const kindOf = (run:ItemSyncRun) => run.recheck ? "重查查不到的" : kinds[run.kind];
const summary = (run:ItemSyncRun) => [["讀取",run.read_count],["新增",run.added_count],["更新",run.updated_count],["ERP 查不到", run.retired_count],
  ["恢復",run.restored_count],["失敗",run.failed_count]].filter(([label,count])=>label==="讀取"||Number(count)>0).map(([label,count])=>label+" "+count).join("・");

/** 商品設定 › ERP 同步 (V0.33.1): moved out of the item list toolbar into the module settings dialog. */
export function ItemErpSyncPanel({footerHost,onDirtyChange}:{footerHost?:HTMLElement|null;onDirtyChange?:(dirty:boolean)=>void}) {
  const formId = useId();
  const [snapshot,setSnapshot] = useState<Snapshot|null>(null);
  const [draft,setDraft] = useState<Settings|null>(null);
  const [busy,setBusy] = useState<"start"|"recheck"|"save"|null>(null);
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
  // A finished run changes the item list: the page listens for SETTINGS_SAVED_EVENT and reloads.
  useEffect(()=>{if (snapshot && !anyRunning) window.dispatchEvent(new CustomEvent(SETTINGS_SAVED_EVENT))},[anyRunning]);
  const dirty = !!snapshot && !!draft && (draft.detailTime!==snapshot.settings.detailTime || draft.detailLimit!==snapshot.settings.detailLimit);
  useEffect(()=>{onDirtyChange?.(dirty);return ()=>onDirtyChange?.(false)},[dirty,onDirtyChange]);

  async function submit(action:"start"|"recheck"|"save") {
    if (busy || (action!=="save" && running)) return;
    setBusy(action);
    setMessage("");
    try {
      if (action==="start") await apiRequest(PATH,{method:"POST"});
      else if (action==="recheck") await apiRequest(PATH+"?scope=missing",{method:"POST"});
      else {
        const settings = await apiRequest<Settings>(PATH,{method:"PUT",json:draft});
        setDraft(settings);
      }
      setEpoch(value=>value+1);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "儲存失敗");
    } finally { setBusy(null); }
  }
  const latest = snapshot?.latestFull;
  const fullRun = snapshot?.runs.find(run=>run.kind==="ITEM_SYNC") ?? latest ?? null;
  const detailRun = snapshot?.runs.find(run=>run.kind==="ITEM_DETAIL_SYNC") ?? null;
  const history = (snapshot?.runs ?? []).filter(run=>run.kind!=="ITEM_NO").slice(0,10);
  const today = new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  const singlesToday = (snapshot?.runs ?? []).filter(run=>run.kind==="ITEM_NO"&&new Date(Date.parse(run.started_at)+8*3600000).toISOString().slice(0,10)===today).length;
  const runLine = (run:ItemSyncRun) => run.status==="running"
    ? "已讀取 "+run.read_count+" 筆・"+formatDateTime(run.started_at)+" 開始"
    : summary(run)+"・"+formatDateTime(run.completed_at);
  const save = <button type="submit" form={formId} className="cy-op-button primary" disabled={!draft||!!busy||!dirty}
    aria-busy={busy==="save"||undefined}>儲存設定</button>;
  return <>
    {message?<p role="alert" className="cy-notice cy-notice-error">{message}</p>:null}
    {!snapshot||!draft?<Loading/>:<div className="cy-item-sync">
      <section className="cy-item-sync-card">
        <div className="cy-item-sync-card-head">
          <h3>{fullRun?.recheck?"重查查不到的商品":"全量同步（單頭）"}</h3>
          {fullRun?<StatusChip tone={tone[fullRun.status]}>{status[fullRun.status]}</StatusChip>:null}
          {snapshot.notFound?<button type="button" className="cy-op-button compact" disabled={running||!!busy}
            aria-busy={busy==="recheck"||undefined} onClick={()=>void submit("recheck")}>只重查查不到的（{snapshot.notFound}）</button>:null}
          <button type="button" className="cy-op-button compact" disabled={running||!!busy}
            aria-busy={running&&!fullRun?.recheck||busy==="start"||undefined} onClick={()=>void submit("start")}>全系統立即同步</button>
        </div>
        <p>{fullRun?runLine(fullRun):"尚未同步"}</p>
        {fullRun?.error_message?<p className="cy-item-sync-error">{fullRun.error_message}</p>:null}
        <p>排程每天 02:30・今天單筆更新 {singlesToday} 次</p>
      </section>
      <section className="cy-item-sync-card">
        <div className="cy-item-sync-card-head">
          <h3>庫別設定輪替</h3>
          {detailRun?<StatusChip tone={tone[detailRun.status]}>{status[detailRun.status]}</StatusChip>:null}
        </div>
        <form id={formId} onKeyDown={enterAdvancesFields} onSubmit={event=>{event.preventDefault();void submit("save")}}>
          <FormSection>
            <Field label="每晚開始時間" size="s"><TimeInput className="cy-op-input" value={draft.detailTime} onChange={detailTime=>setDraft({...draft,detailTime})}/></Field>
            <Field label="每次品號數" size="s"><input type="number" min={1} max={1000} className="cy-op-input"
              value={draft.detailLimit||""} onChange={event=>setDraft({...draft,detailLimit:Number(event.target.value)})}/></Field>
          </FormSection>
        </form>
        <p>{detailRun?runLine(detailRun):"尚未輪替"}　最舊資料 <span className="cy-nowrap">{formatDate(snapshot.oldestCheckedAt)}</span></p>
      </section>
      <ErpSyncHistory rows={history.map(run => ({ id: run.id, startedAt: run.started_at, kind: kindOf(run), manual: run.trigger_type === "manual", status: run.status,
        result: (run.status === "running" ? "已讀取 " + run.read_count + " 筆" : summary(run)) + (run.error_message ? "・" + run.error_message : "") }))} />
    </div>}
    {snapshot&&draft?footerHost?createPortal(save,footerHost):<div className="cy-op-form-footer">{save}</div>:null}
  </>;
}

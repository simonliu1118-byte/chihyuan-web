import "./erp-sync.css";
import { useEffect, useMemo, useState } from "react";
import {
  clockAfter, ERP_SYNC_LABELS, inWorkHours, syncTimeline, type ErpSyncCode, type ErpSyncItem, type ErpSyncKind, type ErpSyncOverview, type ErpSyncRun,
} from "../../../shared/erp-sync-center";
import { IconButton } from "../../ui/actions/IconButton";
import { Icons } from "../../ui/actions/icons";
import { RowActions, rowActionsWidth } from "../../ui/actions/RowActions";
import { CompactTable } from "../../ui/data/CompactTable";
import { ListTable } from "../../ui/data/ListTable";
import { Loading } from "../../ui/feedback/Loading";
import { TimeInput } from "../../ui/forms/TimeInput";
import { formatDate, formatDateTime } from "../../ui/foundation/format";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { useUnsavedChangesGuard } from "../../ui/foundation/useUnsavedChangesGuard";
import { Dialog } from "../../ui/overlays/Dialog";
import { useConfirmation } from "../../ui/overlays/useConfirmation";
import { StatusChip } from "../../ui/primitives/StatusChip";
import { loadErpSync, loadErpSyncRuns, recheckMissingItems, saveErpSyncTimes, startErpSync } from "../api/erp-sync-client";

const STATUS = { running: "同步中", succeeded: "完成", failed: "失敗" } as const;
const TONE = { running: "info", succeeded: "success", failed: "danger" } as const;
const message = (error: unknown) => error instanceof Error ? error.message : "ERP 同步暫時無法使用";
const chip = (run: ErpSyncRun) => <StatusChip tone={TONE[run.status]}>{STATUS[run.status]}</StatusChip>;
/** 只列有發生的數字：「讀取 3000・新增 6・更新 37」。 */
function result(run: ErpSyncRun): string {
  const c = run.counts, parts = c ? ([["讀取", c.read], ["新增", c.added], ["更新", c.updated], ["ERP 查不到", c.retired], ["恢復", c.restored], ["失敗", c.failed]] as const)
    .filter(([label, n]) => label === "讀取" || n > 0).map(([label, n]) => label + " " + n) : [];
  return [run.recheck ? "重查查不到的" : "", ...parts, run.error ?? ""].filter(Boolean).join("・");
}
const codeText = (row: ErpSyncCode) => `${row.field} ${row.code}（${row.count} 位）`;
type Draft = { times: Record<ErpSyncKind, string>; limit: string };

/** 晚上的時間帶：每一項從實際開始畫到預計結束，要等前一項的用橘色。 */
function NightBar({ items }: { items: readonly ErpSyncItem[] }) {
  const line = syncTimeline(items), spans = [...line.values()];
  const from = Math.floor(Math.min(...spans.map(s => s.start)) / 60) * 60, to = Math.max(from + 240, Math.ceil(Math.max(...spans.map(s => s.end)) / 60) * 60 + 60);
  const at = (minutes: number) => (minutes - from) * 100 / (to - from), hours = (to - from) / 60, step = Math.ceil(hours / 12);
  return <div className="cy-erp-sync-bar" aria-hidden="true">
    {Array.from({ length: Math.ceil(hours / step) }, (_, i) => <span key={i} style={{ left: at(from + i * step * 60) + "%" }}>{clockAfter("00:00", (from + i * step * 60 + 1440) % 1440)}</span>)}
    {[...items].sort((a, b) => line.get(a.kind)!.start - line.get(b.kind)!.start).map((item, i) => { const s = line.get(item.kind)!;
      return <i key={item.kind} className={[s.waitsFor ? "is-waiting" : "", at(s.end) > 88 ? "is-late" : ""].filter(Boolean).join(" ") || undefined}
        style={{ left: at(s.start) + "%", width: (s.end - s.start) * 100 / (to - from) + "%", top: i % 2 ? 47 : 23 }}><b>{ERP_SYNC_LABELS[item.kind]}</b></i>; })}
  </div>;
}

function HistoryDialog({ kind, overview, busy, onRecheck, onClose }: { kind: ErpSyncKind; overview: ErpSyncOverview; busy: boolean; onRecheck: () => void; onClose: () => void }) {
  const compact = useCompactLayout();
  const [runs, setRuns] = useState<ErpSyncRun[] | null>(null), [error, setError] = useState("");
  useEffect(() => { const abort = new AbortController();
    loadErpSyncRuns(kind, abort.signal).then(data => setRuns(data.runs)).catch(reason => { if (!abort.signal.aborted) setError(message(reason)); });
    return () => abort.abort(); }, [kind]);
  const { unmappedCodes, newCodes } = overview;
  return <Dialog open size="large" title={ERP_SYNC_LABELS[kind] + " 同步紀錄"} onClose={onClose}>
    {error ? <p role="alert" className="cy-notice cy-notice-danger">{error}</p> : null}
    {kind === "ITEM" ? <div className="cy-erp-sync-notes"><span>今天單筆同步 {overview.singlesToday} 次</span>
      {overview.notFound ? <button type="button" className="cy-op-button" disabled={busy} onClick={onRecheck}>只重查查不到的（{overview.notFound}）</button> : null}</div> : null}
    {kind === "ITEM_DETAIL" && overview.oldestCheckedAt ? <div className="cy-erp-sync-notes"><span>最舊的庫別資料 {formatDate(overview.oldestCheckedAt)}</span></div> : null}
    {kind === "CUSTOMER" && (unmappedCodes.length || newCodes.length) ? <div className="cy-erp-sync-notes">
      {unmappedCodes.length ? <span className="cy-erp-sync-wait">網站對不到的代號：{unmappedCodes.map(codeText).join("、")}</span> : null}
      {newCodes.length ? <span>新的代號：{newCodes.map(codeText).join("、")}</span> : null}</div> : null}
    {!runs ? error ? null : <Loading /> : compact
      ? <CompactTable label="同步紀錄" empty="還沒有紀錄。" columns={[{ key: "at", label: "時間", width: 88 }, { key: "how", label: "方式", width: 44, align: "center" }, { key: "status", label: "狀態", width: 64, align: "center" }, { key: "result", label: "結果" }]}
        rows={runs.map(run => ({ key: run.id, label: formatDateTime(run.startedAt), cells: { at: formatDateTime(run.startedAt), how: run.manual ? "手動" : "排程", status: chip(run), result: result(run) } }))} />
      : runs.length ? <ListTable label="同步紀錄" minWidth={620} widths={[46, 140, 140, 60, 76, undefined]} heads={[{ key: "n", label: "項次", align: "center" }, { key: "from", label: "開始" }, { key: "to", label: "結束" },
        { key: "how", label: "方式", align: "center" }, { key: "status", label: "狀態", align: "center" }, { key: "result", label: "結果" }]}>
        <tbody>{runs.map((run, index) => <tr key={run.id}><td>{index + 1}</td><td>{formatDateTime(run.startedAt)}</td><td>{run.completedAt ? formatDateTime(run.completedAt) : ""}</td>
          <td className="is-center">{run.manual ? "手動" : "排程"}</td><td className="is-center">{chip(run)}</td><td>{result(run)}</td></tr>)}</tbody></ListTable>
        : <p className="cy-op-empty">還沒有紀錄。</p>}
  </Dialog>;
}

/** 帳號與系統 › ERP 連線 › ERP 同步（使用者 2026-12-30：從各模組的設定統一移到這裡）。 */
export function ErpSyncPanel() {
  const compact = useCompactLayout();
  const [data, setData] = useState<ErpSyncOverview | null>(null), [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [history, setHistory] = useState<ErpSyncKind | null>(null), [epoch, setEpoch] = useState(0);
  const { confirm, confirmationDialog } = useConfirmation();
  useEffect(() => {
    const abort = new AbortController(); let timer: number | undefined;
    // 有同步在跑才定時更新，每 15 秒一次；畫面在背景時不問。
    const load = () => { if (document.hidden) { timer = window.setTimeout(load, 15000); return; }
      loadErpSync(abort.signal).then(next => { setData(next); if (next.items.some(item => item.last?.status === "running")) timer = window.setTimeout(load, 15000); })
        .catch(reason => { if (!abort.signal.aborted) setError(message(reason)); }); };
    load();
    return () => { abort.abort(); window.clearTimeout(timer); };
  }, [epoch]);
  const items = useMemo(() => (data?.items ?? []).map(item => draft ? { ...item, time: draft.times[item.kind] || item.time } : item), [data, draft]);
  const line = useMemo(() => syncTimeline(items), [items]);
  const dirty = !!draft && !!data && data.items.some(item => draft.times[item.kind] !== item.time || (item.limit !== null && draft.limit !== String(item.limit)));
  useUnsavedChangesGuard({ active: dirty, blocked: busy });
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError("");
    try { await action(); } catch (reason) { setError(message(reason)); } finally { setBusy(false); }
  }
  async function start(item: ErpSyncItem) {
    const daytime = inWorkHours(clockAfter("00:00", Math.floor((Date.now() / 60000 + 480) % 1440)));
    if (!(await confirm({ title: `立即同步「${ERP_SYNC_LABELS[item.kind]}」`, confirmLabel: "立即同步",
      description: [item.usual ? `平常要跑約 ${item.usual} 分鐘。` : "", daytime ? "現在是上班時間，同步時伺服器會變慢。" : ""].join("") || "確定要現在同步？" }))) return;
    await run(async () => { await startErpSync(item.kind); setEpoch(n => n + 1); });
  }
  async function recheck() {
    if (!data || !(await confirm({ title: "重查查不到的商品", description: `共 ${data.notFound} 筆，每次 50 筆依序查。`, confirmLabel: "開始重查" }))) return;
    await run(async () => { await recheckMissingItems(); setHistory(null); setEpoch(n => n + 1); });
  }
  async function save() {
    if (!draft || !data || busy) return;
    const limit = Number(draft.limit);
    if (Object.values(draft.times).some(time => !time)) { setError("請填開始時間。"); return; }
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) { setError("每晚個數請填 1～1000。"); return; }
    const day = data.items.filter(item => draft.times[item.kind] !== item.time && inWorkHours(draft.times[item.kind]));
    if (day.length && !(await confirm({ title: "開始時間在上班時間", description: `${day.map(item => ERP_SYNC_LABELS[item.kind]).join("、")}同步時伺服器會變慢，確定要改？`, confirmLabel: "儲存" }))) return;
    await run(async () => { setData(await saveErpSyncTimes(draft.times, limit)); setDraft(null); });
  }
  const edit = () => { if (data) { setError(""); setDraft({ times: Object.fromEntries(data.items.map(item => [item.kind, item.time])) as Draft["times"], limit: String(data.items.find(item => item.limit !== null)?.limit ?? "") }); } };
  const time = (item: ErpSyncItem) => draft ? <TimeInput className="cy-sheet-input" aria-label={ERP_SYNC_LABELS[item.kind] + "開始時間"} disabled={busy} value={draft.times[item.kind]}
    onChange={value => setDraft({ ...draft, times: { ...draft.times, [item.kind]: value } })} /> : item.time;
  const limit = (item: ErpSyncItem) => item.limit === null ? "—" : draft ? <input className="cy-sheet-input" inputMode="numeric" maxLength={4} aria-label="每晚個數" disabled={busy} value={draft.limit}
    onChange={event => setDraft({ ...draft, limit: event.target.value.replace(/\D/g, "") })} /> : item.limit;
  const minutes = (value: number | null) => value === null ? "—" : value + " 分";
  const waits = (item: ErpSyncItem) => { const other = line.get(item.kind)?.waitsFor; return other ? <span className="cy-erp-sync-wait">要等「{ERP_SYNC_LABELS[other]}」</span> : null; };
  const ends = (item: ErpSyncItem) => item.usual === null ? "—" : clockAfter("00:00", (line.get(item.kind)!.end + 1440) % 1440);
  const last = (item: ErpSyncItem) => item.needsAgent ? <span className="cy-erp-sync-wait">查詢程式要更新到 {item.needsAgent}</span> : item.last ? <>{chip(item.last)} {formatDateTime(item.last.startedAt)}　{result(item.last)}
    {item.kind === "CUSTOMER" && data?.unmappedCodes.length ? <span className="cy-erp-sync-wait">　{data.unmappedCodes.length} 個代號對不到</span> : null}</> : "還沒有紀錄";
  const actions = (item: ErpSyncItem) => <RowActions>
    <IconButton variant="table" icon={Icons.refresh} label={`立即同步「${ERP_SYNC_LABELS[item.kind]}」`} tooltip="立即同步" disabled={busy || !!draft || !!item.needsAgent || item.last?.status === "running"} onClick={() => void start(item)} />
    <IconButton variant="table" icon={Icons.history} label={`${ERP_SYNC_LABELS[item.kind]}的同步紀錄`} tooltip="同步紀錄" onClick={() => setHistory(item.kind)} /></RowActions>;
  return <section className="cy-op-panel">
    {confirmationDialog}
    <div className="cy-op-panel-header"><h3>ERP 同步</h3>{!data ? null : <div className="cy-op-page-actions">{draft
      ? <><button type="button" className="cy-op-button" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>取消</button>
        <button type="button" className="cy-op-button primary" disabled={busy || !dirty} aria-busy={busy || undefined} onClick={() => void save()}>儲存</button></>
      : <button type="button" className="cy-op-button" disabled={busy} onClick={edit}>修改時間</button>}</div>}</div>
    {error ? <p role="alert" className="cy-notice cy-notice-danger">{error}</p> : null}
    {!data ? error ? null : <Loading /> : <>
      {compact ? null : <NightBar items={items} />}
      {compact ? <CompactTable label="ERP 同步" columns={[{ key: "name", label: "項目" }, { key: "time", label: "開始", width: 58, align: "center" }, { key: "usual", label: "平常", width: 52, align: "center" }, { key: "ops", label: "操作", width: 66, align: "center" }]}
        rows={items.map(item => ({ key: item.kind, label: ERP_SYNC_LABELS[item.kind], cells: { name: <>{ERP_SYNC_LABELS[item.kind]}{waits(item) ? <div>{waits(item)}</div> : null}</>, time: time(item), usual: minutes(item.usual), ops: actions(item) },
          details: [{ label: "每晚個數", value: item.limit === null ? null : limit(item) }, { label: "最長", value: minutes(item.longest) }, { label: "預計結束", value: ends(item) }, { label: "上次同步", value: last(item), wide: true }] }))} />
        : <ListTable label="ERP 同步" className="cy-erp-sync-table" minWidth={940} widths={[46, 118, 80, 80, 80, 64, 140, undefined, rowActionsWidth(2)]} heads={[{ key: "n", label: "項次", align: "center" }, { key: "name", label: "項目" },
          { key: "time", label: "每天開始", align: "center" }, { key: "limit", label: "每晚個數", align: "center" }, { key: "usual", label: "平常要跑", align: "center" }, { key: "longest", label: "最長", align: "center" },
          { key: "end", label: "預計結束", align: "center" }, { key: "last", label: "上次同步" }, { key: "ops", label: "操作", align: "center" }]}>
          <tbody>{items.map((item, index) => <tr key={item.kind}><td>{index + 1}</td><td>{ERP_SYNC_LABELS[item.kind]}</td><td className="is-center">{time(item)}</td><td className="is-center">{limit(item)}</td>
            <td className="is-center">{minutes(item.usual)}</td><td className="is-center">{minutes(item.longest)}</td><td className="is-center">{waits(item) ?? ends(item)}</td><td className="is-result">{last(item)}</td>
            <td className="is-center">{actions(item)}</td></tr>)}</tbody></ListTable>}
    </>}
    {history && data ? <HistoryDialog kind={history} overview={data} busy={busy} onRecheck={() => void recheck()} onClose={() => setHistory(null)} /> : null}
  </section>;
}

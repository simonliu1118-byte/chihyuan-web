import { useEffect, useState } from "react";
import { CompactTable } from "../../ui/data/CompactTable";
import { Loading } from "../../ui/feedback/Loading";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { StatusChip } from "../../ui/primitives/StatusChip";
import { ERP_QUERY_TYPE_LABELS } from "../../../shared/erp-item-query";
import { loadErpQueue, type ErpQueueJob } from "../api/erp-item-query-client";
import { readableErpError } from "./useErpJob";

const clock = new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit", hour12: false });

/** About when a query is done, to the minute (user 2026-10-27: it need not be precise). */
function eta(at: string, now: number): string {
  const minutes = Math.ceil((Date.parse(at) - now) / 60000);
  return `${clock.format(new Date(at))}（${minutes <= 1 ? "1 分鐘內" : `約 ${minutes} 分鐘後`}）`;
}

function progress(job: ErpQueueJob): string | null {
  const p = job.progress;
  if (!p) return null;
  return p.stage === "STOCK" ? `已查庫存 ${p.done}/${p.total}` : `報表 ${p.done}/${p.total}`;
}

/**
 * 排程佇列 (user 2026-10-27): who queries what, in the order the Agent runs them, with about when
 * each is done. Read every 5 s while the page is in the foreground.
 */
export function ErpQueuePanel() {
  const compact = useCompactLayout();
  const [jobs, setJobs] = useState<ErpQueueJob[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      if (document.hidden) return;
      void loadErpQueue().then(next => { if (!cancelled) { setJobs(next.jobs); setError(null); setNow(Date.now()); } })
        .catch(reason => { if (!cancelled) setError(readableErpError(reason)); });
    };
    refresh();
    const timer = window.setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    return () => { cancelled = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  if (!jobs) return error ? <p role="alert" className="cy-notice cy-notice-warning">{error}</p> : <Loading />;
  let waiting = 0;
  const rows = jobs.map(job => {
    const running = job.status === "RUNNING", held = !running && !!job.notBefore && Date.parse(job.notBefore) > now;
    if (!running) waiting += 1;
    return { job, who: job.member + (job.mine ? "（我）" : ""), type: ERP_QUERY_TYPE_LABELS[job.queryType], done: eta(job.estimatedDoneAt, now), step: running ? progress(job) : null,
      state: <StatusChip tone={running ? "info" : held ? "warning" : "neutral"}>{running ? "執行中" : held ? `${clock.format(new Date(job.notBefore!))} 後` : `第 ${waiting}`}</StatusChip> };
  });
  const empty = "目前沒有排隊或執行中的查詢。";
  return <div aria-live="polite">
    {error ? <p role="alert" className="cy-notice cy-notice-warning">{error}</p> : null}
    {compact ? <CompactTable label="排程佇列" empty={empty}
      columns={[{ key: "state", label: "狀態", width: 76, align: "center" }, { key: "what", label: "查詢" }, { key: "done", label: "預計完成", width: 72, align: "center" }]}
      rows={rows.map(({ job, who, type, done, step, state }) => ({ key: job.id, label: type, cells: { state, what: type, done: clock.format(new Date(job.estimatedDoneAt)) },
        details: [{ label: "人員", value: who }, { label: "進度", value: step }, { label: "內容", value: job.target, wide: true }, { label: "預計", value: done, wide: true }] }))} />
      : <div className="cy-op-table-wrap"><table className="cy-op-table cy-erp-queue-table" aria-label="排程佇列">
        <thead><tr><th>狀態</th><th>人員</th><th>查詢</th><th>內容</th><th>進度</th><th>預計完成</th></tr></thead>
        <tbody>{rows.map(({ job, who, type, done, step, state }) => <tr key={job.id}>
          <td>{state}</td><td>{who}</td><td>{type}</td><td>{job.target ?? "—"}</td><td>{step ?? "—"}</td><td>{done}</td></tr>)}
          {!rows.length ? <tr><td colSpan={6}>{empty}</td></tr> : null}</tbody>
      </table></div>}
  </div>;
}

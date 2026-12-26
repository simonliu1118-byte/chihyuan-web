import { useEffect, useState } from "react";
import { agentSupportsCustomerSync, CUSTOMER_SYNC_MIN_AGENT_VERSION, CUSTOMER_SYNC_TIME, newCustomerSyncCodes, type CustomerSyncCode, type CustomerSyncRun } from "../../../../shared/customer-erp-sync";
import { apiRequest } from "../../../api/client";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import { Loading } from "../../../ui/feedback/Loading";
import { formatDateTime } from "../../../ui/foundation/format";
import { SETTINGS_SAVED_EVENT } from "../settings-events";

const PATH = "/api/business/customers/erp-sync";
type Snapshot = { runs: CustomerSyncRun[]; agentVersion: string | null };
const status = { running: "同步中", succeeded: "完成", failed: "失敗" } as const;
const tone = { running: "info", succeeded: "success", failed: "danger" } as const;
const summary = (run: CustomerSyncRun) => [["讀取", run.read_count], ["新增", run.added_count], ["更新", run.updated_count], ["ERP 已刪除", run.retired_count],
  ["恢復", run.restored_count], ["失敗", run.failed_count]].filter(([label, count]) => label === "讀取" || Number(count) > 0)
  .map(([label, count]) => label + " " + count).join("・");

const codeText = (row: CustomerSyncCode) => row.field + " " + row.code + "（" + row.count + " 位）";

/**
 * 最近一次成功同步的代號（V0.34.28，使用者 2026-12-27：「以後同步有碰到新的沒對照的再跟我說」）：
 * 對不到網站成員／分類／地區的代號，和比上一次同步多出來的代號。
 */
function SyncCodes({ runs }: { runs: readonly CustomerSyncRun[] }) {
  const done = runs.filter(run => run.status === "succeeded" && run.codes);
  const latest = done[0]?.codes;
  if (!latest) return null;
  const fresh = newCustomerSyncCodes(latest, done[1]?.codes ?? null);
  const unmapped = latest.filter(row => !row.mapped);
  return <>
    <p>{fresh.length ? "新的代號：" + fresh.map(codeText).join("、") : "沒有新的代號"}</p>
    <p>{unmapped.length ? "網站對不到的代號：" + unmapped.map(codeText).join("、") : "代號都對得到網站資料"}</p>
  </>;
}

/** 客戶設定 › ERP 同步（V0.34.26）：看最近紀錄、手動全量同步一次；版面比照商品的 ERP 同步。 */
export function CustomerErpSyncPanel() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [epoch, setEpoch] = useState(0);
  const running = snapshot?.runs.some(run => run.status === "running") ?? false;
  useEffect(() => {
    const abort = new AbortController();
    let timer: number | undefined;
    async function load() {
      try {
        const next = await apiRequest<Snapshot>(PATH, { signal: abort.signal });
        setSnapshot(next);
        if (next.runs.some(run => run.status === "running")) timer = window.setTimeout(load, 5000);
      } catch (error) {
        if (!abort.signal.aborted) setMessage(error instanceof Error ? error.message : "讀取同步紀錄失敗");
      }
    }
    void load();
    return () => { abort.abort(); window.clearTimeout(timer); };
  }, [epoch]);
  // 同步完成後客戶清單會變：頁面聽 SETTINGS_SAVED_EVENT 重新載入。
  useEffect(() => { if (snapshot && !running) window.dispatchEvent(new CustomEvent(SETTINGS_SAVED_EVENT)); }, [running]);
  async function start() {
    if (busy || running) return;
    setBusy(true); setMessage("");
    try { await apiRequest(PATH, { method: "POST" }); setEpoch(value => value + 1); }
    catch (error) { setMessage(error instanceof Error ? error.message : "無法開始同步"); }
    finally { setBusy(false); }
  }
  const latest = snapshot?.runs[0] ?? null;
  const ready = agentSupportsCustomerSync(snapshot?.agentVersion);
  return <>
    {message ? <p role="alert" className="cy-notice cy-notice-error">{message}</p> : null}
    {!snapshot ? <Loading /> : <div className="cy-item-sync">
      <section className="cy-item-sync-card">
        <div className="cy-item-sync-card-head">
          <h3>客戶全量同步</h3>
          {latest ? <StatusChip tone={tone[latest.status]}>{status[latest.status]}</StatusChip> : null}
          <button type="button" className="cy-op-button compact" disabled={running || busy || !ready}
            aria-busy={running || busy || undefined} onClick={() => void start()}>立即同步</button>
        </div>
        <p>{latest ? latest.status === "running" ? "已讀取 " + latest.read_count + " 筆・" + formatDateTime(latest.started_at) + " 開始"
          : summary(latest) + "・" + formatDateTime(latest.completed_at) : "尚未同步"}</p>
        {latest?.error_message ? <p className="cy-item-sync-error">{latest.error_message}</p> : null}
        <SyncCodes runs={snapshot.runs} />
        <p>{ready ? "排程每天 " + CUSTOMER_SYNC_TIME
          : "公司電腦的查詢程式要更新到 " + CUSTOMER_SYNC_MIN_AGENT_VERSION + " 以上才會同步客戶" + (snapshot.agentVersion ? "（目前 " + snapshot.agentVersion + "）" : "")}</p>
      </section>
      {snapshot.runs.length ? <details className="cy-item-sync-history">
        <summary>最近紀錄（{Math.min(snapshot.runs.length, 10)}）</summary>
        <ul>{snapshot.runs.slice(0, 10).map(run => <li key={run.id}>
          <span className="cy-nowrap">{formatDateTime(run.started_at)}</span>
          <span>全量同步{run.trigger_type === "manual" ? "（手動）" : ""}</span>
          <StatusChip tone={tone[run.status]}>{status[run.status]}</StatusChip>
          <span className="cy-item-sync-history-text">{run.status === "running" ? "已讀取 " + run.read_count + " 筆" : summary(run)}{run.error_message ? "・" + run.error_message : ""}</span>
        </li>)}</ul>
      </details> : null}
    </div>}
  </>;
}

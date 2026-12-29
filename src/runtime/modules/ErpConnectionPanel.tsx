import "./erp-item-query.css";
import { useEffect, useId, useState } from "react";
import { Loading } from "../../ui/feedback/Loading";
import { Field } from "../../ui/forms/Field";
import { RecordSheet } from "../../ui/forms/RecordSheet";
import { enterAdvancesFields } from "../../ui/foundation/enter-advance";
import { formatDateTime } from "../../ui/foundation/format";
import { useConfirmation } from "../../ui/overlays/useConfirmation";
import { StatusChip } from "../../ui/primitives/StatusChip";
import type { ErpAgentStatus, ErpControlResult } from "../../../shared/erp-item-query";
import {
  controlErpAgent, issueErpAgentCredential, loadErpAgentCredentialStatus, loadErpAgentStatus, revokeErpAgentCredential,
  type ErpAgentCredentialStatus, type ErpControlAction,
} from "../api/erp-item-query-client";
import { ErpQueuePanel } from "./ErpQueuePanel";
import { ErpSyncPanel } from "./ErpSyncPanel";
import { readableErpError } from "./useErpJob";

const errorMessage = readableErpError;
/** 「HH:MM」 in the reader's clock (Taiwan). */
const clock = (iso: string) => new Date(iso).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false });
const RESULT_TEXT: Record<ErpControlResult, string> = {
  CLOSED: "ERP 已關閉", KEPT_OPEN: "ERP 有未完成的作業，沒有關閉", NOT_OPEN: "ERP 原本就沒有開", FAILED: "ERP 關閉失敗，請到伺服器檢查",
};
/**
 * 暫停到指定時間 (user 2026-10-28): a clock time today, or tomorrow when it has already passed today.
 */
function untilDate(time: string): Date | null {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) return null;
  const at = new Date(); at.setHours(Number(match[1]), Number(match[2]), 0, 0);
  if (at.getTime() <= Date.now() + 60000) at.setDate(at.getDate() + 1);
  return at;
}
const untilIso = (time: string) => untilDate(time)?.toISOString() ?? null;
function untilHint(time: string): string {
  const at = untilDate(time);
  if (!at) return "暫停到這個時間，最多 24 小時。";
  const minutes = Math.round((at.getTime() - Date.now()) / 60000);
  return `${at.getDate() !== new Date().getDate() ? "明天 " : ""}${clock(at.toISOString())}，約 ${minutes >= 60 ? `${Math.floor(minutes / 60)} 小時 ${minutes % 60} 分` : `${minutes} 分鐘`}後可再查詢。`;
}

/** 查詢程式的連線、暫停與關閉 ERP。畫面在前景時每 5 秒更新。 */
function ConnectionCard() {
  const untilFormId = useId();
  const [agent, setAgent] = useState<ErpAgentStatus | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [untilOpen, setUntilOpen] = useState(false);
  const [untilTime, setUntilTime] = useState("");
  const { confirm, confirmationDialog } = useConfirmation();
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      if (document.hidden) return;
      void loadErpAgentStatus().then(value => { if (!cancelled) { setAgent(value); setAgentError(null); } })
        .catch(reason => { if (!cancelled) { setAgent(null); setAgentError(errorMessage(reason)); } });
    };
    refresh();
    const timer = window.setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    return () => { cancelled = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  async function control(action: ErpControlAction): Promise<boolean> {
    if (busy) return false;
    if (action.action === "FORCE_CLOSE" && !(await confirm({ title: "強制關閉 ERP",
      description: "會直接結束伺服器上的 ERP（查詢程式開的那一套），ERP 裡尚未存檔的內容會遺失。確定要關閉？",
      confirmLabel: "強制關閉", confirmTone: "danger" }))) return false;
    setBusy(true); setError(null);
    try {
      const value = await controlErpAgent(action);
      setAgent(current => current ? { ...current, control: value } : current);
      return true;
    } catch (reason) { setError(errorMessage(reason)); return false; }
    finally { setBusy(false); }
  }
  const held = agent?.control.holdUntil ?? null, pending = agent?.control.request ?? null;
  const last = agent?.control.resultAt && agent.control.result ? `${RESULT_TEXT[agent.control.result]}（${clock(agent.control.resultAt)}）` : null;
  const erp = pending === "FORCE_CLOSE" ? "等待強制關閉" : pending ? "等待關閉" : held ? `暫停至 ${clock(held)}` : "可查詢";
  return <section className="cy-op-panel">
    {confirmationDialog}
    <div className="cy-op-panel-header"><h3>查詢程式</h3></div>
    {agentError ? <p className="cy-notice cy-notice-danger" role="alert">{agentError}</p> : !agent ? <Loading /> : <>
      <RecordSheet label="查詢程式" editing={false} rows={[{ columns: "1fr 1fr 1fr 1.4fr 2fr", cells: [
        { label: "連線", view: <StatusChip tone={agent.online ? "success" : "danger"}>{agent.online ? "已連線" : "未連線"}</StatusChip> },
        { label: "ERP", view: <StatusChip tone={held || pending ? "warning" : "neutral"}>{erp}</StatusChip> },
        { label: "程式版本", view: agent.agentVersion }, { label: "最後連線", view: agent.lastSeenAt ? formatDateTime(agent.lastSeenAt) : "" },
        { label: "上次關閉", view: last }] }]} />
      <div className="cy-erp-connection-actions">
        <div><strong>暫停 ERP</strong>{held ? <button type="button" className="cy-op-button primary cy-erp-resume" disabled={busy} onClick={() => void control({ action: "RESUME" })}>取消暫停</button> : <>
          <button type="button" className="cy-op-button" disabled={busy} onClick={() => void control({ action: "CLOSE", minutes: 15 })}>15 分鐘</button>
          <button type="button" className="cy-op-button" disabled={busy} onClick={() => void control({ action: "CLOSE", minutes: 30 })}>30 分鐘</button>
          <button type="button" className="cy-op-button" disabled={busy} onClick={() => void control({ action: "CLOSE", minutes: 60 })}>1 小時</button>
          <button type="button" className="cy-op-button" aria-expanded={untilOpen} disabled={busy} onClick={() => setUntilOpen(open => !open)}>指定時間</button></>}
        </div>
        <div><strong>關閉 ERP</strong>
          <button type="button" className="cy-op-button" disabled={busy || !!pending} onClick={() => void control({ action: "CLOSE", minutes: 0 })}>排隊跑完後關閉</button>
          <button type="button" className="cy-op-button danger" disabled={busy} onClick={() => void control({ action: "FORCE_CLOSE" })}>強制關閉</button>
        </div>
        {!held && untilOpen ? <form id={untilFormId} className="cy-erp-until" onKeyDown={enterAdvancesFields} onSubmit={event => { event.preventDefault();
          const until = untilIso(untilTime);
          if (!until) { setError("請選擇時間。"); return; }
          void control({ action: "CLOSE", until }).then(ok => { if (ok) setUntilOpen(false); }); }}>
          <Field label="暫停到" size="s" hint={untilHint(untilTime)}>
            <input className="cy-op-input" type="time" value={untilTime} onChange={event => setUntilTime(event.target.value)} />
          </Field>
          <button type="submit" className="cy-op-button primary" disabled={busy || !untilTime}>確定</button>
        </form> : null}
      </div>
      {error ? <p className="cy-notice cy-notice-danger" role="alert">{error}</p> : null}
    </>}
  </section>;
}

/** 公司電腦用的連線憑證，只有超級管理員。 */
function CredentialCard() {
  const [credential, setCredential] = useState<ErpAgentCredentialStatus | null>(null);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { confirm, confirmationDialog } = useConfirmation();
  useEffect(() => {
    let cancelled = false;
    void loadErpAgentCredentialStatus().then(value => { if (!cancelled) setCredential(value); })
      .catch(reason => { if (!cancelled) setError(errorMessage(reason)); });
    return () => { cancelled = true; };
  }, []);
  async function manageCredential(operation: "issue" | "revoke") {
    if (busy) return;
    if (!(await confirm(operation === "issue"
      ? { title: "產生新憑證", description: "產生新憑證後，舊憑證會立即失效。", confirmLabel: "產生新憑證", confirmTone: "danger" }
      : { title: "撤銷憑證", description: "撤銷後公司的 ERP 查詢程式將無法再連線。", confirmLabel: "撤銷", confirmTone: "danger" }))) return;
    setBusy(true);
    setError(null);
    setNewToken(null);
    try {
      if (operation === "issue") {
        const issued = await issueErpAgentCredential();
        setNewToken(issued.token);
      } else {
        await revokeErpAgentCredential();
      }
      setCredential(await loadErpAgentCredentialStatus());
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return <section className="cy-op-panel">
    {confirmationDialog}
    <div className="cy-op-panel-header"><h3>連線憑證</h3></div>
    <div className="cy-erp-connection-body"><RecordSheet label="連線憑證" editing={false} rows={[{ columns: "1fr 2fr", cells: [
      { label: "狀態", view: credential ? <StatusChip tone={credential.configured ? "success" : "danger"}>{credential.configured ? "已啟用" : "未設定"}</StatusChip> : "" },
      { label: "產生時間", view: credential?.configured && credential.createdAt ? formatDateTime(credential.createdAt) : "" }] }]} />
    <div className="cy-op-page-actions">
      <button type="button" className="cy-op-button" disabled={busy} aria-busy={busy || undefined} onClick={() => void manageCredential("issue")}>產生新憑證</button>
      <button type="button" className="cy-op-button danger" disabled={busy || !credential?.configured} onClick={() => void manageCredential("revoke")}>撤銷憑證</button>
    </div></div>
      {newToken && <div className="cy-erp-token" role="status">
        <strong>請立即複製；關閉後無法再次查看：</strong>
        <code>{newToken}</code>
        <button type="button" className="cy-op-button"
          onClick={() => void navigator.clipboard.writeText(newToken)
            .catch(() => setError("無法自動複製，請手動選取憑證。"))}>複製憑證</button>
        <button type="button" className="cy-op-button" onClick={() => setNewToken(null)}>已保存，隱藏憑證</button>
      </div>}
    {error ? <p className="cy-notice cy-notice-danger" role="alert">{error}</p> : null}
  </section>;
}

/** 帳號與系統 › ERP 連線（使用者 2026-12-29，從 ERP 查詢頁移過來）。 */
export function ErpConnectionPanel({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  return <div className="cy-erp-connection">
    <ConnectionCard />
    <ErpSyncPanel />
    <section className="cy-op-panel"><div className="cy-op-panel-header"><h3>排程佇列</h3></div><ErpQueuePanel /></section>
    {isSuperAdmin ? <CredentialCard /> : null}
  </div>;
}

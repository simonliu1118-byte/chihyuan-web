import { useEffect, useState } from "react";
import { Dialog } from "../../ui/overlays/Dialog";
import { controlErpAgent, loadErpAgentStatus } from "../api/erp-item-query-client";
import { ERP_QUERY_FAILED_EVENT, readableErpError, type ErpQueryFailedDetail } from "./useErpJob";

/** Query failures after which ERP itself may be stuck, so the member is offered a force-close. */
const FORCE_CLOSE_CODES = new Set(["ERP_NOT_OPEN", "ERP_STATE", "EXPORT_FAILED", "INTERNAL", "AGENT_TIMEOUT"]);

/** 查詢失敗後問要不要強制關閉 ERP。查詢已分散在客戶、供應商等頁，所以由 App 掛一次，每一頁都會問（使用者 2026-12-29）。
 * 查詢程式沒有連線時只說明沒連線；沒有 ERP 權限的人看不到狀態也不能關閉，不問。 */
export function ErpFailedPrompt() {
  const [failure, setFailure] = useState<ErpQueryFailedDetail | null>(null);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const listen = (event: Event) => {
      const detail = (event as CustomEvent<ErpQueryFailedDetail>).detail;
      if (!detail.code || !FORCE_CLOSE_CODES.has(detail.code)) return;
      void loadErpAgentStatus().then(agent => { if (!cancelled) { setError(null); setOnline(agent.online); setFailure(detail); } }).catch(() => undefined);
    };
    window.addEventListener(ERP_QUERY_FAILED_EVENT, listen);
    return () => { cancelled = true; window.removeEventListener(ERP_QUERY_FAILED_EVENT, listen); };
  }, []);
  async function forceClose() {
    setBusy(true); setError(null);
    try { await controlErpAgent({ action: "FORCE_CLOSE" }); setFailure(null); }
    catch (reason) { setError(readableErpError(reason)); }
    finally { setBusy(false); }
  }
  return <Dialog open={!!failure} title={online ? "ERP 查詢失敗" : "查詢程式未連線"} size="small" showCloseButton={false} dismissible={!busy} onClose={() => setFailure(null)}
    footer={<div className="cy-dialog-action-row">
      <button type="button" className="cy-op-button" disabled={busy} onClick={() => setFailure(null)}>{online ? "不用" : "知道了"}</button>
      {online ? <button type="button" className="cy-op-button danger" disabled={busy} aria-busy={busy || undefined} onClick={() => void forceClose()}>強制關閉 ERP</button> : null}
    </div>}>
    {online ? <p>{failure?.message}</p> : null}
    <p>{online ? "ERP 可能卡住了。要強制關閉伺服器上的 ERP 嗎？ERP 裡尚未存檔的內容會遺失，下一筆查詢會自動重新開啟。" : "公司電腦的查詢程式目前沒有連線，請確認電腦有開機、程式有執行，再重新查詢。"}</p>
    {error ? <p className="cy-notice cy-notice-danger" role="alert">{error}</p> : null}
  </Dialog>;
}

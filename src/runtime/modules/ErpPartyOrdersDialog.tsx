import { DateInput } from "../../ui/forms/DateInput";
import { FormEvent, useEffect, useState } from "react";
import { Loading } from "../../ui/feedback/Loading";
import { Dialog } from "../../ui/overlays/Dialog";
import { HistoryRangeError, resolveDateRange, taipeiToday } from "../../../shared/erp-query-history";
import { ErpJobStatus, showsData } from "./ErpJobStatus";
import { ErpPurchaseOrders } from "./ErpPurchaseOrders";
import { ErpSalesOrders } from "./ErpSalesOrders";
import { useErpJob } from "./useErpJob";

/** Each party's last query in this tab: closing the window neither stops it nor loses it. */
const lastQueries = new Map<string, { id: string; from: string; to: string }>();
const DEFAULT_DAYS = 90;
const daysBefore = (date: string, days: number) => new Date(Date.parse(date + "T00:00:00Z") - days * 86400000).toISOString().slice(0, 10);

/**
 * A customer's 銷貨銷退單 or a supplier's 進貨退貨單 opened from its 資料 (user 2026-10-18: keep the
 * customer／supplier on the page, query the orders in a window). The dialog owns its own job; it
 * opens with the last 90 days filled in and waits for 查詢 (user 2026-10-19: dates first), and can
 * be asked again with other dates. CY Web does not store the orders (user 2026-12-29).
 */
export function ErpPartyOrdersDialog({ kind, code, name, onClose }: {
  kind: "SALES" | "PURCHASES"; code: string; name: string; onClose: () => void;
}) {
  const job = useErpJob();
  const last = lastQueries.get(kind + code);
  useEffect(() => { if (last) job.attach(last.id); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [dateFrom, setDateFrom] = useState(() => last?.from ?? daysBefore(taipeiToday(), DEFAULT_DAYS));
  const [dateTo, setDateTo] = useState(() => last?.to ?? taipeiToday());
  const { result, busy, submitting, setError } = job;
  useEffect(() => {
    if (!result) return;
    if (result.status === "FAILED" || result.status === "EXPIRED") lastQueries.delete(kind + code);
    else if (result.dateFrom && result.dateTo) lastQueries.set(kind + code, { id: result.id, from: result.dateFrom, to: result.dateTo });
  }, [result, kind, code]);

  async function query(start: string | null, end: string | null) {
    let dates;
    try { dates = resolveDateRange(start, end, "單據日期"); }
    catch (err) { setError(err instanceof HistoryRangeError ? err.message : "單據日期範圍無效"); return; }
    if (kind === "SALES") await job.start({ queryType: "SALES", customerCode: code, dateFrom: dates.from, dateTo: dates.to });
    else await job.start({ queryType: "PURCHASES", supplierCode: code, dateFrom: dates.from, dateTo: dates.to });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>('.cy-date-input input')).some(input => input.validity.customError)) {
      setError("請選擇完整且有效的單據日期。"); return;
    }
    void query(dateFrom || null, dateTo || null);
  }
  const what = kind === "SALES" ? "銷貨銷退單" : "進貨退貨單";
  return <Dialog open title={`${what}｜${code}${name ? " " + name : ""}`} size="xlarge" className="cy-erp-order-window" onClose={onClose}>
    <form role="search" className="cy-item-history-form" onSubmit={submit} noValidate>
      <label>起日 <DateInput className="cy-op-input" max={taipeiToday()} value={dateFrom} disabled={busy} onChange={e => setDateFrom(e)} /></label>
      <label>迄日 <DateInput className="cy-op-input" max={taipeiToday()} value={dateTo} disabled={busy} onChange={e => setDateTo(e)} /></label>
      <button className="cy-op-button primary" type="submit" disabled={busy} aria-busy={submitting || busy || undefined}>查詢</button>
    </form>
    {result || submitting ? <div className="cy-erp-results cy-erp-order-dialog" aria-live="polite">
      {!result ? submitting ? <Loading /> : null : <>
        {showsData(result) ? null : <ErpJobStatus result={result} />}
        {showsData(result) && (kind === "SALES"
          ? <ErpSalesOrders key={result.id} orders={result.orders} total={result.total} truncated={result.truncated} />
          : <ErpPurchaseOrders key={result.id} orders={result.purchases} total={result.total} truncated={result.truncated} />)}
      </>}
    </div> : null}
  </Dialog>;
}

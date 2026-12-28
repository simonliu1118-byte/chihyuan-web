import { useEffect, useRef, useState, type FormEvent } from "react";
import { HistoryRangeError, resolveHistoryRange, taipeiToday } from "../../../../shared/erp-query-history";
import { Loading } from "../../../ui/feedback/Loading";
import { DateInput } from "../../../ui/forms/DateInput";
import { Dialog } from "../../../ui/overlays/Dialog";
import { ErpJobStatus, showsData } from "../ErpJobStatus";
import { ErpQueryRows } from "../ErpQueryRows";
import { useErpJob } from "../useErpJob";

const DEFAULT_DAYS = 90;
const daysBefore = (date: string, days: number) => new Date(Date.parse(date + "T00:00:00Z") - days * 86400000).toISOString().slice(0, 10);

/**
 * 商品頁「歷史異動」（V0.34.48，使用者 2026-12-28）：選期間後向 ERP 查，只顯示、不存主檔。
 * 工作與「立即更新」相同，查完商品資料也是最新的，由 onRefreshed 重讀。
 */
export function ItemHistoryDialog({ itemNo, onClose, onRefreshed }: { itemNo: string; onClose: () => void; onRefreshed: () => void }) {
  const job = useErpJob();
  const [dateTo, setDateTo] = useState(taipeiToday);
  const [dateFrom, setDateFrom] = useState(() => daysBefore(taipeiToday(), DEFAULT_DAYS));
  const { result, busy, submitting, setError } = job;
  const refreshed = useRef<string | null>(null);
  useEffect(() => {
    if (result?.status !== "DONE" || refreshed.current === result.id) return;
    refreshed.current = result.id;
    onRefreshed();
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>(".cy-date-input input")).some(input => input.validity.customError)) {
      setError("請選擇完整且有效的歷史異動日期。"); return;
    }
    let range;
    try { range = resolveHistoryRange({ includeHistory: true, historyFrom: dateFrom || null, historyTo: dateTo || null }); }
    catch (err) { setError(err instanceof HistoryRangeError ? err.message : "歷史異動日期範圍無效"); return; }
    setDateFrom(range.historyFrom!); setDateTo(range.historyTo!);
    await job.start({ queryType: "ITEM_NO", itemNo, refreshItemMaster: true, ...range });
  }

  const history = result?.history;
  return <Dialog open title={`歷史異動｜${itemNo}`} size="large" onClose={onClose}>
    <form role="search" className="cy-item-history-form" onSubmit={event => void submit(event)} noValidate>
      <label>起日 <DateInput className="cy-op-input" max={taipeiToday()} value={dateFrom} disabled={busy} onChange={setDateFrom} /></label>
      <label>迄日 <DateInput className="cy-op-input" max={taipeiToday()} value={dateTo} disabled={busy} onChange={setDateTo} /></label>
      <button className="cy-op-button primary" type="submit" disabled={busy} aria-busy={busy || undefined}>查詢</button>
    </form>
    {result || submitting ? <div className="cy-erp-results cy-erp-order-dialog" aria-live="polite">
      {!result ? <Loading /> : !showsData(result) ? <ErpJobStatus result={result} />
        : !history ? <p>公司電腦的程式版本不支援歷史異動，請更新。</p>
        : history.rows.length === 0 ? <p>這段期間沒有異動。</p>
        : <>
          {history.truncated ? <p className="cy-notice cy-notice-warning">共 {history.total} 筆，只顯示最新 2,000 筆，請縮小日期範圍。</p>
            : <p>共 {history.total} 筆</p>}
          <ErpQueryRows key={result.id} label="歷史異動" tableMode="shared" columns={history.columns} rows={history.rows} phoneColumns={[0, 4, 5, 6]}
            columnWidths={["104px", "226px", "64px", "104px", "72px", "88px", "auto"]} numericColumns={[5]} />
        </>}
    </div> : null}
  </Dialog>;
}

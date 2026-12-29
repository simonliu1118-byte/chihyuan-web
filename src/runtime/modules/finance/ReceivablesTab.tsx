import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReceivableCustomer, ReceivableList } from "../../../../shared/finance";
import { erpMoney, erpNumber } from "../../../../shared/erp-sales-links";
import { FilterMenu, NO_PERIOD, type Period } from "../../../ui/data/FilterMenu";
import { ListTools } from "../../../ui/data/ListTools";
import { ResultRow } from "../../../ui/data/ResultRow";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { Loading } from "../../../ui/feedback/Loading";
import { formatDateTime } from "../../../ui/foundation/format";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { MasterDetailBack, MasterDetailEmpty, useMasterDetailPane } from "../../../ui/layout/MasterDetail";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import { loadReceivables, loadReceivableSync, refreshReceivables } from "../../api/finance-client";
import { CustomerName, customerRowName } from "../customer/CustomerName";
import { errorText } from "./finance-events";
import { ReceivableBills } from "./ReceivableBills";

const POLL_MS = 5000;
const inPeriod = (day: string, period: Period) => (!period.from || day >= period.from) && (!period.to || day <= period.to);
const isoDay = (day: string) => day.slice(0, 10).replaceAll("/", "-");

/** 未收款（使用者 2026-12-29）：每晚從 ERP 整份更新、只留最新一份；搜尋、業務、期間都在畫面上篩。左邊客戶、右邊結帳單，和客戶頁同一種版面。 */
export function ReceivablesTab() {
  const compact = useCompactLayout();
  const [data, setData] = useState<ReceivableList | null>(null);
  const [q, setQ] = useState(""), [sales, setSales] = useState<string[]>([]), [period, setPeriod] = useState(NO_PERIOD);
  const [code, setCode] = useState<string | null>(null);
  const pane = useMasterDetailPane();
  const [busy, setBusy] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  const alive = useRef(true);
  const load = useCallback(async () => {
    try { const next = await loadReceivables(); if (alive.current) setData(next); } catch (error) { if (alive.current) reportError(errorText(error)); }
  }, [reportError]);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, [load]);
  const running = data?.sync.running ?? false;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void loadReceivableSync().then(async sync => {
      if (!alive.current || sync.running) return;
      window.clearInterval(timer);
      await load();
      if (!sync.error) setMessage("未收款已更新");
    }).catch(() => undefined), POLL_MS);
    return () => window.clearInterval(timer);
  }, [running, load, setMessage]);
  async function refresh() {
    setBusy(true); setMessage(null);
    try { const sync = await refreshReceivables(); setData(current => current ? { ...current, sync } : current); }
    catch (error) { reportError(errorText(error)); } finally { setBusy(false); }
  }
  const people = useMemo(() => {
    const found = new Map<string, string>();
    for (const customer of data?.customers ?? []) for (const bill of customer.bills) if (bill.salespersonCode) found.set(bill.salespersonCode, bill.salespersonName || bill.salespersonCode);
    return [...found].sort(([a], [b]) => a.localeCompare(b)).map(([value, label]) => ({ value, label }));
  }, [data]);
  const rows = useMemo(() => {
    const keyword = q.trim().toLowerCase();
    return (data?.customers ?? []).flatMap((customer): ReceivableCustomer[] => {
      const whole = !keyword || customer.code.toLowerCase().includes(keyword) || customer.name.toLowerCase().includes(keyword);
      const bills = customer.bills.filter(bill => (!sales.length || sales.includes(bill.salespersonCode)) && inPeriod(isoDay(bill.date), period)
        && (whole || bill.billNo.toLowerCase().includes(keyword) || bill.invoiceNo.toLowerCase().includes(keyword)));
      if (!bills.length) return [];
      return [bills.length === customer.bills.length ? customer : { ...customer, bills, unpaid: bills.reduce((sum, bill) => sum + erpNumber(bill.unpaid), 0) }];
    });
  }, [data, q, sales, period]);
  const selected = rows.find(row => row.code === code) ?? (compact ? null : rows[0] ?? null);
  const updating = busy || running, total = rows.reduce((sum, row) => sum + row.unpaid, 0), bills = rows.reduce((sum, row) => sum + row.bills.length, 0);
  const empty = !data?.sync.fetchedAt ? "還沒有從 ERP 讀入未收款。" : data.customers.length ? "沒有符合的未收款。" : "目前沒有未收款。";
  return <div className="cy-finance-panel">
    <FeedbackBanner message={message} tone={tone} />
    {data?.sync.error && !running ? <p className="cy-notice cy-notice-warning">最近一次更新沒有成功：{data.sync.error}</p> : null}
    <div className="cy-md" data-pane={pane.pane}>
      <section className="cy-op-panel cy-md-list" aria-label="未收款客戶清單">
        <ListTools count={rows.length} loading={!data} search={{ value: q, onChange: setQ, label: "搜尋未收款", placeholder: "客戶編號、名稱、結帳單號、發票" }}>
          <FilterMenu value={sales} onChange={setSales} period={{ value: period, onChange: setPeriod }} sections={[{ key: "sales", label: "業務", groups: [{ key: "all", options: people }] }]} />
          <button type="button" className="cy-op-button" disabled={updating} aria-busy={updating || undefined} onClick={() => void refresh()}>{updating ? "更新中…" : "立即更新"}</button>
        </ListTools>
        {data ? <p className="cy-finance-list-total"><span>未收合計 <strong>{erpMoney(total)}</strong></span><span>{bills} 張結帳單</span>
          {data.sync.fetchedAt ? <small>ERP 資料 {formatDateTime(data.sync.fetchedAt)}</small> : null}</p> : null}
        <div className="cy-op-list">
          {rows.map(row => <ResultRow key={row.code} lead={row.code} leadKind="customer" {...customerRowName(row.name)} selected={selected?.code === row.code}
            extra={<span className="cy-finance-amount">{erpMoney(row.unpaid)}</span>} status={row.noticed ? <StatusChip tone="info">已通知</StatusChip> : null}
            onClick={() => { setCode(row.code); pane.open(); }} />)}
          {!data ? <Loading /> : rows.length ? null : <div className="cy-op-empty">{empty}</div>}
        </div>
      </section>
      <section className="cy-op-panel cy-md-detail">
        <MasterDetailBack label="未收款清單" onBack={pane.close} />
        {selected ? <div className="cy-erp-receivable-detail">
          <div className="cy-record-header"><h2 className="cy-item-title"><span className="cy-item-title-text">{selected.code}｜<CustomerName name={selected.name} /></span>
            {selected.noticed ? <StatusChip tone="info">已通知</StatusChip> : null}</h2></div>
          <p className="cy-finance-total">未收 <strong>{erpMoney(selected.unpaid)}</strong>（{selected.bills.length} 張結帳單）</p>
          <ReceivableBills key={selected.code} code={selected.code} bills={selected.bills} />
        </div> : <MasterDetailEmpty title="尚未選擇客戶" />}
      </section>
    </div>
  </div>;
}

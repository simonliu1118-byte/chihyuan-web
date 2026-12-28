import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReceivableCustomer, ReceivableList } from "../../../../shared/finance";
import { erpMoney, erpNumber } from "../../../../shared/erp-sales-links";
import { EXPAND_COLUMN_WIDTH } from "../../../ui/actions/RowActions";
import { Icons } from "../../../ui/actions/icons";
import { CompactTable } from "../../../ui/data/CompactTable";
import { ExpandToggle } from "../../../ui/data/ExpandToggle";
import { FilterMenu, NO_PERIOD, type Period } from "../../../ui/data/FilterMenu";
import { ListTools } from "../../../ui/data/ListTools";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { Loading } from "../../../ui/feedback/Loading";
import { formatDateTime } from "../../../ui/foundation/format";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import { loadReceivables, loadReceivableSync, refreshReceivables } from "../../api/finance-client";
import { CustomerName } from "../customer/CustomerName";
import { errorText } from "./finance-events";
import { ReceivableBills } from "./ReceivableBills";

const POLL_MS = 5000;
const inPeriod = (day: string, period: Period) => (!period.from || day >= period.from) && (!period.to || day <= period.to);
const isoDay = (day: string) => day.slice(0, 10).replaceAll("/", "-");

/** 未收款（使用者 2026-12-29）：每晚從 ERP 整份更新、只留最新一份；搜尋、業務、期間都在畫面上篩。 */
export function ReceivablesTab() {
  const compact = useCompactLayout();
  const [data, setData] = useState<ReceivableList | null>(null);
  const [q, setQ] = useState(""), [sales, setSales] = useState<string[]>([]), [period, setPeriod] = useState(NO_PERIOD);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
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
  const toggle = (code: string) => setOpen(current => { const next = new Set(current); if (!next.delete(code)) next.add(code); return next; });
  const updating = busy || running, total = rows.reduce((sum, row) => sum + row.unpaid, 0), bills = rows.reduce((sum, row) => sum + row.bills.length, 0);
  const noticed = (row: ReceivableCustomer) => row.noticed ? <StatusChip tone="info" className="cy-finance-tag">已通知</StatusChip> : null;
  const empty = !data?.sync.fetchedAt ? "還沒有從 ERP 讀入未收款。" : data.customers.length ? "沒有符合的未收款。" : "目前沒有未收款。";
  return <div className="cy-op-panel cy-finance-panel">
    <FeedbackBanner message={message} tone={tone} />
    <ListTools wide count={rows.length} loading={!data} search={{ value: q, onChange: setQ, label: "搜尋未收款", placeholder: compact ? "客戶、結帳單號、發票" : "客戶編號、客戶名稱、結帳單號、發票號碼" }}
      extra={<button type="button" className="cy-op-button" aria-label="立即更新" title="立即更新" disabled={updating} aria-busy={updating || undefined} onClick={() => void refresh()}>
        {compact ? Icons.refresh : updating ? "更新中…" : "立即更新"}</button>}>
      <FilterMenu value={sales} onChange={setSales} period={{ value: period, onChange: setPeriod }} sections={[{ key: "sales", label: "業務", groups: [{ key: "all", options: people }] }]} />
    </ListTools>
    {data ? <p className="cy-finance-total">未收合計 <strong>{erpMoney(total)}</strong>（{rows.length} 位客戶、{bills} 張結帳單）
      {data.sync.fetchedAt ? <span>ERP 資料 {formatDateTime(data.sync.fetchedAt)}</span> : null}</p> : null}
    {data?.sync.error && !running ? <p className="cy-notice cy-notice-warning">最近一次更新沒有成功：{data.sync.error}</p> : null}
    {!data ? <Loading /> : compact ? <CompactTable label="未收款客戶清單" empty={empty}
      columns={[{ key: "code", label: "編號", width: 66 }, { key: "name", label: "客戶名稱" }, { key: "count", label: "張數", width: 38, align: "center" }, { key: "unpaid", label: "未收款", width: 84, align: "right" }]}
      rows={rows.map(row => ({ key: row.code, label: `${row.code} ${row.name} 結帳單`, cells: { code: row.code, name: <><CustomerName name={row.name} />{noticed(row)}</>, count: row.bills.length, unpaid: erpMoney(row.unpaid) },
        expanded: open.has(row.code), onToggle: () => toggle(row.code), expansion: <ReceivableBills code={row.code} bills={row.bills} /> }))} />
      : <div className="cy-op-table-wrap cy-erp-receivable-wrap"><table className="cy-op-table cy-erp-receivable-table" aria-label="未收款客戶清單">
        <colgroup><col style={{ width: EXPAND_COLUMN_WIDTH }} /><col style={{ width: 160 }} /><col /><col style={{ width: 100 }} /><col style={{ width: 160 }} /></colgroup>
        <thead><tr><th scope="col" aria-label="展開" /><th scope="col">客戶編號</th><th scope="col">客戶名稱</th><th scope="col" className="cy-erp-receivable-count">結帳單</th><th scope="col" className="num">未收款小計</th></tr></thead>
        <tbody>{rows.map(row => { const opened = open.has(row.code); return <Fragment key={row.code}>
          <tr className="cy-erp-receivable-customer" data-open={opened || undefined} tabIndex={0} onClick={() => toggle(row.code)}
            onKeyDown={event => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); toggle(row.code); } }}>
            <td className="cy-erp-expand-cell"><ExpandToggle expanded={opened} onToggle={() => toggle(row.code)} label={`${row.code} ${row.name} 結帳單`} /></td>
            <td className="cy-erp-receivable-code" title={row.code}><strong>{row.code}</strong></td>
            <td className="cy-erp-receivable-name" title={row.name}><CustomerName name={row.name} />{noticed(row)}</td>
            <td className="cy-erp-receivable-count">{row.bills.length} 張</td>
            <td className="num cy-erp-receivable-money">{erpMoney(row.unpaid)}</td>
          </tr>
          {opened ? <tr className="cy-erp-receivable-detail"><td colSpan={5}><ReceivableBills code={row.code} bills={row.bills} /></td></tr> : null}
        </Fragment>; })}{rows.length ? null : <tr><td colSpan={5}>{empty}</td></tr>}</tbody>
      </table></div>}
  </div>;
}

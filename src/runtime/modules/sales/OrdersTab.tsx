import { useCallback, useEffect, useRef, useState } from "react";
import { SALES_ORDER_STATUS_LABELS, SALES_ORDER_STATUSES, statusColor, type SalesOrderAction, type SalesOrderDetail, type SalesOrderSummary } from "../../../../shared/sales-work-order";
import { FilterMenu, NO_PERIOD } from "../../../ui/data/FilterMenu";
import { CycleButton, ListTools } from "../../../ui/data/ListTools";
import { ResultRow } from "../../../ui/data/ResultRow";
import { LoadMoreRow, useLoadMore } from "../../../ui/data/useLoadMore";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { Loading } from "../../../ui/feedback/Loading";
import { formatDate } from "../../../ui/foundation/format";
import { useUnsavedChangesGuard } from "../../../ui/foundation/useUnsavedChangesGuard";
import { MasterDetailBack, MasterDetailEmpty, useMasterDetailPane } from "../../../ui/layout/MasterDetail";
import { useConfirmation } from "../../../ui/overlays/useConfirmation";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import { actOnSalesOrder, loadSalesOrder, searchSalesOrders, type SalesOrderActionInput } from "../../api/sales-order-client";
import { customerRowName } from "../customer/CustomerName";
import { errorText } from "../finance/finance-events";
import { OrderDetail } from "./OrderDetail";
import { OrderForm } from "./OrderForm";
import { OrderStatusChip } from "./OrderProgress";
import { useReading } from "./useReading";

type Scope = "mine" | "all";
const SCOPES: readonly { value: Scope; label: string }[] = [{ value: "mine", label: "我的工單" }, { value: "all", label: "全部工單" }];
const STATUS_OPTIONS = SALES_ORDER_STATUSES.map(status => ({ value: status, label: SALES_ORDER_STATUS_LABELS[status], view: <StatusChip color={statusColor(status)}>{SALES_ORDER_STATUS_LABELS[status]}</StatusChip> }));
const taipeiDate = (at: string) => new Date(Date.parse(at) + 8 * 3600000).toISOString().slice(0, 10);

/** 業務的工單：左邊清單（還沒完成的全部，加最近完成的），右邊明細或表單。 */
export function OrdersTab({ pricing }: { /** 從鈴鐺點進來：直接看待核價。 */ pricing: boolean }) {
  const [rows, setRows] = useState<readonly SalesOrderSummary[]>([]), [ready, setReady] = useState(false), [loading, setLoading] = useState(true), [searchedFrom, setSearchedFrom] = useState<string | null>(null);
  const [q, setQ] = useState(""), [scope, setScope] = useState<Scope>("mine"), [statuses, setStatuses] = useState<string[]>(pricing ? ["pricing"] : []), [period, setPeriod] = useState(NO_PERIOD);
  const [selectedId, setSelectedId] = useState<number | null>(null), [order, setOrder] = useState<SalesOrderDetail | null>(null), [reading, setReading] = useState(false);
  const [form, setForm] = useState<{ original: SalesOrderDetail | null } | null>(null), [guard, setGuard] = useState({ dirty: false, busy: false }), [busy, setBusy] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  const pane = useMasterDetailPane(), { confirm, confirmationDialog } = useConfirmation();
  const unsaved = useUnsavedChangesGuard({ active: form !== null && guard.dirty, blocked: guard.busy, message: "工單還沒送出，確定放棄？" });
  const paging = useLoadMore(searchSalesOrders, setRows, error => reportError(errorText(error)));
  const reset = paging.reset, formOpen = useRef(false);
  formOpen.current = form !== null;
  const canLeave = async () => (await unsaved.confirmNavigationAsync(description => confirm({ title: "放棄尚未儲存的內容", description, confirmLabel: "放棄", cancelLabel: "繼續編輯", confirmTone: "danger" }))).allowed;

  useEffect(() => {
    let active = true;
    setLoading(true);
    const query = { scope, q: q.trim(), statuses, ...period };
    searchSalesOrders(query).then(page => {
      if (!active) return;
      setRows(page.items); setSearchedFrom(page.searchedFrom); reset(query, page.nextCursor);
      if (!formOpen.current) setSelectedId(current => current !== null && page.items.some(row => row.id === current) ? current : page.items[0]?.id ?? null);
    }, error => { if (active) reportError(errorText(error)); }).finally(() => { if (active) { setLoading(false); setReady(true); } });
    return () => { active = false; };
  }, [q, scope, statuses, period, reset, reportError]);

  /** 換成最新內容；清單上那一列直接改，不用重抓清單。 */
  const apply = useCallback((next: SalesOrderDetail) => {
    setOrder(next); setSelectedId(next.id);
    setRows(old => old.some(row => row.id === next.id) ? old.map(row => row.id === next.id ? next : row) : [next, ...old]);
  }, []);
  useEffect(() => {
    if (selectedId === null) { setOrder(null); return; }
    let active = true;
    setReading(true);
    loadSalesOrder(selectedId).then(next => { if (active) setOrder(next); }, error => { if (active) { setOrder(null); reportError(errorText(error)); } }).finally(() => { if (active) setReading(false); });
    return () => { active = false; };
  }, [selectedId, reportError]);
  useReading(order?.reading ? [order.id] : [], next => { if (!next.reading) apply(next); });

  async function select(id: number) {
    if (!await canLeave()) return;
    setForm(null); setMessage(null); setSelectedId(id); pane.open();
  }
  async function openForm(original: SalesOrderDetail | null) {
    if (!await canLeave()) return;
    setGuard({ dirty: false, busy: false }); setMessage(null); setForm({ original }); pane.open();
  }
  async function closeForm() {
    if (!await canLeave()) return false;
    if (form && !form.original) pane.close();
    setForm(null);
    return true;
  }
  async function act(action: SalesOrderAction, extra?: SalesOrderActionInput) {
    if (!order) return false;
    setBusy(true); setMessage(null);
    try { apply(await actOnSalesOrder(order.id, order.revision, action, extra)); return true; }
    catch (error) { reportError(errorText(error)); void loadSalesOrder(order.id).then(apply, () => undefined); return false; }
    finally { setBusy(false); }
  }
  const onDirty = useCallback((dirty: boolean, formBusy: boolean) => setGuard({ dirty, busy: formBusy }), []);
  if (!ready) return <Loading />;
  return <>
    {confirmationDialog}<FeedbackBanner message={message} tone={tone} />
    <div className="cy-md" data-pane={pane.pane}>
      <section className="cy-op-panel cy-md-list" aria-label="工單清單">
        <ListTools create={{ label: "＋ 新增工單", onClick: () => void openForm(null) }} count={rows.length} hasMore={paging.hasMore} loading={loading}
          search={{ value: q, onChange: setQ, label: "搜尋工單", placeholder: "客戶、銷貨單號、品名", wait: true }}>
          <FilterMenu value={statuses} onChange={setStatuses} period={{ value: period, onChange: setPeriod }} sections={[{ key: "status", label: "狀態", groups: [{ key: "all", options: STATUS_OPTIONS }] }]} />
          <CycleButton label="範圍" value={scope} onChange={setScope} options={SCOPES} />
        </ListTools>
        <div className="cy-op-list">
          {rows.map(row => <ResultRow key={row.id} lead={formatDate(taipeiDate(row.createdAt))} {...customerRowName(row.customerName)} status={<OrderStatusChip status={row.status} />} selected={!form && selectedId === row.id} onClick={() => void select(row.id)} />)}
          {!loading && !rows.length ? <div className="cy-op-empty">沒有符合條件的工單。</div> : null}
          <LoadMoreRow hasMore={paging.hasMore} loading={paging.loading} onMore={() => void paging.more()} />
          {searchedFrom && !paging.hasMore ? <p className="cy-finance-list-foot">已完成的只找到 {formatDate(searchedFrom)}，更早的請選期間</p> : null}
        </div>
      </section>
      <section className="cy-op-panel cy-md-detail">
        <MasterDetailBack label="工單清單" disabled={busy || guard.busy} onBack={() => void (form ? closeForm().then(closed => { if (closed) pane.close(); }) : pane.close())} />
        {form ? <OrderForm key={form.original?.id ?? "new"} original={form.original} onCancel={() => void closeForm()} onDirty={onDirty}
          onSaved={saved => { setMessage(form.original ? "已儲存" : `${saved.customerName}：已送出`); setForm(null); apply(saved); }} />
          : reading && order?.id !== selectedId ? <Loading /> : order ? <OrderDetail key={order.id} order={order} busy={busy} onAct={act} onEdit={() => void openForm(order)} onReplace={apply} />
          : <MasterDetailEmpty title="尚未選擇工單" loading={reading} />}
      </section>
    </div>
  </>;
}

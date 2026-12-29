import { ErpMenu, RecordActions, RecordMeta } from "../../../ui/actions/RecordActions";
import { ErpSyncHistory } from "../ErpSyncHistory";
import { ErpPartyOrdersDialog } from "../ErpPartyOrdersDialog";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  agentSupportsSupplierSync, ERP_SUPPLIER_LABELS, ERP_SUPPLIER_SYNC_FIELDS, SUPPLIER_NOTE_LIMIT, SUPPLIER_SYNC_MIN_AGENT_VERSION,
  ORDERING_CONDITIONS_LIMIT, type ErpSupplierFieldName, type SupplierDetail, type SupplierOrderingAction, type SupplierSummary, type SupplierSyncRun,
} from "../../../../shared/supplier-erp-sync";
import { useConfirmation } from "../../../ui/overlays/useConfirmation";
import { changeSupplierOrdering, listSuppliers, loadSupplier, loadSupplierSync, refreshSupplierFromErp, saveSupplier, startSupplierSyncRun, type SupplierSyncSnapshot } from "../../api/supplier-client";
import { loadErpItemQuery } from "../../api/erp-item-query-client";
import { BEHIND_POLL_MS, useBehindSync } from "../useBehindSync";
import { RecordSheet, type SheetCell, type SheetRow } from "../../../ui/forms/RecordSheet";
import { FilterMenu, type FilterSection } from "../../../ui/data/FilterMenu";
import { ListTools } from "../../../ui/data/ListTools";
import { ResultRow } from "../../../ui/data/ResultRow";
import { MasterDetailBack, MasterDetailEmpty, useMasterDetailPane } from "../../../ui/layout/MasterDetail";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import { Loading } from "../../../ui/feedback/Loading";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { Dialog } from "../../../ui/overlays/Dialog";
import { ActionBar } from "../../../ui/mobile/ActionBar";
import { formatDateTime } from "../../../ui/foundation/format";
import "../item/item-sheet.css";
import "./supplier.css";

type Role = "ADMIN" | "SUPER_ADMIN" | "USER";
const DELETED = "deleted", ACTIVE = "active";
const message = (error: unknown) => error instanceof Error ? error.message : "操作失敗";
const codeName = (code: string | null, name: string | null) => code ? (name ? `${code} ${name}` : code) : "";
const purchaserLabel = (row: SupplierSummary) => row.purchaserName || row.purchaser || "";

/**
 * 叫貨 › 供應商（V0.34.30，使用者 2026-12-27）：ERP 同步來的供應廠商，版面同客戶頁——左邊清單依廠商代號 A→Z，
 * 一個篩選（廠商分類／付款條件／採購人員／狀態四合一），右邊明細「代號｜簡稱（全名）」、ERP 欄位只讀，
 * 網站只能改叫貨條件與備註（小藍三角）。
 * 叫貨的廠商從這裡加入、移除或停止（V0.34.43，使用者 2026-12-28）；`focus` 是叫貨頁「供應商資料」要打開的那一家。
 */
export function SupplierPage({ role, canViewOrders = false, focus = null }: { role: Role; canViewOrders?: boolean; focus?: { id: number } | null }) {
  const admin = role !== "USER";
  const [rows, setRows] = useState<readonly SupplierSummary[] | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selected, setSelected] = useState<SupplierDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const [conditions, setConditions] = useState("");
  const { confirm, confirmationDialog } = useConfirmation();
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const { behind, announce: announceBehind, update: updateBehind } = useBehindSync();
  const [syncOpen, setSyncOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [listEpoch, setListEpoch] = useState(0);
  const [detailEpoch, setDetailEpoch] = useState(0);
  const [notice, setNotice, reportError, tone] = useFeedbackMessage<string | null>(null);
  const pane = useMasterDetailPane();
  const compact = useCompactLayout();
  const refreshLock = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    listSuppliers(abort.signal).then(setRows, error => { if (!abort.signal.aborted) { setRows(current => current ?? []); reportError(message(error)); } });
    return () => abort.abort();
  }, [listEpoch, reportError]);
  useEffect(() => {
    if (selectedId === null) { setSelected(null); return; }
    const abort = new AbortController();
    setLoadingDetail(true);
    loadSupplier(selectedId, abort.signal).then(detail => { setSelected(detail); setLoadingDetail(false); },
      error => { if (!abort.signal.aborted) { setLoadingDetail(false); reportError(message(error)); } });
    return () => abort.abort();
  }, [selectedId, detailEpoch, reportError]);

  const sections = useMemo<FilterSection[]>(() => {
    const distinct = (pick: (row: SupplierSummary) => [string, string] | null) => {
      const seen = new Map<string, string>();
      for (const row of rows ?? []) { const option = pick(row); if (option && !seen.has(option[0])) seen.set(option[0], option[1]); }
      return [...seen].sort(([a], [b]) => a.localeCompare(b)).map(([value, label]) => ({ value, label }));
    };
    return [
      { key: "category", label: "廠商分類", groups: [{ key: "all", options: distinct(row => ["c:" + (row.category ?? ""), row.category ? codeName(row.category, row.categoryName) : "未分類"]) }] },
      { key: "payment", label: "付款條件", groups: [{ key: "all", options: distinct(row => ["p:" + (row.paymentTerm ?? ""), row.paymentTerm ? codeName(row.paymentTerm, row.paymentTermName) : "未填"]) }] },
      { key: "purchaser", label: "採購人員", groups: [{ key: "all", options: distinct(row => ["u:" + (row.purchaser ?? ""), purchaserLabel(row) || "未指定"]) }] },
      { key: "status", label: "狀態", groups: [{ key: "all", options: [{ value: "s:" + ACTIVE, label: "正常" }, { value: "s:" + DELETED, label: "ERP 已刪除" }] }] },
    ];
  }, [rows]);

  const shown = useMemo(() => {
    const pick = (prefix: string) => filter.filter(value => value.startsWith(prefix)).map(value => value.slice(prefix.length));
    const categories = pick("c:"), payments = pick("p:"), purchasers = pick("u:"), statuses = pick("s:");
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (rows ?? []).filter(row => {
      // 沒勾狀態時只列正常的（比照客戶：ERP 已刪除要勾了才列）。
      const status = row.erpMissingSince ? DELETED : ACTIVE;
      if (statuses.length ? !statuses.includes(status) : status === DELETED) return false;
      if (categories.length && !categories.includes(row.category ?? "")) return false;
      if (payments.length && !payments.includes(row.paymentTerm ?? "")) return false;
      if (purchasers.length && !purchasers.includes(row.purchaser ?? "")) return false;
      const text = [row.supplierNo, row.shortName, row.fullName, row.taxId].filter(Boolean).join(" ").toLowerCase();
      return words.every(word => text.includes(word));
    });
  }, [rows, filter, query]);

  const select = useCallback((id: number) => {
    if (busy) return;
    setEditing(false);
    setSelectedId(id);
    pane.open();
  }, [busy, pane]);

  useEffect(() => { if (focus) select(focus.id); }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const startEdit = () => { if (!selected) return; setNote(selected.siteNote); setConditions(selected.ordering?.conditions ?? ""); setEditing(true); };

  // 沒叫過貨可以移除；有叫貨紀錄只能停止，停止後可恢復。只有超級管理員看得到（使用者 2026-12-28）。
  const orderingAction: readonly [SupplierOrderingAction, string] | null = !selected || role !== "SUPER_ADMIN" ? null
    : !selected.ordering ? selected.erpMissingSince ? null : ["add", "加入叫貨廠商"]
    : !selected.ordering.active ? ["resume", "恢復叫貨"] : selected.ordering.hasHistory ? ["stop", "停止叫貨"] : ["remove", "移除叫貨廠商"];

  async function changeOrdering(action: SupplierOrderingAction) {
    if (!selected || busy) return;
    const name = selected.shortName;
    if (action === "remove" && !await confirm({ title: "移除叫貨廠商", description: `把「${name}」從叫貨廠商移除？叫貨條件也會清掉。`, confirmLabel: "移除" })) return;
    if (action === "stop" && !await confirm({ title: "停止叫貨", description: `「${name}」不再出現在叫貨的廠商，以前的叫貨單照樣查得到。`, confirmLabel: "停止叫貨" })) return;
    setBusy(true);
    try {
      setSelected(await changeSupplierOrdering(selected.id, action));
      setNotice({ add: "已加入叫貨廠商。", remove: "已移除叫貨廠商。", stop: "已停止叫貨。", resume: "已恢復叫貨。" }[action]);
    } catch (error) { reportError(message(error)); }
    finally { setBusy(false); }
  }

  async function refreshErp() {
    if (!selected || refreshLock.current) return;
    refreshLock.current = true;
    setRefreshing(true);
    setNotice(null);
    const finish = () => { refreshLock.current = false; setRefreshing(false); updateBehind(null); };
    try {
      const job = await refreshSupplierFromErp(selected.id);
      announceBehind(job.behindSync);
      let wait = job.behindSync ? BEHIND_POLL_MS : 2500;
      for (;;) {
        await new Promise(resolve => window.setTimeout(resolve, wait));
        const result = await loadErpItemQuery(job.id);
        updateBehind(result.behindSync);
        wait = result.behindSync ? BEHIND_POLL_MS : 2500;
        if (result.status === "QUEUED" || result.status === "RUNNING") continue;
        finish();
        if (result.status === "DONE") { setDetailEpoch(n => n + 1); setListEpoch(n => n + 1); setNotice("ERP 供應商資料已更新。"); }
        else reportError(result.status === "NOT_FOUND" ? "ERP 查無這個廠商代號。" : result.errorMessage ?? "ERP 更新未完成。");
        return;
      }
    } catch (error) {
      finish();
      reportError(message(error));
    }
  }

  async function save() {
    if (!selected || busy) return;
    setBusy(true);
    try {
      setSelected(await saveSupplier(selected.id, selected.revision, { siteNote: note, ...(selected.ordering ? { orderingConditions: conditions } : {}) }));
      setEditing(false);
      setNotice("網站欄位已儲存。");
    } catch (error) { reportError(message(error)); }
    finally { setBusy(false); }
  }

  const editButtons = <>
    <button type="button" className="cy-op-button" disabled={busy} onClick={() => setEditing(false)}>取消</button>
    <button type="button" className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined} onClick={() => void save()}>儲存修改</button>
  </>;

  // 手機放在「返回」列最右邊，不另佔一行。
  const erpMenu = selected ? <ErpMenu busy={refreshing} behind={behind} disabled={busy} items={[{ label: "立即同步", onClick: () => void refreshErp() },
    ...(canViewOrders ? [{ label: "查進貨退貨單", onClick: () => setOrdersOpen(true) }] : [])]} /> : null;
  return <div className="cy-supplier-op">
    {syncOpen ? <Dialog open size="medium" title="供應商 ERP 同步" onClose={() => { setSyncOpen(false); setListEpoch(n => n + 1); }}>
      <SupplierErpSyncPanel /></Dialog> : null}
    {canViewOrders && selected && ordersOpen ? <ErpPartyOrdersDialog key={selected.id} kind="PURCHASES" code={selected.supplierNo} name={selected.shortName} onClose={() => setOrdersOpen(false)} /> : null}
    {confirmationDialog}
    <FeedbackBanner message={notice} tone={tone} />
    <div className="cy-md cy-supplier-workspace" data-pane={pane.pane}>
      <section className="cy-op-panel cy-md-list" aria-label="供應商清單">
        <ListTools search={{ value: query, onChange: setQuery, label: "搜尋供應商", placeholder: "供應商代號、名稱、統編" }} count={shown.length} loading={rows === null}>
          <FilterMenu sections={sections} value={filter} onChange={setFilter} />
          {admin ? <button type="button" className="cy-op-button" onClick={() => setSyncOpen(true)}>ERP 同步</button> : null}
        </ListTools>
        <div className="cy-op-list">
          {shown.map(row => <ResultRow key={row.id} lead={row.supplierNo} leadKind="customer" name={row.shortName}
            selected={selectedId === row.id} status={row.erpMissingSince ? <StatusChip>ERP 已刪除</StatusChip> : null}
            onClick={() => select(row.id)} />)}
          {rows === null ? <Loading /> : null}
          {rows !== null && !shown.length ? <div className="cy-op-empty">{rows.length ? "沒有符合條件的供應商。" : "還沒有從 ERP 同步供應商。"}</div> : null}
        </div>
      </section>
      <section className="cy-op-panel cy-md-detail">
        <MasterDetailBack trailing={compact && !editing ? erpMenu : undefined} label="供應商清單" onBack={() => { setEditing(false); pane.close(); }} disabled={busy} />
        {loadingDetail && selected?.id !== selectedId ? <Loading /> : selected ? <div>
          <div className="cy-record-header">
            <div>
              <h2 className="cy-item-title"><span className="cy-item-title-text">{selected.supplierNo}｜{selected.shortName}{selected.fullName && selected.fullName !== selected.shortName ? `（${selected.fullName}）` : ""}</span>
                {selected.erpMissingSince ? <StatusChip>ERP 已刪除</StatusChip> : null}
                {selected.ordering ? selected.ordering.active ? <StatusChip tone="success">叫貨廠商</StatusChip> : <StatusChip>已停止叫貨</StatusChip> : null}
                <small className="cy-nowrap">ERP 同步 {formatDateTime(selected.erpSyncedAt)}</small></h2>
            </div>
            {editing ? (compact ? null : <div className="cy-record-actions">{editButtons}</div>) : <RecordActions
              erp={compact ? null : erpMenu}>
              {orderingAction ? <button type="button" className="cy-op-button" disabled={busy || refreshing}
                onClick={() => void changeOrdering(orderingAction[0])}>{orderingAction[1]}</button> : null}
              {compact ? null : <button type="button" className="cy-op-button primary" disabled={busy || refreshing} onClick={startEdit}>修改網站欄位</button>}
            </RecordActions>}
          </div>
          {compact ? <ActionBar>{editing ? editButtons : <button type="button" className="cy-op-button primary" disabled={busy || refreshing}
            onClick={startEdit}>修改網站欄位</button>}</ActionBar> : null}
          <SupplierSheet supplier={selected} editing={editing} note={note} onNote={setNote} conditions={conditions} onConditions={setConditions}
            busy={busy} />
          <ErpSupplierSection supplier={selected} />
          <RecordMeta>最後修改：{formatDateTime(selected.updatedAt)}{selected.updatedBy ? ` · ${selected.updatedBy}` : ""}</RecordMeta>
        </div> : <MasterDetailEmpty title="尚未選擇供應商" />}
      </section>
    </div>
  </div>;
}

const COLUMNS = "repeat(4,minmax(0,1fr))";
const joined = (...values: (string | undefined)[]) => values.filter(Boolean).join(" ");

/** 基本資料：ERP 欄位只讀；只有叫貨條件與網站備註可在網站修改（小藍三角）。 */
function SupplierSheet({ supplier, editing, note, onNote, conditions, onConditions, busy }: {
  supplier: SupplierDetail; editing: boolean; note: string; onNote: (value: string) => void;
  conditions: string; onConditions: (value: string) => void; busy: boolean;
}) {
  const f = supplier.erpProfile.fields;
  const cell = (label: string, view: string | undefined, span?: number): SheetCell => ({ label, view: view ?? "", span });
  const ordering = supplier.ordering;
  const rows: SheetRow[] = [
    { columns: COLUMNS, cells: [cell("廠商代號", supplier.supplierNo), cell("簡稱", f.簡稱), cell("公司全名", f.公司全名), cell("統一編號", f.統一編號)] },
    { columns: COLUMNS, cells: [cell("負責人", f.負責人), cell("聯絡人", f.聯絡人), cell("電話", f.TEL), cell("行動電話", f.行動電話)] },
    { columns: COLUMNS, cells: [cell("傳真", f.FAXNO), cell("E-Mail", f.E_MAIL), cell("廠商分類", joined(f.廠商分類, f.廠商分類名稱)),
      cell("採購人員", purchaserLabel(supplier))] },
    { columns: COLUMNS, cells: [cell("付款方式", f.付款方式), cell("付款條件", joined(f.付款條件, f.付款條件名稱)), cell("發票聯數", f.發票聯數), cell("課稅別", f.課稅別)] },
    { columns: COLUMNS, cells: [cell("匯款銀行", joined(f.匯款銀行, f.銀行名稱)), cell("匯款帳號", f.匯款帳號), cell("交易幣別", joined(f.交易幣別, f.幣別名稱), 2)] },
    { columns: COLUMNS, cells: [cell("聯絡地址", joined(f["郵遞區號(一)"], (f["聯絡地址(一)"] ?? "") + (f["聯絡地址(二)"] ?? "")), 2),
      cell("帳單地址", joined(f["郵遞區號(二)"], (f["帳單地址(一)"] ?? "") + (f["帳單地址(二)"] ?? "")), 2)] },
    { columns: COLUMNS, cells: [ordering ? { label: "叫貨條件", editable: true, span: 4, view: ordering.conditions,
      edit: <input className="cy-op-input" aria-label="叫貨條件" value={conditions} maxLength={ORDERING_CONDITIONS_LIMIT} disabled={busy} onChange={event => onConditions(event.target.value)} /> }
      : cell("叫貨條件", "", 4)] },
    { columns: COLUMNS, cells: [{ label: "網站備註", editable: true, span: 4, view: supplier.siteNote ? <span className="cy-supplier-note">{supplier.siteNote}</span> : "",
      edit: <textarea className="cy-op-input" value={note} maxLength={SUPPLIER_NOTE_LIMIT} disabled={busy} onChange={event => onNote(event.target.value)} /> }] },
  ];
  return <div className="cy-supplier-sheet"><RecordSheet label="供應商基本資料" editing={editing} rows={rows} /></div>;
}

/** 上面基本資料已顯示的 ERP 欄位。 */
const SHOWN = new Set<string>(["廠商代號", "簡稱", "公司全名", "統一編號", "負責人", "聯絡人", "TEL", "行動電話", "FAXNO", "E_MAIL",
  "廠商分類", "廠商分類名稱", "採購人員", "人員名稱", "付款方式", "付款條件", "付款條件名稱", "發票聯數", "課稅別", "匯款銀行", "銀行名稱", "匯款帳號",
  "交易幣別", "幣別名稱", "郵遞區號(一)", "聯絡地址(一)", "聯絡地址(二)", "郵遞區號(二)", "帳單地址(一)", "帳單地址(二)"]);
const TEXTS: readonly ErpSupplierFieldName[] = ["廠商描述", "備註"];
const MORE_GROUPS: readonly { title: string; fields: readonly ErpSupplierFieldName[] }[] = [
  { title: "結帳・付款・票期", fields: ["結帳日期:驗收後", "結帳日期 個月逢", "付款日期:結帳後", "付款日期 個月逢", "票期:付款日起", "票期 個月逢", "原付款條件", "價格條件"] },
  { title: "會計科目", fields: ["應付帳款科目", "帳款科目名稱", "加工費用科目", "費用科目名稱", "應付票據科目", "票據科目名稱"] },
  { title: "總公司與評等", fields: ["總公司收款", "總公司", "廠商簡稱", "交貨評等"] },
  { title: "電子發票", fields: ["使用加值中心寄送發票功能", "發票寄送E-MAIL", "啟動電子發票自動對帳", "買方開立折讓單", "上傳類型", "進項發票處理人員", "進項發票處理人員E-MAIL"] },
];
const MORE_COLUMNS = 4;

/** ERP 的廠商描述與備註照 ERP 顯示；其餘有值的 ERP 欄位收在「其他 ERP 欄位」，分組、一列四格（同客戶頁）。 */
function ErpSupplierSection({ supplier }: { supplier: SupplierDetail }) {
  const value = (field: ErpSupplierFieldName) => supplier.erpProfile.fields[field] ?? "";
  const label = (field: ErpSupplierFieldName) => ERP_SUPPLIER_LABELS[field] ?? field;
  const grouped = new Set(MORE_GROUPS.flatMap(group => group.fields));
  const groups = [...MORE_GROUPS, { title: "其他", fields: ERP_SUPPLIER_SYNC_FIELDS.filter(field => !grouped.has(field)) }]
    .map(group => ({ title: group.title, fields: group.fields.filter(field => !SHOWN.has(field) && !TEXTS.includes(field) && value(field)) }))
    .filter(group => group.fields.length);
  const count = groups.reduce((total, group) => total + group.fields.length, 0);
  const rows = (fields: readonly ErpSupplierFieldName[]): SheetRow[] => {
    const result: SheetRow[] = [];
    let cells: SheetCell[] = [], used = 0;
    const flush = () => {
      if (!cells.length) return;
      if (used < MORE_COLUMNS) cells[cells.length - 1] = { ...cells[cells.length - 1], span: (cells[cells.length - 1].span ?? 1) + MORE_COLUMNS - used };
      result.push({ columns: `repeat(${MORE_COLUMNS},minmax(0,1fr))`, cells });
      cells = []; used = 0;
    };
    for (const field of fields) {
      const span = value(field).length > 24 ? 2 : 1;
      if (used + span > MORE_COLUMNS) flush();
      cells.push({ label: label(field), view: value(field), span: span > 1 ? span : undefined });
      used += span;
    }
    flush();
    return result;
  };
  const texts = TEXTS.filter(field => value(field));
  if (!texts.length && !count) return null;
  return <section className="cy-supplier-erp" aria-label="ERP 資料">
    {texts.map(field => <div key={field}><h3 className="cy-item-section-title">ERP {label(field)}</h3>
      <p className="cy-supplier-erp-text">{value(field)}</p></div>)}
    {count ? <details className="cy-item-erp-more"><summary>其他 ERP 欄位（{count}）</summary>
      {groups.map(group => <section className="cy-item-erp-group" key={group.title}>
        <h3>{group.title}</h3><RecordSheet label={group.title} editing={false} rows={rows(group.fields)} />
      </section>)}
    </details> : null}
  </section>;
}

const status = { running: "同步中", succeeded: "完成", failed: "失敗" } as const;
const tones = { running: "info", succeeded: "success", failed: "danger" } as const;
const summary = (run: SupplierSyncRun) => [["讀取", run.read_count], ["新增", run.added_count], ["更新", run.updated_count], ["ERP 查不到", run.retired_count],
  ["恢復", run.restored_count], ["失敗", run.failed_count]].filter(([label, n]) => label === "讀取" || Number(n) > 0)
  .map(([label, n]) => label + " " + n).join("・");

/** 供應商 ERP 同步（管理員）：最近紀錄、手動全量同步一次；版面同客戶設定的 ERP 同步。 */
function SupplierErpSyncPanel() {
  const [snapshot, setSnapshot] = useState<SupplierSyncSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [epoch, setEpoch] = useState(0);
  const running = snapshot?.runs.some(run => run.status === "running") ?? false;
  useEffect(() => {
    const abort = new AbortController();
    let timer: number | undefined;
    async function load() {
      try {
        const next = await loadSupplierSync(abort.signal);
        setSnapshot(next);
        if (next.runs.some(run => run.status === "running")) timer = window.setTimeout(load, 5000);
      } catch (failure) { if (!abort.signal.aborted) setError(message(failure)); }
    }
    void load();
    return () => { abort.abort(); window.clearTimeout(timer); };
  }, [epoch]);
  async function start() {
    if (busy || running) return;
    setBusy(true); setError("");
    try { await startSupplierSyncRun(); setEpoch(n => n + 1); }
    catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }
  const latest = snapshot?.runs[0] ?? null;
  const ready = agentSupportsSupplierSync(snapshot?.agentVersion);
  return <>
    {error ? <p role="alert" className="cy-notice cy-notice-error">{error}</p> : null}
    {!snapshot ? <Loading /> : <div className="cy-item-sync">
      <section className="cy-item-sync-card">
        <div className="cy-item-sync-card-head">
          <h3>供應商全量同步</h3>
          {latest ? <StatusChip tone={tones[latest.status]}>{status[latest.status]}</StatusChip> : null}
          <button type="button" className="cy-op-button compact" disabled={running || busy || !ready}
            aria-busy={running || busy || undefined} onClick={() => void start()}>立即同步</button>
        </div>
        <p>{latest ? latest.status === "running" ? "已讀取 " + latest.read_count + " 筆・" + formatDateTime(latest.started_at) + " 開始"
          : summary(latest) + "・" + formatDateTime(latest.completed_at) : "尚未同步"}</p>
        {latest?.error_message ? <p className="cy-item-sync-error">{latest.error_message}</p> : null}
        <p>{ready ? "排程每天接在客戶同步（01:30）之後"
          : "公司電腦的查詢程式要更新到 " + SUPPLIER_SYNC_MIN_AGENT_VERSION + " 以上才會同步供應商" + (snapshot.agentVersion ? "（目前 " + snapshot.agentVersion + "）" : "")}</p>
      </section>
      <ErpSyncHistory rows={snapshot.runs.slice(0, 10).map(run => ({ id: run.id, startedAt: run.started_at, kind: "全量同步", manual: run.trigger_type === "manual", status: run.status,
        result: (run.status === "running" ? "已讀取 " + run.read_count + " 筆" : summary(run)) + (run.error_message ? "・" + run.error_message : "") }))} />
    </div>}
  </>;
}

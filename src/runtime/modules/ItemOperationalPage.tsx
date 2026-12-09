import { ItemMarginPanel } from "./item/ItemMarginPanel";
import { IconButton } from "../../ui/actions/IconButton";
import { Icons } from "../../ui/actions/icons";
import { Dialog } from "../../ui/overlays/Dialog";
import {ItemSheet,type ItemSheetDraft} from "./item/ItemSheet";
import {ItemErpSyncDialog} from "./item/ItemErpSyncDialog";
import {createErpQuery,loadErpItemQuery} from "../api/erp-item-query-client";
import { RelatedCard } from "../../ui/records/RelatedCard";
import { EntityPicker } from "../../ui/pickers/EntityPicker";
import { DefectForm } from "./defect/DefectForm";
import { QuoteCreateForm } from "./customer/QuoteCreateForm";
import { searchDefects } from "../api/defect-runtime-client";
import { loadItemQuoteSummary, searchCustomers } from "../api/customer-runtime-client";
import { routeHref } from "../navigation/route-params";
import { defectTone } from "./status-flow";
import type { DefectSummary } from "../../../shared/defect";
import type { ItemQuoteSummary } from "../../../shared/customer-related";
import type { CustomerSummary } from "../../../shared/customer";
import type { CustomerItemOption } from "../../../shared/business-lookups";
import { formatDate, formatItem } from "../../ui/foundation/format";
import { unitFactorToBase } from "../../../shared/unit-conversion";
import { parseScaled4, formatScaled4 } from "../../../shared/fixed-point";
import { StatusChip } from "../../ui/primitives/StatusChip";
import { Loading } from "../../ui/feedback/Loading";
import { enterAdvancesFields } from "../../ui/foundation/enter-advance";
import { LoadMoreRow, useLoadMore } from "../../ui/data/useLoadMore";
import { formatDateTime } from "../../ui/foundation/format";
import { useConfirmation } from "../../ui/overlays/useConfirmation";
import { MasterDetailBack, MasterDetailEmpty, useMasterDetailPane } from "../../ui/layout/MasterDetail";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { DataViewToolbar } from "../../ui/data/DataViewToolbar";
import { ListRow } from "../../ui/mobile/ListRow";
import { ActionBar } from "../../ui/mobile/ActionBar";
import { OverflowMenu } from "../../ui/mobile/OverflowMenu";
import { FeedbackBanner, useFeedbackMessage } from "../../ui/feedback/FeedbackProvider";
import { useUnsavedChangesGuard } from "../../ui/foundation/useUnsavedChangesGuard";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSettingsSaved } from "./settings-events";
import type { ItemModuleLookups } from "../../../shared/business-lookups";
import type {
  ItemDetail,
  UpdateItemWebsiteRequest,
  ItemSummary,
  ItemUnitConversionInput,
} from "../../../shared/item";
import { ApiClientError } from "../../api/client";
import {
  loadItemDetail,
  loadItemLookups,
  loadItemNumberHistory,
  loadItemPriceHistory,
  loadItemPlatforms,
  searchItems,
  updateItem,
} from "../api/item-runtime-client";
import "./item-operational.css";

type ItemDraft=ItemSheetDraft;

/** Legacy chained conversions are flattened using the canonical rational calculator. */
function baseConversions(item: ItemDetail): ItemUnitConversionInput[] {
  const edges = item.unitConversions.map(row => ({
    fromUnit: row.fromUnit, toUnit: row.toUnit, quantityScaled4: parseScaled4(row.quantity),
  }));
  return item.unitConversions.map(row => {
    const factor = unitFactorToBase(item.baseUnit, edges, row.fromUnit);
    const scaled = factor.numerator * 10000n;
    if (scaled % factor.denominator !== 0n) {
      throw new Error(`換算「${row.fromUnit}」無法精確表示為四位小數的基準單位，請確認舊資料。`);
    }
    const value = Number(scaled / factor.denominator);
    if (!Number.isSafeInteger(value)) throw new Error("基準單位換算數量超出安全範圍");
    return { fromUnit: row.fromUnit, quantity: formatScaled4(value),
      toUnit: item.baseUnit, sortOrder: row.sortOrder };
  });
}

function draftFromDetail(item: ItemDetail): ItemDraft {
  let conversions:ItemUnitConversionInput[];
  try { conversions=baseConversions(item); }
  catch { conversions=item.unitConversions.map(({fromUnit,quantity,toUnit,sortOrder})=>({fromUnit,quantity,toUnit,sortOrder})); }
  return {
    baseUnit: item.baseUnit,
    costTaxMode: item.costTaxMode,
    storePrice: item.storePrice ?? "",
    clinicPrice: item.clinicPrice ?? "",
    notes: item.notes ?? "",
    unitConversions: conversions,
    wholesalePrices:[...item.wholesalePrices],
    onlinePrices:[...item.onlinePrices],
    platformFeeCategories:[...item.platformFeeCategories],
  };
}

function profileFromDraft(draft: ItemDraft): Omit<UpdateItemWebsiteRequest,"expectedRevision"> {
  return {
    costTaxMode: draft.costTaxMode,
    storePrice: draft.storePrice.trim() || null,
    clinicPrice: draft.clinicPrice.trim() || null,
    notes: draft.notes.trim() || null,
    wholesalePrices: draft.wholesalePrices.map((row,index)=>({unit:row.unit.trim(),price:row.price.trim(),sortOrder:index})),
    onlinePrices: draft.onlinePrices.map(row=>({platformId:row.platformId,price:row.price.trim()})),
    platformFeeCategories: draft.platformFeeCategories,
    unitConversions: draft.unitConversions.map((row, index) => ({
      fromUnit: row.fromUnit.trim(),
      quantity: row.quantity.trim(),
      toUnit: draft.baseUnit.trim(),
      sortOrder: row.sortOrder ?? index,
    })),
  };
}

function validateConversions(baseUnit: string, conversions: readonly ItemUnitConversionInput[]): string | null {
  const base = baseUnit.trim();
  const seen = new Set<string>();
  for (const row of conversions) {
    const from = row.fromUnit.trim();
    const quantity = Number(row.quantity);
    if (!from || !Number.isFinite(quantity) || quantity <= 0) return "換算來源及正數數量為必填。";
    if (from === base) return "來源不可等於基準單位";
    if (seen.has(from)) return "此單位已有換算";
    seen.add(from);
  }
  return null;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.code.includes("REVISION_CONFLICT")) return "資料已被其他人修改，請重新載入後再操作。";
    if (error.code === "ACCESS_DENIED") return "你目前沒有商品模組使用權。";
    if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID") return "登入狀態已失效，請重新登入。";
    const fieldMessage = error.fields ? Object.values(error.fields)[0] : null;
    return fieldMessage || error.message || error.code;
  }
  return "目前無法完成商品資料操作。";
}

/** 盒　1+ $80 · 100+ $70　2 位客戶　最近 2026/10/12 */
function quoteGroupText(group: ItemQuoteSummary["groups"][number]): string {
  const tiers = group.breaks.map(tier => `${tier.quantity}+ $${tier.unitPrice}`).join(" · ");
  return `${group.unit}　${tiers}　${group.customers.length} 位客戶　最近 ${formatDate(group.latestQuoteDate)}`;
}

function categoryName(item: ItemSummary): string {
  return item.erpCategoryName ?? item.category?.name ?? "未分類";
}

export function ItemOperationalPage({ canViewDefects = false, canViewCustomers = false, canViewCost = false,canViewErpCost=false,canAdminSync=false }: {
  canViewDefects?:boolean;canViewCustomers?:boolean;canViewCost?:boolean;canViewErpCost?:boolean;canAdminSync?:boolean;
}) {
  const [lookups, setLookups] = useState<ItemModuleLookups | null>(null);
  const [rows, setRows] = useState<readonly ItemSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selected, setSelected] = useState<ItemDetail | null>(null);
  const [numberHistory, setNumberHistory] = useState<Awaited<ReturnType<typeof loadItemNumberHistory>>>([]);
  const [priceHistory,setPriceHistory]=useState<Awaited<ReturnType<typeof loadItemPriceHistory>>>([]);
  const [historyOpen,setHistoryOpen]=useState(false);
  const [platforms,setPlatforms]=useState<Awaited<ReturnType<typeof loadItemPlatforms>>>([]);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [activeFilter, setActiveFilter] = useState("");
  const [editing, setEditing] = useState(false);
  const [syncSettings,setSyncSettings] = useState(false);
  const [refreshing,setRefreshing] = useState(false);
  const [syncJob,setSyncJob] = useState<string|null>(null);
  const refreshLock = useRef(false);
  const originalConversions = useRef("");
  const [draft, setDraft] = useState<ItemDraft | null>(null);
  const [draftRevision,setDraftRevision] = useState<number|null>(null);
  const [busy, setBusy] = useState(false);
  const unsavedGuard = useUnsavedChangesGuard({ active: editing, blocked: busy, message: "目前有尚未儲存的商品修改，確定放棄？" });
  const pane = useMasterDetailPane();
  const compact = useCompactLayout();
  const { confirm, confirmationDialog } = useConfirmation();
  const canLeave = async () => (await unsavedGuard.confirmNavigationAsync(description => confirm({
    title: "放棄尚未儲存的修改", description, confirmLabel: "放棄修改", cancelLabel: "繼續編輯", confirmTone: "danger",
  }))).allowed;
  const [loadingList, setLoadingList] = useState(true);
  // The page appears once its first list page is in; until then only the shared spinner shows.
  const [listReady, setListReady] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [message, setMessage, reportError, messageTone] = useFeedbackMessage<string | null>(null);
  const paging = useLoadMore(searchItems, setRows, (error) => reportError(errorMessage(error)));
  const [refreshEpoch, setRefreshEpoch] = useState(0);
  const [relatedEpoch, setRelatedEpoch] = useState(0);
  const [relatedDialog, setRelatedDialog] = useState<"defectBrowse" | "defectCreate" | "quoteBrowse" | "quoteCreate" | null>(null);
  useUnsavedChangesGuard({
    active: relatedDialog === "defectCreate" || relatedDialog === "quoteCreate",
    blocked: busy,
    message: "商品相關紀錄表單尚未儲存。",
  });
  const [defectRecent, setDefectRecent] = useState<readonly DefectSummary[]>([]);
  const [defectCounts, setDefectCounts] = useState<Partial<Record<"created" | "processing" | "resolved", number>>>({});
  const [defectRows, setDefectRows] = useState<readonly DefectSummary[]>([]);
  const [defectCursor, setDefectCursor] = useState<string | null>(null);
  const [defectQuery, setDefectQuery] = useState("");
  const [showInvalid, setShowInvalid] = useState(false);
  const [defectLoading, setDefectLoading] = useState(false);
  const [quoteSummary, setQuoteSummary] = useState<ItemQuoteSummary | null>(null);
  // The current number has no validTo; only retired numbers are listed as 曾用品號.
  const previousNumbers = numberHistory.filter(row => row.validTo);
  const [quoteQuery, setQuoteQuery] = useState("");
  const [quoteCustomer, setQuoteCustomer] = useState<CustomerSummary | null>(null);

  useEffect(() => {
    if (!canViewDefects || !selectedId) { setDefectRecent([]); setDefectCounts({}); return; }
    let cancelled = false;
    void searchDefects({ itemId: selectedId, limit: 3 }).then(result => {
      if (!cancelled) { setDefectRecent(result.items); setDefectCounts(result.statusCounts ?? {}); }
    }).catch(error => { if (!cancelled) reportError(errorMessage(error)); });
    return () => { cancelled = true; };
  }, [selectedId, canViewDefects, relatedEpoch]);

  useEffect(() => {
    if (!canViewCustomers || !selectedId) { setQuoteSummary(null); return; }
    let cancelled = false;
    void loadItemQuoteSummary(selectedId).then(result => {
      if (!cancelled) setQuoteSummary(result);
    }).catch(error => { if (!cancelled) reportError(errorMessage(error)); });
    return () => { cancelled = true; };
  }, [selectedId, canViewCustomers, relatedEpoch]);

  useEffect(() => {
    if (relatedDialog !== "defectBrowse" || !selectedId || !canViewDefects) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setDefectLoading(true);
      void searchDefects({ itemId: selectedId, includeInvalid: showInvalid, q: defectQuery.trim() || undefined, limit: 100 })
        .then(result => { if (!cancelled) { setDefectRows(result.items); setDefectCursor(result.nextCursor); } })
        .catch(error => { if (!cancelled) reportError(errorMessage(error)); })
        .finally(() => { if (!cancelled) setDefectLoading(false); });
    }, 180);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [relatedDialog, selectedId, canViewDefects, showInvalid, defectQuery, relatedEpoch]);

  async function moreDefects() {
    if (!selectedId || !defectCursor || defectLoading || !canViewDefects) return;
    setDefectLoading(true);
    try {
      const page = await searchDefects({ itemId: selectedId, includeInvalid: showInvalid,
        q: defectQuery.trim() || undefined, limit: 100, cursor: defectCursor });
      setDefectRows(current => [...current, ...page.items]);
      setDefectCursor(page.nextCursor);
    } catch (error) { reportError(errorMessage(error)); }
    finally { setDefectLoading(false); }
  }


  const [lookupEpoch, setLookupEpoch] = useState(0);
  useSettingsSaved(useCallback(() => { setLookupEpoch(value => value + 1); setRefreshEpoch(value => value + 1); }, []));
  useEffect(()=>{
    let active=true;
    void loadItemPlatforms().then(p=>{if(active)setPlatforms(p)}).catch(error=>{if(active)reportError(errorMessage(error))});
    return ()=>{active=false};
  },[lookupEpoch]);

  useEffect(() => {
    let cancelled = false;
    void loadItemLookups()
      .then((value) => {
        if (!cancelled) setLookups(value);
      })
      .catch((error) => {
        if (!cancelled) reportError(errorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [lookupEpoch]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoadingList(true);
      const itemCategoryId = categoryFilter ? Number(categoryFilter) : undefined;
      const isActive = activeFilter === "active" ? true : activeFilter === "inactive" ? false : undefined;
      const listQuery = {
        q: query.trim() || undefined,
        itemCategoryId: Number.isSafeInteger(itemCategoryId) && (itemCategoryId ?? 0) > 0 ? itemCategoryId : undefined,
        isActive,
        limit: 100,
      };
      void searchItems(listQuery)
        .then((result) => {
          if (cancelled) return;
          setRows(result.items);
          paging.reset(listQuery, result.nextCursor);
          if (!editing) {
            setSelectedId((current) => (
              current != null && result.items.some((row) => row.id === current)
                ? current
                : result.items[0]?.id ?? null
            ));
          }
        })
        .catch((error) => {
          if (!cancelled) reportError(errorMessage(error));
        })
        .finally(() => {
          if (!cancelled) { setLoadingList(false); setListReady(true); }
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, categoryFilter, activeFilter, refreshEpoch, editing]);

  useEffect(() => {
    if (selectedId == null) {
      setSelected(null);
      setNumberHistory([]);
      setPriceHistory([]);
      return;
    }

    let cancelled = false;
    setLoadingDetail(true);
    void loadItemDetail(selectedId)
      .then(detail => {
        if (cancelled) return;
        setSelected(detail);
      })
      .catch((error) => {
        if (!cancelled) {
          setSelected(null);
          setNumberHistory([]);
          setPriceHistory([]);
          reportError(errorMessage(error));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedId, refreshEpoch]);

  useEffect(()=>{
    if (!historyOpen || selectedId==null) return;
    let current=true;
    setNumberHistory([]);
    setPriceHistory([]);
    void Promise.all([loadItemNumberHistory(selectedId,100),loadItemPriceHistory(selectedId)])
      .then(([numbers,prices])=>{if(current){setNumberHistory(numbers);setPriceHistory(prices)}})
      .catch(error=>{if(current)reportError(errorMessage(error))});
    return ()=>{current=false};
  },[historyOpen,selectedId,refreshEpoch,reportError]);

  const categories = useMemo(
    () => lookups?.itemCategories ?? [],
    [lookups],
  );

  async function selectItem(id: number) {
    if (busy || !(await canLeave())) return;
    pane.open();
    setSelectedId(id);
    setRelatedDialog(null);
    setHistoryOpen(false);
    setEditing(false);
    setDraft(null);
    setMessage(null);
  }

  function startEdit() {
    if (!selected || refreshing) return;
    setDraftRevision(selected.revision);
    setEditing(true);
    const next=draftFromDetail(selected);
    originalConversions.current=JSON.stringify(next.unitConversions);
    setDraft(next);
    setMessage(null);
  }

  function patch(patchValue: Partial<ItemDraft>) {
    setDraft((current) => current ? { ...current, ...patchValue } : current);
  }

  async function cancelEdit() {
    if (busy || !(await canLeave())) return;

    setEditing(false);
    setDraft(null);
    setSelectedId((current) => current ?? rows[0]?.id ?? null);
    setMessage(null);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || !selected || draftRevision===null) return;

    const conversions = draft.unitConversions.filter((row) => (
      row.fromUnit.trim() || row.quantity.trim()
    ));
    const conversionsChanged = originalConversions.current!==JSON.stringify(draft.unitConversions);
    const conversionError = conversionsChanged ? validateConversions(draft.baseUnit, conversions) : null;
    if (conversionError) {
      reportError(conversionError);
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      const profile = { ...profileFromDraft({ ...draft, unitConversions: conversions }) };
      if (!canViewCost || profile.costTaxMode == null) delete profile.costTaxMode;
      if (!conversionsChanged) delete profile.unitConversions;
      const saved = await updateItem(selected.id, { ...profile, expectedRevision: draftRevision });
      setSelectedId(saved.id);
      setSelected(saved);
      setEditing(false);
      setDraft(null);
      setMessage("商品已儲存。");
      setRefreshEpoch((value) => value + 1);
    } catch (error) {
      reportError(errorMessage(error));
      if (error instanceof ApiClientError && error.status === 409) {
        setRefreshEpoch((value) => value + 1);
      }
    } finally {
      setBusy(false);
    }
  }

  function addConversion() {
    if (!draft) return;
    const candidate = draft.unitConversions.length ? `單位${draft.unitConversions.length + 1}` : "箱";
    patch({
      unitConversions: [
        ...draft.unitConversions,
        { fromUnit: candidate, quantity: "1", toUnit: draft.baseUnit, sortOrder: draft.unitConversions.length },
      ],
    });
  }

  function updateConversion(index: number, field: "fromUnit" | "quantity", value: string) {
    if (!draft) return;
    patch({
      unitConversions: draft.unitConversions.map((row, rowIndex) => (
        rowIndex === index ? { ...row, [field]: value } : row
      )),
    });
  }

  async function refreshErp() {
    if (!selected || refreshLock.current) return;
    refreshLock.current = true;
    setRefreshing(true);
    setMessage(null);
    try {
      const job = await createErpQuery({queryType:"ITEM_NO",itemNo:selected.itemNo,includeHistory:false,historyFrom:null,historyTo:null,refreshItemMaster:true});
      setSyncJob(job.id);
    } catch (error) {
      refreshLock.current=false;
      setRefreshing(false);
      reportError(errorMessage(error));
    }
  }
  useEffect(()=>{
    if (!syncJob) return;
    const abort = new AbortController();
    let timer:number|undefined;
    function finish() {refreshLock.current=false;setRefreshing(false);setSyncJob(null)}
    async function poll() {
      try {
        const job = await loadErpItemQuery(syncJob!,abort.signal);
        if (abort.signal.aborted) return;
        if (job.status==="QUEUED"||job.status==="RUNNING") {
          timer=window.setTimeout(poll,2500);
          return;
        }
        finish();
        if (job.status==="DONE") {setRefreshEpoch(n=>n+1);setMessage("ERP 商品資料已更新。")}
        else reportError(job.errorMessage??(job.status==="NOT_FOUND"?"ERP 查無此品號。":"ERP 更新未完成。"));
      } catch (error) {
        if (!abort.signal.aborted) {finish();reportError(errorMessage(error))}
      }
    }
    timer=window.setTimeout(poll,1500);
    return ()=>{abort.abort();window.clearTimeout(timer)};
  },[syncJob,reportError]);
  const refreshList = useCallback(()=>setRefreshEpoch(n=>n+1),[]);

  if (!listReady) return <Loading />;
  const itemFilters = <div className="cy-md-toolbar-row">
    <select className="cy-op-input" aria-label="商品分類" value={categoryFilter} onChange={event=>setCategoryFilter(event.target.value)}>
      <option value="">全部分類</option>
      {categories.map(row=><option key={row.id} value={row.id}>{row.isActive?row.name:`${row.name}（已停用）`}</option>)}
    </select>
    <select className="cy-op-input" aria-label="商品狀態" value={activeFilter} onChange={event=>setActiveFilter(event.target.value)}>
      <option value="">全部狀態</option><option value="active">使用中</option><option value="inactive">已停用</option>
    </select>
  </div>;


  return <div className="cy-item-op">
    {confirmationDialog}
    {syncSettings?<ItemErpSyncDialog onClose={()=>setSyncSettings(false)} onUpdated={refreshList}/>:null}
    {selected && relatedDialog === "defectCreate" && canViewDefects ? <DefectForm key={selected.id} mode="create"
      fixedItem={{ id: selected.id, itemNo: selected.itemNo, name: selected.name }}
      onCancel={() => setRelatedDialog(null)}
      onSaved={() => { setRelatedDialog(null); setRelatedEpoch(v => v + 1); setMessage("瑕疵紀錄已新增。"); }} /> : null}
    {selected && relatedDialog === "defectBrowse" && canViewDefects ? <Dialog open size="medium"
      title={"瑕疵紀錄 — " + formatItem(selected.itemNo, selected.name)}
      onClose={() => setRelatedDialog(null)}>
        <div className="cy-item-related-dialog">
          <div className="cy-related-toolbar">
            <button className="cy-op-button primary compact" type="button" onClick={() => setRelatedDialog("defectCreate")}>＋ 新增</button>
            <input className="cy-op-input" type="search" aria-label="搜尋瑕疵" placeholder="搜尋描述或客戶" value={defectQuery}
              onChange={event => setDefectQuery(event.target.value)} />
            <label className="cy-item-show-invalid"><input type="checkbox" checked={showInvalid}
              onChange={event => setShowInvalid(event.target.checked)} /> 顯示已作廢</label>
          </div>
          {defectRows.map(row => <button key={row.id} type="button"
            className={`cy-item-related-row ${row.invalidatedAt ? "voided" : ""}`}
            onClick={() => { window.location.hash = routeHref("defects", { id: row.id }); }}>
            <span>{formatDate(row.reportedDate)}　{row.customerNameSnapshot}　{row.defectDescription}</span>
            <StatusChip tone={row.invalidatedAt ? undefined : defectTone[row.statusCode]}>
              {row.invalidatedAt ? "已作廢" : row.statusCode === "created" ? "建立" : row.statusCode === "processing" ? "處理中" : "已解決"}
            </StatusChip>
          </button>)}
          {defectLoading ? <Loading inline /> : null}
          {defectCursor ? <button className="cy-op-button compact" type="button" disabled={defectLoading}
            onClick={() => void moreDefects()}>載入更多</button> : null}
        </div>
    </Dialog> : null}
    {selected && relatedDialog === "quoteCreate" && canViewCustomers ? <QuoteCreateForm key={selected.id} customerId={quoteCustomer?.id ?? null}
      dialog={{ beforeForm: <EntityPicker<CustomerSummary> label="客戶" required value={quoteCustomer} onSelect={setQuoteCustomer}
          search={async q => (await searchCustomers({ q, limit: 20 })).items}
          getKey={row => row.id} getLabel={row => [row.customerNo, row.shortName].filter(Boolean).join(" ")}
          placeholder="輸入客戶編號或名稱" /> }}
      initialLines={[{ item: { id: selected.id, itemNo: selected.itemNo, name: selected.name,
        spec: selected.spec, baseUnit: selected.baseUnit } as CustomerItemOption, unit: selected.baseUnit }]}
      onCancel={() => setRelatedDialog(null)}
      onSaved={() => { setRelatedDialog(null); setRelatedEpoch(v => v + 1); setMessage("報價紀錄已新增。"); }} /> : null}
    {selected && relatedDialog === "quoteBrowse" && canViewCustomers ? <Dialog open size="medium"
      title={"報價紀錄 — " + formatItem(selected.itemNo, selected.name)}
      onClose={() => setRelatedDialog(null)}>
      <div className="cy-item-related-dialog">
        <div className="cy-related-toolbar">
          <button className="cy-op-button primary compact" type="button" onClick={() => {
            setQuoteCustomer(null); setRelatedDialog("quoteCreate");
          }}>＋ 新增</button>
          <input type="search" className="cy-op-input" aria-label="搜尋報價客戶" value={quoteQuery}
            onChange={event => setQuoteQuery(event.target.value)} placeholder="搜尋客戶編號或名稱" />
        </div>
        {quoteSummary?.groups.filter(group => !quoteQuery.trim() || group.customers.some(row =>
          `${row.customerNo ?? ""} ${row.shortName}`.toLowerCase().includes(quoteQuery.trim().toLowerCase())))
          .map((group, index) => <details key={index} className="cy-item-quote-group" open={quoteQuery.trim() ? true : undefined}>
            <summary>{quoteGroupText(group)}</summary>
            {group.customers.filter(row => !quoteQuery.trim() ||
              `${row.customerNo ?? ""} ${row.shortName}`.toLowerCase().includes(quoteQuery.trim().toLowerCase()))
              .map(customer => <button type="button" className="cy-item-related-row" key={customer.quoteId}
                onClick={() => { window.location.hash = routeHref("customers", { id: customer.customerId }); }}>
                {[customer.customerNo, customer.shortName].filter(Boolean).join(" ")}　{formatDate(customer.quoteDate)}
              </button>)}
          </details>)}
      </div>
    </Dialog> : null}
    
    {selected&&historyOpen?<Dialog open title={"商品修改紀錄 — "+selected.itemNo} size="medium" onClose={()=>setHistoryOpen(false)}>
      <div className="cy-item-history-panel">
       <h3>歷史品號</h3>
       {numberHistory.filter(row=>row.validTo).length?<ul>
        {numberHistory.filter(row=>row.validTo).map(row=><li key={row.id}>{row.itemNo}（{formatDate(row.validTo)} 更改）</li>)}
       </ul>:<p>沒有歷史品號</p>}
       <h3>商品異動</h3>
       {priceHistory.length?<table className="cy-op-table cy-rt"><thead><tr><th>時間</th><th>來源</th><th>修改前</th><th>修改後</th></tr></thead>
        <tbody>{priceHistory.map(row=><tr key={row.id}>
         <td data-label="時間" className="cy-nowrap">{formatDateTime(row.occurredAt)}</td>
         <td data-label="來源">{row.action.startsWith("item.erp.")?"高雄 ERP 同步":"CY Web"}</td>
         <td data-label="修改前">{Object.entries(row.before).map(([k,v])=>k+"："+(v??"未設定")).join("、")||"—"}</td>
         <td data-label="修改後">{Object.entries(row.after).map(([k,v])=>k+"："+(v??"已刪除")).join("、")||"—"}</td>
        </tr>)}</tbody></table>:<p>沒有價格異動紀錄</p>}
      </div>
     </Dialog>:null}
    <FeedbackBanner message={message} tone={messageTone} />

    <div className="cy-md cy-item-workspace" data-pane={pane.pane}>
      <section className="cy-op-panel cy-md-list" aria-label="商品清單">
        {compact?<DataViewToolbar searchValue={query} onSearchChange={setQuery} searchLabel="搜尋商品"
          searchPlaceholder="搜尋現行／歷史品號、名稱、規格"
          filters={itemFilters} activeFilterCount={[categoryFilter,activeFilter].filter(Boolean).length}
          actions={canAdminSync?<button type="button" className="cy-op-button" onClick={()=>setSyncSettings(true)}>ERP 同步設定</button>:null}
          resultSummary={loadingList?"載入中":paging.hasMore?`已載入 ${rows.length} 筆，還有更多`:`共 ${rows.length} 筆`}/>
        :<div className="cy-md-toolbar">
          <div className="cy-md-toolbar-lead">
            {canAdminSync?<button type="button" className="cy-op-button" onClick={()=>setSyncSettings(true)}>ERP 同步設定</button>:null}
            <input className="cy-op-input" type="search" aria-label="搜尋商品" value={query} onChange={event=>setQuery(event.target.value)} placeholder="搜尋現行／歷史品號、名稱、規格"/>
          </div>
          {itemFilters}
          <div className="cy-md-count">{loadingList?<Loading inline/>:paging.hasMore?`已載入 ${rows.length} 筆，還有更多`:`共 ${rows.length} 筆`}</div>
        </div>}
        <div className="cy-op-list">
          {!compact&&rows.some(row=>row.plannedItemNo)?<div className="cy-item-list-head"><span>商品</span><span>新品號（預定）</span></div>:null}
          {rows.map(row=>compact
            ?<ListRow key={row.id} title={[row.itemNo,row.name].filter(Boolean).join(" ")} subtitle={[row.spec,row.plannedItemNo&&`新品號 ${row.plannedItemNo}`].filter(Boolean).join("　")}
               trailing={row.isActive?<small>{categoryName(row)}</small>:<StatusChip>已停用</StatusChip>}
               selected={selectedId===row.id} onClick={()=>void selectItem(row.id)}/>
            :<button key={row.id} type="button" className={`cy-op-list-row cy-item-row ${selectedId===row.id?"active":""}`}
               aria-current={selectedId===row.id?"true":undefined} onClick={()=>void selectItem(row.id)}>
               <strong title={[row.itemNo,row.name,row.spec].filter(Boolean).join(" ")}><span className="cy-list-row-no">{row.itemNo}</span>{row.name}{row.spec?`　${row.spec}`:""}</strong>
               {row.plannedItemNo?<span className="cy-nowrap" aria-label="新品號（預定）">{row.plannedItemNo}</span>:null}
               {row.isActive?<small>{categoryName(row)}</small>:<StatusChip>已停用</StatusChip>}
             </button>)}
          {loadingList && rows.length === 0 ? <Loading /> : null}
          {!loadingList && rows.length === 0 ? <div className="cy-op-empty">沒有符合條件的商品。</div> : null}
          <LoadMoreRow hasMore={paging.hasMore} loading={paging.loading} onMore={() => void paging.more()} />
        </div>
      </section>

      <section className="cy-op-panel cy-md-detail">
        <MasterDetailBack label="商品清單" disabled={busy} onBack={async () => { if (editing) { if (!(await canLeave())) return; setEditing(false); setDraft(null); } pane.close(); }} />
        {editing && draft ? (
          <form onKeyDown={enterAdvancesFields} className="cy-op-form" onSubmit={(event) => void save(event)}>
            <div className="cy-record-header cy-edit-header">
              <div>
                <h2>修改網站欄位</h2>
              </div>
            {compact?<ActionBar><button type="button" className="cy-op-button" disabled={busy} onClick={()=>void cancelEdit()}>取消</button>
              <button className="cy-op-button primary" disabled={busy} aria-busy={busy||undefined}>儲存修改</button></ActionBar>
             :<div className="cy-record-actions"><button type="button" className="cy-op-button" disabled={busy} onClick={()=>void cancelEdit()}>取消</button>
              <button className="cy-op-button primary" disabled={busy} aria-busy={busy||undefined}>儲存修改</button></div>}</div>
            <ItemSheet editing item={selected} draft={draft}
              busy={busy} canViewCost={canViewCost} canViewErpCost={canViewErpCost} platforms={platforms}
              onPatch={patch} onAddConversion={addConversion} onUpdateConversion={updateConversion}/>

  </form>
        ) : loadingDetail ? (
          <Loading />
        ) : selected ? (
          <div>
            <div className="cy-record-header">
              <div>
                <h2>{formatItem(selected.itemNo, selected.name)}</h2>
                <p>{[selected.spec, selected.erpCategoryName??selected.category?.name, selected.isActive ? "使用中" : null].filter(Boolean).join("　")}
                  {!selected.isActive ? <StatusChip>已停用</StatusChip> : null}</p>
                <p>高雄 ERP{selected.erpLatestSuccessfulSyncAt||selected.erpSyncedAt||selected.erpSingleCheckedAt
                  ? <>・同步於 <span className="cy-nowrap">{formatDateTime([selected.erpLatestSuccessfulSyncAt,selected.erpSyncedAt,selected.erpSingleCheckedAt].filter(Boolean).sort().at(-1))}</span></>:null}</p>
              </div>
              <div className="cy-record-actions">
                <button type="button" className="cy-op-button" disabled={busy||refreshing} aria-busy={refreshing||undefined}
                  onClick={()=>void refreshErp()}>立即更新</button>
                {compact?<OverflowMenu items={[{label:"修改紀錄",onClick:()=>setHistoryOpen(true)}]}/>:<>
                  <button type="button" className="cy-op-button" disabled={busy||refreshing} onClick={startEdit}>修改網站欄位</button>
                  <button type="button" className="cy-op-button" disabled={busy} onClick={()=>setHistoryOpen(true)}>修改紀錄</button>
                </>}
              </div>
            </div>
            {compact?<ActionBar><button type="button" className="cy-op-button primary" disabled={busy||refreshing} onClick={startEdit}>修改網站欄位</button></ActionBar>:null}
            <div className="cy-item-detail-body">
              <ItemSheet editing={false} item={selected} draft={null}
                busy={busy} canViewCost={canViewCost} canViewErpCost={canViewErpCost} platforms={platforms}
                refreshing={refreshing} onRefresh={()=>void refreshErp()}
                onPatch={patch} onAddConversion={addConversion} onUpdateConversion={updateConversion}/>
              {canViewDefects || canViewCustomers ? <section className="cy-customer-cards" aria-label="商品相關紀錄">
                {canViewDefects ? <RelatedCard title="瑕疵紀錄"
                  count={Object.values(defectCounts).reduce((total, count) => total + (count ?? 0), 0)}
                  summary={<small>{(["created", "processing", "resolved"] as const).filter(code => defectCounts[code])
                    .map(code => `${code === "created" ? "建立" : code === "processing" ? "處理中" : "已解決"} ${defectCounts[code]}`).join(" · ")}</small>}
                  empty="尚無瑕疵紀錄。" onAdd={() => setRelatedDialog("defectCreate")} onView={() => setRelatedDialog("defectBrowse")}
                  rows={defectRecent.map(row => <button key={row.id} type="button" className="cy-item-card-entry"
                    onClick={() => { window.location.hash = routeHref("defects", { id: row.id }); }}>
                    <span>{formatDate(row.reportedDate)}　{row.customerNameSnapshot}　{row.defectDescription}</span>
                    <StatusChip tone={defectTone[row.statusCode]}>
                      {row.statusCode === "created" ? "建立" : row.statusCode === "processing" ? "處理中" : "已解決"}
                    </StatusChip>
                  </button>)} /> : null}
                {canViewCustomers ? <RelatedCard title="報價紀錄"
                  count={`${quoteSummary?.customerCount ?? 0} 位客戶 · ${quoteSummary?.groups.length ?? 0} 種價格`}
                  empty="尚無報價紀錄。" onAdd={() => { setQuoteCustomer(null); setRelatedDialog("quoteCreate"); }}
                  onView={() => setRelatedDialog("quoteBrowse")}
                  rows={(quoteSummary?.groups ?? []).slice(0, 3).map((group, index) => <span key={index}>
                    {quoteGroupText(group)}
                  </span>)} /> : null}
              </section> : null}
              {canViewCost && selected.margin ? <ItemMarginPanel result={selected.margin} onEdit={startEdit}/>:null}
            </div>
          </div>
        ) : (
          <MasterDetailEmpty title="尚未選擇商品" />
        )}
      </section>
    </div>
  </div>;
}

function Info({ label, value }: { label: string; value: string | null | undefined }) {
  return <div className="cy-item-info"><span>{label}</span><strong>{value || "—"}</strong></div>;
}

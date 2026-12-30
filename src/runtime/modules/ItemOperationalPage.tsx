import { ErpMenu, RecordActions, RecordMeta } from "../../ui/actions/RecordActions";
import {SearchInput} from "../../ui/forms/SearchInput";
import {CompactTable} from "../../ui/data/CompactTable";
import { ItemMarginPanel } from "./item/ItemMarginPanel";
import { IconButton } from "../../ui/actions/IconButton";
import { Icons } from "../../ui/actions/icons";
import { Dialog } from "../../ui/overlays/Dialog";
import {ItemSheet,type ItemSheetDraft} from "./item/ItemSheet";
import {filledVendorCodes} from "./item/ItemVendorCodes";
import {ItemPhotoBox,ItemPhotoEditor,slotViews,storedViews} from "./item/ItemPhotos";
import {useItemPhotos} from "./item/useItemPhotos";
import type {PriceDeskLink} from "./item/price-desk-link";
import {validateConversions} from "./item/ItemConversionDialog";
import {createErpQuery,loadErpItemQuery} from "../api/erp-item-query-client";
import { BEHIND_POLL_MS, useBehindSync } from "./useBehindSync";
import { RelatedCard } from "../../ui/records/RelatedCard";
import { EntityPicker } from "../../ui/pickers/EntityPicker";
import { DefectForm } from "./defect/DefectForm";
import { QuoteCreateForm } from "./customer/QuoteCreateForm";
import { searchDefects } from "../api/defect-runtime-client";
import { loadItemQuoteSummary, searchCustomers } from "../api/customer-runtime-client";
import { ItemHistoryDialog } from "./item/ItemHistoryDialog";
import { readRouteParams, replaceRouteParams, routeHref } from "../navigation/route-params";
import { defectTone } from "./status-flow";
import type { DefectSummary } from "../../../shared/defect";
import type { ItemQuoteSummary } from "../../../shared/customer-related";
import type { CustomerSummary } from "../../../shared/customer";
import type { CustomerItemOption } from "../../../shared/business-lookups";
import { formatDate, formatItem } from "../../ui/foundation/format";
import { unitFactorToBase } from "../../../shared/unit-conversion";
import { parseScaled4, formatScaled4 } from "../../../shared/fixed-point";
import { StatusChip } from "../../ui/primitives/StatusChip";
import { ItemNameTagChip, ItemNameTagsContext, ItemNameWithTag } from "./item/ItemNameTag";
import { ITEM_NAME_TAG_KINDS, ITEM_NAME_TAG_KIND_LABELS, ITEM_NAME_TAG_NONE, ITEM_ERP_DELETED, splitItemNameTag } from "../../../shared/item-name-tag";
import { Loading } from "../../ui/feedback/Loading";
import { enterAdvancesFields } from "../../ui/foundation/enter-advance";
import { filterItems, itemListOptions, itemRowFromSummary, type ItemListRow } from "../../../shared/item-list";
import { itemListStore } from "../lists/list-snapshot";
import { useSnapshotList } from "../lists/useSnapshotList";
import { LoadMoreRow, useLoadMore } from "../../ui/data/useLoadMore";
import { formatDateTime } from "../../ui/foundation/format";
import { useConfirmation } from "../../ui/overlays/useConfirmation";
import { MasterDetailBack, MasterDetailEmpty, useMasterDetailPane } from "../../ui/layout/MasterDetail";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { FilterMenu, type FilterSection } from "../../ui/data/FilterMenu";
import { ListTools } from "../../ui/data/ListTools";
import { ResultRow } from "../../ui/data/ResultRow";
import { ActionBar } from "../../ui/mobile/ActionBar";
import { FeedbackBanner, useFeedbackMessage } from "../../ui/feedback/FeedbackProvider";
import { useUnsavedChangesGuard } from "../../ui/foundation/useUnsavedChangesGuard";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSettingsSaved } from "./settings-events";
import { SupplierDialog } from "./supplier/SupplierDialog";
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
    clinicPrice: item.clinicPrice ?? "",
    notes: item.notes ?? "",
    unitConversions: conversions,
    wholesalePrices:[...item.wholesalePrices],
    onlinePrices:[...item.onlinePrices],
    platformFeeCategories:[...item.platformFeeCategories],
    vendorCodes:[...item.vendorCodes??[]],
  };
}

function profileFromDraft(draft: ItemDraft): Omit<UpdateItemWebsiteRequest,"expectedRevision"> {
  return {
    costTaxMode: draft.costTaxMode,
    clinicPrice: draft.clinicPrice.trim() || null,
    notes: draft.notes.trim() || null,
    wholesalePrices: draft.wholesalePrices.map((row,index)=>({condition:row.condition.trim(),unit:row.unit.trim(),price:row.price.trim(),sortOrder:index})),
    onlinePrices: draft.onlinePrices.map(row=>({platformId:row.platformId,price:row.price.trim()})),
    platformFeeCategories: draft.platformFeeCategories,
    vendorCodes: filledVendorCodes(draft.vendorCodes ?? []),
    unitConversions: draft.unitConversions.map((row, index) => ({
      fromUnit: row.fromUnit.trim(),
      quantity: row.quantity.trim(),
      toUnit: draft.baseUnit.trim(),
      sortOrder: row.sortOrder ?? index,
    })),
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.code.includes("REVISION_CONFLICT")) return "資料已被其他人修改，請重新載入後再操作。";
    if (error.code === "ACCESS_DENIED") return "你目前沒有商品模組使用權。";
    if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID") return "登入已逾時，請重新登入。";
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

export function ItemOperationalPage({ canViewDefects = false, canViewCustomers = false, canViewCost = false,canViewErpCost=false,canAdminSync=false,canViewSuppliers=false,priceDesk=null }: {
  canViewDefects?:boolean;canViewCustomers?:boolean;canViewCost?:boolean;canViewErpCost?:boolean;canAdminSync?:boolean;canViewSuppliers?:boolean;priceDesk?:PriceDeskLink|null;
}) {
  const [lookups, setLookups] = useState<ItemModuleLookups | null>(null);
  const [searchedRows, setSearchedRows] = useState<readonly ItemSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selected, setSelected] = useState<ItemDetail | null>(null);
  const [priceHistory,setPriceHistory]=useState<Awaited<ReturnType<typeof loadItemPriceHistory>>>([]);
  const [historyOpen,setHistoryOpen]=useState(false);
  const [supplierId,setSupplierId]=useState<number|null>(null);
  const [erpHistoryOpen,setErpHistoryOpen]=useState(false);
  // 從進貨輔助點品號開啟（#items?no=品號）。
  const wantedItemNo = useRef(readRouteParams().get("no"));
  const [platforms,setPlatforms]=useState<Awaited<ReturnType<typeof loadItemPlatforms>>>([]);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [refreshing,setRefreshing] = useState(false);
  const { behind, announce: announceBehind, update: updateBehind } = useBehindSync();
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
  const paging = useLoadMore(searchItems, setSearchedRows, (error) => reportError(errorMessage(error)));
  const [refreshEpoch, setRefreshEpoch] = useState(0);
  // 進出編輯不重抓清單；載入完成時若正在編輯，就不改選取的那一筆。
  const formOpen = useRef(false);
  formOpen.current = editing;
  const photos = useItemPhotos(selected?.id ?? null, selected?.photos);
  // 完整清單（V0.34.41）：搜尋、篩選在畫面上做，只向資料庫補讀 ERP 有變動的商品。
  const nameTags = lookups?.nameTags;
  const matchItems = useCallback((all: readonly ItemListRow[]) =>
    filterItems(all, { q: query, erpCategories: categoryFilter, nameTags: tagFilter, tags: nameTags ?? {} }), [query, categoryFilter, tagFilter, nameTags]);
  const selectAfterList = useCallback((matches: readonly { id: number }[]) => {
    if (formOpen.current) return;
    setSelectedId(current => current != null && matches.some(row => row.id === current) ? current : matches[0]?.id ?? null);
  }, []);
  const list = useSnapshotList({ store: itemListStore, match: matchItems, query, epoch: refreshEpoch, onSettled: selectAfterList,
    onError: error => reportError(errorMessage(error)) });
  const fallback = list.status === "fallback";
  const rows = useMemo(() => fallback ? searchedRows.map(itemRowFromSummary) : list.rows, [fallback, searchedRows, list.rows]);
  // 點進去讀到的資料和清單不同（剛有人立即同步）：補讀一次，清單那一列一起換掉。
  useEffect(() => {
    const row = selected && list.all.find(item => item.id === selected.id);
    if (row && (row.name !== selected.name || row.isActive !== selected.isActive || row.categoryName !== (selected.erpCategoryName ?? selected.category?.name ?? null))) list.check();
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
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
    void loadItemLookups(fallback)
      .then((value) => {
        if (!cancelled) setLookups(value);
      })
      .catch((error) => {
        if (!cancelled) reportError(errorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [lookupEpoch, fallback]);

  useEffect(() => { if (list.status === "ready") { setLoadingList(false); setListReady(true); } }, [list.status]);
  useEffect(() => {
    const wanted = wantedItemNo.current;
    if (!wanted || list.status === "loading") return;
    wantedItemNo.current = null;
    replaceRouteParams({});
    if (list.status === "fallback") { setQuery(wanted); pane.open(); return; }
    const found = list.all.find(item => item.itemNo === wanted);
    if (!found) { reportError(`商品資料還沒有品號 ${wanted}，等今晚同步後就會出現。`); return; }
    setSelectedId(found.id); pane.open();
  }, [list.status]); // eslint-disable-line react-hooks/exhaustive-deps
  // 完整清單拿不到時才用：原本的伺服器搜尋。
  useEffect(() => {
    if (!fallback) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoadingList(true);
      const listQuery = {
        q: query.trim() || undefined,
        erpCategories: categoryFilter.length ? categoryFilter : undefined,
        nameTags: tagFilter.length ? tagFilter : undefined,
        limit: 100,
      };
      void searchItems(listQuery)
        .then((result) => {
          if (cancelled) return;
          setSearchedRows(result.items);
          paging.reset(listQuery, result.nextCursor);
          selectAfterList(result.items);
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
  }, [fallback, query, categoryFilter, tagFilter, refreshEpoch, selectAfterList]);

  useEffect(() => {
    if (selectedId == null) {
      setSelected(null);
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
          // A failed background refresh keeps the item on screen; only a failed switch clears it.
          setSelected(current => current?.id === selectedId ? current : null);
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
    setPriceHistory([]);
    void loadItemPriceHistory(selectedId)
      .then(prices=>{if(current)setPriceHistory(prices)})
      .catch(error=>{if(current)reportError(errorMessage(error))});
    return ()=>{current=false};
  },[historyOpen,selectedId,refreshEpoch,reportError]);

  // 清單分類篩選用 ERP 商品分類 (V0.33.1): items come from ERP, the website's own categories are unused.
  // 依代號第一碼分成大類（使用者 2026-12-28）；大類名稱在 商品設定 › 商品大類 改，沒有名稱的先顯示代號。
  const listOptions = useMemo(() => fallback || !nameTags ? { erpCategories: lookups?.erpCategories ?? [], nameTagsInUse: lookups?.nameTagsInUse ?? [] }
    : itemListOptions(list.all, nameTags), [fallback, lookups, nameTags, list.all]);
  const categorySections = useMemo<FilterSection[]>(() => {
    const names = lookups?.erpCategoryGroups ?? {}, byPrefix = new Map<string, { value: string; label: string }[]>();
    for (const row of listOptions.erpCategories) {
      const prefix = row.code.slice(0, 1), options = byPrefix.get(prefix) ?? [];
      byPrefix.set(prefix, [...options, { value: row.code, label: row.name || row.code }]);
    }
    return [...byPrefix].sort(([a], [b]) => a.localeCompare(b)).map(([prefix, options]) => {
      const label = names[prefix] ?? prefix;
      return { key: prefix, label, selectAll: label + " 全選", groups: [{ key: "all", options }] };
    });
  }, [lookups, listOptions]);
  /** 標籤篩選：正常（沒有標籤）＋已確認的品名標籤，依分類分組；只列目前有商品在用的，ERP 拿掉就自動消失。 */
  const tagSections = useMemo<FilterSection[]>(() => {
    const used = new Set(listOptions.nameTagsInUse);
    const tags = Object.entries(lookups?.nameTags ?? {}).filter(([tag]) => used.has(tag)).sort(([a], [b]) => a.localeCompare(b, "zh-TW", { numeric: true }));
    return [{ key: "tags", label: "標籤", groups: [{ key: "none", options: [{ value: ITEM_NAME_TAG_NONE, label: "正常" }, { value: ITEM_ERP_DELETED, label: "ERP 已刪除" }] },
      ...ITEM_NAME_TAG_KINDS.map(kind => ({ key: kind, label: ITEM_NAME_TAG_KIND_LABELS[kind],
        options: tags.filter(([, of]) => of === kind).map(([tag]) => ({ value: tag, label: tag, view: <ItemNameTagChip tag={tag} kind={kind}/> })) }))] }];
  }, [lookups, listOptions]);

  async function selectItem(id: number) {
    if (busy || !(await canLeave())) return;
    pane.open();
    setSelectedId(id);
    setRelatedDialog(null);
    setHistoryOpen(false);
    setErpHistoryOpen(false);
    setEditing(false);
    setDraft(null);
    photos.discard();
    setMessage(null);
  }

  function startEdit() {
    if (!selected || refreshing) return;
    setDraftRevision(selected.revision);
    setEditing(true);
    const next=draftFromDetail(selected);
    originalConversions.current=JSON.stringify(next.unitConversions);
    setDraft(next);
    photos.begin();
    setMessage(null);
  }

  function patch(patchValue: Partial<ItemDraft>) {
    setDraft((current) => current ? { ...current, ...patchValue } : current);
  }

  async function cancelEdit() {
    if (busy || !(await canLeave())) return;

    setEditing(false);
    setDraft(null);
    photos.discard();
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
      // 沒改就不送：修改商品的同時，叫貨可能剛好記了新的廠商品號，不能用舊的蓋掉。
      if (JSON.stringify(profile.vendorCodes) === JSON.stringify(filledVendorCodes(selected.vendorCodes ?? []))) delete profile.vendorCodes;
      // 商品照片 are part of the same 儲存: committed first, so a failed photo save leaves every field unsaved.
      await photos.commit(selected.id);
      const saved = await updateItem(selected.id, { ...profile, expectedRevision: draftRevision });
      setSelectedId(saved.id);
      setSelected(saved);
      setEditing(false);
      setDraft(null);
      photos.discard();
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

  async function refreshErp() {
    if (!selected || refreshLock.current) return;
    refreshLock.current = true;
    setRefreshing(true);
    setMessage(null);
    try {
      const job = await createErpQuery({queryType:"ITEM_NO",itemNo:selected.itemNo,includeHistory:false,historyFrom:null,historyTo:null,refreshItemMaster:true});
      announceBehind(job.behindSync);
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
    function finish() {refreshLock.current=false;setRefreshing(false);setSyncJob(null);updateBehind(null)}
    async function poll() {
      try {
        const job = await loadErpItemQuery(syncJob!,abort.signal);
        if (abort.signal.aborted) return;
        if (job.status==="QUEUED"||job.status==="RUNNING") {
          updateBehind(job.behindSync);
          timer=window.setTimeout(poll,job.behindSync?BEHIND_POLL_MS:2500);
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
  },[syncJob,reportError,updateBehind]);

  if (!listReady) return <Loading />;
  const syncedAt = selected ? [selected.erpLatestSuccessfulSyncAt,selected.erpSyncedAt,selected.erpSingleCheckedAt].filter(Boolean).sort().at(-1) : undefined;
  // 手機放在「返回」列最右邊，不另佔一行。
  const erpMenu = selected ? <ErpMenu busy={refreshing} behind={behind} disabled={busy} items={[{label:"立即同步",onClick:()=>void refreshErp()},{label:"查歷史異動",onClick:()=>setErpHistoryOpen(true)}]}/> : null;
  return <ItemNameTagsContext.Provider value={lookups?.nameTags ?? null}><div className="cy-item-op">
    {confirmationDialog}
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
            <SearchInput aria-label="搜尋瑕疵" placeholder="搜尋描述或客戶" value={defectQuery}
              onChange={setDefectQuery} wait />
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
          <SearchInput aria-label="搜尋報價客戶" value={quoteQuery}
            onChange={setQuoteQuery} placeholder="搜尋客戶編號或名稱" />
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
    
    {selected&&erpHistoryOpen?<ItemHistoryDialog key={selected.id} itemNo={selected.itemNo} onClose={()=>setErpHistoryOpen(false)}
      onRefreshed={()=>setRefreshEpoch(n=>n+1)}/>:null}
    {supplierId!==null?<SupplierDialog id={supplierId} onClose={()=>setSupplierId(null)}/>:null}
    {selected&&historyOpen?<Dialog open title={"商品修改紀錄 — "+selected.itemNo} size="medium" onClose={()=>setHistoryOpen(false)}>
      <div className="cy-item-history-panel">
       {priceHistory.length?compact?<CompactTable label="商品異動" columns={[{key:"at",label:"時間",width:94},{key:"field",label:"欄位",width:74},{key:"before",label:"修改前"},{key:"after",label:"修改後"}]}
        rows={priceHistory.map(row=>({key:row.id,label:formatDateTime(row.occurredAt),cells:{at:formatDateTime(row.occurredAt)},
         lines:[...new Set([...Object.keys(row.before),...Object.keys(row.after)])].map(k=>({field:k,before:k in row.before?String(row.before[k]??"未設定"):"—",after:k in row.after?String(row.after[k]??"已刪除"):"—"}))}))}/>
        :<table className="cy-op-table cy-rt"><thead><tr><th>時間</th><th>修改前</th><th>修改後</th></tr></thead>
        <tbody>{priceHistory.map(row=><tr key={row.id}>
         <td data-label="時間" className="cy-nowrap">{formatDateTime(row.occurredAt)}</td>
         <td data-label="修改前">{Object.entries(row.before).map(([k,v])=>k+"："+(v??"未設定")).join("、")||"—"}</td>
         <td data-label="修改後">{Object.entries(row.after).map(([k,v])=>k+"："+(v??"已刪除")).join("、")||"—"}</td>
        </tr>)}</tbody></table>:<p>沒有修改紀錄</p>}
      </div>
     </Dialog>:null}
    <FeedbackBanner message={message} tone={messageTone} />

    <div className="cy-md cy-item-workspace" data-pane={pane.pane}>
      <section className="cy-op-panel cy-md-list" aria-label="商品清單">
        <ListTools search={{ value: query, onChange: setQuery, label: "搜尋商品", placeholder: "品號、品名、規格、分類、條碼", wait: fallback }}
          count={fallback ? rows.length : list.total} hasMore={fallback && paging.hasMore} loading={loadingList}>
          <FilterMenu label="分類" sections={categorySections} value={categoryFilter} onChange={setCategoryFilter}/>
          <FilterMenu label="標籤" sections={tagSections} value={tagFilter} onChange={setTagFilter}/>
        </ListTools>
        <div className="cy-op-list">
          {rows.map(row=>{const {tag,kind,rest}=splitItemNameTag(row.name,lookups?.nameTags);
            return <ResultRow key={row.id} lead={row.itemNo??""} leadKind="item" name={tag&&kind?rest:row.name} nameTag={tag&&kind?<ItemNameTagChip tag={tag} kind={kind}/>:null}
              status={row.isActive?undefined:<StatusChip>已刪除</StatusChip>} category={row.categoryName ?? "未分類"}
              selected={selectedId===row.id} onClick={()=>void selectItem(row.id)}/>;})}
          {loadingList && rows.length === 0 ? <Loading /> : null}
          {!loadingList && rows.length === 0 ? <div className="cy-op-empty">沒有符合條件的商品。</div> : null}
          {fallback ? <LoadMoreRow hasMore={paging.hasMore} loading={paging.loading} onMore={() => void paging.more()} />
            : <LoadMoreRow auto hasMore={list.hasMore} loading={false} onMore={list.more} />}
        </div>
      </section>

      <section className="cy-op-panel cy-md-detail">
        <MasterDetailBack trailing={compact && !editing ? erpMenu : undefined} label="商品清單" disabled={busy} onBack={async () => { if (editing) { if (!(await canLeave())) return; setEditing(false); setDraft(null); photos.discard(); } pane.close(); }} />
        {editing && draft ? (
          <form onKeyDown={enterAdvancesFields} className="cy-op-form" onSubmit={(event) => void save(event)}>
            <div className="cy-record-header cy-edit-header">
              <div>
                <h2>修改網站欄位</h2>
              </div>
            {compact?<ActionBar><button type="button" className="cy-op-button" disabled={busy} onClick={()=>void cancelEdit()}>取消</button>
              <button className="cy-op-button primary" disabled={busy||photos.preparing} aria-busy={busy||undefined}>儲存修改</button></ActionBar>
             :<div className="cy-record-actions"><button type="button" className="cy-op-button" disabled={busy} onClick={()=>void cancelEdit()}>取消</button>
              <button className="cy-op-button primary" disabled={busy||photos.preparing} aria-busy={busy||undefined}>儲存修改</button></div>}</div>
            <ItemSheet editing item={selected} draft={draft}
              busy={busy} canViewCost={canViewCost} canViewErpCost={canViewErpCost} platforms={platforms}
              photoBox={selected&&photos.slots?<ItemPhotoEditor itemId={selected.id} slots={photos.slots} busy={busy}
                onChange={photos.setSlots} onPreparing={photos.setPreparing} onError={reportError}/>:<div className="cy-item-photo-body"><p className="cy-item-photo-notice" role="status">照片載入中</p></div>}
              onPatch={patch}/>

  </form>
        ) : loadingDetail && selected?.id !== selectedId ? (
          // 立即同步 refreshes in the background (user 2026-12-12): the page stays and the new data swaps in.
          <Loading />
        ) : selected ? (
          <div>
            <div className="cy-record-header">
              <div>
                {/* One line (user 2026-12-09): 品號｜品名, ERP 已刪除 when ERP no longer has it, and only the ERP sync time. */}
                <h2 className="cy-item-title"><span className="cy-item-title-text">{selected.itemNo}{selected.itemNo&&selected.name?"｜":""}<ItemNameWithTag name={selected.name}/></span>
                  {!selected.isActive ? <StatusChip>ERP 已刪除</StatusChip> : null}
                  {syncedAt ? <small className="cy-nowrap">高雄 ERP 同步 {formatDateTime(syncedAt)}</small> : null}</h2>
              </div>
              <RecordActions
                erp={compact ? null : erpMenu}>
                {compact?null:<button type="button" className="cy-op-button primary" disabled={busy||refreshing} onClick={startEdit}>修改網站欄位</button>}
              </RecordActions>
            </div>
            {compact?<ActionBar><button type="button" className="cy-op-button primary" disabled={busy||refreshing} onClick={startEdit}>修改網站欄位</button></ActionBar>:null}
            <div className="cy-item-detail-body">
              <ItemSheet editing={false} item={selected} draft={null}
                busy={busy} canViewCost={canViewCost} canViewErpCost={canViewErpCost} platforms={platforms} priceDesk={priceDesk} onSupplier={canViewSuppliers?setSupplierId:undefined}
                refreshing={refreshing} onRefresh={()=>void refreshErp()}
                photoBox={<ItemPhotoBox itemNo={selected.itemNo} name={selected.name} views={storedViews(selected.id,photos.stored)}/>}
                onPatch={patch}/>
              {canViewDefects || canViewCustomers ? <section className="cy-customer-cards" aria-label="商品相關紀錄">
                {canViewDefects ? <RelatedCard title="瑕疵紀錄"
                  count={(["created", "processing", "resolved"] as const).reduce((total, code) => total + (defectCounts[code] ?? 0), 0)}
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
              {canViewCost && selected.margin ? <ItemMarginPanel result={selected.margin} platforms={platforms}/>:null}
              <RecordMeta onHistory={()=>setHistoryOpen(true)} disabled={busy}/>
            </div>
          </div>
        ) : (
          <MasterDetailEmpty title="尚未選擇商品" loading={loadingDetail} />
        )}
      </section>
    </div>
  </div></ItemNameTagsContext.Provider>;
}

function Info({ label, value }: { label: string; value: string | null | undefined }) {
  return <div className="cy-item-info"><span>{label}</span><strong>{value || "—"}</strong></div>;
}

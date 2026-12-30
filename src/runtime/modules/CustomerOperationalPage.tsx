import { ErpMenu, RecordActions, RecordMeta } from "../../ui/actions/RecordActions";
import {SearchInput} from "../../ui/forms/SearchInput";
import { DateInput } from "../../ui/forms/DateInput";
import { Field, FormSection } from "../../ui/forms/Field";
import { packSheetRows, RecordRows, RecordSheet, type RowColumn, type SheetCell } from "../../ui/forms/RecordSheet";
import { phoneEntryColumns, phoneEntryText } from "../../ui/forms/PhoneInput";
import { Icons } from "../../ui/actions/icons";
import { SidePanel } from "../../ui/overlays/SidePanel";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl";
import { StatusLight, type StatusLightTone } from "../../ui/primitives/StatusLight";
import { postalCodeForAddress } from "../../../shared/taiwan-postal";
import { REGION_GROUPS, shortRegionName } from "../../../shared/taiwan-regions";
import { StatusPicker, StatusPill } from "./customer/StatusName";
import { useSettingsSaved } from "./settings-events";
import { joinPhoneEntry, parsePhoneEntry } from "../../../shared/phone";
import { IconButton } from "../../ui/actions/IconButton";
import { recordIdFromHash, replaceRouteParams } from "../navigation/route-params";
import { QuoteCreateForm } from "./customer/QuoteCreateForm";
import { Loading } from "../../ui/feedback/Loading";
import { enterAdvancesFields } from "../../ui/foundation/enter-advance";
import { customerRowFromSummary, filterCustomers, type CustomerListRow } from "../../../shared/customer-list";
import { customerListStore } from "../lists/list-snapshot";
import { useSnapshotList } from "../lists/useSnapshotList";
import { LoadMoreRow, useLoadMore } from "../../ui/data/useLoadMore";
import { taipeiToday } from "../../../shared/erp-query-history";
import { MasterDetailBack, MasterDetailEmpty, useMasterDetailPane } from "../../ui/layout/MasterDetail";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { CycleButton, ListTools } from "../../ui/data/ListTools";
import { FilterMenu, type FilterSection } from "../../ui/data/FilterMenu";
import { StatusChip } from "../../ui/primitives/StatusChip";
import { ERP_CUSTOMER_ADDRESS_KINDS, ERP_CUSTOMER_LABELS, ERP_CUSTOMER_SYNC_FIELDS, customerAddressKey, customerPhoneKey, 
  erpCustomerAddress, erpCustomerContactKeys, type ErpCustomerFieldName, type ErpCustomerProfile } from "../../../shared/customer-erp-sync";
import { ActionBar } from "../../ui/mobile/ActionBar";
import { FeedbackBanner, useFeedbackMessage } from "../../ui/feedback/FeedbackProvider";
import { CustomerName, customerRowName } from "./customer/CustomerName";
import { CustomerReceivableDialog } from "./finance/CustomerReceivableDialog";
import { ErpPartyOrdersDialog } from "./ErpPartyOrdersDialog";
import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { loadErpItemQuery } from "../api/erp-item-query-client";
import { BEHIND_POLL_MS, useBehindSync } from "./useBehindSync";
import "./item/item-sheet.css";
import { useConfirmation } from "../../ui/overlays/useConfirmation";
import { Dialog } from "../../ui/overlays/Dialog";
import { ChangeLogList } from "./AuditOperationalPage";
import { formatDate, formatDateTime, formatPerson, formatItem } from "../../ui/foundation/format";
import { EntityPicker } from "../../ui/pickers/EntityPicker";
import { useUnsavedChangesGuard } from "../../ui/foundation/useUnsavedChangesGuard";
import type { CustomerItemOption, CustomerModuleLookups } from "../../../shared/business-lookups";
import type {
  CustomerContactInput,
  CustomerDetail,
  CustomerPhoneInput,
  CustomerProfileInput,
  CustomerSummary,
} from "../../../shared/customer";
import { BUSINESS_PROFILE_LIMITS, CUSTOMER_LIMITS, INVOICE_TYPE_PRESETS, PAYMENT_TERMS_PRESETS, PROFILE_NOTE_CATEGORIES, PROSPECT_STAGES } from "../../../shared/customer";
import type { ProfileNoteCategory, ProspectStage } from "../../../shared/customer";
import { PresetTextInput } from "../../ui/forms/PresetTextInput";
import type {
  CustomerFrequentItemRecord,
  CustomerItemQuoteDetail,
  CustomerItemQuoteSummary,
  CustomerVisitRecord,
} from "../../../shared/customer-related";
import { ApiClientError } from "../../api/client";
import {
  changeCustomerNumber,
  checkCustomerTaxId,
  correctCustomerQuote,
  createCustomer,
  createCustomerFrequentItem,
  createCustomerVisit,
  deleteCustomerFrequentItem,
  deleteCustomerVisit,
  loadCustomerDetail,
  refreshCustomerFromErp,
  loadCustomerFrequentItems,
  loadCustomerLookups,
  loadCustomerQuote,
  loadCustomerQuotes,
  loadCustomerVisits,
  searchCustomerItemOptions,
  searchCustomers,
  updateCustomer,
  updateCustomerVisit,
} from "../api/customer-runtime-client";
import "./customer-operational.css";
import { ResultRow } from "../../ui/data/ResultRow";

type RelatedView = "visits" | "quotes" | "frequent";
type RelatedDialog = { view: RelatedView; mode: "create" | "browse" };

interface PhoneDraft { id?: number; entry: string; note: string }
interface AddressDraft { id?: number; postalCode: string; postalAuto: boolean; address: string; note: string }
interface NoteDraft { id?: number; content: string; isImportant: boolean }
interface ProfileNoteDraft { category: ProfileNoteCategory; content: string }
interface ProspectDraft { item: { id: number; itemNo: string; name: string } | null; text: string; stage: ProspectStage | ""; brand: string; note: string }

interface CustomerDraft {
  customerNo: string;
  shortName: string;
  fullName: string;
  taxId: string;
  paymentTerms: string;
  invoiceType: string;
  customerCategoryId: number | null;
  regionId: number | null;
  ownerDepartmentId: number | null;
  ownerEmployeeId: number | null;
  customerStatusId: number | null;
  phones: PhoneDraft[];
  faxes: PhoneDraft[];
  contacts: CustomerContactInput[];
  addresses: AddressDraft[];
  notes: NoteDraft[];
  profileNotes: ProfileNoteDraft[];
  prospectItems: ProspectDraft[];
}

interface VisitDraft {
  record: CustomerVisitRecord | null;
  visitDate: string;
  contactId: number | null;
  personSnapshot: string;
  subject: string;
  content: string;
}

interface QuoteLineDraft {
  item: CustomerItemOption | null;
  quantity: string;
  unit: string;
  unitPrice: string;
}
interface QuoteDraft {
  corrected: CustomerItemQuoteDetail | null;
  quoteDate: string;
  lines: QuoteLineDraft[];
  note: string;
  correctionReason: string;
}

/** Business dates follow Taiwan time; toISOString() would give yesterday before 08:00. */
/** 客戶狀態篩選裡的「ERP 已刪除」（不是一個客戶狀態）。 */
const CUSTOMER_ERP_DELETED = "erp-deleted";

function today(): string {
  return taipeiToday();
}

function activeLookupId(rows: readonly { id: number; isActive: boolean }[]): number | null {
  return rows.find((row) => row.isActive)?.id ?? null;
}

function newDraft(lookups: CustomerModuleLookups | null): CustomerDraft {
  return {
    customerNo: "",
    shortName: "",
    fullName: "",
    taxId: "",
    paymentTerms: "",
    invoiceType: "",
    customerCategoryId: activeLookupId(lookups?.customerCategories ?? []),
    regionId: null,
    ownerDepartmentId: null,
    ownerEmployeeId: null,
    customerStatusId: activeLookupId(lookups?.customerStatuses ?? []),
    phones: [],
    faxes: [],
    contacts: [],
    addresses: [],
    notes: [],
    profileNotes: [],
    prospectItems: [],
  };
}

function draftFromDetail(customer: CustomerDetail): CustomerDraft {
  const phone = (row: CustomerDetail["phones"][number]): PhoneDraft => ({
    id: row.id, entry: joinPhoneEntry(row.phoneNumber, row.extension), note: row.note ?? "",
  });
  return {
    customerNo: customer.customerNo ?? "",
    shortName: customer.shortName,
    fullName: customer.fullName ?? "",
    taxId: customer.taxId ?? "",
    paymentTerms: customer.paymentTerms ?? "",
    invoiceType: customer.invoiceType ?? "",
    customerCategoryId: customer.category?.id ?? null,
    regionId: customer.region?.id ?? null,
    ownerDepartmentId: customer.ownerDepartment?.id ?? null,
    ownerEmployeeId: customer.ownerEmployee?.id ?? null,
    customerStatusId: customer.status?.id ?? null,
    phones: customer.phones.filter(row => row.kind !== "FAX").map(phone),
    faxes: customer.phones.filter(row => row.kind === "FAX").map(phone),
    contacts: customer.contacts.filter(row => row.isActive).map((row) => ({
      id: row.id,
      name: row.name,
      departmentName: row.departmentName,
      title: row.title,
      phone: row.phone,
      mobile: row.mobile,
      note: row.note,
      sortOrder: row.sortOrder,
      isActive: row.isActive,
    })),
    addresses: customer.addresses.map((row) => ({
      id: row.id, postalCode: row.postalCode ?? "", postalAuto: false, address: row.address ?? "", note: row.note ?? "",
    })),
    // Important notes lead the list (user 2026-11-03).
    notes: [...customer.notes].sort((a, b) => Number(b.isImportant) - Number(a.isImportant))
      .map((row) => ({ id: row.id, content: row.content, isImportant: row.isImportant })),
    profileNotes: customer.profileNotes.map(row => ({ category: row.category, content: row.content })),
    prospectItems: customer.prospectItems.map(row => ({ item: row.item, text: row.itemName ?? "", stage: row.stage ?? "", brand: row.brand ?? "", note: row.note ?? "" })),
  };
}

function phoneRows(rows: readonly PhoneDraft[], kind: "PHONE" | "FAX"): CustomerPhoneInput[] {
  return rows.flatMap((row) => {
    const { number, extension } = parsePhoneEntry(row.entry);
    return number ? [{ id: row.id, kind, phoneNumber: number, extension: kind === "FAX" ? null : extension, note: row.note.trim() || null }] : [];
  }).map((row, index) => ({ ...row, sortOrder: index }));
}

function profileFromDraft(
  draft: CustomerDraft,
  customerNo: string | null,
  confirmDuplicateTaxId: boolean,
): CustomerProfileInput {
  return {
    customerNo,
    shortName: draft.shortName.trim(),
    fullName: draft.fullName.trim() || null,
    taxId: draft.taxId.trim() || null,
    paymentTerms: draft.paymentTerms.trim() || null,
    invoiceType: draft.invoiceType.trim() || null,
    customerCategoryId: draft.customerCategoryId,
    regionId: draft.regionId,
    ownerDepartmentId: draft.ownerDepartmentId,
    ownerEmployeeId: draft.ownerEmployeeId,
    customerStatusId: draft.customerStatusId,
    phones: [...phoneRows(draft.phones, "PHONE"), ...phoneRows(draft.faxes, "FAX")],
    // A row is kept when anything in it is filled; no single column is required (user 2026-11-03).
    contacts: draft.contacts
      .filter((row) => [row.name, row.departmentName, row.title, row.phone, row.mobile, row.note].some(value => value?.trim()))
      .map((row, index) => ({
        ...row,
        name: row.name?.trim() || null,
        departmentName: row.departmentName?.trim() || null,
        title: row.title?.trim() || null,
        phone: row.phone?.trim() || null,
        mobile: row.mobile?.trim() || null,
        note: row.note?.trim() || null,
        sortOrder: index,
      })),
    addresses: draft.addresses
      .filter((row) => [row.postalCode, row.address, row.note].some(value => value.trim()))
      .map((row, index) => ({
        id: row.id,
        postalCode: row.postalCode.trim() || null,
        address: row.address.trim() || null,
        note: row.note.trim() || null,
        sortOrder: index,
      })),
    notes: draft.notes
      .filter((row) => row.content.trim())
      .map((row, index) => ({ id: row.id, content: row.content.trim(), isImportant: row.isImportant, sortOrder: index })),
    profileNotes: draft.profileNotes.filter(row => row.content.trim())
      .map((row, index) => ({ category: row.category, content: row.content.trim(), sortOrder: index })),
    prospectItems: draft.prospectItems.filter(row => row.item || row.text.trim())
      .map((row, index) => ({ itemId: row.item?.id ?? null, itemName: row.item ? null : row.text.trim(), stage: row.stage || null,
        brand: row.brand.trim() || null, note: row.note.trim() || null, sortOrder: index })),
    confirmDuplicateTaxId,
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.code.includes("REVISION_CONFLICT")) {
      return "資料已被其他人修改，請重新載入後再操作。";
    }
    if (error.code === "ACCESS_DENIED") return "你目前沒有客戶模組使用權。";
    if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID") return "登入已逾時，請重新登入。";
    if (error.code === "IDENTITY_UNAVAILABLE") return "身分服務暫時無法使用，請稍後再試。";
    const field = error.fields ? Object.values(error.fields)[0] : null;
    return field || error.message || error.code;
  }
  return "目前無法完成客戶資料操作。";
}

function emptyVisit(): VisitDraft {
  return { record: null, visitDate: today(), contactId: null, personSnapshot: "", subject: "", content: "" };
}

function emptyQuote(): QuoteDraft {
  return { corrected: null, quoteDate: today(), lines: [emptyQuoteLine()], note: "", correctionReason: "" };
}
function emptyQuoteLine(): QuoteLineDraft {
  return { item: null, quantity: "1", unit: "個", unitPrice: "0" };
}

const filterIds = (values: readonly string[]) => values.map(Number).filter(id => Number.isSafeInteger(id) && id > 0);

export function CustomerOperationalPage({ role, canViewOrders = false, canViewReceivables = false }: {role:"ADMIN"|"SUPER_ADMIN"|"USER"; canViewOrders?: boolean; canViewReceivables?: boolean}) {
  const [lookups, setLookups] = useState<CustomerModuleLookups | null>(null);
  const [searchedRows, setSearchedRows] = useState<readonly CustomerSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(() => recordIdFromHash());
  const [selected, setSelected] = useState<CustomerDetail | null>(null);
  const [visits, setVisits] = useState<readonly CustomerVisitRecord[]>([]);
  const [quotes, setQuotes] = useState<readonly CustomerItemQuoteSummary[]>([]);
  const [frequentItems, setFrequentItems] = useState<readonly CustomerFrequentItemRecord[]>([]);
  const [query, setQuery] = useState("");
  // 四個篩選都可複選（使用者 2026-12-27：下拉選單改篩選）；沒有勾＝全部。
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [regionFilter, setRegionFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [ownerFilter, setOwnerFilter] = useState<string[]>([]);
  // 顯示全部／有客戶代號／無客戶代號（使用者 2026-12-27）：有代號＝已在 ERP 的客戶，無代號＝只在網站上的客戶。
  const [codeFilter, setCodeFilter] = useState<"all" | "yes" | "no">("all");
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<CustomerDraft | null>(null);
  const [relatedView, setRelatedView] = useState<RelatedDialog | null>(null);
  const [relatedFilter, setRelatedFilter] = useState("");
  const [frequentAdding, setFrequentAdding] = useState(false);
  const [historyOpen,setHistoryOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [receivablesOpen, setReceivablesOpen] = useState(false);
  const pane = useMasterDetailPane();
  const compact = useCompactLayout();
  const [visitDraft, setVisitDraft] = useState<VisitDraft | null>(null);
  // A visit removed elsewhere (or by another person) must not stay open in the form.
  useEffect(() => {
    if (visitDraft?.record && !visits.some(row => row.id === visitDraft.record?.id)) setVisitDraft(null);
  }, [visits]); // eslint-disable-line react-hooks/exhaustive-deps
  const [quoteDraft, setQuoteDraft] = useState<QuoteDraft | null>(null);
  const [frequentItemId, setFrequentItemId] = useState<number | null>(null);
  const [frequentText, setFrequentText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingList, setLoadingList] = useState(true);
  // The page appears once its first list page is in; until then only the shared spinner shows.
  const [listReady, setListReady] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [message, setMessage, reportError, messageTone] = useFeedbackMessage<string | null>(null);
  const paging = useLoadMore(searchCustomers, setSearchedRows, (error) => reportError(errorMessage(error)));
  const [refreshEpoch, setRefreshEpoch] = useState(0);
  // 進出編輯不重抓清單；載入完成時若正在編輯，就不改選取的那一筆。
  const formOpen = useRef(false);
  formOpen.current = editing || creating;
  // 完整清單（V0.34.41）：搜尋、篩選在畫面上做，只向資料庫補讀新增或改過的客戶（ERP 或網站）。
  const matchCustomers = useCallback((all: readonly CustomerListRow[]) => filterCustomers(all, { q: query, categoryIds: filterIds(categoryFilter),
    regionIds: filterIds(regionFilter), statusIds: filterIds(statusFilter), ownerIds: filterIds(ownerFilter),
    erpDeleted: statusFilter.includes(CUSTOMER_ERP_DELETED), hasCode: codeFilter }), [query, categoryFilter, regionFilter, statusFilter, ownerFilter, codeFilter]);
  const selectAfterList = useCallback((matches: readonly { id: number }[]) => {
    if (formOpen.current) return;
    setSelectedId(current => current != null && (matches.some(row => row.id === current) || recordIdFromHash() === current) ? current : matches[0]?.id ?? null);
  }, []);
  const list = useSnapshotList({ store: customerListStore, match: matchCustomers, query, epoch: refreshEpoch, onSettled: selectAfterList,
    onError: error => reportError(errorMessage(error)) });
  const fallback = list.status === "fallback";
  const rows = useMemo(() => fallback ? searchedRows.map(customerRowFromSummary) : list.rows, [fallback, searchedRows, list.rows]);
  // 點進去讀到的資料和清單不同（剛有人改過）：補讀一次，清單那一列一起換掉。
  useEffect(() => {
    const row = selected && list.all.find(customer => customer.id === selected.id);
    if (row && (row.shortName !== selected.shortName || row.customerNo !== selected.customerNo || row.categoryId !== (selected.category?.id ?? null)
      || row.regionId !== (selected.region?.id ?? null) || row.statusId !== (selected.status?.id ?? null))) list.check();
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const receiveRecordLink = () => {
      if (!window.location.hash.startsWith("#customers?")) return;
      const id = recordIdFromHash();
      if (id) { setSelectedId(id); pane.open(); }
    };
    receiveRecordLink();
    window.addEventListener("hashchange", receiveRecordLink);
    return () => window.removeEventListener("hashchange", receiveRecordLink);
  }, []);

  const [relatedEpoch, setRelatedEpoch] = useState(0);
  const { confirm, confirmationDialog } = useConfirmation();
  // An opened visit that nobody changed is not unsaved work.
  const visitDirty = visitDraft !== null && !(visitDraft.record && visitDraft.visitDate === visitDraft.record.visitDate
    && visitDraft.contactId === visitDraft.record.contactId && visitDraft.personSnapshot === (visitDraft.record.personSnapshot ?? "")
    && visitDraft.subject === visitDraft.record.subject && visitDraft.content === (visitDraft.record.content ?? ""));
  const unsavedGuard = useUnsavedChangesGuard({ active: editing || visitDirty || quoteDraft !== null || frequentText.trim() !== "" || frequentItemId !== null, blocked: busy, message: "放棄尚未儲存的內容？" });
  const canLeave = async () => (await unsavedGuard.confirmNavigationAsync(description => confirm({
    title: "放棄尚未儲存的修改", description, confirmLabel: "放棄修改", confirmTone: "danger",
  }))).allowed;
  async function backToList() {
    if (editing) {
      if (busy || !(await canLeave())) return;
      setEditing(false);
      setCreating(false);
      setDraft(null);
    }
    pane.close();
  }

  // Reloaded whenever 設定 saves, so a new category, status or department shows at once (V0.9.97).
  // 客戶 ERP 同步完成也會發這個事件（V0.34.26），清單一起重讀。
  const [lookupEpoch, setLookupEpoch] = useState(0);
  useSettingsSaved(useCallback(() => { setLookupEpoch(value => value + 1); setRefreshEpoch(value => value + 1); }, []));
  useEffect(() => {
    let cancelled = false;
    void loadCustomerLookups()
      .then((lookupValue) => {
        if (cancelled) return;
        setLookups(lookupValue);
      })
      .catch((error) => {
        if (!cancelled) reportError(errorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [lookupEpoch]);

  // 清單補讀到選項裡還沒有的分類、地區或狀態（ERP 同步剛新增的）：選項重讀一次。
  const askedLookups = useRef("");
  useEffect(() => {
    if (!lookups || fallback) return;
    const known = [lookups.customerCategories, lookups.regions, lookups.customerStatuses].map(options => new Set(options.map(option => option.id)));
    const missing = new Set(list.all.flatMap(row => [row.categoryId, row.regionId, row.statusId].flatMap((id, i) => id !== null && !known[i]!.has(id) ? [i + ":" + id] : [])));
    const key = [...missing].sort().join();
    if (key && key !== askedLookups.current) { askedLookups.current = key; setLookupEpoch(value => value + 1); }
  }, [lookups, fallback, list.all]);

  useEffect(() => { if (list.status === "ready") { setLoadingList(false); setListReady(true); } }, [list.status]);
  // 完整清單拿不到時才用：原本的伺服器搜尋。
  useEffect(() => {
    if (!fallback) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoadingList(true);
      const ids = filterIds;
      const listQuery = {
        q: query.trim() || undefined,
        customerCategoryId: ids(categoryFilter),
        regionId: ids(regionFilter),
        customerStatusId: ids(statusFilter),
        ownerEmployeeId: ids(ownerFilter),
        erpDeleted: statusFilter.includes(CUSTOMER_ERP_DELETED) || undefined,
        hasCode: codeFilter === "all" ? undefined : codeFilter,
        limit: 100,
      };
      void searchCustomers(listQuery)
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
  }, [fallback, query, categoryFilter, regionFilter, statusFilter, ownerFilter, codeFilter, refreshEpoch, selectAfterList]);

  useEffect(() => {
    if (selectedId == null || creating) {
      setSelected(null);
      setVisits([]);
      setQuotes([]);
      setFrequentItems([]);
      return;
    }

    let cancelled = false;
    setLoadingDetail(true);
    void Promise.all([
      loadCustomerDetail(selectedId),
      loadCustomerVisits(selectedId, 100),
      loadCustomerQuotes(selectedId, 100),
      loadCustomerFrequentItems(selectedId),
    ])
      .then(([detail, visitPage, quotePage, frequent]) => {
        if (cancelled) return;
        setSelected(detail);
        setVisits(visitPage.items);
        setQuotes(quotePage.items);
        setFrequentItems(frequent);
      })
      .catch((error) => {
        if (!cancelled) {
          setSelected(null);
          setVisits([]);
          setQuotes([]);
          setFrequentItems([]);
          reportError(errorMessage(error));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedId, creating, refreshEpoch, relatedEpoch]);

  const categories = useMemo(() => lookups?.customerCategories ?? [], [lookups]);
  const statuses = useMemo(() => lookups?.customerStatuses ?? [], [lookups]);
  const regions = useMemo(() => lookups?.regions ?? [], [lookups]);

  async function selectCustomer(id: number) {
    if (busy || !(await canLeave())) return;
    pane.open();
    replaceRouteParams({});
    setSelectedId(id);
    setRelatedView(null);
    setHistoryOpen(false);
    setFrequentItemId(null);
    setFrequentText("");
    setEditing(false);
    setCreating(false);
    setDraft(null);
    setVisitDraft(null);
    setQuoteDraft(null);
    setMessage(null);
  }

  async function startCreate() {
    if (busy || !(await canLeave())) return;
    pane.open();
    setSelectedId(null);
    setRelatedView(null);
    setVisitDraft(null);
    setQuoteDraft(null);
    setSelected(null);
    setCreating(true);
    setEditing(true);
    setDraft(withFirstRows(newDraft(lookups)));
    setMessage(null);
  }

  // 立即同步（比照商品頁）：向 ERP 問這一位客戶，在背景更新，頁面不跳開。
  const [refreshing, setRefreshing] = useState(false);
  const { behind, announce: announceBehind, update: updateBehind } = useBehindSync();
  const refreshLock = useRef(false);
  async function refreshErp() {
    if (!selected || refreshLock.current) return;
    refreshLock.current = true;
    setRefreshing(true);
    setMessage(null);
    const customerId = selected.id;
    const finish = () => { refreshLock.current = false; setRefreshing(false); updateBehind(null); };
    try {
      const job = await refreshCustomerFromErp(customerId);
      announceBehind(job.behindSync);
      let wait = job.behindSync ? BEHIND_POLL_MS : 2500;
      for (;;) {
        await new Promise(resolve => window.setTimeout(resolve, wait));
        const result = await loadErpItemQuery(job.id);
        updateBehind(result.behindSync);
        wait = result.behindSync ? BEHIND_POLL_MS : 2500;
        if (result.status === "QUEUED" || result.status === "RUNNING") continue;
        finish();
        if (result.status === "DONE") { setRefreshEpoch(n => n + 1); setMessage("ERP 客戶資料已更新。"); }
        else reportError(result.status === "NOT_FOUND" ? "ERP 查無這個客戶代號。" : result.errorMessage ?? "ERP 更新未完成。");
        return;
      }
    } catch (error) {
      finish();
      reportError(errorMessage(error));
    }
  }

  function startEdit() {
    if (!selected) return;
    setCreating(false);
    setEditing(true);
    setDraft(withFirstRows(draftFromDetail(selected)));
    setMessage(null);
  }

  async function cancelEdit() {
    if (busy || !(await canLeave())) return;
    if (creating) pane.close();
    setEditing(false);
    setCreating(false);
    setDraft(null);
    setSelectedId((current) => current ?? rows[0]?.id ?? null);
    setMessage(null);
  }

  function patchDraft(patch: Partial<CustomerDraft>) {
    setDraft((current) => current ? { ...current, ...patch } : current);
  }

  async function saveCustomer(event: FormEvent) {
    event.preventDefault();
    if (!draft?.shortName.trim()) return;
    // 客戶狀態 is not a sheet field (it is the header pill), so it is checked here.
    if (!draft.customerStatusId) { reportError("請選擇客戶狀態（標題旁的狀態）。"); return; }

    setBusy(true);
    setMessage(null);
    try {
      let confirmDuplicateTaxId = false;
      const taxId = draft.taxId.trim();
      if (taxId) {
        const check = await checkCustomerTaxId(taxId, creating ? undefined : selected?.id);
        if (check.requiresConfirmation) {
          confirmDuplicateTaxId = await confirm({ title: "確認重複統編",
            description: `已有 ${check.matches.length} 筆客戶使用相同統編 ${taxId}。仍要儲存嗎？`, confirmLabel: "仍要儲存" });
          if (!confirmDuplicateTaxId) return;
        }
      }

      const customerNo = creating ? draft.customerNo.trim() || null : selected?.customerNo ?? null;
      const profile = profileFromDraft(draft, customerNo, confirmDuplicateTaxId);
      let saved = creating
        ? await createCustomer(profile)
        : selected
          ? await updateCustomer(selected.id, { ...profile, expectedRevision: selected.revision })
          : null;
      if (!saved) return;
      // The ERP number has its own audited change; it follows the profile save with the new revision.
      const nextCustomerNo = draft.customerNo.trim() || null;
      if (!creating && nextCustomerNo !== saved.customerNo) {
        setSelected(saved);
        saved = await changeCustomerNumber(saved.id, { newCustomerNo: nextCustomerNo, expectedRevision: saved.revision,
          changeReason: saved.customerNo ? "客戶編號更正" : "客戶編號建檔後回填" });
      }
      setSelectedId(saved.id);
      setSelected(saved);
      setEditing(false);
      setCreating(false);
      setDraft(null);
      setMessage(creating ? "客戶已新增。" : "客戶已儲存。");
      setRefreshEpoch((value) => value + 1);
    } catch (error) {
      reportError(errorMessage(error));
      if (error instanceof ApiClientError && error.status === 409) setRefreshEpoch((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  type RowList = "phones" | "faxes" | "contacts" | "addresses" | "notes" | "profileNotes" | "prospectItems";
  const blankRow: { [K in RowList]: () => CustomerDraft[K][number] } = {
    phones: () => ({ entry: "", note: "" }),
    faxes: () => ({ entry: "", note: "" }),
    contacts: () => ({ name: "", departmentName: null, title: null, phone: null, mobile: null, note: null, sortOrder: 0, isActive: true }),
    addresses: () => ({ postalCode: "", postalAuto: true, address: "", note: "" }),
    notes: () => ({ content: "", isImportant: false }),
    profileNotes: () => ({ category: "CONDITION", content: "" }),
    prospectItems: () => ({ item: null, text: "", stage: "", brand: "", note: "" }),
  };
  /** Editing opens with one blank row in each list, so nothing needs ＋ first (user 2026-11-03). */
  function withFirstRows(value: CustomerDraft): CustomerDraft {
    const next = { ...value };
    for (const list of ["phones", "faxes", "contacts", "addresses", "notes", "profileNotes", "prospectItems"] as const) {
      if (!next[list].length) (next as Record<RowList, unknown[]>)[list] = [blankRow[list]()];
    }
    return next;
  }
  function insertRow(list: RowList, after: number) {
    setDraft(current => {
      if (!current) return current;
      const rows = [...current[list]] as unknown[];
      rows.splice(after + 1, 0, blankRow[list]());
      return { ...current, [list]: rows };
    });
  }
  function removeRow(list: RowList, index: number) {
    setDraft(current => current ? { ...current, [list]: (current[list] as unknown[]).filter((_, n) => n !== index) } : current);
  }
  function patchRow<K extends RowList>(list: K, index: number, patch: Partial<CustomerDraft[K][number]>) {
    setDraft(current => current ? { ...current, [list]: (current[list] as object[]).map((row, n) => n === index ? { ...row, ...patch } : row) } : current);
  }

  async function saveVisit(event: FormEvent) {
    event.preventDefault();
    if (!selected || !visitDraft?.visitDate || !visitDraft.subject.trim() || !visitDraft.content.trim() || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const payload = {
        visitDate: visitDraft.visitDate,
        contactId: visitDraft.contactId,
        personSnapshot: visitDraft.personSnapshot.trim() || null,
        subject: visitDraft.subject.trim(),
        content: visitDraft.content.trim(),
      };
      if (visitDraft.record) {
        await updateCustomerVisit(selected.id, visitDraft.record.id, {
          ...payload,
          expectedRevision: visitDraft.record.revision,
        });
      } else {
        await createCustomerVisit(selected.id, payload);
      }
      setVisitDraft(null);
      if (relatedView?.mode === "create") setRelatedView(null);
      setRelatedEpoch((value) => value + 1);
      setMessage("拜訪紀錄已儲存。");
    } catch (error) {
      reportError(errorMessage(error));
      if (error instanceof ApiClientError && error.status === 409) setRelatedEpoch((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  function editVisit(visit: CustomerVisitRecord) {
    setVisitDraft({
      record: visit,
      visitDate: visit.visitDate,
      contactId: visit.contactId,
      personSnapshot: visit.personSnapshot ?? "",
      subject: visit.subject,
      content: visit.content ?? "",
    });
  }

  async function removeVisit(visit: CustomerVisitRecord) {
    if (!selected || busy) return;
    if (!(await confirm({ title: "刪除拜訪紀錄", description: `確定刪除 ${formatDate(visit.visitDate)} 的拜訪紀錄？此操作無法復原。`, confirmLabel: "刪除", confirmTone: "danger" }))) return;
    setBusy(true);
    setMessage(null);
    try {
      await deleteCustomerVisit(selected.id, visit.id, { expectedRevision: visit.revision });
      // The form showed the deleted visit; clear it so it cannot be saved or deleted again.
      setVisitDraft(null);
      setRelatedEpoch((value) => value + 1);
      setMessage("拜訪紀錄已刪除。");
    } catch (error) {
      reportError(errorMessage(error));
      if (error instanceof ApiClientError && (error.status === 409 || error.status === 404)) { setVisitDraft(null); setRelatedEpoch((value) => value + 1); }
    } finally {
      setBusy(false);
    }
  }

  function startQuote() {
    setQuoteDraft(emptyQuote());
  }

  async function startQuoteCorrection(summary: CustomerItemQuoteSummary) {
    if (!selected || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const detail = await loadCustomerQuote(selected.id, summary.id);
      const item: CustomerItemOption = {
        id: detail.itemId, itemNo: detail.itemNoSnapshot, name: detail.itemNameSnapshot,
        spec: detail.specSnapshot, baseUnit: detail.priceBreaks[0]?.unit ?? "個",
      };
      setQuoteDraft({
        corrected: detail, quoteDate: detail.quoteDate,
        lines: detail.priceBreaks.map(tier => ({
          item, quantity: tier.quantity, unit: tier.unit, unitPrice: tier.unitPrice,
        })),
        note: detail.priceBreaks[0]?.note ?? "", correctionReason: "",
      });
    } catch (error) {
      reportError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function saveQuote(event: FormEvent) {
    event.preventDefault();
    if (!selected || !quoteDraft || busy) return;
    const lines = quoteDraft.lines;
    if (!quoteDraft.quoteDate || !lines.length || lines.some(row => !row.item || !row.quantity.trim() || !row.unit.trim() || !row.unitPrice.trim())) {
      reportError("每列請選擇商品並填寫數量、單位及單價。");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const correction = quoteDraft.corrected;
      if (!correction) return;
      const itemId = lines[0].item!.id;
      if (lines.some(row => row.item?.id !== itemId)) {
        reportError("單筆修正只能包含同一個商品的數量級距。");
        return;
      }
      await correctCustomerQuote(selected.id, correction.id, {
        itemId, quoteDate: quoteDraft.quoteDate,
        priceBreaks: lines.map((row, index) => ({
          quantity: row.quantity.trim(), unit: row.unit.trim(), unitPrice: row.unitPrice.trim(),
          note: quoteDraft.note.trim() || null, sortOrder: index,
        })),
        expectedRevision: correction.revision,
        correctionReason: quoteDraft.correctionReason.trim() || null,
      });
      setQuoteDraft(null);
      if (relatedView?.mode === "create") setRelatedView(null);
      setRelatedEpoch(value => value + 1);
      setMessage("報價紀錄已儲存。");
    } catch (error) {
      reportError(errorMessage(error));
      if (error instanceof ApiClientError && error.status === 409) setRelatedEpoch(value => value + 1);
    } finally {
      setBusy(false);
    }
  }

  async function addFrequentItem(event: FormEvent) {
    event.preventDefault();
    if (!selected || busy) return;
    const custom = frequentText.trim();
    if ((frequentItemId == null) === !custom) {
      reportError("請選擇正式商品，或輸入未建檔品項；兩者擇一。");
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      await createCustomerFrequentItem(selected.id, {
        itemId: frequentItemId,
        customItemName: frequentItemId == null ? custom : null,
        customCategoryName: null,
        sortOrder: frequentItems.length,
      });
      setFrequentItemId(null);
      setFrequentText("");
      setFrequentAdding(false);
      if (relatedView?.mode === "create") setRelatedView(null);
      setRelatedEpoch((value) => value + 1);
      setMessage("常用商品已加入。");
    } catch (error) {
      reportError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function removeFrequent(row: CustomerFrequentItemRecord) {
    if (!selected || busy) return;
    if (!(await confirm({ title: "移除常用商品", description: "確定移除此常用商品？", confirmLabel: "移除", confirmTone: "danger" }))) return;
    setBusy(true);
    setMessage(null);
    try {
      await deleteCustomerFrequentItem(selected.id, row.id, { expectedUpdatedAt: row.updatedAt });
      setRelatedEpoch((value) => value + 1);
      setMessage("常用商品已移除。");
    } catch (error) {
      reportError(errorMessage(error));
      if (error instanceof ApiClientError && error.status === 409) setRelatedEpoch((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  // Cards and their dialogs list the same records in the same order: newest first.
  const visitsNewestFirst = useMemo(() => [...visits].sort((a, b) => b.visitDate.localeCompare(a.visitDate)), [visits]);
  const quotesNewestFirst = useMemo(() => [...quotes].sort((a, b) => b.quoteDate.localeCompare(a.quoteDate)), [quotes]);

  const frequentNewestFirst = useMemo(() => [...frequentItems].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id), [frequentItems]);

  async function switchRelated(view: RelatedView) {
    if (busy || relatedView?.view === view) return;
    if (visitDirty || quoteDraft || frequentItemId !== null || frequentText.trim() !== "") {
      if (!(await confirm({ title: "放棄尚未儲存的內容？", description: "目前的新增或修改內容尚未儲存，確定切換？",
        confirmLabel: "放棄內容", confirmTone: "danger" }))) return;
    }
    setVisitDraft(null); setQuoteDraft(null); setFrequentItemId(null); setFrequentText(""); setFrequentAdding(false);
    setRelatedFilter("");
    setRelatedView({ view, mode: "browse" });
  }

  function openRelated(view: RelatedView, create = false) {
    if (busy) return;
    setVisitDraft(null);
    setQuoteDraft(null);
    setFrequentItemId(null);
    setFrequentText("");
    setFrequentAdding(view === "frequent" && create);
    setRelatedFilter("");
    if (view === "visits" && create) setVisitDraft(emptyVisit());
    if (view === "quotes" && create) startQuote();
    setRelatedView({ view, mode: create ? "create" : "browse" });
  }

  async function closeRelated() {
    if (busy) return;
    if (visitDirty || quoteDraft || frequentItemId !== null || frequentText.trim() !== "") {
      if (!(await confirm({
        title: "放棄尚未儲存的內容？",
        description: "目前的新增或修改內容尚未儲存，確定關閉視窗？",
        confirmLabel: "放棄內容", confirmTone: "danger",
      }))) return;
    }
    setVisitDraft(null);
    setQuoteDraft(null);
    setFrequentItemId(null);
    setFrequentText("");
    setFrequentAdding(false);
    setRelatedView(null);
  }

  if (!listReady) return <Loading />;
  const lookupOptions = (rows: readonly { id: number; name: string; isActive: boolean }[]) =>
    rows.map(row => ({ value: String(row.id), label: row.isActive ? row.name : `${row.name}（已停用）` }));
  const regionGroups = REGION_GROUPS.map(group => ({ key: group.code, label: group.label,
    options: lookupOptions(regions.filter(row => row.groupCode === group.code)) }));
  const otherRegions = regions.filter(row => !REGION_GROUPS.some(group => group.code === row.groupCode));
  const lightOf = (light?: string) => (light ?? "GREEN").toLowerCase() as StatusLightTone;
  // 分類、地區、狀態、負責人員合成一個篩選（使用者 2026-12-27：「四個合成一個」）；各類勾選值加前綴區分。
  const tagged = (prefix: string, options: readonly { value: string; label: string }[]) =>
    options.map(option => ({ ...option, value: prefix + option.value }));
  const filterSections: FilterSection[] = [
    { key: "category", label: "分類", groups: [{ key: "all", options: tagged("c:", lookupOptions(categories)) }] },
    { key: "region", label: "地區", groups: [...regionGroups.map(group => ({ ...group, options: tagged("r:", group.options) })),
      { key: "region-other", label: "未分區", options: tagged("r:", lookupOptions(otherRegions)) }] },
    { key: "status", label: "狀態", groups: [{ key: "all", options: [...statuses.map(row => { const label = row.isActive ? row.name : `${row.name}（已停用）`;
      return { value: "s:" + row.id, label, view: <><StatusLight tone={lightOf(row.light)} label={row.name} />{label}</> }; }),
      { value: "s:" + CUSTOMER_ERP_DELETED, label: "ERP 已刪除" }] }] },
    { key: "owner", label: "負責人員", groups: [{ key: "all", options: tagged("o:", (lookups?.owners ?? []).map(row => ({
      value: String(row.id), label: (row.displayName || row.employeeNo || "未命名") + (row.isActive ? "" : "（已停用）") }))) }] },
  ];
  const filterValue = [...categoryFilter.map(v => "c:" + v), ...regionFilter.map(v => "r:" + v),
    ...statusFilter.map(v => "s:" + v), ...ownerFilter.map(v => "o:" + v)];
  const setFilterValue = (values: readonly string[]) => {
    const pick = (prefix: string) => values.filter(v => v.startsWith(prefix)).map(v => v.slice(prefix.length));
    setCategoryFilter(pick("c:")); setRegionFilter(pick("r:")); setStatusFilter(pick("s:")); setOwnerFilter(pick("o:"));
  };
  // 手機放在「返回」列最右邊，不另佔一行。
  const erpMenu = selected?.customerNo ? <ErpMenu busy={refreshing} behind={behind} disabled={busy} items={[{ label: "立即同步", onClick: () => void refreshErp() },
    ...(canViewOrders ? [{ label: "查銷貨銷退單", onClick: () => setOrdersOpen(true) }] : []),
    ...(canViewReceivables ? [{ label: "查未收款", onClick: () => setReceivablesOpen(true) }] : [])]} /> : null;
  return (
    <div className="cy-customer-op">
      {confirmationDialog}
      {selected && (role === "ADMIN" || role === "SUPER_ADMIN") && historyOpen ?
        <Dialog open size="large" title={`修改紀錄 — ${selected.shortName}`}
          onClose={()=>setHistoryOpen(false)}>
          <ChangeLogList role={role} customerId={selected.id}/>
        </Dialog> : null}
      {canViewOrders && selected?.customerNo && ordersOpen ? <ErpPartyOrdersDialog key={selected.id} kind="SALES" code={selected.customerNo} name={selected.shortName} onClose={() => setOrdersOpen(false)} /> : null}
      {canViewReceivables && selected?.customerNo && receivablesOpen ? <CustomerReceivableDialog key={selected.id} code={selected.customerNo} name={selected.shortName} onClose={() => setReceivablesOpen(false)} /> : null}
      {selected && relatedView ? <SidePanel title={`${selected.shortName}　相關紀錄`} width="min(calc(100vw - 24px), 380px)"
        className="cy-customer-related-side" onClose={() => void closeRelated()}>
        <div className="cy-related-toolbar">
          <SegmentedControl<RelatedView> label="相關紀錄" value={relatedView.view} disabled={busy}
            options={[{ value: "visits", label: `拜訪紀錄 ${visits.length}` }, { value: "quotes", label: `報價紀錄 ${quotes.length}` },
              { value: "frequent", label: `常用商品 ${frequentItems.length}` }]}
            onChange={view => void switchRelated(view)} />
          <SearchInput aria-label="搜尋相關紀錄" value={relatedFilter} onChange={setRelatedFilter}
            placeholder={relatedView.view === "visits" ? "搜尋主旨、內容、對象" : "搜尋品號、品名"} />
          <button className="cy-op-button primary compact" type="button" disabled={busy || visitDraft !== null || quoteDraft !== null || frequentAdding}
            onClick={() => {
              if (relatedView.view === "visits") setVisitDraft(emptyVisit());
              if (relatedView.view === "quotes") startQuote();
              if (relatedView.view === "frequent") setFrequentAdding(true);
            }}>＋ {relatedView.view === "visits" ? "新增拜訪" : relatedView.view === "quotes" ? "新增報價" : "新增常用商品"}</button>
        </div>
        {relatedView.view === "visits" ? <VisitsPanel selected={selected} rows={visitsNewestFirst} draft={visitDraft}
          setDraft={setVisitDraft} save={saveVisit} edit={editVisit} remove={removeVisit} busy={busy}
          filter={relatedFilter} onCancel={() => setVisitDraft(null)} /> : null}
        {relatedView.view === "quotes" ? <QuotesPanel customerId={selected.id} rows={quotesNewestFirst} draft={quoteDraft} setDraft={setQuoteDraft}
          save={saveQuote} correct={startQuoteCorrection} busy={busy} filter={relatedFilter} mode="browse"
          onCreated={() => { setQuoteDraft(null); setRelatedEpoch(v => v + 1); setMessage("報價紀錄已儲存。"); }}
          onCancel={() => setQuoteDraft(null)} /> : null}
        {relatedView.view === "frequent" ? <FrequentPanel rows={frequentNewestFirst} itemId={frequentItemId}
          setItemId={setFrequentItemId} freeText={frequentText} setFreeText={setFrequentText}
          add={addFrequentItem} remove={removeFrequent} busy={busy} filter={relatedFilter}
          mode="browse" adding={frequentAdding} onCancel={() => {
            setFrequentAdding(false); setFrequentItemId(null); setFrequentText("");
          }} /> : null}
      </SidePanel> : null}

      <FeedbackBanner message={message} tone={messageTone} />

      <div className="cy-md cy-customer-workspace" data-pane={pane.pane}>
        <section className="cy-op-panel cy-md-list" aria-label="客戶清單">
          <ListTools create={{ label: "＋ 新增客戶", disabled: busy, onClick: () => void startCreate() }}
            search={{ value: query, onChange: setQuery, label: "搜尋客戶", placeholder: "客戶編號、名稱、統編", wait: fallback }}
            count={fallback ? rows.length : list.total} hasMore={fallback && paging.hasMore} loading={loadingList}>
            <FilterMenu sections={filterSections} value={filterValue} onChange={setFilterValue} />
            <CycleButton<"all" | "yes" | "no"> label="客戶代號" value={codeFilter} onChange={setCodeFilter}
              options={[{ value: "all", label: "全部客戶" }, { value: "yes", label: "有客戶代號" }, { value: "no", label: "無客戶代號" }]} />
          </ListTools>
          <div className="cy-op-list cy-customer-result-list">
            {rows.map(customer => {
              const status = lookups?.customerStatuses.find(row => row.id === customer.statusId), region = regions.find(row => row.id === customer.regionId);
              return <ResultRow key={customer.id} lead={customer.customerNo ?? ""} leadKind="customer" {...customerRowName(customer.shortName)} selected={selectedId === customer.id}
                light={status ? { tone: lightOf(status.light), label: status.name } : null} attention={customerNeedsFix(customer)}
                box={region ? shortRegionName(region.name) : null} boxTitle={region?.name}
                status={customer.deleted ? <StatusChip>已刪除</StatusChip> : undefined} category={categories.find(row => row.id === customer.categoryId)?.name}
                onClick={() => void selectCustomer(customer.id)} />;
            })}
            {loadingList && rows.length === 0 ? <Loading /> : null}
            {!loadingList && rows.length === 0 ? <div className="cy-op-empty">沒有符合條件的客戶。</div> : null}
            {fallback ? <LoadMoreRow hasMore={paging.hasMore} loading={paging.loading} onMore={() => void paging.more()} />
              : <LoadMoreRow auto hasMore={list.hasMore} loading={false} onMore={list.more} />}
          </div>
        </section>

        <section className="cy-op-panel cy-md-detail cy-customer-detail-pane">
          <MasterDetailBack trailing={compact && !draft ? erpMenu : undefined} label="客戶清單" onBack={() => void backToList()} disabled={busy} />
          {editing && draft ? (
            <form onKeyDown={enterAdvancesFields} className="cy-op-form cy-customer-sheet-form" onSubmit={(event) => void saveCustomer(event)}>
              <div className="cy-record-header cy-edit-header">
                <div className="cy-customer-edit-title"><h2>{creating ? "新增客戶" : `修改 ${selected?.shortName ?? "客戶"}`}</h2>
                  {/* 客戶狀態 is chosen from its pill in the header (user 2026-11-03). */}
                  <StatusPicker statuses={lookups?.customerStatuses ?? []} value={draft.customerStatusId} disabled={busy} required
                    onChange={customerStatusId => patchDraft({ customerStatusId })} /></div>
                {compact?<ActionBar><button type="button" className="cy-op-button" disabled={busy} onClick={() => void cancelEdit()}>取消</button>
                  <button className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>{creating ? "建立客戶" : "儲存修改"}</button></ActionBar>
                  :<div className="cy-record-actions"><button type="button" className="cy-op-button" disabled={busy} onClick={() => void cancelEdit()}>取消</button>
                  <button className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>{creating ? "建立客戶" : "儲存修改"}</button></div>}
              </div>
              <CustomerSheet draft={draft} editing busy={busy} lookups={lookups}
                erp={!creating && selected?.erpSyncedAt ? selected.erpProfile : null}
                patch={patchDraft} insertRow={insertRow} removeRow={removeRow} patchRow={patchRow} />
            </form>
          ) : loadingDetail && selected?.id !== selectedId ? <Loading /> : selected ? (
            <div>
              {/* 跟商品頁同一個樣子（使用者 2026-12-27）：一行「客戶代號｜客戶簡稱（客戶全稱）」、ERP 同步時間，右邊 ERP操作／修改網站欄位；修改紀錄在最下方。 */}
              <div className="cy-record-header">
                <div>
                  <h2 className="cy-item-title"><span className="cy-item-title-text">{selected.customerNo ? selected.customerNo + "｜" : ""}<CustomerName name={selected.shortName} />{selected.fullName ? `（${selected.fullName}）` : ""}</span>
                    {selected.status ? <StatusPill status={lookups?.customerStatuses.find(row => row.id === selected.status?.id) ?? selected.status} /> : null}
                    {selected.erpMissingSince ? <StatusChip>ERP 已刪除</StatusChip> : null}
                    {selected.erpSyncedAt ? <small className="cy-nowrap">ERP 同步 {formatDateTime(selected.erpSyncedAt)}</small> : null}</h2>
                </div>
                <RecordActions
                  erp={compact ? null : erpMenu}>
                  {compact ? null : <button type="button" className="cy-op-button primary" disabled={busy || refreshing} onClick={startEdit}>修改網站欄位</button>}
                </RecordActions>
              </div>
              {compact?<ActionBar><button type="button" className="cy-op-button primary" disabled={busy || refreshing} onClick={startEdit}>修改網站欄位</button></ActionBar>:null}

              {selected.notes.some(row => row.isImportant) ? <div className="cy-customer-alert" role="note">
                <strong>重要備註</strong>
                {selected.notes.filter(row => row.isImportant).map((row, index) => <span key={row.id}>{index + 1}. {row.content}</span>)}
              </div> : null}

              <CustomerSheet draft={draftFromDetail(selected)} editing={false} busy={busy} lookups={lookups}
                erp={selected.erpSyncedAt ? selected.erpProfile : null}
                ownerLabel={selected.ownerEmployee ? formatPerson(selected.ownerEmployee) : ""}
                patch={() => undefined} insertRow={() => undefined} removeRow={() => undefined} patchRow={() => undefined} />

              <section className="cy-customer-cards" aria-label="客戶相關紀錄">
                <RelatedTable title="拜訪紀錄" count={visits.length} onViewAll={() => openRelated("visits")} disabled={busy}
                  columns={[{ label: "日期", width: "4.4em" }, { label: "聯絡人", width: "4.8em" }, { label: "主旨" }]}
                  rows={visitsNewestFirst.slice(0, 5).map(row => ({ key: row.id, cells: [shortDate(row.visitDate),
                    row.personSnapshot ?? selected.contacts.find(c => c.id === row.contactId)?.name ?? "", row.subject || row.content || ""] }))} />
                <RelatedTable title="報價紀錄" count={quotes.length} onViewAll={() => openRelated("quotes")} disabled={busy}
                  columns={[{ label: "日期", width: "4.4em" }, { label: "商品" }, { label: "價格", width: "8.5em" }]}
                  rows={quotesNewestFirst.slice(0, 5).map(row => ({ key: row.id, cells: [shortDate(row.quoteDate),
                    formatItem(row.itemNoSnapshot, row.itemNameSnapshot),
                    <>{row.priceBreaks.map(tier => <span key={tier.id} className="cy-customer-price-line">{tier.quantity}{tier.unit} ${tier.unitPrice}</span>)}</>] }))} />
                <RelatedTable title="常用商品" count={frequentItems.length} onViewAll={() => openRelated("frequent")} disabled={busy}
                  columns={[{ label: "品號", width: "5.6em" }, { label: "品名" }]}
                  rows={frequentNewestFirst.slice(0, 5).map(row => ({ key: row.id, cells: [row.item?.itemNo ?? "—",
                    row.item?.name ?? row.customItemName ?? ""] }))} />
              </section>
              {/* 最後修改 sits under the record cards (user 2026-11-03). */}
              <RecordMeta onHistory={role !== "USER" ? () => setHistoryOpen(true) : undefined} disabled={busy}>最後修改：{formatDateTime(selected.updatedAt)}{selected.updatedBy ? ` · ${formatPerson(selected.updatedBy)}` : ""}</RecordMeta>
            </div>
          ) : <MasterDetailEmpty title="尚未選擇客戶" loading={loadingDetail} />}
        </section>
      </div>
    </div>
  );
}


type RowList = "phones" | "faxes" | "contacts" | "addresses" | "notes" | "profileNotes" | "prospectItems";

/** Customer master record as one sheet; the same layout views and edits (PROJECT_RULES §5). */
/** Width shared by 統一編號, 付款條件 and 發票開立. */
const TAIL = "13em";

/**
 * 有 ERP 資料的客戶（V0.34.26，使用者 2026-12-27）：由 ERP 來的欄位不能改，與伺服器 erpLockedProfile 同一套規則；
 * 網站自己的欄位以右上角小藍三角標示可改（比照商品），不另設標題。
 */
/**
 * 沒有分類、地區或負責人員的客戶在清單名稱前標「待補」（使用者 2026-12-27），每次都用目前的值算，補上後就不再標。
 * ERP 業務人員是 888、WEB02 這類對不到網站成員的代號時，負責業務本來就空白，不算缺。
 */
function customerNeedsFix(customer: CustomerListRow) {
  return customer.categoryId === null || customer.regionId === null || (customer.ownerId === null && !customer.hasSalesperson);
}

/** ERP 選項的顯示字：「1:內含」「1.自然人」→「內含」「自然人」。 */
const withoutErpCode = (value: string) => value.replace(/^\d+[.:：]\s*(?=\D)/, "");

function erpLocks(profile: ErpCustomerProfile | null | undefined) {
  // 分類、地區、負責部門、負責業務一律照 ERP，ERP 空白也不能在網站填（使用者 2026-12-27：「ERP有同步就不能自己填」），到 ERP 補後下次同步帶進來。
  return profile ? { category: true, region: true, department: true, owner: true } : null;
}

function CustomerSheet({ draft, editing, busy, lookups, ownerLabel = "", erp = null, patch, insertRow, removeRow, patchRow }: {
  draft: CustomerDraft;
  editing: boolean;
  /** 已由 ERP 同步的客戶；null＝網站自建（全部可改）。 */
  erp?: ErpCustomerProfile | null;
  busy: boolean;
  lookups: CustomerModuleLookups | null;
  ownerLabel?: string;
  patch: (patch: Partial<CustomerDraft>) => void;
  insertRow: (list: RowList, after: number) => void;
  removeRow: (list: RowList, index: number) => void;
  patchRow: <K extends RowList>(list: K, index: number, patch: Partial<CustomerDraft[K][number]>) => void;
}) {
  const input = "cy-sheet-input", mono = "cy-sheet-input mono";
  const locks = erpLocks(erp), site = locks != null;
  // ERP 客戶：鎖住的欄位拿掉輸入框（修改時照樣顯示值），網站欄位加小藍三角。
  const lock = <T extends { edit?: unknown; editable?: boolean; required?: boolean }>(cell: T, locked: boolean): T =>
    !site ? cell : locked ? { ...cell, edit: undefined, required: false } : { ...cell, editable: true };
  const erpText = (field: ErpCustomerFieldName) => erp?.fields[field] ?? "";
  // 網站原有的電話、地址、聯絡人同步後照樣保留（ERP 不會刪或蓋過）；看資料時與 ERP 同一筆的不重複顯示，修改時全部列出。
  const sameAsErp = erp && !editing ? erpDuplicates(erp) : null;
  const shown = <T,>(rows: T[], dup: (row: T) => boolean) => sameAsErp ? rows.filter(row => !dup(row)) : rows;
  const fixed = erp ? erpRows(erp) : null;
  const name = (rows: readonly { id: number; name: string; isActive: boolean }[] | undefined, id: number | null) =>
    rows?.find(row => row.id === id)?.name ?? "";
  type Option = { id: number; name: string; isActive: boolean; light?: string };
  const select = (rows: readonly Option[] | undefined, value: number | null,
    onChange: (id: number | null) => void, empty = "未設定", text: (row: Option) => string = row => row.name) =>
    <select className={input} value={value ?? ""} disabled={busy} onChange={event => onChange(event.target.value ? Number(event.target.value) : null)}>
      <option value="">{empty}</option>
      {(rows ?? []).filter(row => row.isActive || row.id === value).map(row => <option key={row.id} value={row.id}>{text(row)}</option>)}
    </select>;
  const owners = lookups?.owners ?? [];
  const ownerName = (id: number | null) => {
    const owner = owners.find(row => row.id === id);
    return owner ? [owner.employeeNo, owner.displayName].filter(Boolean).join(" ") : ownerLabel;
  };
  // Phones take a 分機 column while editing (shared phoneEntryColumns); faxes have no extension.
  const phoneColumns = (label: string, width: string, list: "phones" | "faxes"): RowColumn<PhoneDraft>[] => [
    ...phoneEntryColumns<PhoneDraft>({ label, width: editing && list === "phones" ? "10em" : width, editing, busy, className: mono,
      extension: list === "phones", get: row => row.entry, set: (index, entry) => patchRow(list, index, { entry }) }),
    { label: "備註", view: row => row.note,
      edit: (row, index) => <input className={input} value={row.note} maxLength={240} disabled={busy}
        onChange={event => patchRow(list, index, { note: event.target.value })} /> },
  ];
  /** ERP 的唯讀欄位；「1:內含」這類選項代號不顯示。 */
  const erpCell = (label: string, field: ErpCustomerFieldName): SheetCell => ({ label, view: withoutErpCode(erpText(field)) });
  /** ERP 客戶在名稱前附 ERP 編號（使用者 2026-12-30）：「34 高雄市」；還沒取名、名稱就是編號時只寫一次。 */
  const withErpNo = (field: ErpCustomerFieldName, label: string) => {
    const no = site ? erpText(field) : "";
    return no && no !== label ? [no, label].filter(Boolean).join(" ") : label;
  };
  const owned: SheetCell[] = [
    lock({ label: "分類（型態）", required: true, view: withErpNo("型態別", name(lookups?.customerCategories, draft.customerCategoryId) || erpText("型態簡稱")),
      edit: select(lookups?.customerCategories, draft.customerCategoryId, customerCategoryId => patch({ customerCategoryId }), "請選擇") }, locks?.category ?? false),
    lock({ label: "地區（通路）", required: true, view: withErpNo("通路別", name(lookups?.regions, draft.regionId) || erpText("通路簡稱")),
      edit: <select className={input} value={draft.regionId ?? ""} disabled={busy}
        onChange={event => patch({ regionId: event.target.value ? Number(event.target.value) : null })}>
        <option value="">請選擇</option>
        {REGION_GROUPS.map(group => <optgroup key={group.code} label={group.label}>
          {(lookups?.regions ?? []).filter(row => row.groupCode === group.code && (row.isActive || row.id === draft.regionId))
            .map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </optgroup>)}
      </select> }, locks?.region ?? false),
    lock({ label: "負責部門", view: withErpNo("部門別", name(lookups?.departments, draft.ownerDepartmentId)),
      edit: select(lookups?.departments, draft.ownerDepartmentId, ownerDepartmentId => patch({ ownerDepartmentId })) }, locks?.department ?? false),
    lock({ label: "負責業務", view: ownerName(draft.ownerEmployeeId) || lookups?.erpSalespeople[erpText("業務人員").toUpperCase()] || erpText("業務人員"),
      edit: <select className={input} value={draft.ownerEmployeeId ?? ""} disabled={busy}
        onChange={event => patch({ ownerEmployeeId: event.target.value ? Number(event.target.value) : null })}>
        <option value="">未設定</option>
        {owners.filter(row => row.isActive || row.id === draft.ownerEmployeeId).map(row =>
          <option key={row.id} value={row.id}>{[row.employeeNo, row.displayName].filter(Boolean).join(" ")}</option>)}
      </select> }, locks?.owner ?? false),
  ];
  const terms: SheetCell[] = [
    // ERP 客戶的付款條件、發票聯數照 ERP 顯示且不能改；ERP 沒填才用網站的。
    lock({ label: "付款條件", view: (site && erpText("付款條件")) ? [erpText("付款條件"), erpText("付款條件名稱")].filter(Boolean).join(" ") : draft.paymentTerms,
      edit: <PresetTextInput className={input} presets={PAYMENT_TERMS_PRESETS} value={draft.paymentTerms} disabled={busy}
        maxLength={CUSTOMER_LIMITS.termsLength} onChange={paymentTerms => patch({ paymentTerms })} /> }, Boolean(erpText("付款條件"))),
    lock({ label: "發票開立", view: (site && erpText("發票聯數")) ? withoutErpCode(erpText("發票聯數")) : draft.invoiceType,
      edit: <PresetTextInput className={input} presets={INVOICE_TYPE_PRESETS} value={draft.invoiceType} disabled={busy}
        maxLength={CUSTOMER_LIMITS.termsLength} onChange={invoiceType => patch({ invoiceType })} /> }, Boolean(erpText("發票聯數"))),
  ];
  return <div className="cy-customer-sheet">
    <section aria-label="基本資料">
    {/* 跟商品頁一樣（使用者 2026-12-27）：「基本資料」標題，右邊「▲ 可在網站修改」。 */}
    <div className="cy-item-section-head"><h3 className="cy-item-section-title">基本資料</h3>{site && !editing ? <span className="cy-item-editable-legend">▲ 可在網站修改</span> : null}</div>
    <RecordSheet label="客戶基本資料" editing={editing} rows={[
      // 客戶狀態 is a pill in the header (user 2026-11-03); 統一編號 lines up with 發票開立 below it and
      // 客戶全稱 ends where 付款條件 ends.
      { columns: `9.5em 12em minmax(0,1fr) ${TAIL}${site ? " 9em" : ""}`, cells: [
        lock({ label: "客戶編號", mono: true, view: draft.customerNo,
          edit: <input className={mono} value={draft.customerNo} disabled={busy} maxLength={CUSTOMER_LIMITS.customerNo}
            pattern="[A-Za-z0-9]+" onChange={event => patch({ customerNo: event.target.value.replace(/[^A-Za-z0-9]/g, "") })} /> }, true),
        lock({ label: "客戶簡稱", required: true, view: draft.shortName,
          edit: <input className={input} value={draft.shortName} disabled={busy} maxLength={CUSTOMER_LIMITS.shortName}
            onChange={event => patch({ shortName: event.target.value })} /> }, true),
        lock({ label: "客戶全稱", required: true, view: draft.fullName,
          edit: <input className={input} value={draft.fullName} disabled={busy} maxLength={240}
            onChange={event => patch({ fullName: event.target.value })} /> }, true),
        lock({ label: "統一編號", mono: true, view: draft.taxId,
          edit: <input className={mono} inputMode="numeric" value={draft.taxId} disabled={busy} maxLength={8} pattern="[0-9]{8}"
            onChange={event => patch({ taxId: event.target.value.replace(/\D/g, "") })} /> }, true),
        ...(site ? [erpCell("法人別", "客戶分類")] : []),
      ] },
      // ERP 客戶（使用者 2026-12-30）：歸屬一列，交易條件兩列，各四格對齊；網站自建的客戶沒有 ERP 欄位，維持一列六格。
      { columns: site ? "repeat(4,minmax(0,1fr))" : `repeat(4, minmax(0,1fr)) ${TAIL} ${TAIL}`, cells: [...owned, ...(site ? [] : terms)] },
      ...(site ? [{ columns: "repeat(4,minmax(0,1fr))", cells: [...terms, erpCell("課稅別", "課稅別"), erpCell("交易幣別", "交易幣別")] },
        { columns: "repeat(4,minmax(0,1fr))", cells: [erpCell("單據發送方式", "單據發送方式"), erpCell("預計收款日（結帳後）", "預計收款日 結帳後"),
          erpCell("資金實現日（收款後）", "資金實現日 收款後"), erpCell("收入遞延天數", "收入遞延天數")] }] : []),
    ]} />
    </section>
    {erp ? <ErpCustomerSection profile={erp} /> : null}

    <div className={"cy-customer-phonefax" + (editing ? " editing" : "")}>
      <RecordRows title="聯絡電話" className={site ? "cy-customer-ed-rows" : ""} editing={editing} busy={busy} columns={phoneColumns("電話", "14.5em", "phones")}
        fixedRows={fixed?.phones} rows={shown(draft.phones, row => sameAsErp!.phone(row.entry))} rowKey={(row, index) => row.id ?? `n${index}`}
        onInsert={after => insertRow("phones", after)} onRemove={index => removeRow("phones", index)} />
      <RecordRows title="傳真" className={site ? "cy-customer-ed-rows" : ""} editing={editing} busy={busy} columns={phoneColumns("傳真", "9.6em", "faxes")}
        fixedRows={fixed?.faxes} rows={shown(draft.faxes, row => sameAsErp!.fax(row.entry))} rowKey={(row, index) => row.id ?? `n${index}`}
        onInsert={after => insertRow("faxes", after)} onRemove={index => removeRow("faxes", index)} />
    </div>

    <RecordRows<CustomerContactInput> title="聯絡人" className={site ? "cy-customer-ed-rows" : ""} editing={editing} busy={busy}
      fixedRows={fixed?.contacts} rows={shown(draft.contacts, row => sameAsErp!.contact(row.name ?? "", row.phone ?? "", row.mobile ?? ""))}
      rowKey={(row, index) => row.id ?? `n${index}`}
      onInsert={after => insertRow("contacts", after)} onRemove={index => removeRow("contacts", index)} columns={[
        { label: "姓名", width: "6.5em", phone: "flex", view: row => row.name,
          edit: (row, index) => <input className={input} value={row.name ?? ""} maxLength={120} disabled={busy}
            onChange={event => patchRow("contacts", index, { name: event.target.value })} /> },
        { label: "部門", width: "7em", phone: "detail", view: row => row.departmentName,
          edit: (row, index) => <input className={input} value={row.departmentName ?? ""} maxLength={120} disabled={busy}
            onChange={event => patchRow("contacts", index, { departmentName: event.target.value })} /> },
        { label: "職稱", width: "7em", phone: "detail", view: row => row.title,
          edit: (row, index) => <input className={input} value={row.title ?? ""} maxLength={120} disabled={busy}
            onChange={event => patchRow("contacts", index, { title: event.target.value })} /> },
        ...phoneEntryColumns<CustomerContactInput>({ label: "電話", phone: 100, width: editing ? "9.5em" : "13em", extensionWidth: "4.5em", editing, busy,
          className: mono, get: row => row.phone ?? "", set: (index, phone) => patchRow("contacts", index, { phone: phone || null }) }),
        ...phoneEntryColumns<CustomerContactInput>({ label: "手機", phone: 94, width: "8.5em", editing, busy, className: mono, extension: false,
          get: row => row.mobile ?? "", set: (index, mobile) => patchRow("contacts", index, { mobile: mobile || null }) }),
        { label: "備註", phone: "detail", view: row => row.note,
          edit: (row, index) => <input className={input} value={row.note ?? ""} maxLength={240} disabled={busy}
            onChange={event => patchRow("contacts", index, { note: event.target.value })} /> },
      ]} />

    <RecordRows<AddressDraft> title="地址" className={site ? "cy-customer-ed-rows" : ""} editing={editing} busy={busy}
      fixedRows={fixed?.addresses} rows={shown(draft.addresses, row => sameAsErp!.address(row.address))}
      rowKey={(row, index) => row.id ?? `n${index}`}
      onInsert={after => insertRow("addresses", after)} onRemove={index => removeRow("addresses", index)} columns={[
        { label: "郵遞區號", width: "6.5em", mono: true, view: row => row.postalCode,
          edit: (row, index) => <input className={mono} inputMode="numeric" value={row.postalCode} maxLength={6} pattern="[0-9]{3}([0-9]{3})?" disabled={busy}
            onChange={event => patchRow("addresses", index, { postalCode: event.target.value.replace(/\D/g, ""), postalAuto: false })} /> },
        { label: "地址", view: row => row.address,
          edit: (row, index) => <input className={input} value={row.address} maxLength={500} disabled={busy}
            onChange={event => {
              const address = event.target.value, auto = row.postalAuto || !row.postalCode;
              patchRow("addresses", index, auto ? { address, postalCode: postalCodeForAddress(address) ?? "", postalAuto: true } : { address });
            }} /> },
        { label: "備註", width: "24%", view: row => row.note,
          edit: (row, index) => <input className={input} value={row.note} maxLength={240} disabled={busy}
            onChange={event => patchRow("addresses", index, { note: event.target.value })} /> },
      ]} />

    {/* 備註 (user 2026-11-03): ★ marks an important note, shown at the top of the record and first here. */}
    <RecordRows<NoteDraft> title="備註" className={site ? "cy-customer-ed-rows" : ""} editing={editing} busy={busy} rows={draft.notes} max={CUSTOMER_LIMITS.notes} hideWhenEmpty
      rowKey={(row, index) => row.id ?? `n${index}`}
      onInsert={after => insertRow("notes", after)} onRemove={index => removeRow("notes", index)} columns={[
        { label: "重要", width: "4em", view: row => row.isImportant ? <span className="cy-note-star on" aria-label="重要">★</span> : "",
          edit: (row, index) => <button type="button" className={"cy-note-star" + (row.isImportant ? " on" : "")} disabled={busy}
            aria-pressed={row.isImportant} aria-label={row.isImportant ? "取消重要" : "標為重要"}
            onClick={() => patchRow("notes", index, { isImportant: !row.isImportant })}>{row.isImportant ? "★" : "☆"}</button> },
        { label: "備註", view: row => row.content,
          edit: (row, index) => <input className={input} value={row.content} maxLength={CUSTOMER_LIMITS.noteLength} disabled={busy}
            onChange={event => patchRow("notes", index, { content: event.target.value })} /> },
      ]} />

    {/* 客戶描述 and 潛在銷售品項 (user 2026-11-04): what the clinic is like and what we could sell them. */}
    <RecordRows<ProfileNoteDraft> title="客戶描述" className={site ? "cy-customer-ed-rows" : ""} editing={editing} busy={busy} rows={draft.profileNotes} max={BUSINESS_PROFILE_LIMITS.rows}
      rowKey={(_row, index) => `p${index}`}
      onInsert={after => insertRow("profileNotes", after)} onRemove={index => removeRow("profileNotes", index)} columns={[
        { label: "類別", width: "7.5em", view: row => PROFILE_NOTE_CATEGORIES.find(c => c.code === row.category)?.label ?? "",
          edit: (row, index) => <select className={input} value={row.category} disabled={busy}
            onChange={event => patchRow("profileNotes", index, { category: event.target.value as ProfileNoteCategory })}>
            {PROFILE_NOTE_CATEGORIES.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}</select> },
        { label: "描述", view: row => row.content,
          edit: (row, index) => <input className={input} value={row.content} maxLength={BUSINESS_PROFILE_LIMITS.content} disabled={busy}
            onChange={event => patchRow("profileNotes", index, { content: event.target.value })} /> },
      ]} />
    <RecordRows<ProspectDraft> title="潛在銷售品項" className={site ? "cy-customer-ed-rows" : ""} editing={editing} busy={busy} rows={draft.prospectItems} max={BUSINESS_PROFILE_LIMITS.rows}
      rowKey={(_row, index) => `s${index}`}
      onInsert={after => insertRow("prospectItems", after)} onRemove={index => removeRow("prospectItems", index)} columns={[
        { label: "品項", view: row => row.item ? formatItem(row.item.itemNo, row.item.name) : row.text,
          edit: (row, index) => <ItemOrTextInput className={input} item={row.item} text={row.text} disabled={busy}
            onChange={(item, text) => patchRow("prospectItems", index, { item, text })} /> },
        { label: "現況", width: "7.5em", view: row => PROSPECT_STAGES.find(c => c.code === row.stage)?.label ?? "",
          edit: (row, index) => <select className={input} value={row.stage} disabled={busy}
            onChange={event => patchRow("prospectItems", index, { stage: event.target.value as ProspectStage | "" })}>
            <option value="">未設定</option>{PROSPECT_STAGES.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}</select> },
        { label: "目前使用品牌", width: "9em", view: row => row.brand,
          edit: (row, index) => <input className={input} value={row.brand} maxLength={BUSINESS_PROFILE_LIMITS.brand} disabled={busy}
            onChange={event => patchRow("prospectItems", index, { brand: event.target.value })} /> },
        { label: "備註", width: "28%", view: row => row.note,
          edit: (row, index) => <input className={input} value={row.note} maxLength={BUSINESS_PROFILE_LIMITS.note} disabled={busy}
            onChange={event => patchRow("prospectItems", index, { note: event.target.value })} /> },
      ]} />
  </div>;
}

/** 與 ERP 同一支電話、同一個地址、同一位聯絡人的網站資料（同步時會刪掉電話與地址；之前先在看資料時藏起來）。 */
function erpDuplicates(profile: ErpCustomerProfile) {
  const keys = erpCustomerContactKeys(profile);
  const phone = (entry: string) => keys.phones.has(customerPhoneKey(entry));
  return { phone, fax: (entry: string) => keys.faxes.has(customerPhoneKey(entry)), address: (text: string) => keys.addresses.has(customerAddressKey(text)),
    contact: (name: string, tel: string, mobile: string) => keys.names.has(name.trim()) && (!tel || phone(tel)) && (!mobile || phone(mobile)) };
}

/**
 * ERP 的電話、傳真、聯絡人、地址固定排在各表第一筆，不能改；網站填的排在後面（使用者 2026-12-27）。
 * 這些列只用來顯示，不會存回網站。
 */
function erpRows(profile: ErpCustomerProfile) {
  const f = (field: ErpCustomerFieldName) => profile.fields[field] ?? "";
  const phones: PhoneDraft[] = [["TEL_NO", "ERP 電話"], ["行動電話", "ERP 行動電話"]]
    .filter(([field]) => f(field as ErpCustomerFieldName)).map(([field, note]) => ({ entry: f(field as ErpCustomerFieldName), note }));
  const faxes: PhoneDraft[] = f("FAX NO") ? [{ entry: f("FAX NO"), note: "ERP 傳真" }] : [];
  const contacts: CustomerContactInput[] = [];
  if (f("負責人")) contacts.push({ name: f("負責人"), title: "負責人", note: "ERP", sortOrder: 0, isActive: true });
  if (f("連絡人")) contacts.push({ name: f("連絡人"), title: "連絡人", note: ["ERP", f("E-Mail")].filter(Boolean).join(" "), sortOrder: 0, isActive: true });
  const addresses: AddressDraft[] = ERP_CUSTOMER_ADDRESS_KINDS.map(kind => ({ kind, ...erpCustomerAddress(profile, kind) }))
    .filter(row => row.address).map(row => ({ postalCode: row.postalCode, postalAuto: false, address: row.address, note: `ERP ${row.kind}地址` }));
  return { phones, faxes, contacts, addresses };
}

/** 已在上面網站欄位或各表第一筆顯示的 ERP 欄位。 */
const ERP_SHOWN_IN_SHEET = new Set<string>(["客戶代號", "客戶簡稱", "客戶全名", "統一編號", "型態別", "通路別", "業務人員", "付款條件", "付款條件名稱",
  "發票聯數", "型態簡稱", "通路簡稱", "部門別", "客戶分類", "交易幣別", "課稅別", "單據發送方式", "預計收款日 結帳後", "資金實現日 收款後", "收入遞延天數",
  "負責人", "連絡人", "TEL_NO", "行動電話", "FAX NO", "E-Mail",
  ...ERP_CUSTOMER_ADDRESS_KINDS.flatMap(kind => [`${kind}郵遞區號`, `${kind}地址(一)`, `${kind}地址(二)`])]);
const ERP_TEXT_FIELDS: readonly ErpCustomerFieldName[] = ["客戶描述", "備註"];

/** 「其他 ERP 欄位」的分組（使用者 2026-12-27：一個一列太鬆散，要密集化，比照商品的「更多 ERP 資料」）。 */
const ERP_MORE_GROUPS: readonly { title: string; fields: readonly ErpCustomerFieldName[] }[] = [
  { title: "付款・發票・稅務", fields: ["交易條件", "交易條件簡稱", "價格條件", "原付款條件", "取價順序", "折扣率", "結帳日期 每月", "付款銀行", "銀行帳號",
    "帳款科目", "帳款科目名稱", "票據科目", "票據科目名稱"] },
  { title: "信用額度", fields: ["信用額度依總公司控管", "信用額度管制", "信用額度", "訂單信用查核方式", "銷貨信用查核方式", "暫出單信用查核方式",
    "未兌現應收票據比率", "應收帳款比率", "未結帳銷貨金額比率", "未出貨訂單金額比率", "未歸還暫出金額比率"] },
  { title: "總店與管理", fields: ["總店號", "總公司請款", "發票號碼依總公司控管", "分店數", "客戶核准日"] },
  { title: "運輸・報關", fields: ["運輸方式", "品牌", "目的地", "海運港口", "空運機場", "海運公司", "海運公司簡稱", "空運公司", "空運公司簡稱",
    "代理商", "代理商簡稱", "報關行", "報關行簡稱", "驗貨公司", "驗貨公司簡稱", "佣金比率", "其它比率", "保險費率"] },
  { title: "加值中心・電子發票", fields: ["加值中心代號", "加值中心名稱", "發票寄送E-MAIL", "上傳類型", "使用加值中心寄送發票功能", "賣方開立折讓單",
    "B2B列印電子發票類別(開立)", "B2B電子發票憑證列印格式(銷貨單)", "B2B電子發票憑證列印格式(結帳單)", "B2B折讓證明單憑證列印格式(銷退單)",
    "B2B折讓證明單憑證列印格式(結帳單)", "發票單價上傳依據", "列印客戶品號", "B2B列印電子發票類別(銷退/折讓)", "機關團體", "買受人簽署適用零稅率註記"] },
];

/**
 * ERP 的客戶描述與備註照 ERP 顯示（不能改）；其餘大多空白的 ERP 欄位收在「其他 ERP 欄位」，需要才展開（使用者 2026-12-27）。
 * 展開後跟商品的「更多 ERP 資料」同一個樣子：分組、一列四格；只列有值的欄位，長的字佔兩格。
 */
function ErpCustomerSection({ profile }: { profile: ErpCustomerProfile }) {
  const value = (field: ErpCustomerFieldName) => profile.fields[field] ?? "";
  const label = (field: ErpCustomerFieldName) => ERP_CUSTOMER_LABELS[field] ?? field;
  const texts = ERP_TEXT_FIELDS.filter(field => value(field));
  const filled = (fields: readonly ErpCustomerFieldName[]) =>
    fields.filter(field => !ERP_SHOWN_IN_SHEET.has(field) && !ERP_TEXT_FIELDS.includes(field) && value(field));
  const grouped = new Set(ERP_MORE_GROUPS.flatMap(group => group.fields));
  const groups = [...ERP_MORE_GROUPS, { title: "其他", fields: ERP_CUSTOMER_SYNC_FIELDS.filter(field => !grouped.has(field)) }]
    .map(group => ({ title: group.title, fields: filled(group.fields) })).filter(group => group.fields.length);
  const count = groups.reduce((total, group) => total + group.fields.length, 0);
  const rows = (fields: readonly ErpCustomerFieldName[]) => packSheetRows(fields.map(field => ({ label: label(field), view: value(field) })));
  if (!texts.length && !count) return null;
  return <section className="cy-customer-erp" aria-label="ERP 資料">
    {texts.map(field => <div key={field} className="cy-customer-erp-rows"><h3 className="cy-item-section-title">ERP {label(field)}</h3>
      <p className="cy-customer-erp-text">{value(field)}</p></div>)}
    {count ? <details className="cy-item-erp-more"><summary>其他 ERP 欄位（{count}）</summary>
      {groups.map(group => <section className="cy-item-erp-group" key={group.title}>
        <h3>{group.title}</h3><RecordSheet label={group.title} editing={false} rows={rows(group.fields)} />
      </section>)}
    </details> : null}
  </section>;
}

/**
 * 潛在銷售品項's item cell: typing offers our items (pick one to link it), anything else is kept as
 * a typed name. A native datalist keeps the cell a plain input.
 */
function ItemOrTextInput({ item, text, onChange, className, disabled }: {
  item: ProspectDraft["item"]; text: string; className: string; disabled: boolean;
  onChange: (item: ProspectDraft["item"], text: string) => void;
}) {
  const [options, setOptions] = useState<readonly CustomerItemOption[]>([]);
  const listId = useId();
  const value = item ? formatItem(item.itemNo, item.name) : text;
  useEffect(() => {
    const query = text.trim();
    if (item || query.length < 1) return;
    let active = true;
    const timer = window.setTimeout(() => { void searchCustomerItemOptions(query, 20).then(rows => { if (active && Array.isArray(rows)) setOptions(rows); }).catch(() => undefined); }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [text, item]);
  return <>
    <input className={className} list={listId} value={value} maxLength={BUSINESS_PROFILE_LIMITS.itemName} disabled={disabled}
      placeholder="輸入品號或品名" onChange={event => {
        const typed = event.target.value;
        const match = options.find(row => formatItem(row.itemNo, row.name) === typed);
        onChange(match ? { id: match.id, itemNo: match.itemNo, name: match.name } : null, match ? "" : typed);
      }} />
    <datalist id={listId}>{options.map(row => <option key={row.id} value={formatItem(row.itemNo, row.name)} />)}</datalist>
  </>;
}

function shortDate(value: string): string {
  return formatDate(value).slice(5);
}

/** A related-record card: the newest rows as a small table, 查看全部 opens the side panel. */
function RelatedTable({ title, count, columns, rows, onViewAll, disabled }: {
  title: string;
  count: number;
  columns: { label: string; width?: string }[];
  rows: { key: number; cells: React.ReactNode[] }[];
  onViewAll: () => void;
  disabled: boolean;
}) {
  return <section className="cy-customer-card" aria-label={title}>
    <header><h3>{title} <span>{count}</span></h3>
      <button type="button" className="cy-op-button mini soft cy-header-action" disabled={disabled} onClick={onViewAll}>查看全部 ›</button></header>
    {rows.length ? <table className="cy-customer-card-table">
      <colgroup>{columns.map(column => <col key={column.label} style={column.width ? { width: column.width } : undefined} />)}</colgroup>
      <thead><tr>{columns.map(column => <th key={column.label} scope="col">{column.label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.key}>{row.cells.map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody>
    </table> : <p className="cy-op-empty">尚無{title}。</p>}
  </section>;
}

function VisitsPanel({ selected, rows, draft, setDraft, save, edit, remove, busy, filter, onCancel }: {
  selected: CustomerDetail;
  rows: readonly CustomerVisitRecord[];
  draft: VisitDraft | null;
  setDraft: (value: VisitDraft | null) => void;
  save: (event: FormEvent) => void;
  edit: (visit: CustomerVisitRecord) => void;
  remove: (visit: CustomerVisitRecord) => void;
  busy: boolean;
  filter: string;
  onCancel: () => void;
}) {
  const contacts = selected.contacts.filter(row => row.isActive);
  const who = (visit: CustomerVisitRecord) => visit.personSnapshot ?? contacts.find(row => row.id === visit.contactId)?.name ?? "";
  const q = filter.trim().toLowerCase();
  const visible = rows.filter(visit => !q || [visit.subject, visit.content, who(visit)].some(text => text?.toLowerCase().includes(q)));
  const input = "cy-sheet-input";
  return <div className="cy-customer-related-content">
    {draft ? <form onKeyDown={enterAdvancesFields} className="cy-customer-related-form" onSubmit={save}>
      <RecordSheet label="拜訪紀錄" editing rows={[
        // 拜訪對象 is typed; the contact picker was dropped (user 2026-11-04). An older visit linked to a
        // contact keeps that link until its 拜訪對象 is edited.
        { columns: "9.5em minmax(0,1fr)", cells: [
          { label: "日期", required: true, view: draft.visitDate,
            edit: <DateInput density="regular" className={input} max="9999-12-31" value={draft.visitDate} disabled={busy}
              onChange={visitDate => setDraft({ ...draft, visitDate })} /> },
          { label: "拜訪對象", view: "", edit: <input className={input} maxLength={200} disabled={busy}
            value={draft.contactId != null && !draft.personSnapshot ? contacts.find(row => row.id === draft.contactId)?.name ?? "" : draft.personSnapshot}
            onChange={event => setDraft({ ...draft, contactId: null, personSnapshot: event.target.value })} /> },
        ] },
        { columns: "minmax(0,1fr)", cells: [{ label: "主旨", required: true, view: "",
          edit: <input className={input} value={draft.subject} maxLength={CUSTOMER_LIMITS.visitSubject} disabled={busy}
            onChange={event => setDraft({ ...draft, subject: event.target.value })} /> }] },
        { columns: "minmax(0,1fr)", cells: [{ label: "內容", required: true, view: "",
          edit: <textarea className={input} rows={3} value={draft.content} disabled={busy}
            onChange={event => setDraft({ ...draft, content: event.target.value })} /> }] },
      ]} />
      <div className="cy-customer-related-form-actions">
        {draft.record ? <button type="button" className="cy-op-button danger" disabled={busy} onClick={() => void remove(draft.record!)}>刪除</button> : null}
        <button type="button" className="cy-op-button" disabled={busy} onClick={onCancel}>取消</button>
        <button className="cy-op-button primary" disabled={busy}>儲存</button>
      </div>
    </form> : null}
    <table className="cy-customer-card-table cy-customer-related-list">
      <colgroup><col style={{ width: "6.4em" }} /><col style={{ width: "4.8em" }} /><col /><col style={{ width: "4.4em" }} /></colgroup>
      <thead><tr><th scope="col">日期</th><th scope="col">對象</th><th scope="col">主旨</th><th scope="col">業務</th></tr></thead>
      <tbody>{visible.map(visit => <tr key={visit.id} className={draft?.record?.id === visit.id ? "active" : undefined}
        tabIndex={0} onClick={() => { if (!busy) edit(visit); }} onKeyDown={event => { if (event.key === "Enter" && !busy) edit(visit); }}>
        <td>{formatDate(visit.visitDate)}</td><td>{who(visit)}</td><td>{visit.subject || visit.content}</td>
        <td>{visit.employee.displayName ?? ""}</td>
      </tr>)}</tbody>
    </table>
    {!visible.length ? <p className="cy-op-empty">沒有符合條件的拜訪紀錄。</p> : null}
  </div>;
}

const searchQuoteItem = async (query: string) => searchCustomerItemOptions(query, 20);
const quoteItemLabel = (row: CustomerItemOption) => formatItem(row.itemNo, row.name);

function QuotesPanel({ customerId, rows, draft, setDraft, save, correct, busy, mode, filter, onCancel, onCreated }: {
  customerId: number;
  onCreated: () => void;
  rows: readonly CustomerItemQuoteSummary[];
  draft: QuoteDraft | null;
  setDraft: (value: QuoteDraft | null) => void;
  save: (event: FormEvent) => void;
  correct: (quote: CustomerItemQuoteSummary) => void;
  busy: boolean;
  mode: "create" | "browse";
  filter: string;
  onCancel: () => void;
}) {
  const q = filter.trim().toLowerCase();
  const visible = rows.filter(row => !q || formatItem(row.itemNoSnapshot, row.itemNameSnapshot).toLowerCase().includes(q));
  const patchLine = (index: number, patch: Partial<QuoteLineDraft>) => {
    if (draft) setDraft({ ...draft, lines: draft.lines.map((row, i) => i === index ? { ...row, ...patch } : row) });
  };
  return <div className="cy-customer-related-content">
    {draft && !draft.corrected ? <QuoteCreateForm customerId={customerId} onSaved={onCreated} onCancel={onCancel} /> : null}
    {draft?.corrected ? <form onKeyDown={enterAdvancesFields} className="cy-customer-quote-form" onSubmit={save}>
    <FormSection>
      <div className="cy-customer-quote-header-fields">
        <Field label="日期" size="s" required><DateInput density="regular" max="9999-12-31" className="cy-op-input" value={draft.quoteDate} disabled={busy}
          onChange={event => setDraft({ ...draft, quoteDate: event })} /></Field>
        <Field label="備註" size="l"><input className="cy-op-input" value={draft.note} disabled={busy} maxLength={120}
          onChange={event => setDraft({ ...draft, note: event.target.value })} /></Field>
      </div>
      <div className="cy-customer-quote-lines">
        {draft.lines.map((line, index) => <div key={index} className="cy-customer-quote-line">
          <EntityPicker<CustomerItemOption>
            label="商品" value={line.item} disabled={busy} required
            search={searchQuoteItem} getKey={row => row.id} getLabel={quoteItemLabel}
            minQueryLength={1} placeholder="輸入品號或品名搜尋"
            onSelect={item => patchLine(index, { item, unit: item?.baseUnit ?? line.unit })} />
          <Field label="數量" size="s" required><input className="cy-op-input" inputMode="decimal" value={line.quantity}
            disabled={busy} onChange={event => patchLine(index, { quantity: event.target.value })} /></Field>
          <Field label="單位" size="s" required><input className="cy-op-input" value={line.unit}
            disabled={busy} onChange={event => patchLine(index, { unit: event.target.value })} /></Field>
          <Field label="單價" size="s" required><input className="cy-op-input" inputMode="decimal" value={line.unitPrice}
            disabled={busy} onChange={event => patchLine(index, { unitPrice: event.target.value })} /></Field>
          <button className="cy-op-button compact" type="button" disabled={busy} title="移除品項"
            onClick={() => setDraft({ ...draft, lines: draft.lines.filter((_, i) => i !== index) })}>移除</button>
        </div>)}
      </div>
      <button type="button" className="cy-op-button compact" disabled={busy || draft.lines.length >= 100}
        onClick={() => setDraft({ ...draft, lines: [...draft.lines, {
          ...emptyQuoteLine(), item: draft.corrected ? draft.lines[0]?.item ?? null : null,
        }] })}>＋ 加一列</button>
      {draft.corrected ? <Field label="修正原因" size="l"><input className="cy-op-input" value={draft.correctionReason} disabled={busy}
          onChange={event => setDraft({ ...draft, correctionReason: event.target.value })} /></Field> : null}
      <div className="cy-customer-related-form-actions">
        <button className="cy-op-button" type="button" disabled={busy} onClick={onCancel}>取消</button>
        <button className="cy-op-button primary" disabled={busy || draft.lines.length === 0}>
          {draft.corrected ? "儲存修正" : "儲存報價"}
        </button>
      </div>
    
    </FormSection>
  </form> : null}
    {mode === "browse" ? <table className="cy-customer-card-table cy-customer-related-list">
      <colgroup><col style={{ width: "6.4em" }} /><col /><col style={{ width: "7.5em" }} /><col style={{ width: "4.4em" }} /></colgroup>
      <thead><tr><th scope="col">日期</th><th scope="col">商品</th><th scope="col">價格</th><th scope="col">業務</th></tr></thead>
      <tbody>{visible.map(quote => <tr key={quote.id} className={draft?.corrected?.id === quote.id ? "active" : undefined} tabIndex={0}
        onClick={() => { if (!busy) void correct(quote); }} onKeyDown={event => { if (event.key === "Enter" && !busy) void correct(quote); }}>
        <td>{formatDate(quote.quoteDate)}</td><td>{formatItem(quote.itemNoSnapshot, quote.itemNameSnapshot)}</td>
        <td>{quote.priceBreaks.map(tier => <span key={tier.id} className="cy-customer-price-line">{tier.quantity}{tier.unit} ${tier.unitPrice}</span>)}</td>
        <td>{quote.employee.displayName ?? ""}</td>
      </tr>)}</tbody>
    </table> : null}
    {mode === "browse" && !visible.length ? <p className="cy-op-empty">沒有符合條件的報價紀錄。</p> : null}
  </div>;
}

function FrequentPanel({ rows, itemId, setItemId, freeText, setFreeText, add, remove, busy, mode, filter, adding, onCancel }: {
  rows: readonly CustomerFrequentItemRecord[];
  itemId: number | null;
  setItemId: (value: number | null) => void;
  freeText: string;
  setFreeText: (value: string) => void;
  add: (event: FormEvent) => void;
  remove: (row: CustomerFrequentItemRecord) => void;
  busy: boolean;
  mode: "create" | "browse";
  filter: string;
  adding: boolean;
  onCancel: () => void;
}) {
  const [item, setItem] = useState<CustomerItemOption | null>(null);
  useEffect(() => { if (itemId === null) setItem(null); }, [itemId]);
  const q = filter.trim().toLowerCase();
  const visible = rows.filter(row => !q || [
    row.item ? formatItem(row.item.itemNo, row.item.name) : "", row.customItemName,
  ].some(label => label?.toLowerCase().includes(q)));
  return <div className="cy-customer-related-content">
    {adding ? <form onKeyDown={enterAdvancesFields} className="cy-customer-frequent-form" onSubmit={add}>
    <FormSection>
      <EntityPicker<CustomerItemOption> label="正式商品" value={item}
        search={searchQuoteItem} getKey={row => row.id} getLabel={quoteItemLabel}
        minQueryLength={1} placeholder="輸入品號或品名搜尋" disabled={busy}
        onSelect={selected => { setItem(selected); setItemId(selected?.id ?? null); if (selected) setFreeText(""); }} />
      <Field label="或輸入未建檔名稱" size="m" oneOf="與正式商品擇一" reportAs="正式商品或未建檔名稱" required={itemId===null&&!freeText.trim()}><input className="cy-op-input" value={freeText}
        disabled={busy || itemId !== null} onChange={event => setFreeText(event.target.value)} /></Field>
      <div className="cy-customer-related-form-actions">
        <button type="button" className="cy-op-button" disabled={busy} onClick={onCancel}>取消</button>
        <button className="cy-op-button primary" disabled={busy}>加入</button>
      </div>
    
    </FormSection>
  </form> : null}
    {mode === "browse" ? <table className="cy-customer-card-table">
      {/* 項次／品號／品名／加入日期 (user 2026-11-03); the date is the system's, set when the item is added. */}
      <colgroup><col style={{ width: "2.6em" }} /><col style={{ width: "5.6em" }} /><col /><col style={{ width: "7.4em" }} /><col style={{ width: "2.6em" }} /></colgroup>
      <thead><tr><th scope="col" className="cy-sheet-seq">項次</th><th scope="col">品號</th><th scope="col">品名</th><th scope="col">加入日期</th><th scope="col"><span className="cy-visually-hidden">操作</span></th></tr></thead>
      <tbody>{visible.map((row, index) => <tr key={row.id}>
        <td className="cy-sheet-seq">{index + 1}</td><td>{row.item?.itemNo ?? "—"}</td><td>{row.item?.name ?? row.customItemName ?? ""}</td><td>{formatDate(row.createdAt)}</td>
        <td><IconButton variant="table" tone="danger" icon={Icons.remove} label="移除常用商品" disabled={busy} onClick={() => void remove(row)} /></td>
      </tr>)}</tbody>
    </table> : null}
    {mode === "browse" && !visible.length ? <p className="cy-op-empty">沒有符合條件的常用商品。</p> : null}
  </div>;
}

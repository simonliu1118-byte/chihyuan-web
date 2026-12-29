import { RecordActions } from "../../ui/actions/RecordActions";
import {CompactTable} from "../../ui/data/CompactTable";
import { MonthPicker } from "../../ui/forms/MonthPicker";
import { SelectField } from "../../ui/primitives/SelectField";
import {ReorderHandle} from "../../ui/actions/ReorderHandle";
import {RecordSheet,RecordRows,type RowColumn} from "../../ui/forms/RecordSheet";
import {ModuleSections} from "../../ui/mobile/ModuleSections";
import {Button} from "../../ui/primitives/Button";
import { DateInput } from "../../ui/forms/DateInput";
import {Field,CheckField,FormSection,RequiredRows} from "../../ui/forms/Field";
import { formatDate } from "../../ui/foundation/format";
import { ListTools } from "../../ui/data/ListTools";
import { statusSection } from "../../ui/data/list-filters";
import { FilterMenu, NO_PERIOD } from "../../ui/data/FilterMenu";
import { workLogTone } from "./status-flow";
import { StatusChip } from "../../ui/primitives/StatusChip";
import { usePendingAction } from "../../ui/feedback/usePendingAction";
import { Loading } from "../../ui/feedback/Loading";
import { enterAdvancesFields, enterAdvancesThenSubmits } from "../../ui/foundation/enter-advance";
import { LoadMoreRow, useLoadMore } from "../../ui/data/useLoadMore";
import { taipeiToday } from "../../../shared/erp-query-history";
import { MasterDetailBack, MasterDetailEmpty, useMasterDetailPane } from "../../ui/layout/MasterDetail";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { ResultRow } from "../../ui/data/ResultRow";
import { ActionBar } from "../../ui/mobile/ActionBar";
import { OverflowMenu } from "../../ui/mobile/OverflowMenu";
import "./worklog-operational.css";
import { FeedbackBanner, useFeedbackMessage } from "../../ui/feedback/FeedbackProvider";
import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { requestModuleSettings, useSettingsSaved } from "./settings-events";
import { Dialog } from "../../ui/overlays/Dialog";
import { useConfirmation } from "../../ui/overlays/useConfirmation";
import { useUnsavedChangesGuard } from "../../ui/foundation/useUnsavedChangesGuard";
import type {
  WorkLogCategoryRef,
  WorkLogConfiguration,
  WorkLogDetail,
  WorkLogEntry,
  WorkLogStatisticsResult,
  WorkLogStatusCode,
  WorkLogSummary,
} from "../../../shared/work-log";
import { MAX_ENTRY_PLATFORMS } from "../../../shared/work-log";
import { ApiClientError } from "../../api/client";
import {
  cancelWorkLogReview,
  createWorkLog,
  deleteWorkLogCreated,
  loadWorkLogConfiguration,
  loadWorkLogDetail,
  loadWorkLogStatistics,
  returnWorkLog,
  reviewWorkLog,
  searchWorkLogs,
  submitWorkLog,
  updateWorkLogCreated,
  withdrawWorkLog,
} from "../api/work-log-runtime-client";

interface CategoryDraft {
  key: string;
  workLogCategoryId: number | null;
  quantity: string;
}

interface EntryDraft {
  note:string;
  key: string;
  entryTypeCode: string;
  content: string;
  platformIds: number[];
  categories: CategoryDraft[];
}

interface WorkLogDraft {
  note:string;
  logDate: string;
  dateFrom: string;
  dateTo: string;
  workDays: string;
  typeCode: string;
  entries: EntryDraft[];
}

const statusText: Record<WorkLogStatusCode, string> = {
  created: "草稿",
  pending_review: "待確認",
  reviewed: "已確認",
};

const progressSteps: readonly { code: WorkLogStatusCode; label: string }[] = [
  { code: "created", label: "填寫" },
  { code: "pending_review", label: "待確認" },
  { code: "reviewed", label: "已確認" },
];

/** Business dates follow Taiwan time; toISOString() would give yesterday before 08:00. */
function today(): string {
  return taipeiToday();
}

function key(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function newEntry(): EntryDraft {
  return {
    key: key("entry"),
    entryTypeCode: "工作",note:"",
    content: "",
    platformIds: [],
    categories: [],
  };
}

/** 沒有任何啟用的日誌類型時，日誌固定使用這個值。 */
const DEFAULT_TYPE = "日誌";

function newDraft(typeCode: string): WorkLogDraft {
  const date = today();
  return {
    note:"",logDate: date,
    dateFrom: date,
    dateTo: date,
    workDays: "1",
    typeCode,
    entries: [newEntry()],
  };
}

function draftFromDetail(detail: WorkLogDetail): WorkLogDraft {
  return {
    note:detail.note??"",logDate: detail.logDate,
    dateFrom: detail.dateFrom,
    dateTo: detail.dateTo,
    workDays: detail.workDays,
    typeCode: detail.typeCode,
    entries: detail.entries.map((entry) => ({
      key: `entry-${entry.id}`,
      entryTypeCode: entry.entryTypeCode,note:entry.note??"",
      content: entry.content ?? "",
      platformIds: [...entry.platformIds],
      categories: entry.categories.map((category) => ({
        key: `category-${category.id}`,
        workLogCategoryId: category.workLogCategoryId,
        quantity: category.quantity,
      })),
    })),
  };
}

const dateTime = (value: string) => new Date(value).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false});

function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.code.includes("REVISION_CONFLICT")) {
      return "工作日誌已被其他人修改，請重新載入後再操作。";
    }
    if (error.status === 403) return "你目前沒有執行此工作日誌操作的權限。";
    if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID") return "登入已逾時，請重新登入。";
    if (error.code === "IDENTITY_UNAVAILABLE") return "身分服務暫時無法使用，請稍後再試。";
    const field = error.fields ? Object.values(error.fields)[0] : null;
    return field || error.message || error.code;
  }
  return "目前無法完成工作日誌操作。";
}

export function WorkLogOperationalPage() {
  const [tab,setTab]=useState("mine");
  const [store,setStore]=useState("");
  const [person,setPerson]=useState(0);
  const [listPeriod,setListPeriod]=useState(NO_PERIOD),[people,setPeople]=useState<readonly string[]>([]);
  const [month,setMonth]=useState(today().slice(0,7));
  const [configuration, setConfiguration] = useState<WorkLogConfiguration | null>(null);
  const [statistics, setStatistics] = useState<WorkLogStatisticsResult | null>(null);
  const [rows, setRows] = useState<readonly WorkLogSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selected, setSelected] = useState<WorkLogDetail | null>(null);
  const [failedId, setFailedId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<readonly WorkLogStatusCode[]>([]);
  const [statusCounts, setStatusCounts] = useState<Partial<Record<string, number>> | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<WorkLogDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const { pending, track } = usePendingAction();
  const [loadingList, setLoadingList] = useState(true);
  // The page appears once its first list page is in; until then only the shared spinner shows.
  const [listReady, setListReady] = useState(false);
  const [message, setMessage, reportError, messageTone] = useFeedbackMessage<string | null>(null);
  const paging = useLoadMore(searchWorkLogs, setRows, (error) => reportError(errorMessage(error)));
  const [refreshEpoch, setRefreshEpoch] = useState(0);
  // 進出編輯不重抓清單；載入完成時若正在編輯，就不改選取的那一筆。
  const formOpen = useRef(false);
  formOpen.current = editing || creating;
  const { confirm, confirmationDialog } = useConfirmation();
  const guard = useUnsavedChangesGuard({ active: editing, blocked: busy });
  const pane = useMasterDetailPane();
  const compact = useCompactLayout();
  const canLeave = async () => (await guard.confirmNavigationAsync(description => confirm({
    title: "放棄尚未儲存的修改？", description, confirmLabel: "放棄修改", confirmTone: "danger",
  }))).allowed;
  const [reviewDraft, setReviewDraft] = useState<null | { record: WorkLogDetail; workDays: string; remark: string;
    entries: { entryId: number; content: string; score: string; remark: string }[] }>(null);
  const [reasonDraft, setReasonDraft] = useState<null | { record: WorkLogDetail; kind: "withdraw" | "cancel" | "return"; reason: string }>(null);
  const reviewFormId = useId(), reasonFormId = useId();
  const reviewGuard = useUnsavedChangesGuard({ active: !!reviewDraft && (reviewDraft.workDays !== reviewDraft.record.workDays ||
    reviewDraft.remark !== (reviewDraft.record.reviewRemark ?? "") || reviewDraft.entries.some(entry => {
      const original = reviewDraft.record.entries.find(row => row.id === entry.entryId);
      return entry.score !== (original?.reviewScore ?? estimate(original?.categories??[])) || entry.remark !== (original?.reviewRemark ?? "");
    })) });
  const reasonGuard = useUnsavedChangesGuard({ active: !!reasonDraft?.reason });
  async function closeReview() {
    if (busy) return;
    if ((await reviewGuard.confirmNavigationAsync(description => confirm({ title: "放棄尚未儲存的修改？", description,
      confirmLabel: "放棄修改", confirmTone: "danger" }))).allowed) setReviewDraft(null);
  }
  async function closeReason() {
    if (busy) return;
    if ((await reasonGuard.confirmNavigationAsync(description => confirm({ title: "放棄已填原因", description,
      confirmLabel: "放棄修改", confirmTone: "danger" }))).allowed) setReasonDraft(null);
  }

  useSettingsSaved(useCallback(() => setRefreshEpoch(value => value + 1), []));
  useEffect(() => {
    let cancelled = false;
    void loadWorkLogConfiguration().then(config=>{if(!cancelled)setConfiguration(config)})
      .catch(error=>{if(!cancelled)reportError(errorMessage(error))});
    return ()=>{cancelled=true};
  },[refreshEpoch]);
  const actor=configuration?.actorId;
  const employeeId=configuration?.canReview?person||undefined:actor;
  const showStats=!!(configuration?.canReview||configuration?.scoring);
  useEffect(()=>{if(!showStats&&tab==="stats")setTab("mine")},[showStats,tab]);
  useEffect(()=>{
    if(tab!=="stats"||!month)return;
    let active=true;
    setStatistics(null);
    const dateTo=month+"-"+new Date(+month.slice(0,4),+month.slice(5),0).getDate();
    void loadWorkLogStatistics({employeeId,storeId:store==="unassigned"?store:Number(store)||undefined,dateFrom:month+"-01",dateTo})
      .then(data=>{if(active)setStatistics(data)}).catch(e=>{if(active)reportError(errorMessage(e))});
    return ()=>{active=false};
  },[month,employeeId,store,tab,refreshEpoch]);

  useEffect(()=>{
    if(tab==="stats"||!configuration)return;
    let cancelled=false;
    const timer = window.setTimeout(() => {
      setLoadingList(true);
      const listQuery = {employeeId:configuration.canReview?undefined:actor,
        employeeIds: people.length ? people.map(Number) : undefined,
        dateFrom: listPeriod.from || undefined, dateTo: listPeriod.to || undefined,
        q: query.trim() || undefined,
        statusCodes: statusFilter.length ? statusFilter : undefined,
        limit: 100,
      };
      void searchWorkLogs(listQuery)
        .then((result) => {
          if (cancelled) return;
          setRows(result.items);
          setStatusCounts(result.statusCounts ?? null);
          paging.reset(listQuery, result.nextCursor);
          if (!formOpen.current) {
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
  }, [query, statusFilter, listPeriod, people, refreshEpoch,actor,tab,configuration]);

  useEffect(() => {
    if (selectedId == null || creating) {
      setSelected(null);
      return;
    }
    let cancelled = false;
    setFailedId(null);
    void loadWorkLogDetail(selectedId)
      .then((detail) => {
        if (!cancelled) setSelected(detail);
      })
      .catch((error) => {
        if (!cancelled) {
          // 背景重讀失敗時畫面留著；換另一筆失敗才清掉。
          setSelected(current => current?.id === selectedId ? current : null);
          setFailedId(selectedId);
          reportError(errorMessage(error));
        }
      });
    return () => { cancelled = true; };
  }, [selectedId, creating, refreshEpoch]);

  const categoryById = useMemo(
    () => new Map((configuration?.categories ?? []).map((category) => [category.id, category])),
    [configuration],
  );
  const platformById = useMemo(
    () => new Map((configuration?.platforms ?? []).map((platform) => [platform.id, platform])),
    [configuration],
  );

  const activeTypes = (configuration?.types ?? []).filter((type) => type.isActive);
  const typeLabel = (code: string) => configuration?.types.find((type) => type.code === code)?.name
    ?? (selected?.typeCode === code ? selected.typeName : null) ?? code;

  async function startCreate() {
    if (busy || !await canLeave()) return;
    pane.open();
    setPerson(0);setPeople([]);setListPeriod(NO_PERIOD);setQuery("");setStatusFilter([]);
    setCreating(true);
    setEditing(true);
    setSelectedId(null);
    setSelected(null);
    setDraft(newDraft(activeTypes.length === 0 ? DEFAULT_TYPE : activeTypes.length === 1 ? activeTypes[0].code : ""));
    setMessage(null);
  }

  function startEdit() {
    if (!selected || selected.statusCode !== "created") return;
    setCreating(false);
    setEditing(true);
    setDraft(draftFromDetail(selected));
    setMessage(null);
  }

  async function cancelEdit() {
    if (busy || !await canLeave()) return;
    if (creating) pane.close();
    setCreating(false);
    setEditing(false);
    setDraft(null);
    setSelectedId((current) => current ?? rows[0]?.id ?? null);
  }

  function patchEntry(index: number, patch: Partial<EntryDraft>) {
    setDraft((current) => current ? {
      ...current,
      entries: current.entries.map((entry, entryIndex) => entryIndex === index ? { ...entry, ...patch } : entry),
    } : current);
  }

  function patchCategory(entryIndex: number, categoryIndex: number, patch: Partial<CategoryDraft>) {
    setDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        entries: current.entries.map((entry, index) => index === entryIndex
          ? {
              ...entry,
              categories: entry.categories.map((category, innerIndex) => innerIndex === categoryIndex
                ? { ...category, ...patch }
                : category),
            }
          : entry),
      };
    });
  }

  function addEntry() {
    if (!draft) return;
    setDraft({ ...draft, entries: [...draft.entries, newEntry()] });
  }

  function removeEntry(index: number) {
    if(!draft)return;
    if(draft.entries.length===1){setDraft({...draft,entries:[newEntry()]});return}
    setDraft({ ...draft, entries: draft.entries.filter((_, entryIndex) => entryIndex !== index) });
  }

  function addCategory(entryIndex: number) {
    if (!draft) return;
    const entry = draft.entries[entryIndex];
    if (!entry) return;
    const used = new Set(entry.categories.flatMap((row) => row.workLogCategoryId == null ? [] : [row.workLogCategoryId]));
    const category = configuration?.categories.find((row) => row.isActive && !used.has(row.id));
    if (!category) {
      reportError("沒有其他可加入的工作類型。");
      return;
    }
    patchEntry(entryIndex, {
      categories: [...entry.categories, {
        key: key("category"),
        workLogCategoryId: category.id,
        quantity: category.inputMode === "boolean" ? "1" : "1",
      }],
    });
  }

  function selectCategory(entryIndex: number, categoryIndex: number, categoryId: number | null) {
    const category = categoryId == null ? null : categoryById.get(categoryId);
    patchCategory(entryIndex, categoryIndex, {
      workLogCategoryId: categoryId,
      quantity: category?.inputMode === "boolean" ? "1" : "1",
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    if(activeTypes.length&&(creating||draft.typeCode!==selected?.typeCode)&&!activeTypes.some(type=>type.code===draft.typeCode)){reportError("請選擇日誌類型");return;}
    const issues=draft.entries.flatMap((entry,i)=>!entry.content.trim()&&!entry.categories.length
      ? ["工作項目 "+(i+1)+" 請選擇工作類型或填寫工作內容"]:[]);
    if(issues.length){reportError(issues.join("；"));return;}

    const profile = {
      note:draft.note.trim()||null,logDate: draft.logDate,
      dateFrom: draft.dateFrom,
      dateTo: draft.dateTo,
      workDays: draft.workDays.trim(),
      typeCode: draft.typeCode.trim(),
      entries: draft.entries.map((entry, entryIndex) => ({
        entryTypeCode: entry.entryTypeCode.trim(),note:entry.note.trim()||null,
        content: entry.content.trim() || null,
        platformIds: entry.platformIds,
        sortOrder: entryIndex,
        categories: entry.categories.flatMap((category, categoryIndex) => category.workLogCategoryId == null ? [] : [{
          workLogCategoryId: category.workLogCategoryId,
          quantity: category.quantity.trim(),
          sortOrder: categoryIndex,
        }]),
      })),
    };

    setBusy(true);
    setMessage(null);
    try {
      const wasCreating = creating;
      const saved = wasCreating
        ? await createWorkLog(profile)
        : selected
          ? await updateWorkLogCreated(selected.id, { ...profile, expectedRevision: selected.revision })
          : null;
      if (!saved) return;
      setSelected(saved);
      setSelectedId(saved.id);
      setCreating(false);
      setEditing(false);
      setDraft(null);
      setMessage(wasCreating ? "工作日誌已建立。" : "工作日誌草稿已儲存。");
      setRefreshEpoch((value) => value + 1);
    } catch (error) {
      reportError(errorMessage(error));
      if (error instanceof ApiClientError && error.status === 409) setRefreshEpoch((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  async function runAction(action: () => Promise<WorkLogDetail>, success: string) {
    setBusy(true);
    setMessage(null);
    try {
      const detail = await action();
      setSelected(detail);
      setSelectedId(detail.id);
      setMessage(success);
      setRefreshEpoch((value) => value + 1);
      return true;
    } catch (error) {
      reportError(errorMessage(error));
      if (error instanceof ApiClientError && error.status === 409) setRefreshEpoch((value) => value + 1);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!selected) return;
    await runAction(
      () => submitWorkLog(selected.id, { expectedRevision: selected.revision }),
      "工作日誌已送出。",
    );
  }

  function withdraw() {
    if (!selected) return;
    setMessage(null);
    setReasonDraft({ record: selected, kind: "withdraw", reason: "" });
  }

  function review() {
    if (!selected || selected.statusCode !== "pending_review") return;
    setMessage(null);

    setReviewDraft({ record: selected, workDays: selected.workDays, remark: selected.reviewRemark ?? "",
      entries: !selected.scoring?[]:selected.entries.map(entry => ({ entryId: entry.id, content: entry.content || `工作項目 ${entry.id}`,
        score: entry.reviewScore ?? estimate(entry.categories), remark: entry.reviewRemark ?? "" })) });
  }

  async function saveReview(event: FormEvent) {
    event.preventDefault();
    if (!reviewDraft || busy) return;
    const value = reviewDraft;
    if (await runAction(
      () => reviewWorkLog(value.record.id, {
        expectedRevision: value.record.revision,
        workDays: value.workDays.trim(),
        reviewRemark: value.remark.trim() || null,
        entries: value.entries.map(entry => ({ entryId: entry.entryId, reviewScore: entry.score.trim() || null,
          reviewRemark: entry.remark.trim() || null })),
      }),
      "工作日誌確認完成。",
    )) setReviewDraft(null);
  }

  function cancelReview() {
    if (!selected || selected.statusCode !== "reviewed") return;
    setMessage(null);
    setReasonDraft({ record: selected, kind: "cancel", reason: "" });
  }

  function returnForEdit() {
    if (!selected || selected.statusCode !== "pending_review") return;
    setMessage(null);
    setReasonDraft({ record: selected, kind: "return", reason: "" });
  }

  async function saveReason(event: FormEvent) {
    event.preventDefault();
    if (!reasonDraft || busy) return;
    const value = reasonDraft, payload = { expectedRevision: value.record.revision, reason: value.reason.trim() || null };
    const [send, done] = value.kind === "withdraw" ? [withdrawWorkLog, "工作日誌已撤回，可繼續修改。"] as const
      : value.kind === "return" ? [returnWorkLog, "工作日誌已退回。"] as const
      : [cancelWorkLogReview, "確認已取消，工作日誌回到待確認。"] as const;
    if (await runAction(() => send(value.record.id, payload), done)) setReasonDraft(null);
  }

  async function deleteDraft() {
    if (!selected || selected.statusCode !== "created" || busy) return;
    if (!await confirm({ title: "刪除工作日誌？", description: `確定刪除 ${formatDate(selected.logDate)} 的日誌？此操作無法復原。`,
      confirmLabel: "刪除", confirmTone: "danger" })) return;
    setBusy(true);
    setMessage(null);
    try {
      await deleteWorkLogCreated(selected.id, selected.revision);
      setSelected(null);
      setSelectedId(null);
      pane.close();
      setMessage("工作日誌草稿已刪除。");
      setRefreshEpoch((value) => value + 1);
    } catch (error) {
      reportError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function categoryLabel(categoryId: number): string {
    return categoryById.get(categoryId)?.name ?? `工作類型 #${categoryId}`;
  }

  function platformPills(platformIds: readonly number[]) {
    return platformIds.length ? <span className="cy-chip-row">{platformIds.map(id =>
      <StatusChip key={id} color={platformById.get(id)?.color}>{platformById.get(id)?.name ?? `平台 #${id}`}</StatusChip>)}</span> : null;
  }

  if (!listReady) return message?<FeedbackBanner message={message} tone={messageTone}/>:<Loading />;

  const current=draft??(selected&&selected.id===selectedId?draftFromDetail(selected):null);
  const own=selected?.employeeId===actor&&tab==="mine";
  const reviewer=!!configuration?.canReview&&selected?.employeeId!==actor&&tab==="mine";
  const scored=creating?configuration?.scoring:selected?.scoring;
  const name=selected?.employee.displayName||selected?.employee.employeeNo||configuration?.people?.find(p=>p.id===actor)?.name;
  function estimate(categories:readonly {workLogCategoryId:number|null;quantity:string}[]){
    const values=categories.flatMap(c=>{
      const rule=configuration?.scoringRows.find(r=>r.isActive&&r.workLogCategoryId===c.workLogCategoryId);
      return rule?.scoreValue!=null?[Number(rule.scoreValue)*Number(c.quantity)]:[];
    });
    return values.length?String(Number(values.reduce((a,b)=>a+b,0).toFixed(4))):"";
  }
  const columns:RowColumn<EntryDraft>[]=[
    {label:"工作類型",width:"15%",view:r=>r.categories.map(c=>categoryLabel(c.workLogCategoryId!)).join("、")|| (r.entryTypeCode==="工作"?"—":r.entryTypeCode),
     edit:(r,i)=><div className="wl-stack wl-categories">{(r.categories.length?r.categories:[null]).map((c,j)=>
      <select className="cy-op-input" key={c?.key??"empty"} aria-label="工作類型" value={c?.workLogCategoryId??""} onChange={e=>{
       if(!e.target.value)patchEntry(i,{categories:r.categories.filter((_,k)=>k!==j)});
       else if(!c)patchEntry(i,{categories:[{key:key("category"),workLogCategoryId:+e.target.value,quantity:"1"}]});
       else selectCategory(i,j,+e.target.value);
      }}><option value="">{compact?"工作類型":"請選擇"}</option>{configuration?.categories.filter(a=>a.isActive||a.id===c?.workLogCategoryId).map(a=><option key={a.id} value={a.id} disabled={r.categories.some((v,k)=>k!==j&&v.workLogCategoryId===a.id)}>{a.name}</option>)}</select>)}
      {r.categories.length>0&&configuration?.categories.some(a=>a.isActive&&!r.categories.some(c=>c.workLogCategoryId===a.id))&&<button aria-label="加入工作類型" className="cy-op-button mini soft" type="button" onClick={()=>addCategory(i)}>＋</button>}</div>},
    {label:"工作內容",view:r=>r.content,edit:(r,i)=><textarea className="cy-op-input" rows={1} maxLength={4000} placeholder={compact?"工作內容":undefined} value={r.content} onChange={e=>patchEntry(i,{content:e.target.value})}/>},
    {label:"平台",width:"18%",view:r=>platformPills(r.platformIds),edit:(r,i)=><div className="cy-chip-row" role="group" aria-label="平台">
      {configuration?.platforms.filter(a=>a.isActive||r.platformIds.includes(a.id)||selected?.entries.some(e=>"entry-"+e.id===r.key&&e.platformIds.includes(a.id))).map(a=>{
        const checked=r.platformIds.includes(a.id);
        return <CheckField key={a.id} label={a.name} pill={{color:a.color}} checked={checked} disabled={!checked&&r.platformIds.length>=MAX_ENTRY_PLATFORMS}
          onChange={()=>patchEntry(i,{platformIds:configuration.platforms.map(p=>p.id).filter(id=>id===a.id?!checked:r.platformIds.includes(id))})}/>;
      })}</div>},
    {label:"數量",width:"7%",view:r=>r.categories.map(c=>categoryById.get(c.workLogCategoryId!)?.inputMode==="boolean"?"✓":c.quantity).join("、")||"—",edit:(r,i)=><div className="wl-stack">{r.categories.map((c,j)=>categoryById.get(c.workLogCategoryId!)?.inputMode==="boolean"?<span key={c.key}>✓</span>:<input className="cy-op-input" key={c.key} aria-label="數量" placeholder={compact?"數量":undefined} inputMode="decimal" value={c.quantity} onChange={e=>patchCategory(i,j,{quantity:e.target.value})}/>)}</div>},
    {label:"備註",width:"13%",view:r=><>{r.note}</>,edit:(r,i)=><input className="cy-op-input" maxLength={500} placeholder={compact?"備註":undefined} value={r.note} onChange={e=>patchEntry(i,{note:e.target.value})}/>},
  ];
  if(scored)columns.push({label:selected?.statusCode==="reviewed"?"得分":"試算",width:"8%",view:r=>{
    const entry=selected?.entries.find(e=>"entry-"+e.id===r.key);
    return selected?.statusCode==="reviewed"?<>{entry?.reviewScore??"—"} {entry?.reviewRemark}</>:estimate(r.categories)||"—";
  },edit:r=><output>{estimate(r.categories)||"—"}</output>});
  function move(from:number,to:number){
    if(!draft||from===to||from<0||to<0||to>=draft.entries.length)return;
    const entries=[...draft.entries];entries.splice(to,0,...entries.splice(from,1));
    setDraft({...draft,entries});
  }
  if(editing)columns.unshift({label:"排序",width:"44px",view:()=>null,edit:(r,i)=>
    <ReorderHandle label={"移動工作項目 "+(i+1)} draggable
     onDragStart={e=>e.dataTransfer.setData("application/x-cy-worklog",r.key)}
     onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();move(current!.entries.findIndex(row=>row.key===e.dataTransfer.getData("application/x-cy-worklog")),i)}}
     onKeyDown={e=>{if(e.key==="ArrowUp"||e.key==="ArrowDown"){e.preventDefault();move(i,i+(e.key==="ArrowUp"?-1:1))}}}/>});
  const members=configuration?.people??[];
  const stores=new Map(members.map(m=>[m.storeId,m.storeName]));
  const period=(log:{dateFrom:string;dateTo:string})=>formatDate(log.dateFrom)+"~"+formatDate(log.dateTo);
  const actions=current&&selected&&!editing?<>{own&&selected.statusCode==="created"&&<>
    <Button type="button" tone="secondary" disabled={busy} onClick={startEdit}>修改</Button>
    <Button type="button" disabled={busy} onClick={()=>track("submit",submit())}>送出</Button>
    {compact?<OverflowMenu items={[{label:"刪除",danger:true,disabled:busy,onClick:()=>track("deleteDraft",deleteDraft())}]}/>:null}</>}
    {own&&selected.statusCode==="pending_review"&&<Button tone="secondary" disabled={busy} onClick={withdraw}>撤回</Button>}
    {reviewer&&selected.statusCode==="pending_review"&&<Button tone="secondary" disabled={busy} onClick={returnForEdit}>退回…</Button>}
    {reviewer&&selected.statusCode==="pending_review"&&<Button type="button" disabled={busy} onClick={review}>{scored?"確認與計分":"確認"}</Button>}
    {reviewer&&selected.statusCode==="reviewed"&&<Button tone="danger" disabled={busy} onClick={cancelReview}>取消確認</Button>}
    </>:null;
  const deleteButton=own&&selected?.statusCode==="created"?<button type="button" className="cy-op-button danger" disabled={busy} onClick={()=>track("deleteDraft",deleteDraft())}>刪除</button>:null;
  return (
    <div className="cy-worklog-op">
      {showStats&&<ModuleSections label="工作日誌功能" value={tab} disabled={busy} sections={[
        {key:"mine",label:"工作日誌"},
        {key:"stats",label:"績效統計"}
      ]} onChange={async next=>{
        if(next===tab||!await canLeave())return;
        setDraft(null);setCreating(false);setEditing(false);setSelected(null);setSelectedId(null);setRows([]);setPerson(0);setStore("");pane.close();
        setQuery("");setStatusFilter([]);setMessage(null);setTab(next);
      }}/>}
      {tab==="stats"&&<div className="wl-filter">
       <MonthPicker label="統計月份" value={month} onChange={setMonth}/>
       {configuration?.canReview&&<>
        <SelectField label="門市" value={store} onChange={e=>{setStore(e.target.value);setPerson(0)}}>
          <option value="">全部門市</option>
          {[...stores].map(([id,name])=>id!=null&&<option key={id} value={id}>{name||"門市 "+id}</option>)}
          {members.some(m=>m.storeId==null)&&<option value="unassigned">未分配門市</option>}
        </SelectField>
        <SelectField label="員工" value={person} disabled={!store} onChange={e=>setPerson(Number(e.target.value))}>
          <option value={0}>全部員工</option>
          {members.filter(m=>String(m.storeId??"unassigned")===store).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
        </SelectField>
       </>}
      </div>}
      {confirmationDialog}
      <Dialog showCloseButton={false} open={reviewDraft !== null} title={reviewDraft?.record.scoring?"確認與計分":"確認工作日誌"} size={reviewDraft?.record.scoring?"large":"small"} dismissible={false}
        onClose={() => void closeReview()} footer={<div className="cy-dialog-action-row">
          <button type="button" className="cy-op-button" disabled={busy} onClick={() => void closeReview()}>取消</button>
          <button type="submit" form={reviewFormId} className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>{reviewDraft?.record.scoring?"確認與計分":"確認"}</button>
        </div>}>
        {reviewDraft ? <form onKeyDown={enterAdvancesFields} id={reviewFormId} onSubmit={event => void saveReview(event)}>
    <FormSection>
          {message&&<p role="alert">{message}</p>}
          {!reviewDraft.record.scoring?<Field label="主管意見" size="l"><textarea className="cy-op-input" rows={3} maxLength={4000} disabled={busy} value={reviewDraft.remark} onChange={e=>setReviewDraft({...reviewDraft,remark:e.target.value})}/></Field>:<>
          <RecordSheet label="確認資料" mobileColumns={2} editing rows={[{columns:"1fr 1fr 1fr 2fr",cells:[
           {label:"員工",view:reviewDraft.record.employee.displayName},
           {label:"日誌日期",view:formatDate(reviewDraft.record.logDate)},
           {label:"工作日數",required:true,view:null,edit:<input className="cy-op-input" inputMode="decimal" disabled={busy} value={reviewDraft.workDays} onChange={e=>setReviewDraft({...reviewDraft,workDays:e.target.value})}/>},
           {label:"主管意見",view:null,edit:<input className="cy-op-input" disabled={busy} value={reviewDraft.remark} onChange={e=>setReviewDraft({...reviewDraft,remark:e.target.value})}/>},
          ]}]}/>
          <table className="cy-op-table cy-rt wl-review"><thead><tr><th>工作內容</th><th style={{width:"15%"}}>試算</th><th style={{width:"18%"}}>核定分數</th><th style={{width:"28%"}}>項目備註</th></tr></thead>
          <tbody>{reviewDraft.entries.map((entry,i)=><tr key={entry.entryId}>
            <td data-label="工作內容">{entry.content} {platformPills(reviewDraft.record.entries[i].platformIds)}</td>
            <td data-label="試算">{estimate(reviewDraft.record.entries[i].categories)||"—"}</td>
            <td data-label="核定分數"><input className="cy-op-input" aria-label={"第"+(i+1)+"項核定分數"} inputMode="decimal" placeholder={compact?"核定分數":undefined} disabled={busy} value={entry.score} onChange={e=>setReviewDraft({...reviewDraft,entries:reviewDraft.entries.map(r=>r===entry?{...r,score:e.target.value}:r)})}/></td>
            <td data-label="項目備註"><input className="cy-op-input" aria-label={"第"+(i+1)+"項備註"} placeholder={compact?"項目備註":undefined} disabled={busy} value={entry.remark} onChange={e=>setReviewDraft({...reviewDraft,entries:reviewDraft.entries.map(r=>r===entry?{...r,remark:e.target.value}:r)})}/></td>
          </tr>)}</tbody></table></>}
    </FormSection>
  </form> : null}
      </Dialog>
      <Dialog showCloseButton={false} open={reasonDraft !== null} title={reasonDraft?.kind === "cancel" ? "取消確認" : reasonDraft?.kind === "return" ? "退回" : "撤回"}
        size="small" dismissible={false} onClose={() => void closeReason()} footer={<div className="cy-dialog-action-row">
          <button type="button" className="cy-op-button" disabled={busy} onClick={() => void closeReason()}>取消</button>
          <button type="submit" form={reasonFormId} className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>{reasonDraft?.kind === "return" ? "退回" : "確認"}</button>
        </div>}>
        {reasonDraft ? <form onKeyDown={enterAdvancesThenSubmits} id={reasonFormId} onSubmit={event => void saveReason(event)}>
    <FormSection>
          <p>{formatDate(reasonDraft.record.logDate)}</p>
          {message ? <p role="alert" className="cy-auth-error">{message}</p> : null}
          <Field label={reasonDraft.kind==="return"?"理由":"原因"} required={reasonDraft.kind!=="withdraw"} size="l"><textarea className="cy-op-input" rows={3} maxLength={1000} required={reasonDraft.kind!=="withdraw"} disabled={busy} value={reasonDraft.reason}
            onChange={event => setReasonDraft({ ...reasonDraft, reason: event.target.value })} /></Field>
        
    </FormSection>
  </form> : null}
      </Dialog>
      
      <FeedbackBanner message={message} tone={messageTone} />

      {tab==="stats"?<>
      <section className="cy-worklog-summary" aria-label="已確認統計">
        <div><span>已確認筆數</span><strong>{statistics?.reviewedCount ?? "—"}</strong></div>
        <div><span>工作日數</span><strong>{statistics?.totalWorkDays ?? "—"}</strong></div>
        <div><span>總分</span><strong>{statistics?.totalFinalScore ?? "—"}</strong></div>
        <div><span>加權平均日分</span><strong>{statistics?.weightedAverageDailyScore ?? "—"}</strong>
          <small>目標 {configuration?.scoringConfig?.targetAverageDailyScore ?? "—"} · 最低 {configuration?.scoringConfig?.minimumAverageDailyScore ?? "—"}</small></div>
        {(configuration?.scoringRows ?? []).length ? <details className="cy-worklog-scoring">
          <summary>計分方式</summary>
          <div className="cy-op-chip-list">
            {(configuration?.scoringRows ?? []).map((row) => (
              <span className="cy-op-chip" key={row.id}>
                {row.workLogCategoryId ? categoryLabel(row.workLogCategoryId) : row.customName ?? "自訂"}：{row.scoreValue ?? "—"}
              </span>
            ))}
          </div>
        </details> : null}
      </section>

      {compact?<CompactTable label="已確認日誌" columns={[{key:"date",label:"日期",width:94},{key:"name",label:"員工"},{key:"days",label:"日數",width:48,align:"right"},{key:"sum",label:"總分",width:54,align:"right"},{key:"avg",label:"平均日分",width:68,align:"right"}]}
        rows={(statistics?.points??[]).map(r=>({key:r.workLogId,label:r.employeeName??"",cells:{date:formatDate(r.logDate),name:r.employeeName,days:r.workDays,sum:r.finalScore,avg:r.averageDailyScore}}))}/>
    :<table className="cy-op-table cy-rt"><thead><tr><th>日期</th><th>員工</th><th>工作日數</th><th>總分</th><th>平均日分</th></tr></thead>
      <tbody>{statistics?.points.map(r=><tr key={r.workLogId}><td data-label="日期">{formatDate(r.logDate)}</td><td data-label="員工">{r.employeeName}</td><td data-label="工作日數">{r.workDays}</td><td data-label="總分">{r.finalScore}</td><td data-label="平均日分">{r.averageDailyScore}</td></tr>)}</tbody></table>}
      </>:<>
      {configuration?.canReview&&!configuration.categories.some(c=>c.isActive)&&<div className="cy-op-notice wl-setup">尚未設定工作類型
        <button type="button" className="cy-op-button mini soft" onClick={()=>requestModuleSettings("worklogs","worklog-categories")}>前往設定</button></div>}
      <div className="cy-md" data-pane={pane.pane}>
        <section className="cy-op-panel cy-md-list" aria-label="工作日誌清單">
          <ListTools create={{ label: "＋ 新增日誌", disabled: busy, onClick: () => void startCreate() }}
            search={{ value: query, onChange: setQuery, label: "搜尋工作日誌", placeholder: configuration?.canReview ? "姓名、員工編號、內容" : "工作內容", wait: true }}
            count={rows.length} hasMore={paging.hasMore} loading={loadingList}>
            <FilterMenu value={[...statusFilter, ...people.map(id => "e:" + id)]} period={{ value: listPeriod, onChange: setListPeriod }}
              onChange={value => { setStatusFilter(value.filter(item => !item.startsWith("e:")) as WorkLogStatusCode[]); setPeople(value.filter(item => item.startsWith("e:")).map(item => item.slice(2))); }}
              sections={[statusSection((Object.keys(statusText) as (keyof typeof statusText)[]).map(code => ({ code, label: statusText[code], tone: workLogTone[code] })), statusCounts),
                ...(configuration?.canReview ? [{ key: "people", label: "員工", groups: [{ key: "all", options: members.map(m => ({ value: "e:" + m.id, label: m.name })) }] }] : [])]} />
          </ListTools>
          <div className="cy-op-list">
            {rows.map(row=><ResultRow key={row.id} lead={formatDate(row.logDate)} name={row.employeeName??""} person
               extra={[row.typeName??row.typeCode,formatDate(row.dateFrom).slice(5)+"~"+formatDate(row.dateTo).slice(5)]} extraTitle={(row.typeName??row.typeCode)+" "+period(row)}
               status={<StatusChip tone={workLogTone[row.statusCode]}>{statusText[row.statusCode]}</StatusChip>}
               selected={selectedId===row.id}
               onClick={async()=>{if(!busy&&await canLeave()){setEditing(false);setCreating(false);setDraft(null);setSelectedId(row.id);pane.open()}}}/>)}
            {loadingList && rows.length === 0 ? <Loading /> : null}
            {!loadingList && rows.length === 0 ? <div className="cy-op-empty">沒有符合條件的工作日誌。</div> : null}
            <LoadMoreRow hasMore={paging.hasMore} loading={paging.loading} onMore={() => void paging.more()} />
          </div>
        </section>

        <section className="cy-op-panel cy-md-detail">
          <MasterDetailBack label="工作日誌清單" disabled={busy} onBack={async () => { if (editing) { if (busy || !await canLeave()) return; setEditing(false); setCreating(false); setDraft(null); } pane.close(); }} />
          {current?<form onKeyDown={enterAdvancesFields} onSubmit={e=>{e.preventDefault();if(editing)void save(e)}}>
            <div className="cy-record-header"><h2>{creating?"新增工作日誌":formatDate(current.logDate)}　{name} {selected&&<StatusChip tone={workLogTone[selected.statusCode]}>{statusText[selected.statusCode]}</StatusChip>}</h2>
            {editing?<div className="cy-record-actions"><Button type="button" tone="secondary" disabled={busy} onClick={()=>void cancelEdit()}>取消</Button><Button type="submit" disabled={busy}>儲存</Button></div>:compact?null:<RecordActions danger={deleteButton}>{actions}</RecordActions>}</div>
            {!creating&&selected?.statusCode==="created"&&selected.returnReason&&<div className="wl-returned" role="note">
              主管退回：{selected.returnReason}（{selected.returnedByName}，{selected.returnedAt&&dateTime(selected.returnedAt)}）</div>}
            <fieldset disabled={busy} className="wl-fields">
            <RecordSheet label="日誌資料" editing={editing} mobileColumns={2} rows={[{columns:"132px 128px 268px 90px minmax(0,1fr)",cells:[
              {label:"日誌類型",required:activeTypes.length>0,view:typeLabel(current.typeCode),edit:activeTypes.length?<select className="cy-op-input" aria-label="日誌類型" value={current.typeCode} onChange={e=>setDraft({...current,typeCode:e.target.value})}>
                <option value="">請選擇</option>
                {activeTypes.map(type=><option key={type.id} value={type.code}>{type.name}</option>)}
                {!creating&&selected&&!activeTypes.some(type=>type.code===selected.typeCode)&&<option value={selected.typeCode}>{typeLabel(selected.typeCode)}</option>}
              </select>:<output>{typeLabel(current.typeCode)}</output>},
              {label:"日誌日期",view:formatDate(current.logDate),edit:<DateInput className="cy-op-input" value={current.logDate} onChange={v=>setDraft({...current,logDate:v,...(current.logDate===current.dateFrom&&current.logDate===current.dateTo?{dateFrom:v,dateTo:v}:{})})}/>},
              {label:"工作期間",view:period(current),editGroup:<div className="wl-period">
                <DateInput aria-label="期間起" className="cy-op-input" value={current.dateFrom} onChange={v=>setDraft({...current,dateFrom:v})}/>
                <span>~</span>
                <DateInput aria-label="期間迄" className="cy-op-input" value={current.dateTo} min={current.dateFrom||undefined} onChange={v=>setDraft({...current,dateTo:v})}/>
              </div>},
              {label:"工作日數",view:current.workDays,edit:<input className="cy-op-input" inputMode="decimal" value={current.workDays} onChange={e=>setDraft({...current,workDays:e.target.value})}/>},
              {label:"備註",view:<>{current.note}</>,edit:<input className="cy-op-input" maxLength={500} value={current.note} onChange={e=>setDraft({...current,note:e.target.value})}/>},
            ]}]}/>
            <RecordRows title="工作內容" addLabel="項目" editing={editing} rows={current.entries} rowKey={r=>r.key} columns={columns} busy={busy} onInsert={addEntry} onRemove={removeEntry}/>
            </fieldset>
            {!editing&&selected?.reviewedAt&&<section className="cy-sheet-rows">
              <RecordSheet label="確認資訊" editing={false} rows={[{columns:"1fr 1.5fr 3fr",cells:[
                {label:"確認人員",view:selected.reviewerName||configuration?.people?.find(m=>m.id===selected.reviewedBy)?.name},
                {label:"確認時間",view:dateTime(selected.reviewedAt)},
                {label:"主管意見",view:selected.reviewRemark}
              ]}]}/>
              {scored&&<p>總分 {selected.finalScore}　平均日分 {selected.averageDailyScore}</p>}
            </section>}
          </form>:<MasterDetailEmpty title="尚未選擇工作日誌" loading={selectedId!==null&&failedId!==selectedId}/>}
          {compact&&!editing&&current&&selected&&((own&&selected.statusCode!=="reviewed")||(reviewer&&selected.statusCode!=="created"))&&<ActionBar>{actions}</ActionBar>}
        </section>
      </div>
      </>}
    </div>
  );
}

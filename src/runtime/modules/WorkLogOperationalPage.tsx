import {ReorderHandle} from "../../ui/actions/ReorderHandle";
import {RecordSheet,RecordRows,type RowColumn} from "../../ui/forms/RecordSheet";
import {ModuleSections} from "../../ui/mobile/ModuleSections";
import {Button} from "../../ui/primitives/Button";
import {returnWorkLog} from "../api/work-log-runtime-client";
import { DateInput } from "../../ui/forms/DateInput";
import {Field,CheckField,FormSection,RequiredRows} from "../../ui/forms/Field";
import { formatDate } from "../../ui/foundation/format";
import { StatusFilter } from "../../ui/data/StatusFilter";
import { workLogTone } from "./status-flow";
import { StatusChip } from "../../ui/primitives/StatusChip";
import { usePendingAction } from "../../ui/feedback/usePendingAction";
import { Loading } from "../../ui/feedback/Loading";
import { enterAdvancesFields, enterAdvancesThenSubmits } from "../../ui/foundation/enter-advance";
import { LoadMoreRow, useLoadMore } from "../../ui/data/useLoadMore";
import { taipeiToday } from "../../../shared/erp-query-history";
import { MasterDetailBack, MasterDetailEmpty, useMasterDetailPane } from "../../ui/layout/MasterDetail";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { DataViewToolbar } from "../../ui/data/DataViewToolbar";
import { ListRow } from "../../ui/mobile/ListRow";
import { ActionBar } from "../../ui/mobile/ActionBar";
import { OverflowMenu } from "../../ui/mobile/OverflowMenu";
import "./worklog-operational.css";
import { FeedbackBanner, useFeedbackMessage } from "../../ui/feedback/FeedbackProvider";
import { FormEvent, useCallback, useEffect, useId, useMemo, useState } from "react";
import { useSettingsSaved } from "./settings-events";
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
import { ApiClientError } from "../../api/client";
import {
  cancelWorkLogReview,
  createWorkLog,
  deleteWorkLogCreated,
  loadWorkLogConfiguration,
  loadWorkLogDetail,
  loadWorkLogStatistics,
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
  platformId: number | null;
  categories: CategoryDraft[];
}

interface WorkLogDraft {
  logDate: string;
  dateFrom: string;
  dateTo: string;
  workDays: string;
  typeCode: string;
  entries: EntryDraft[];
}

const statusText: Record<WorkLogStatusCode, string> = {
  created: "草稿",
  pending_review: "待審核",
  reviewed: "已審核",
};

const progressSteps: readonly { code: WorkLogStatusCode; label: string }[] = [
  { code: "created", label: "填寫" },
  { code: "pending_review", label: "待審核" },
  { code: "reviewed", label: "已審核" },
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
    platformId: null,
    categories: [],
  };
}

function newDraft(): WorkLogDraft {
  const date = today();
  return {
    logDate: date,
    dateFrom: date,
    dateTo: date,
    workDays: "1",
    typeCode: "日誌",
    entries: [newEntry()],
  };
}

function draftFromDetail(detail: WorkLogDetail): WorkLogDraft {
  return {
    logDate: detail.logDate,
    dateFrom: detail.dateFrom,
    dateTo: detail.dateTo,
    workDays: detail.workDays,
    typeCode: detail.typeCode,
    entries: detail.entries.map((entry) => ({
      key: `entry-${entry.id}`,
      entryTypeCode: entry.entryTypeCode,note:entry.note??"",
      content: entry.content ?? "",
      platformId: entry.platformId,
      categories: entry.categories.map((category) => ({
        key: `category-${category.id}`,
        workLogCategoryId: category.workLogCategoryId,
        quantity: category.quantity,
      })),
    })),
  };
}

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
  const [person,setPerson]=useState(0);
  const [month,setMonth]=useState(today().slice(0,7));
  const [configuration, setConfiguration] = useState<WorkLogConfiguration | null>(null);
  const [statistics, setStatistics] = useState<WorkLogStatisticsResult | null>(null);
  const [rows, setRows] = useState<readonly WorkLogSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selected, setSelected] = useState<WorkLogDetail | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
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
    if ((await reviewGuard.confirmNavigationAsync(description => confirm({ title: "放棄審核修改", description,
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
  const employeeId=tab==="mine"?actor:person||undefined;
  useEffect(()=>{
    if(tab!=="stats"||!month)return;
    let active=true;
    setStatistics(null);
    const dateTo=month+"-"+new Date(+month.slice(0,4),+month.slice(5),0).getDate();
    void loadWorkLogStatistics({employeeId,dateFrom:month+"-01",dateTo})
      .then(data=>{if(active)setStatistics(data)}).catch(e=>{if(active)reportError(errorMessage(e))});
    return ()=>{active=false};
  },[month,employeeId,tab,refreshEpoch]);

  useEffect(()=>{
    if(tab==="stats"||!configuration)return;
    let cancelled=false;
    const timer = window.setTimeout(() => {
      setLoadingList(true);
      const listQuery = {employeeId,
        q: query.trim() || undefined,
        statusCode: statusFilter ? statusFilter as WorkLogStatusCode : undefined,
        limit: 100,
      };
      void searchWorkLogs(listQuery)
        .then((result) => {
          if (cancelled) return;
          setRows(result.items);
          setStatusCounts(result.statusCounts ?? null);
          paging.reset(listQuery, result.nextCursor);
          if (!editing && !creating) {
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
  }, [query, statusFilter, refreshEpoch, editing, creating,employeeId,tab,configuration]);

  useEffect(() => {
    if (selectedId == null || creating) {
      setSelected(null);
      return;
    }
    let cancelled = false;
    void loadWorkLogDetail(selectedId)
      .then((detail) => {
        if (!cancelled) setSelected(detail);
      })
      .catch((error) => {
        if (!cancelled) {
          setSelected(null);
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

  async function startCreate() {
    if (busy || !await canLeave()) return;
    pane.open();
    setCreating(true);
    setEditing(true);
    setSelectedId(null);
    setSelected(null);
    setDraft(newDraft());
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
      reportError("沒有其他可加入的工作分類。");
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
    const issues=draft.entries.flatMap((entry,i)=>!entry.content.trim()&&!entry.categories.length
      ? ["工作項目 "+(i+1)+" 請填寫工作內容或分類"]:[]);
    if(issues.length){reportError(issues.join("；"));return;}

    const profile = {
      logDate: draft.logDate,
      dateFrom: draft.dateFrom,
      dateTo: draft.dateTo,
      workDays: draft.workDays.trim(),
      typeCode: draft.typeCode.trim(),
      entries: draft.entries.map((entry, entryIndex) => ({
        entryTypeCode: entry.entryTypeCode.trim(),note:entry.note.trim()||null,
        content: entry.content.trim() || null,
        platformId: entry.platformId,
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
      "工作日誌已送出審核。",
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
    if(!selected.scoring){
      void runAction(()=>reviewWorkLog(selected.id,{expectedRevision:selected.revision,workDays:selected.workDays,entries:[]}),"工作日誌已審核。");
      return;
    }
    setReviewDraft({ record: selected, workDays: selected.workDays, remark: selected.reviewRemark ?? "",
      entries: selected.entries.map(entry => ({ entryId: entry.id, content: entry.content || `工作項目 ${entry.id}`,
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
      "工作日誌審核完成。",
    )) setReviewDraft(null);
  }

  function cancelReview() {
    if (!selected || selected.statusCode !== "reviewed") return;
    setMessage(null);
    setReasonDraft({ record: selected, kind: "cancel", reason: "" });
  }

  async function saveReason(event: FormEvent) {
    event.preventDefault();
    if (!reasonDraft || busy) return;
    const value = reasonDraft, payload = { expectedRevision: value.record.revision, reason: value.reason.trim() || null };
    if (await runAction(() => value.kind === "withdraw" ? withdrawWorkLog(value.record.id, payload)
      : value.kind==="return"?returnWorkLog(value.record.id,payload): cancelWorkLogReview(value.record.id, payload), value.kind === "withdraw" ? "工作日誌已撤回，可繼續修改。"
      : value.kind==="return"?"已退回修改":"審核已取消，工作日誌回到待審核。")) setReasonDraft(null);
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
    return categoryById.get(categoryId)?.name ?? `Category #${categoryId}`;
  }

  function platformLabel(platformId: number | null): string {
    if (platformId == null) return "未指定平台";
    return platformById.get(platformId)?.name ?? `Platform #${platformId}`;
  }

  if (!listReady) return message?<FeedbackBanner message={message} tone={messageTone}/>:<Loading />;

  const current=draft??(selected&&selected.id===selectedId?draftFromDetail(selected):null);
  const own=selected?.employeeId===actor&&tab==="mine";
  const reviewer=!!configuration?.canReview&&selected?.employeeId!==actor&&tab==="review";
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
    {label:"工作分類",width:"17%",view:r=>r.categories.map(c=>categoryLabel(c.workLogCategoryId!)).join("、")|| (r.entryTypeCode==="工作"?"—":r.entryTypeCode),
     edit:(r,i)=><div className="wl-stack wl-categories">{(r.categories.length?r.categories:[null]).map((c,j)=>
      <select className="cy-op-input" key={c?.key??"empty"} aria-label="工作分類" value={c?.workLogCategoryId??""} onChange={e=>{
       if(!e.target.value)patchEntry(i,{categories:r.categories.filter((_,k)=>k!==j)});
       else if(!c)patchEntry(i,{categories:[{key:key("category"),workLogCategoryId:+e.target.value,quantity:"1"}]});
       else selectCategory(i,j,+e.target.value);
      }}><option value="">未分類</option>{configuration?.categories.filter(a=>a.isActive||a.id===c?.workLogCategoryId).map(a=><option key={a.id} value={a.id} disabled={r.categories.some((v,k)=>k!==j&&v.workLogCategoryId===a.id)}>{a.name}</option>)}</select>)}
      {r.categories.length>0&&configuration?.categories.some(a=>a.isActive&&!r.categories.some(c=>c.workLogCategoryId===a.id))&&<button aria-label="加入分類" className="cy-op-button mini soft" type="button" onClick={()=>addCategory(i)}>＋</button>}</div>},
    {label:"平台",width:"14%",view:r=>r.platformId?platformLabel(r.platformId):"—",edit:(r,i)=><select className="cy-op-input" value={r.platformId??""} onChange={e=>patchEntry(i,{platformId:+e.target.value||null})}><option value="">未指定</option>{configuration?.platforms.filter(a=>a.isActive||r.platformId===a.id).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>},
    {label:"工作內容",view:r=>r.content,edit:(r,i)=><textarea className="cy-op-input" rows={1} maxLength={4000} value={r.content} onChange={e=>patchEntry(i,{content:e.target.value})}/>},
    {label:"數量",width:"10%",view:r=>r.categories.map(c=>categoryById.get(c.workLogCategoryId!)?.inputMode==="boolean"?"✓":c.quantity).join("、")||"—",edit:(r,i)=><div className="wl-stack">{r.categories.map((c,j)=>categoryById.get(c.workLogCategoryId!)?.inputMode==="boolean"?<span key={c.key}>✓</span>:<input className="cy-op-input" key={c.key} aria-label="數量" inputMode="decimal" value={c.quantity} onChange={e=>patchCategory(i,j,{quantity:e.target.value})}/>)}</div>},
    {label:"備註",width:"17%",view:r=>r.note,edit:(r,i)=><input className="cy-op-input" maxLength={500} value={r.note} onChange={e=>patchEntry(i,{note:e.target.value})}/>},
  ];
  if(scored)columns.push({label:selected?.statusCode==="reviewed"?"得分":"試算",width:"11%",view:r=>{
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
  const actions=current&&selected&&!editing?<>{own&&selected.statusCode==="created"&&<>
    <Button type="button" tone="secondary" disabled={busy} onClick={startEdit}>修改</Button>
    <Button type="button" disabled={busy} onClick={()=>track("submit",submit())}>送出審核</Button>
    <OverflowMenu items={[{label:"刪除",danger:true,disabled:busy,onClick:()=>track("deleteDraft",deleteDraft())}]}/></>}
    {own&&selected.statusCode==="pending_review"&&<Button tone="secondary" disabled={busy} onClick={withdraw}>撤回審核</Button>}
    {reviewer&&selected.statusCode==="pending_review"&&<>
    <Button tone="secondary" disabled={busy} onClick={()=>setReasonDraft({record:selected,kind:"return",reason:""})}>退回修改</Button>
    <Button disabled={busy} onClick={review}>{scored?"審核計分":"審核通過"}</Button></>}
    {reviewer&&selected.statusCode==="reviewed"&&<Button tone="danger" disabled={busy} onClick={cancelReview}>取消審核</Button>}
    </>:null;
  return (
    <div className="cy-worklog-op">
      <ModuleSections label="工作日誌功能" value={tab} disabled={busy} sections={[
        {key:"mine",label:"我的日誌"},...(configuration?.canReview?[{key:"review",label:"日誌審核"}]:[]),
        ...(configuration?.canReview||configuration?.scoring?[{key:"stats",label:"績效統計"}]:[])
      ]} onChange={async next=>{
        if(next===tab||!await canLeave())return;
        setDraft(null);setCreating(false);setEditing(false);setSelected(null);setSelectedId(null);setRows([]);setPerson(0);pane.close();
        setQuery("");setStatusFilter(next==="review"?"pending_review":"");setMessage(null);setTab(next);
      }}/>
      {tab!=="mine"&&<div className="wl-filter">
       {tab==="stats"&&<input aria-label="統計月份" className="cy-op-input" type="month" value={month} onChange={e=>{if(e.target.value)setMonth(e.target.value)}}/>}
       {configuration?.canReview&&<select className="cy-op-input" aria-label="員工" value={person} onChange={e=>setPerson(+e.target.value)}><option value={0}>全部員工</option>{configuration.people?.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>}
      </div>}
      {confirmationDialog}
      <Dialog showCloseButton={false} open={reviewDraft !== null} title="審核工作日誌" size="large" dismissible={false}
        onClose={() => void closeReview()} footer={<div className="cy-dialog-action-row">
          <button type="button" className="cy-op-button" disabled={busy} onClick={() => void closeReview()}>取消</button>
          <button type="submit" form={reviewFormId} className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>完成審核</button>
        </div>}>
        {reviewDraft ? <form onKeyDown={enterAdvancesFields} id={reviewFormId} onSubmit={event => void saveReview(event)}>
    <FormSection>
          {message&&<p role="alert">{message}</p>}
          <RecordSheet label="審核資料" mobileColumns={2} editing rows={[{columns:"1fr 1fr 1fr 2fr",cells:[
           {label:"員工",view:reviewDraft.record.employee.displayName},
           {label:"日誌日期",view:formatDate(reviewDraft.record.logDate)},
           {label:"工作日數",required:true,view:null,edit:<input className="cy-op-input" inputMode="decimal" disabled={busy} value={reviewDraft.workDays} onChange={e=>setReviewDraft({...reviewDraft,workDays:e.target.value})}/>},
           {label:"整體審核備註",view:null,edit:<input className="cy-op-input" disabled={busy} value={reviewDraft.remark} onChange={e=>setReviewDraft({...reviewDraft,remark:e.target.value})}/>},
          ]}]}/>
          <table className="cy-op-table cy-rt"><thead><tr><th>工作內容</th><th style={{width:"15%"}}>試算</th><th style={{width:"18%"}}>核定分數</th><th style={{width:"28%"}}>項目審核備註</th></tr></thead>
          <tbody>{reviewDraft.entries.map((entry,i)=><tr key={entry.entryId}>
            <td data-label="工作內容">{entry.content}</td>
            <td data-label="試算">{estimate(reviewDraft.record.entries[i].categories)||"—"}</td>
            <td data-label="核定分數"><input className="cy-op-input" aria-label={"第"+(i+1)+"項核定分數"} inputMode="decimal" disabled={busy} value={entry.score} onChange={e=>setReviewDraft({...reviewDraft,entries:reviewDraft.entries.map(r=>r===entry?{...r,score:e.target.value}:r)})}/></td>
            <td data-label="項目審核備註"><input className="cy-op-input" aria-label={"第"+(i+1)+"項備註"} disabled={busy} value={entry.remark} onChange={e=>setReviewDraft({...reviewDraft,entries:reviewDraft.entries.map(r=>r===entry?{...r,remark:e.target.value}:r)})}/></td>
          </tr>)}</tbody></table>
    </FormSection>
  </form> : null}
      </Dialog>
      <Dialog showCloseButton={false} open={reasonDraft !== null} title={reasonDraft?.kind==="return"?"退回修改":reasonDraft?.kind === "cancel" ? "取消審核" : "撤回審核"}
        size="small" dismissible={false} onClose={() => void closeReason()} footer={<div className="cy-dialog-action-row">
          <button type="button" className="cy-op-button" disabled={busy} onClick={() => void closeReason()}>取消</button>
          <button type="submit" form={reasonFormId} className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>確認</button>
        </div>}>
        {reasonDraft ? <form onKeyDown={enterAdvancesThenSubmits} id={reasonFormId} onSubmit={event => void saveReason(event)}>
    <FormSection>
          <p>{formatDate(reasonDraft.record.logDate)}</p>
          {message ? <p role="alert" className="cy-auth-error">{message}</p> : null}
          <Field label="原因" required={reasonDraft.kind!=="withdraw"} size="l"><textarea className="cy-op-input" required={reasonDraft.kind!=="withdraw"} disabled={busy} value={reasonDraft.reason}
            onChange={event => setReasonDraft({ ...reasonDraft, reason: event.target.value })} /></Field>
        
    </FormSection>
  </form> : null}
      </Dialog>
      
      <FeedbackBanner message={message} tone={messageTone} />

      {tab==="stats"?<>
      <section className="cy-worklog-summary" aria-label="已審核統計">
        <div><span>已審核筆數</span><strong>{statistics?.reviewedCount ?? "—"}</strong></div>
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

      <table className="cy-op-table cy-rt"><thead><tr><th>日期</th><th>員工</th><th>工作日數</th><th>總分</th><th>平均日分</th></tr></thead>
      <tbody>{statistics?.points.map(r=><tr key={r.workLogId}><td data-label="日期">{formatDate(r.logDate)}</td><td data-label="員工">{r.employeeName}</td><td data-label="工作日數">{r.workDays}</td><td data-label="總分">{r.finalScore}</td><td data-label="平均日分">{r.averageDailyScore}</td></tr>)}</tbody></table>
      </>:<div className="cy-md" data-pane={pane.pane}>
        <section className="cy-op-panel cy-md-list" aria-label="工作日誌清單">
          {compact?<DataViewToolbar searchValue={query} onSearchChange={setQuery} searchLabel="搜尋工作日誌"
             searchPlaceholder="搜尋姓名、編號、內容"
             filters={<StatusFilter label="日誌狀態" value={statusFilter} onChange={setStatusFilter} counts={statusCounts}
               options={(Object.keys(statusText) as (keyof typeof statusText)[]).map(code=>({code,label:statusText[code],tone:workLogTone[code]}))}/>}
             activeFilterCount={statusFilter?1:0}
             actions={tab==="mine"&&<button type="button" className="cy-op-button primary" disabled={busy} onClick={()=>void startCreate()}>＋ 新增日誌</button>}
             resultSummary={loadingList?"載入中":paging.hasMore?`已載入 ${rows.length} 筆，還有更多`:`共 ${rows.length} 筆`}/>
            :          <div className="cy-md-toolbar">
            <div className="cy-md-toolbar-lead">
              {tab==="mine"&&<button type="button" className="cy-op-button primary" disabled={busy} onClick={() => void startCreate()}>＋ 新增日誌</button>}
              <input className="cy-op-input" type="search" aria-label="搜尋工作日誌" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜尋姓名、編號、內容" />
            </div>
            <StatusFilter label="日誌狀態" value={statusFilter} onChange={setStatusFilter} counts={statusCounts}
              options={(Object.keys(statusText) as (keyof typeof statusText)[]).map((code) => ({ code, label: statusText[code], tone: workLogTone[code] }))} />
            <div className="cy-md-count">{loadingList ? <Loading inline /> : (paging.hasMore ? `已載入 ${rows.length} 筆，還有更多` : `共 ${rows.length} 筆`)}</div>
          </div>}
          <div className="cy-op-list">
            {rows.map(row=>compact?<ListRow key={row.id} title={`${formatDate(row.logDate)} · ${row.workDays} 日`}
               subtitle={row.employeeName}
               trailing={<StatusChip tone={workLogTone[row.statusCode]}>{row.returnReason?"已退回":statusText[row.statusCode]}</StatusChip>}
               selected={selectedId===row.id}
               onClick={async()=>{if(!busy&&await canLeave()){setEditing(false);setCreating(false);setDraft(null);setSelectedId(row.id);pane.open()}}}/>
             :<button key={row.id} type="button" className={`cy-op-list-row cy-status-row wl-row ${selectedId===row.id?"active":""}`}
               aria-current={selectedId===row.id?"true":undefined}
               onClick={async()=>{if(!busy&&await canLeave()){setEditing(false);setCreating(false);setDraft(null);setSelectedId(row.id);pane.open()}}}>
               <strong>{formatDate(row.logDate)}</strong>
               <span>{tab==="mine"?row.workDays+" 日":row.employeeName}</span>
               <StatusChip tone={workLogTone[row.statusCode]}>{row.returnReason?"已退回":statusText[row.statusCode]}</StatusChip>
             </button>)}
            {loadingList && rows.length === 0 ? <Loading /> : null}
            {!loadingList && rows.length === 0 ? <div className="cy-op-empty">沒有符合條件的工作日誌。</div> : null}
            <LoadMoreRow hasMore={paging.hasMore} loading={paging.loading} onMore={() => void paging.more()} />
          </div>
        </section>

        <section className="cy-op-panel cy-md-detail">
          <MasterDetailBack label="工作日誌清單" disabled={busy} onBack={async () => { if (editing) { if (busy || !await canLeave()) return; setEditing(false); setCreating(false); setDraft(null); } pane.close(); }} />
          {current?<form onKeyDown={enterAdvancesFields} onSubmit={e=>{e.preventDefault();if(editing)void save(e)}}>
            <div className="cy-record-header"><h2>{creating?"新增工作日誌":formatDate(current.logDate)}　{name} {selected&&<StatusChip tone={workLogTone[selected.statusCode]}>{selected.returnReason?"已退回":statusText[selected.statusCode]}</StatusChip>}</h2>
            <div className="cy-record-actions">{editing?<><Button type="button" tone="secondary" disabled={busy} onClick={()=>void cancelEdit()}>取消</Button><Button type="submit" disabled={busy}>儲存</Button></>:compact?null:actions}</div></div>
            {selected?.returnReason&&<p className="cy-op-notice">退回原因　{selected.returnReason}</p>}
            <fieldset disabled={busy} className="wl-fields">
            <RecordSheet label="日誌資料" editing={editing} mobileColumns={2} rows={[{columns:"repeat(4,minmax(0,1fr))",cells:[
              {label:"日誌日期",view:formatDate(current.logDate),edit:<DateInput className="cy-op-input" value={current.logDate} onChange={v=>setDraft({...current,logDate:v,...(current.logDate===current.dateFrom&&current.logDate===current.dateTo?{dateFrom:v,dateTo:v}:{})})}/>},
              {label:"期間起",view:formatDate(current.dateFrom),edit:<DateInput className="cy-op-input" value={current.dateFrom} onChange={v=>setDraft({...current,dateFrom:v})}/>},
              {label:"期間迄",view:formatDate(current.dateTo),edit:<DateInput className="cy-op-input" value={current.dateTo} onChange={v=>setDraft({...current,dateTo:v})}/>},
              {label:"工作日數",view:current.workDays,edit:<input className="cy-op-input" inputMode="decimal" value={current.workDays} onChange={e=>setDraft({...current,workDays:e.target.value})}/>},
            ]}]}/>
            <RecordRows title="工作內容" addLabel="項目" editing={editing} rows={current.entries} rowKey={r=>r.key} columns={columns} busy={busy} onInsert={addEntry} onRemove={removeEntry}/>
            </fieldset>
            {!editing&&selected?.reviewedAt&&<p>已審核　{new Date(selected.reviewedAt).toLocaleString("zh-TW",{timeZone:"Asia/Taipei"})}　{scored&&"總分 "+selected.finalScore+"　平均日分 "+selected.averageDailyScore}　{selected.reviewRemark}</p>}
          </form>:<MasterDetailEmpty title="尚未選擇工作日誌"/>}
          {compact&&!editing&&current&&selected&&((own&&selected.statusCode!=="reviewed")||(reviewer&&selected.statusCode!=="created"))&&<ActionBar>{actions}</ActionBar>}
        </section>
      </div>}
    </div>
  );
}

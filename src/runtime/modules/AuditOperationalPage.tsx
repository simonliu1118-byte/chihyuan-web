import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { taipeiToday } from "../../../shared/erp-query-history";
import { loadAudit, loadSettings, type AuditActor, type AuditEvent } from "../api/settings-audit-client";
import { EXPAND_COLUMN_WIDTH } from "../../ui/actions/RowActions";
import { CompactTable } from "../../ui/data/CompactTable";
import { ExpandToggle } from "../../ui/data/ExpandToggle";
import { FilterMenu, NO_PERIOD, type FilterSection } from "../../ui/data/FilterMenu";
import { ListTable } from "../../ui/data/ListTable";
import { CycleButton, ListTools } from "../../ui/data/ListTools";
import { LoadMoreRow, useLoadMore } from "../../ui/data/useLoadMore";
import { useFeedbackMessage } from "../../ui/feedback/FeedbackProvider";
import { Loading } from "../../ui/feedback/Loading";
import { formatDateTimeSeconds, formatPerson } from "../../ui/foundation/format";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { ModuleSections } from "../../ui/mobile/ModuleSections";
import { AccountLogList } from "./AccountLogList";
import type { FieldLookup } from "./change-log-labels";
import { CHANGE_LOG_MODULES, changeRows, type ChangePart, type ChangeRow } from "./change-log-rows";

const RANGES = [{ value: "today", label: "今天" }, { value: "7", label: "近 7 天" }, { value: "30", label: "近 30 天" }] as const;
type Range = typeof RANGES[number]["value"];
type Query = Record<string, string>;
/** 台灣時間那一天的開始；迄日取隔天，才包含當天。 */
const dayStart = (day: string, add = 0) => new Date(Date.parse(day + "T00:00:00+08:00") + add * 86400000).toISOString();
function lookupDictionary(value: Awaited<ReturnType<typeof loadSettings>>):FieldLookup {
  const result:FieldLookup = {};
  const sections:{key:string;rows:readonly {id:number;name:string}[]}[]=[
    {key:"customerCategories",rows:value.customerCategories},
    {key:"customerStatuses",rows:value.customerStatuses},
    {key:"departments",rows:value.departments},
    {key:"itemCategories",rows:value.itemCategories},
    {key:"regions",rows:value.regions},
  ];
  for(const section of sections)result[section.key]=Object.fromEntries(section.rows.map(row=>[String(row.id),row.name]));
  return result;
}
const mergeNames=(a:FieldLookup,b:FieldLookup):FieldLookup=>
  Object.fromEntries([...new Set([...Object.keys(a),...Object.keys(b)])].map(key=>[key,{...a[key],...b[key]}]));
const text = (error: unknown) => error instanceof Error ? error.message : "異動紀錄無法讀取";
const Part = ({ part }: { part: ChangePart }) => part.after === undefined ? <>{part.label}</>
  : <>{part.label} {part.before === undefined ? null : <><span className="cy-change-old">{part.before}</span><span className="cy-change-arrow"> → </span></>}{part.after}</>;
/** 變更內容永遠一行；放不下時回報，由清單顯示展開箭頭。 */
function ChangeLine({ parts, onOverflow }: { parts: readonly ChangePart[]; onOverflow: (over: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null), report = useRef(onOverflow);
  report.current = onOverflow;
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const check = () => report.current(node.scrollWidth > node.clientWidth + 1);
    check();
    const watch = new ResizeObserver(check);
    watch.observe(node);
    return () => watch.disconnect();
  }, [parts]);
  return <div ref={ref} className="cy-change-line">{parts.length ? parts.map((part, index) => <Fragment key={index}>{index ? <span className="cy-change-gap">｜</span> : null}<Part part={part} /></Fragment>) : "—"}</div>;
}

/** Canonical Audit list renderer. Customer history and admin page share this owner. */
export function ChangeLogList({ role, customerId }: { role: "ADMIN" | "SUPER_ADMIN"; customerId?: number }) {
  const compact = useCompactLayout();
  const [q, setQ] = useState(""), [picked, setPicked] = useState<string[]>([]), [period, setPeriod] = useState(NO_PERIOD), [range, setRange] = useState<Range>("today");
  const [events, setEvents] = useState<readonly AuditEvent[]>([]), [actors, setActors] = useState<AuditActor[]>([]);
  const [settingNames, setSettingNames] = useState<FieldLookup>({}), [recordNames, setRecordNames] = useState<FieldLookup>({});
  const lookups = useMemo<FieldLookup>(() => mergeNames(settingNames, recordNames), [settingNames, recordNames]);
  const [loading, setLoading] = useState(true), [error, , setError] = useFeedbackMessage<string>("");
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set()), [over, setOver] = useState<ReadonlySet<number>>(new Set());
  const modules = CHANGE_LOG_MODULES.filter(row => role === "SUPER_ADMIN" || !row.superAdmin);
  const page = async (query: Query) => { const result = await loadAudit(query);
    if (result.actors) setActors(result.actors);
    setRecordNames(old => mergeNames(old, result.names ?? {}));
    return { items: result.events, nextCursor: result.nextCursor }; };
  const paging = useLoadMore<Query, AuditEvent>(page, setEvents, problem => setError(text(problem)));
  const { reset } = paging;
  const query: Query = { limit: "50" };
  if (customerId) query.relatedCustomerId = String(customerId);
  else {
    const types = modules.filter(row => picked.includes("m:" + row.key)).flatMap(row => row.types), people = picked.filter(value => value.startsWith("p:")).map(value => value.slice(2));
    if (types.length) query.entityTypes = types.join(",");
    if (types.includes("erp_item_query")) query.includeErpQueries = "true";
    if (people.length) query.actorEmployeeIds = people.join(",");
    if (q.trim()) query.q = q.trim().slice(0, 100);
    if (period.from || period.to) { if (period.from) query.occurredFrom = dayStart(period.from); if (period.to) query.occurredTo = dayStart(period.to, 1); }
    else query.occurredFrom = dayStart(taipeiToday(), range === "today" ? 0 : range === "7" ? -6 : -29);
  }
  const key = JSON.stringify(query);
  useEffect(() => {
    let active = true;
    const next = JSON.parse(key) as Query;
    setLoading(true); setError(""); setOpen(new Set()); reset(next, null);
    void page(next).then(result => { if (active) { setEvents(result.items); reset(next, result.nextCursor); } })
      .catch(problem => { if (active) { setEvents([]); setError(text(problem)); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let active = true;
    void loadSettings().then(settings => { if (active) setSettingNames(lookupDictionary(settings)); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const rows = useMemo(() => changeRows(events, lookups), [events, lookups]);
  const toggle = (id: number) => setOpen(old => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
  const overflow = (id: number) => (value: boolean) => setOver(old => { if (old.has(id) === value) return old; const next = new Set(old); if (value) next.add(id); else next.delete(id); return next; });
  // Scheduled jobs (backups, ERP agent) have no person behind them.
  const who = (row: ChangeRow) => row.event.actor ? formatPerson(row.event.actor) : "系統";
  const line = (row: ChangeRow) => <ChangeLine parts={row.parts} onOverflow={overflow(row.id)} />;
  const title = (row: ChangeRow) => `${row.module} ${row.action} ${row.target}`;
  const sections: FilterSection[] = [
    { key: "module", label: "模組", groups: [{ key: "module", options: modules.map(row => ({ value: "m:" + row.key, label: row.label })) }] },
    { key: "person", label: "人員", groups: [{ key: "person", options: actors.map(person => ({ value: "p:" + person.id, label: formatPerson(person) })) }] },
  ];
  return <section className={customerId ? "cy-change-log" : "cy-op-panel cy-change-log"} aria-label="異動清單">
    {customerId ? null : <ListTools wide search={{ value: q, onChange: setQ, label: "搜尋異動紀錄", placeholder: "品號、編號、異動內容", wait: true }}
      count={rows.length} hasMore={paging.hasMore} loading={loading}>
      <FilterMenu value={picked} onChange={setPicked} period={{ value: period, onChange: setPeriod }} sections={sections} />
      <CycleButton label="時間範圍" options={RANGES} value={range} onChange={value => { setPeriod(NO_PERIOD); setRange(value); }} />
    </ListTools>}
    {error ? <div role="alert" className="cy-op-notice danger">{error}</div> : null}
    {loading && !rows.length ? <Loading /> : !rows.length ? <p className="cy-op-empty">此範圍尚無異動紀錄。</p> : compact
      ? <CompactTable label="異動紀錄" columns={[{ key: "at", label: "時間", width: 74 }, { key: "who", label: "人員", width: 54 }, { key: "what", label: "內容" }]}
        rows={rows.map(row => { const at = formatDateTimeSeconds(row.at), more = over.has(row.id);
          return { key: row.id, label: title(row), expanded: open.has(row.id), onToggle: more ? () => toggle(row.id) : undefined,
            cells: { at: <>{at.slice(0, 4) === taipeiToday().slice(0, 4) ? at.slice(5, 10) : at.slice(2, 10)}<br />{at.slice(11)}</>, who: who(row),
              what: <><div className="cy-change-kind">{row.module}・{row.action}</div>{row.target === "—" ? null : <div>{row.target}</div>}{line(row)}</> },
            expansion: more ? <ul className="cy-change-parts">{row.parts.map((part, index) => <li key={index}><Part part={part} /></li>)}</ul> : undefined }; })} />
      : <ListTable label="異動紀錄" className="cy-change-table" minWidth={980} widths={[46, 150, 72, 82, 128, 210, undefined, EXPAND_COLUMN_WIDTH]}
        heads={[{ key: "n", label: "項次", align: "center" }, { key: "at", label: "時間" }, { key: "who", label: "人員" }, { key: "module", label: "模組" }, { key: "action", label: "動作" },
          { key: "target", label: "對象" }, { key: "what", label: "變更內容" }, { key: "open", label: "", ariaLabel: "展開" }]}>
        <tbody>{rows.map((row, index) => { const expanded = open.has(row.id) && over.has(row.id);
          return <Fragment key={row.id}><tr><td>{index + 1}</td><td className="cy-nowrap">{formatDateTimeSeconds(row.at)}</td><td>{who(row)}</td><td>{row.module}</td><td>{row.action}</td><td>{row.target}</td>
            <td>{line(row)}</td><td className="is-center">{over.has(row.id) ? <ExpandToggle expanded={expanded} onToggle={() => toggle(row.id)} label={title(row)} /> : null}</td></tr>
            {expanded ? row.parts.map((part, at) => <tr key={at} className="cy-change-sub"><td colSpan={6} /><td colSpan={2}><Part part={part} /></td></tr>) : null}</Fragment>; })}</tbody></ListTable>}
    <LoadMoreRow hasMore={paging.hasMore} loading={paging.loading} onMore={() => void paging.more()} />
  </section>;
}
export function AuditOperationalPage({role}:{role:"ADMIN"|"SUPER_ADMIN"}) {
  const [section,setSection]=useState<"data"|"account">("data");
  if(role!=="SUPER_ADMIN")return <ChangeLogList role={role}/>;
  return <div>
    <ModuleSections label="異動紀錄" sections={[{key:"data",label:"資料異動"},{key:"account",label:"帳號紀錄"}] as const} value={section} onChange={setSection}/>
    {section==="data"?<ChangeLogList role={role}/>:<AccountLogList/>}
  </div>;
}

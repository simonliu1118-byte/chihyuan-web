import { useEffect, useState } from "react";
import { loadAccountLog, type AccountLogEvent } from "../../identity/identity-client";
import { CompactTable } from "../../ui/data/CompactTable";
import { FilterMenu, NO_PERIOD } from "../../ui/data/FilterMenu";
import { CycleButton, ListTools } from "../../ui/data/ListTools";
import { LoadMoreRow, useLoadMore } from "../../ui/data/useLoadMore";
import { Loading } from "../../ui/feedback/Loading";
import { useFeedbackMessage } from "../../ui/feedback/FeedbackProvider";
import { formatDateTimeSeconds } from "../../ui/foundation/format";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { ACCOUNT_ACTIONS, accountAction, accountActor, accountContent, accountTarget } from "./account-log";

type Row = AccountLogEvent & { id: string };
type Query = Record<string, string>;
const SCOPES = [{ value: "account", label: "帳號異動" }, { value: "all", label: "含密碼與驗證" }] as const;
const fetchPage = async (query: Query) => {
  const result = await loadAccountLog(query);
  return { items: result.events.map(event => ({ ...event, id: event.eventId })), nextCursor: result.nextCursor };
};
const text = (error: unknown) => error instanceof Error ? error.message : "帳號紀錄無法讀取";
/** 台灣時間那一天的開始；迄日取隔天，才包含當天。 */
const dayStart = (day: string, add = 0) => new Date(Date.parse(day + "T00:00:00+08:00") + add * 86400000).toISOString();
/** 手機欄位窄，「編號 姓名」「日期 時間」在空白處分兩行。 */
const twoLines = (value: string) => { const at = value.indexOf(" "); return at < 0 ? value : <>{value.slice(0, at)}<br />{value.slice(at + 1)}</>; };

/** 帳號中心（CYID）的員工、角色、App 權限異動；僅超級管理員（使用者 2026-12-28）。 */
export function AccountLogList() {
  const compact = useCompactLayout();
  const [q, setQ] = useState(""), [actions, setActions] = useState<string[]>([]), [period, setPeriod] = useState(NO_PERIOD);
  const [scope, setScope] = useState<"account" | "all">("account");
  const [rows, setRows] = useState<readonly Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, , setError] = useFeedbackMessage<string>("");
  const paging = useLoadMore<Query, Row>(fetchPage, setRows, problem => setError(text(problem)));
  const { reset } = paging;
  const query: Query = { limit: "50", scope };
  if (q.trim()) query.q = q.trim().slice(0, 100);
  if (actions.length) query.actions = actions.join(",");
  if (period.from) query.from = dayStart(period.from);
  if (period.to) query.to = dayStart(period.to, 1);
  const key = JSON.stringify(query);
  useEffect(() => {
    let active = true;
    const next = JSON.parse(key) as Query;
    setLoading(true); setError(""); reset(next, null);
    void fetchPage(next).then(page => { if (active) { setRows(page.items); reset(next, page.nextCursor); } })
      .catch(problem => { if (active) { setRows([]); setError(text(problem)); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  return <section className="cy-op-panel cy-change-log" aria-label="帳號紀錄清單">
    <ListTools wide search={{ value: q, onChange: setQ, label: "搜尋帳號紀錄", placeholder: "員工編號、姓名", wait: true }}
      count={rows.length} hasMore={paging.hasMore} loading={loading}>
      <FilterMenu value={actions} onChange={setActions} period={{ value: period, onChange: setPeriod }}
        sections={[{ key: "action", label: "動作", groups: [{ key: "action", options: ACCOUNT_ACTIONS }] }]} />
      <CycleButton label="紀錄範圍" options={SCOPES} value={scope} onChange={setScope} />
    </ListTools>
    {error ? <div role="alert" className="cy-op-notice danger">{error}</div> : null}
    {loading && !rows.length ? <Loading /> : compact
      ? <CompactTable label="帳號紀錄" empty="沒有符合的帳號紀錄。"
        columns={[{ key: "at", label: "時間", width: 88 }, { key: "target", label: "對象", width: 62 }, { key: "action", label: "動作／內容" }]}
        rows={rows.map(row => { const content = accountContent(row);
          return { key: row.id, label: accountAction(row),
            cells: { at: twoLines(formatDateTimeSeconds(row.occurredAt)), target: twoLines(accountTarget(row)),
              action: <>{accountAction(row)}{content === "—" ? null : <><br />{content}</>}</> },
            details: [{ label: "操作人", value: accountActor(row), wide: true }] }; })} />
      : !rows.length ? <p className="cy-op-empty">沒有符合的帳號紀錄。</p>
      : <div className="cy-change-log-wrap"><table className="cy-sheet-table cy-rt cy-change-log-table" aria-label="帳號紀錄">
        <colgroup>{[52, 172, 130, 130, 150].map((width, at) => <col key={at} style={{ width }} />)}<col /></colgroup>
        <thead><tr><th scope="col" className="cy-sheet-seq">項次</th>
          {["時間（台灣）", "操作人", "對象員工", "動作", "內容"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={row.id}><td className="cy-sheet-seq">{index + 1}</td>
          {[formatDateTimeSeconds(row.occurredAt), accountActor(row), accountTarget(row), accountAction(row), accountContent(row)]
            .map((value, at) => <td key={at}><span className={"cy-sheet-value" + (at ? "" : " cy-change-log-time")}>{value}</span></td>)}</tr>)}</tbody></table></div>}
    <LoadMoreRow hasMore={paging.hasMore} loading={paging.loading} onMore={() => void paging.more()} />
  </section>;
}

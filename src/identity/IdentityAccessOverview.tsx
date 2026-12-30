import { useMemo, type ReactNode } from "react";
import { IconButton } from "../ui/actions/IconButton";
import { Icons } from "../ui/actions/icons";
import { StatusChip } from "../ui/primitives/StatusChip";
import type { StatusTone } from "../runtime/modules/status-flow";
import type { IdentityEmployeeRow } from "./identity-client";

/** One column of the access overview: another CY system, or a CY Web module. */
export interface AccessColumn {
  key: string;
  label: string;
  group: "系統使用權" | "業務模組" | "ERP 查詢";
  kind: "app" | "module";
  /** The grants this module needs too (進貨輔助, user 2026-10-21); shown as a tooltip only. */
  hint?: string;
  /** How the column relates to a required grant: the grant that needs others, or one of those it needs. */
  role?: "dependent" | "required";
  code: string;
  disabledReason?: string;
}

/** Short table headers (the full name stays in the header tooltip). Sub-permissions read 「└xx」. */
const SHORT_LABELS: Readonly<Record<string, string>> = {
  CUSTOMERS: "客戶", ITEMS: "商品", ITEMS_COST_MARGIN: "毛利", ITEMS_NAME_TAG_NOTICE: "標籤通知", DEFECTS: "瑕疵", ORDERS: "工單", ORDERS_SHIPPING: "出貨作業", OUTSOURCING: "委外", WORKLOGS: "日誌",
  ERP_ITEM_QUERY: "商品查", ERP_CUSTOMER_QUERY: "銷貨單", ERP_RECEIVABLE_QUERY: "未收款", ERP_SUPPLIER_QUERY: "進貨單",
  ERP_RESTOCK_ASSIST: "進貨", ERP_ITEM_COST: "進價",
  ORDERING: "叫貨", ORDERING_CN_PURCHASE: "中國",
  STORE_CUSTOMER_ORDERS: "門市訂購", STORE_REPAIRS: "門市維修", STORE_STOCKTAKE: "門市盤點", STORE_MONTHLY_TODOS: "門市待辦",
  BOT_CENTER: "BOT", ANNOUNCEMENT_PUBLISH: "公告發布", PERSONAL_NOTICE_SEND: "通知發送", HR_LEGAL_CONFIRM: "法規確認",
  FINANCE_RECEIPT_NOTICE: "收款通知", FINANCE_RECONCILE: "對帳", FINANCE_PAYABLE: "應付",
};

export function columnShortLabel(column: AccessColumn): string {
  if (column.kind === "app") return column.label.replace(/^CY/, "").replace(/Web$/, "") || column.label;
  return SHORT_LABELS[column.code] ?? column.label;
}

/** A granted cell: a small solid accent circle with a white check. */
export function GrantMark({ granted, label }: { granted: boolean; label: string }) {
  return granted
    ? <span className="cy-grant-dot" role="img" aria-label={`${label}：有權限`}>{Icons.check}</span>
    : <span className="cy-grant-none" role="img" aria-label={`${label}：沒有`} />;
}

export interface AccessOverviewProps {
  rows: readonly IdentityEmployeeRow[];
  columns: readonly AccessColumn[];
  /** Show the 權限群組 column (identity admins only). */
  showGroup: boolean;
  allowed: (employee: IdentityEmployeeRow, column: AccessColumn) => boolean;
  roleLabel: (employee: IdentityEmployeeRow) => string;
  groupLabel: (employee: IdentityEmployeeRow) => ReactNode;
  state: (employee: IdentityEmployeeRow) => { label: string; shortLabel: string; tone: StatusTone };
  /** Whether the person's modal has anything to do for this viewer (shows the pencil). */
  canOpen: (employee: IdentityEmployeeRow) => boolean;
  onOpen: (employee: IdentityEmployeeRow) => void;
}

/** Full header text: sub-permissions read 「└ 成本及毛利分析」 (the part after 「－」), everything else its full name. */
export function columnHeaderLabel(column: AccessColumn): string {
  // Apps drop the CY prefix / Web suffix (CYAccountingWeb → Accounting) so a 64px column never breaks a Latin name into three lines; the title keeps the full name.
  if (column.kind === "app") return columnShortLabel(column);
  if (column.role !== "dependent") return column.label;
  return "└ " + (column.label.includes("－") ? column.label.split("－").slice(1).join("－") : column.label);
}

/** Split the columns into two bands of about equal width; a sub-permission never starts the second band. */
export function splitAccessBands<T extends { role?: string }>(columns: readonly T[]): [T[], T[]] {
  const n = columns.length;
  let cut = Math.ceil(n / 2);
  for (let d = 0; d < n; d++) {
    const a = cut + d, b = cut - d;
    if (a < n && columns[a].role !== "dependent") { cut = a; break; }
    if (b > 0 && columns[b].role !== "dependent") { cut = b; break; }
  }
  return [columns.slice(0, cut), columns.slice(cut)];
}

/** 使用者總表: read-only grid of who holds which system / module, one row per user with horizontal scroll (user 2026-12-06: two bands were harder to read); the person modal does the editing. */
export function AccessOverviewTable({ rows, columns, showGroup, allowed, roleLabel, groupLabel, state, canOpen, onOpen }: AccessOverviewProps) {
  const bandA = useMemo(() => [...columns], [columns]);
  const width = bandA.length;
  const groupHeads = (band: AccessColumn[], continued: boolean) => {
    const result: { label: string; span: number }[] = [];
    band.forEach((column, index) => {
      const last = result[result.length - 1];
      if (index > 0 && band[index - 1].group === column.group) last.span++;
      else result.push({ label: index === 0 && continued && column.group === bandA[bandA.length - 1]?.group ? `${column.group}（續）` : column.group, span: 1 });
    });
    if (band.length < width) result.push({ label: "", span: width - band.length });
    return result;
  };
  const isStart = (band: AccessColumn[], index: number) => index === 0 || band[index - 1].group !== band[index].group;
  const headRows = columns.length ? 2 : 1;
  const renderBandHead = (band: AccessColumn[], continued: boolean, first: boolean) => <>
    <tr className={first ? undefined : "cy-matrix-band-2"}>
      {first ? <>
        <th rowSpan={headRows} className="cy-matrix-person">使用者</th>
        <th rowSpan={headRows} className="cy-matrix-state">狀態</th>
        <th rowSpan={headRows} className="cy-matrix-role">權限</th>
        {showGroup ? <th rowSpan={headRows} className="cy-matrix-group">群組</th> : null}
      </> : null}
      {groupHeads(band, continued).map((item, index) => <th key={index} colSpan={item.span} className={"cy-matrix-group-head" + (item.label ? " is-group-start" : " is-filler")}>{item.label}</th>)}
      {first ? <th rowSpan={headRows} className="cy-matrix-edit">調整</th> : null}
    </tr>
    <tr>{band.map((column, index) => <th key={column.key} title={column.hint ? `${column.label}（${column.hint}）` : column.label}
      className={"cy-matrix-col" + (column.kind === "app" ? " is-app" : "") + (column.role === "dependent" ? " is-sub" : "") + (isStart(band, index) ? " is-group-start" : "")}>{columnHeaderLabel(column)}</th>)}
      {band.length < width ? <th colSpan={width - band.length} className="cy-matrix-col is-filler" /> : null}
    </tr>
  </>;
  return <div className="cy-identity-matrix-scroll">
    <table className="cy-op-table cy-group-table cy-identity-matrix">
      <colgroup>
        <col className="cy-col-person" />
        <col className="cy-col-state" />
        <col className="cy-col-role" />
        {showGroup ? <col className="cy-col-group" /> : null}
        {Array.from({ length: columns.length ? width : 0 }, (_, index) => <col key={index} className="cy-col-mod" />)}
        <col className="cy-col-edit" />
      </colgroup>
      <thead>
        {columns.length ? renderBandHead(bandA, false, true) : <tr>
          <th className="cy-matrix-person">使用者</th><th className="cy-matrix-state">狀態</th><th className="cy-matrix-role">權限</th>
          {showGroup ? <th className="cy-matrix-group">群組</th> : null}<th className="cy-matrix-edit">調整</th>
        </tr>}
      </thead>
      {rows.map((employee) => {
        const status = state(employee);
        const openable = canOpen(employee);
        const superAdmin = employee.workspace_role === "SUPER_ADMIN";
        const span = 1;
        const cells = (band: AccessColumn[]) => <>
          {band.map((column, index) => <td key={column.key} className={"cy-matrix-cell" + (column.role === "dependent" ? " is-sub" : "") + (isStart(band, index) ? " is-group-start" : "")}>
            <GrantMark granted={allowed(employee, column)} label={`${employee.name}「${column.label}」`} />
          </td>)}
          {band.length < width ? <td colSpan={width - band.length} className="cy-matrix-cell is-filler" /> : null}
        </>;
        return <tbody key={employee.employee_id} className={"cy-matrix-user" + (openable ? " is-openable" : "")} onClick={openable ? () => onOpen(employee) : undefined}>
          <tr className="cy-matrix-r1">
            <th scope="row" rowSpan={span} className="cy-matrix-person">
              <div className="cy-matrix-person-line">
                <span className="cy-matrix-no cy-nowrap">{employee.employee_no}</span>
                <strong>{employee.name}</strong>
              </div>
            </th>
            <td rowSpan={span} className="cy-matrix-state"><StatusChip tone={status.tone}><span title={status.label}>{status.shortLabel}</span></StatusChip></td>
            <td rowSpan={span} className="cy-matrix-role cy-nowrap">{roleLabel(employee)}</td>
            {showGroup ? <td rowSpan={span} className="cy-matrix-group cy-nowrap">{groupLabel(employee)}</td> : null}
            {columns.length && superAdmin
              ? <td colSpan={width} className="cy-matrix-all is-group-start"><span className="cy-matrix-all-pill">超級管理員擁有全部權限</span></td>
              : columns.length ? cells(bandA) : null}
            <td rowSpan={span} className="cy-matrix-edit">{openable
              ? <IconButton variant="table" icon={Icons.edit} label={`調整 ${employee.name} 的權限`} tooltip="調整權限" onClick={() => onOpen(employee)} />
              : null}</td>
          </tr>
        </tbody>;
      })}
    </table>
    {rows.length === 0 ? <div className="cy-op-empty">沒有符合條件的使用者。</div> : null}
  </div>;
}

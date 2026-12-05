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
  CUSTOMERS: "客戶", ITEMS: "商品", ITEMS_COST_MARGIN: "毛利", DEFECTS: "瑕疵", ORDERS: "工單", OUTSOURCING: "委外", WORKLOGS: "日誌",
  ERP_ITEM_QUERY: "商品查", ERP_CUSTOMER_QUERY: "客戶查", ERP_RECEIVABLE_QUERY: "未收款", ERP_SUPPLIER_QUERY: "供應商",
  ERP_RESTOCK_ASSIST: "進貨", ERP_ITEM_COST: "進價",
  ORDERING: "叫貨", ORDERING_CN_PURCHASE: "中國",
  STORE_CUSTOMER_ORDERS: "門市訂購", STORE_REPAIRS: "門市維修", STORE_STOCKTAKE: "門市盤點", STORE_MONTHLY_TODOS: "門市待辦",
  BOT_CENTER: "BOT", ANNOUNCEMENT_PUBLISH: "公告發布", PERSONAL_NOTICE_SEND: "通知發送",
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
  currentEmployeeId: string;
  allowed: (employee: IdentityEmployeeRow, column: AccessColumn) => boolean;
  roleLabel: (employee: IdentityEmployeeRow) => string;
  groupLabel: (employee: IdentityEmployeeRow) => ReactNode;
  state: (employee: IdentityEmployeeRow) => { label: string; shortLabel: string; tone: StatusTone };
  /** Whether the person's modal has anything to do for this viewer (shows the pencil). */
  canOpen: (employee: IdentityEmployeeRow) => boolean;
  onOpen: (employee: IdentityEmployeeRow) => void;
}

/** 使用者總表: read-only grid of who holds which system / module; the person modal does the editing. */
export function AccessOverviewTable({ rows, columns, showGroup, currentEmployeeId, allowed, roleLabel, groupLabel, state, canOpen, onOpen }: AccessOverviewProps) {
  const groups = useMemo(() => {
    const result: { group: AccessColumn["group"]; span: number }[] = [];
    for (const column of columns) {
      const last = result[result.length - 1];
      if (last?.group === column.group) last.span++; else result.push({ group: column.group, span: 1 });
    }
    return result;
  }, [columns]);
  const starts = useMemo(() => new Set(columns.filter((column, index) => index === 0 || columns[index - 1].group !== column.group).map((column) => column.key)), [columns]);
  const rowSpan = columns.length ? 2 : 1;
  return <div className="cy-identity-matrix-scroll">
    <table className="cy-op-table cy-identity-matrix">
      <colgroup>
        <col />
        <col className="cy-col-state" />
        <col className="cy-col-role" />
        {showGroup ? <col className="cy-col-group" /> : null}
        {columns.map((column) => <col key={column.key} className={column.kind === "app" ? "cy-col-app" : "cy-col-mod"} />)}
        <col className="cy-col-edit" />
      </colgroup>
      <thead>
        <tr>
          <th rowSpan={rowSpan} className="cy-matrix-person">使用者</th>
          <th rowSpan={rowSpan} className="cy-matrix-state">狀態</th>
          <th rowSpan={rowSpan} className="cy-matrix-role">權限</th>
          {showGroup ? <th rowSpan={rowSpan} className="cy-matrix-group">群組</th> : null}
          {groups.map((item) => <th key={item.group} colSpan={item.span} className="cy-matrix-group-head is-group-start">{item.group}</th>)}
          <th rowSpan={rowSpan} className="cy-matrix-edit">調整</th>
        </tr>
        {columns.length ? <tr>{columns.map((column) => {
          const sub = column.role === "dependent";
          const short = columnShortLabel(column);
          return <th key={column.key} className={"cy-matrix-col" + (column.kind === "app" ? " is-app" : "") + (sub ? " is-sub" : "") + (starts.has(column.key) ? " is-group-start" : "")}
            title={column.label}>{sub ? `└${short}` : short}</th>;
        })}</tr> : null}
      </thead>
      <tbody>{rows.map((employee) => {
        const status = state(employee);
        const own = employee.employee_id === currentEmployeeId;
        const openable = canOpen(employee);
        const superAdmin = employee.workspace_role === "SUPER_ADMIN";
        return <tr key={employee.employee_id} className={openable ? "is-openable" : undefined} onClick={openable ? () => onOpen(employee) : undefined}>
          <th scope="row" className="cy-matrix-person">
            <div className="cy-matrix-person-line">
              <strong>{employee.name}{own ? "（你）" : ""}</strong>
              <span className="cy-matrix-no cy-nowrap">{employee.employee_no}</span>
            </div>
          </th>
          <td className="cy-matrix-state"><StatusChip tone={status.tone}><span title={status.label}>{status.shortLabel}</span></StatusChip></td>
          <td className="cy-matrix-role cy-nowrap">{roleLabel(employee)}</td>
          {showGroup ? <td className="cy-matrix-group cy-nowrap">{groupLabel(employee)}</td> : null}
          {columns.length && superAdmin
            ? <td colSpan={columns.length} className="cy-matrix-all is-group-start"><span className="cy-matrix-all-pill">超級管理員擁有全部權限</span></td>
            : columns.map((column) => <td key={column.key} className={"cy-matrix-cell" + (column.role === "dependent" ? " is-sub" : "") + (starts.has(column.key) ? " is-group-start" : "")}>
              <GrantMark granted={allowed(employee, column)} label={`${employee.name}「${column.label}」`} />
            </td>)}
          <td className="cy-matrix-edit">{openable
            ? <IconButton variant="table" icon={Icons.edit} label={`調整 ${employee.name} 的權限`} tooltip="調整權限" onClick={() => onOpen(employee)} />
            : null}</td>
        </tr>;
      })}</tbody>
    </table>
    {rows.length === 0 ? <div className="cy-op-empty">沒有符合條件的使用者。</div> : null}
  </div>;
}

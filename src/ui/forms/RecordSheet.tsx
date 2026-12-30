import type { Key, ReactElement, ReactNode } from "react";
import { Field } from "./Field";
import { IconButton } from "../actions/IconButton";
import { RowActions, rowActionsWidth } from "../actions/RowActions";
import { Icons } from "../actions/icons";
import { CompactTable } from "../data/CompactTable";
import { useCompactLayout } from "../foundation/useCompactLayout";
import "./record-sheet.css";

/**
 * Table-style record sheet (PROJECT_RULES §5, user 2026-11-03): labels above values, the same layout
 * for viewing and editing. Each row sets its own column widths as a CSS grid template, so a column
 * edge can line up with the row below (for example `calc(25% - 7em)`). Editing cells keep the shared
 * Field, whose label is announced but not shown; the visible label is the header cell.
 */
export interface SheetCell {
  label: string;
  required?: boolean;
  mono?: boolean;
  view: ReactNode;
  edit?: ReactElement;
  /** A labelled group of controls, each with its own field label. */
  editGroup?: ReactNode;
  editable?: boolean;
  /** Grid columns this cell spans, so rows can share one column grid and their lines line up. */
  span?: number;
  /** Extra control in the header cell while editing (for example 同戶籍地址). */
  headExtra?: ReactNode;
}
export interface SheetRow { columns: string; cells: SheetCell[] }

export function RecordSheet({ label, editing, rows, side, mobileColumns, labels, pairs = false }: {
  label: string; editing: boolean; rows: SheetRow[];
  side?: { label:string; content:ReactNode; rowCount:number }; mobileColumns?: 2;
  /** 小視窗（Dialog size="small"）：電腦也用手機的「左欄名、右內容」，一欄一行（使用者 2026-12-29）。 */
  labels?: "left";
  /** 搭配 labels="left"、Dialog size="medium"：一列兩個項目，整列的項目給 `span: 2`；手機兩欄並排、欄名在上（使用者 2026-12-29）。 */
  pairs?: boolean;
}) {
  const renderRow = (row:SheetRow, index:number) => <div key={index} className="cy-sheet-row" style={{ gridTemplateColumns: row.columns }}>
      {row.cells.map((cell, i) => <div key={"h" + cell.label} style={cell.span ? { gridColumn: "span " + cell.span } : undefined}
        className={"cy-sheet-head" + (cell.editable ? " cy-sheet-editable" : "") + (i === row.cells.length - 1 ? " last" : "") + (editing && cell.headExtra ? " has-extra" : "")}>{cell.label}
        {editing && cell.required ? <span className="cy-field-required" aria-hidden="true">＊</span> : null}
        {editing && cell.headExtra ? <span className="cy-sheet-head-extra">{cell.headExtra}</span> : null}</div>)}
      {row.cells.map((cell, i) => <div key={"v" + cell.label} data-label={cell.label} data-required={editing && cell.required ? "" : undefined} data-wide={cell.span && cell.span>1 ? "" : undefined} style={cell.span ? { gridColumn: "span " + cell.span } : undefined}
        className={"cy-sheet-cell" + (cell.editable ? " cy-sheet-editable" : "") + (cell.mono ? " mono" : "") + (i === row.cells.length - 1 ? " last" : "")}>
        {editing && cell.editGroup ? cell.editGroup : editing && cell.edit ? <Field label={cell.label} required={cell.required} presentation="cell">{cell.edit}</Field>
          : <span className="cy-sheet-value">{isEmpty(cell.view) ? "—" : cell.view}</span>}
        {/* Phones hide the header row, so the header control moves into the cell there. */}
        {editing && cell.headExtra ? <span className="cy-sheet-cell-extra">{cell.headExtra}</span> : null}
      </div>)}
    </div>;
  return <div className={"cy-sheet" + (editing ? " editing" : "") + (mobileColumns===2 || pairs ? " cy-sheet-mobile-pairs" : "") + (labels==="left" ? pairs ? " labels-pairs" : " labels-left" : "")} role="group" aria-label={label}>
    {side ? <div className="cy-sheet-side-layout">
      <div className="cy-sheet-side-rows">{rows.slice(0,side.rowCount).map(renderRow)}</div>
      <div className="cy-sheet-side" role="group" aria-label={side.label}>
        <div className="cy-sheet-head last">{side.label}</div>{side.content}
      </div>
    </div> : null}
    {rows.slice(side?.rowCount??0).map((row,index)=>renderRow(row,index+(side?.rowCount??0)))}
  </div>;
}

export interface RowColumn<T> {
  label: string;
  width?: string;
  /** Physical grid columns this column covers when the table is given `grid`. */
  span?: number;
  required?: boolean;
  mono?: boolean;
  /** 手機檢視的緊密表格：數字＝固定寬度（px）、"detail"＝收在 ›。都沒指定時，前三欄在列上，其餘收在 ›。 */
  phone?: number | "flex" | "detail";
  view: (row: T) => ReactNode;
  edit: (row: T, index: number) => ReactElement;
}

/**
 * Repeating rows under a sheet: 項次 first; while editing, the toolbar appends rows and each row can be removed. While viewing, a section with no rows still shows its
 * header and one row of dashes (user 2026-11-03), unless `hideWhenEmpty`.
 */
export function RecordRows<T>({ title, addLabel, editing, columns, rows, fixedRows = [], rowKey, max, busy = false, hideWhenEmpty = false, grid, onInsert, onRemove, className = "" }: {
  title: string;
  /** Button text when the title is not a plain noun (e.g. 「料件（每 1 個）」→「料件」). */
  addLabel?: string;
  editing: boolean;
  columns: RowColumn<T>[];
  rows: readonly T[];
  /**
   * Read-only rows listed first, before `rows`, in view and edit alike (V0.34.26: a customer's ERP phones and addresses
   * come first and cannot be changed). They take no delete button; `onInsert`/`onRemove` indexes still count `rows` only.
   */
  fixedRows?: readonly T[];
  rowKey: (row: T, index: number) => Key;
  max?: number;
  busy?: boolean;
  hideWhenEmpty?: boolean;
  /** Shared column widths (one per physical column) so tables stacked on one sheet line up; columns then use `span`. */
  grid?: string[];
  onInsert: (after: number) => void;
  onRemove: (index: number) => void;
  className?: string;
}) {
  const compact = useCompactLayout();
  if (!editing && rows.length === 0 && fixedRows.length === 0 && hideWhenEmpty) return null;
  const fixed = fixedRows.length;
  if (compact && !editing) {
    const chosen = columns.some(column => column.phone !== undefined);
    const onRow = columns.filter((column, index) => chosen ? column.phone !== "detail" : index < 3), rest = columns.filter(column => !onRow.includes(column));
    return <section className={"cy-sheet-rows " + className} aria-label={title}>
      <div className="cy-sheet-rows-heading"><h3 className="cy-sheet-rows-title">{title}</h3></div>
      <CompactTable label={title} empty="—" columns={[{ key: "no", label: "#", width: 26, align: "center" }, ...onRow.map(column => ({ key: column.label, label: column.label, width: typeof column.phone === "number" ? column.phone : undefined }))]}
        rows={[...fixedRows, ...rows].map((row, index) => ({ key: index < fixed ? `fixed-${index}` : rowKey(row, index - fixed) as string | number, label: `第 ${index + 1} 列${title}`,
          cells: { no: index + 1, ...Object.fromEntries(onRow.map(column => [column.label, isEmpty(column.view(row)) ? "—" : column.view(row)])) },
          details: rest.map(column => ({ label: column.label, wide: true, value: column.view(row) })) }))} />
    </section>;
  }
  const full = max != null && rows.length >= max;
  return <section className={"cy-sheet-rows " + className} aria-label={title}>
    <div className="cy-sheet-rows-heading">
      <h3 className="cy-sheet-rows-title">{title}</h3>
      {editing ? <button type="button" className="cy-op-button compact" disabled={busy || full} onClick={() => onInsert(rows.length - 1)}>＋ 新增{addLabel ?? title}</button> : null}
    </div>
    <div className="cy-sheet-rows-scroll"><table className={"cy-sheet-table" + (editing ? " editing" : "")}>
      <colgroup><col className="cy-sheet-seq" />{grid ? grid.map((width, i) => <col key={i} style={{ width }} />) : columns.map(column => <col key={column.label} style={column.width ? { width: column.width } : undefined} />)}
        {editing ? <col style={{ width: rowActionsWidth(1) }} /> : null}</colgroup>
      <thead><tr><th scope="col" className="cy-sheet-seq">項次</th>
        {columns.map(column => <th scope="col" key={column.label} colSpan={grid ? column.span : undefined}>{column.label}
          {editing && column.required ? <span className="cy-field-required" aria-hidden="true">＊</span> : null}</th>)}
        {editing ? <th scope="col" className="cy-sheet-ops">操作</th> : null}</tr></thead>
      <tbody>
        {fixedRows.map((row, index) => <tr key={`fixed-${index}`} className="cy-sheet-fixed">
          <td className="cy-sheet-seq">{index + 1}</td>
          {columns.map(column => <td key={column.label} data-label={column.label} colSpan={grid ? column.span : undefined} className={column.mono ? "mono" : undefined}>
            <span className="cy-sheet-value">{isEmpty(column.view(row)) ? "—" : column.view(row)}</span></td>)}
          {editing ? <td className="cy-sheet-ops" /> : null}
        </tr>)}
        {rows.map((row, index) => <tr key={rowKey(row, index)}>
          <td className="cy-sheet-seq">{fixed + index + 1}</td>
          {columns.map(column => <td key={column.label} data-label={column.label} colSpan={grid ? column.span : undefined} className={column.mono ? "mono" : undefined}>
            {editing ? <Field label={column.label} required={column.required} presentation="cell">{column.edit(row, index)}</Field>
              : <span className="cy-sheet-value">{isEmpty(column.view(row)) ? "—" : column.view(row)}</span>}
          </td>)}
          {editing ? <td className="cy-sheet-ops"><RowActions><IconButton variant="table" tone="danger" icon={Icons.remove} label={`刪除第 ${fixed + index + 1} 列${title}`}
              disabled={busy} onClick={() => onRemove(index)} /></RowActions></td> : null}
        </tr>)}
        {!editing && rows.length === 0 && fixed === 0 ? <tr className="cy-sheet-empty"><td className="cy-sheet-seq" />
          {columns.map(column => <td key={column.label} data-label={column.label} colSpan={grid ? column.span : undefined}><span className="cy-sheet-value">—</span></td>)}</tr> : null}
      </tbody>
    </table></div>
  </section>;
}

function isEmpty(value: ReactNode): boolean {
  return value == null || value === false || (typeof value === "string" && value.trim() === "");
}

/**
 * 唯讀欄位排成整齊的列（客戶、供應商的「其他 ERP 欄位」共用）：預設一列四格，超過 24 字的值佔兩格。
 * 五、六格就排成一列，更多時也不讓最後一格自己佔一列（使用者 2026-12-30）。
 */
export function packSheetRows(items: readonly { label: string; view: string }[]): SheetRow[] {
  const spanOf = (view: string) => view.length > 24 ? 2 : 1;
  const total = items.reduce((sum, item) => sum + spanOf(item.view), 0);
  const columns = total === 5 || total === 6 ? total : total > 6 && total % 4 === 1 ? 5 : 4;
  const rows: SheetRow[] = [];
  let cells: SheetCell[] = [], used = 0;
  const flush = () => {
    if (!cells.length) return;
    const last = cells[cells.length - 1];
    if (used < columns) cells[cells.length - 1] = { ...last, span: (last.span ?? 1) + columns - used };
    rows.push({ columns: `repeat(${columns},minmax(0,1fr))`, cells });
    cells = []; used = 0;
  };
  for (const { label, view } of items) {
    const span = spanOf(view);
    if (used + span > columns) flush();
    cells.push({ label, view, span: span > 1 ? span : undefined });
    used += span;
  }
  flush();
  return rows;
}

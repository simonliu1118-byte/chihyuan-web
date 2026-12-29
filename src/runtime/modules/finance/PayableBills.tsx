import { useState } from "react";
import { isPayablePaid, payableChanged, payableMarkLabel, paymentMethodLabel, type PayableRow } from "../../../../shared/finance";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { IconButton } from "../../../ui/actions/IconButton";
import { Icons } from "../../../ui/actions/icons";
import { RowActions, RowActionSlot, rowActionsWidth } from "../../../ui/actions/RowActions";
import { CompactTable } from "../../../ui/data/CompactTable";
import { ListTable } from "../../../ui/data/ListTable";
import { LoadMoreRow } from "../../../ui/data/useLoadMore";
import { formatDate } from "../../../ui/foundation/format";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { Dialog } from "../../../ui/overlays/Dialog";
import { StatusChip } from "../../../ui/primitives/StatusChip";

const PAGE = 100;

/** 應付憑單表格：勾選後一次標記；`withSupplier` 用在「一般廠商全部」。 */
export function PayableBills({ label, rows, withSupplier, picked, busy, onPick, onMark, onClear }: {
  label: string; rows: readonly PayableRow[]; withSupplier: boolean; picked: ReadonlySet<string>; busy: boolean;
  onPick: (next: ReadonlySet<string>) => void; onMark: (row: PayableRow) => void; onClear: (row: PayableRow) => void;
}) {
  const compact = useCompactLayout(), [shown, setShown] = useState(PAGE), [opened, setOpened] = useState<PayableRow | null>(null);
  const count = rows.filter(row => picked.has(row.payableNo)).length, everything = rows.length > 0 && count === rows.length;
  const toggle = (no: string) => { const next = new Set(picked); if (!next.delete(no)) next.add(no); onPick(next); };
  const tick = (row: PayableRow) => <input type="checkbox" aria-label={"勾選 " + row.payableNo} checked={picked.has(row.payableNo)} disabled={busy} onChange={() => toggle(row.payableNo)} />;
  const tickAll = <input type="checkbox" aria-label="全選這裡的應付憑單" checked={everything} disabled={busy || !rows.length}
    ref={node => { if (node) node.indeterminate = count > 0 && !everything; }} onChange={() => onPick(everything ? new Set() : new Set(rows.map(row => row.payableNo)))} />;
  const chips = (row: PayableRow) => <span className="cy-finance-chips">{row.mark ? <StatusChip tone={isPayablePaid(row) ? "success" : "info"}>{payableMarkLabel(row.mark.mark)}</StatusChip> : null}
    {payableChanged(row) ? <StatusChip tone="danger">金額已變</StatusChip> : null}{row.inErp ? null : <StatusChip>ERP 已沖帳</StatusChip>}</span>;
  const paid = (row: PayableRow) => [row.mark?.paidDate ? formatDate(row.mark.paidDate) : "", paymentMethodLabel(row.mark?.method)].filter(Boolean).join(" ");
  const amount = (row: PayableRow) => <><strong>{erpMoney(row.amount)}</strong>{payableChanged(row) ? <small className="cy-finance-old">標記時 {erpMoney(row.mark!.amount)}</small> : null}</>;
  const edit = (row: PayableRow) => <IconButton variant="table" icon={Icons.edit} label={"標記 " + row.payableNo} tooltip="標記" disabled={busy} onClick={() => onMark(row)} />;
  const undo = (row: PayableRow) => <IconButton variant="table" icon={Icons.undo} label={"取消標記 " + row.payableNo} tooltip="取消標記" disabled={busy} onClick={() => onClear(row)} />;
  // 一張憑單可能有二十幾張進退貨單，超過三張只列兩張，其餘開表格看。
  const vouchers = (row: PayableRow) => <>{(row.vouchers.length > 3 ? row.vouchers.slice(0, 2) : row.vouchers).map(([no, date, net, tax]) => <div key={no} className="cy-finance-voucher">{no}<small>{date ? formatDate(date) : ""}　{erpMoney(net + tax)}</small></div>)}
    {row.vouchers.length > 3 ? <button type="button" className="cy-erp-item-link" onClick={() => setOpened(row)}>顯示詳細（{row.vouchers.length} 張）</button> : null}</>;
  const visible = rows.slice(0, shown);
  const heads = ["應付憑單", ...withSupplier ? ["供應商"] : [], "發票號碼", "應付稅額", "未付金額", "進退貨單", "標記／備註", "操作"];
  const centered = new Set(["操作"]), money = new Set(["應付稅額", "未付金額"]);
  return <>
    {compact ? <CompactTable label={label + " 應付憑單"} empty="沒有應付憑單。"
      columns={[{ key: "tick", label: "勾選", head: tickAll, width: 32, align: "center" }, { key: "no", label: withSupplier ? "供應商" : "應付憑單" }, { key: "amount", label: "未付金額", width: 92, align: "right" }, { key: "edit", label: "標記", width: 40, align: "center" }]}
      rows={visible.map(row => ({ key: row.payableNo, label: row.payableNo, cells: { tick: tick(row), no: <>{withSupplier ? row.supplierName : <span className="cy-finance-no">{row.payableNo}</span>}<small className="cy-finance-sub">{formatDate(row.documentDate)}</small></>, amount: amount(row), edit: edit(row) },
        actions: row.mark ? <><span className="cy-ct-step">{chips(row)}</span>{paid(row) ? <span className="cy-ct-step">{paid(row)}</span> : null}<RowActions>{undo(row)}</RowActions></> : undefined,
        details: [{ label: "應付憑單", value: row.payableNo, wide: true }, { label: "廠商", value: row.supplierNo }, { label: "發票", value: row.invoiceNo }, { label: "應付稅額", value: erpMoney(row.tax) },
          { label: "進退貨單", wide: true, value: vouchers(row) }, { label: "備註", value: row.mark?.note, wide: true }] }))} />
      : <ListTable label={label + " 應付憑單"} minWidth={withSupplier ? 830 : 720} className="cy-finance-bills cy-finance-payables"
        widths={[34, 134, ...withSupplier ? [undefined] : [], 96, 68, 92, 138, withSupplier ? 128 : undefined, rowActionsWidth(2)]}
        heads={[{ key: "on", label: tickAll, align: "center" }, ...heads.map(head => ({ key: head, label: head, align: money.has(head) ? "right" as const : centered.has(head) ? "center" as const : undefined }))]}>
        <tbody>{visible.map(row => <tr key={row.payableNo}><td className="is-center">{tick(row)}</td><td>{row.payableNo}<small className="cy-finance-sub">{formatDate(row.documentDate)}</small></td>{withSupplier ? <td className="is-wrap">{row.supplierName}</td> : null}
          <td>{row.invoiceNo || "—"}</td><td className="cy-num">{erpMoney(row.tax)}</td><td className="cy-num">{amount(row)}</td>
          <td>{vouchers(row)}</td>
          <td className="is-wrap">{row.mark ? <>{chips(row)}{paid(row) ? <small className="cy-finance-sub">{paid(row)}</small> : null}{row.mark.note ? <small className="cy-finance-sub">{row.mark.note}</small> : null}</> : "—"}</td><td><RowActions>{edit(row)}{row.mark ? undo(row) : <RowActionSlot />}</RowActions></td></tr>)}</tbody>
      </ListTable>}
    <LoadMoreRow auto hasMore={rows.length > shown} loading={false} onMore={() => setShown(count => count + PAGE)} />
    {opened ? <Dialog open size="small" title={opened.payableNo + " 進退貨單"} onClose={() => setOpened(null)}>
      <ListTable label="進退貨單" minWidth={0} className="cy-finance-bills cy-finance-codes" widths={[undefined, 75, 54, 75]} heads={["單號", "未稅", "稅額", "含稅"].map((head, index) => ({ key: head, label: head, align: index > 0 ? "right" as const : undefined }))}>
        <tbody>{opened.vouchers.map(([no, date, net, tax]) => <tr key={no}><td><div className="cy-finance-voucher">{no}<small>{date ? formatDate(date) : "—"}</small></div></td><td className="cy-num">{erpMoney(net)}</td><td className="cy-num">{erpMoney(tax)}</td><td className="cy-num">{erpMoney(net + tax)}</td></tr>)}</tbody>
      </ListTable></Dialog> : null}
  </>;
}

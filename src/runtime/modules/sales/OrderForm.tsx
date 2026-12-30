import { useEffect, useMemo, useRef, useState, type FormEvent, type InputHTMLAttributes } from "react";
import { INVOICE_KINDS, SALES_ORDER_MAX_LINES, SALES_ORDER_NOTE_LIMIT, showQuantity, type InvoiceKind, type SalesOrderCustomer, type SalesOrderCustomerInfo, type SalesOrderDetail, type SalesOrderInput, type SalesOrderItemInfo } from "../../../../shared/sales-work-order";
import { IconButton } from "../../../ui/actions/IconButton";
import { Icons } from "../../../ui/actions/icons";
import { CellSuggest, type CellOption } from "../../../ui/CellSuggest";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { DateInput } from "../../../ui/forms/DateInput";
import { CheckField } from "../../../ui/forms/Field";
import { RecordRows, RecordSheet } from "../../../ui/forms/RecordSheet";
import { enterAdvancesFields } from "../../../ui/foundation/enter-advance";
import { useCompactLayout } from "../../../ui/foundation/useCompactLayout";
import { EntityPicker } from "../../../ui/pickers/EntityPicker";
import { createSalesOrder, loadSalesOrderCustomer, loadSalesOrderItems, searchSalesOrderCustomers, updateSalesOrder } from "../../api/sales-order-client";
import { errorText } from "../finance/finance-events";
import { itemSuggestions } from "../ordering-item-suggestions";

interface Line { key: number; itemNo: string; text: string; quantity: string; gift: string; unit: string; price: string }
let lineKey = 0;
const blank = (): Line => ({ key: ++lineKey, itemNo: "", text: "", quantity: "", gift: "", unit: "", price: "" });
const decimal = (value: string) => value.normalize("NFKC").replace(/[^\d.]/g, "");

/** 商品格：打品號或品名就跳出候選（和叫貨同一份清單），選了才算數。 */
function ItemCell({ line, onType, onPick, ...input }: { line: Line; onType: (text: string) => void; onPick: (option: { itemNo: string; name: string }) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [list, setList] = useState<{ anchor: HTMLElement; options: CellOption[]; active: number } | null>(null);
  const pick = (option: CellOption) => { setList(null); onPick({ itemNo: option.value, name: option.text }); };
  return <><input {...input} className="cy-op-input" autoComplete="off" value={line.text} placeholder="品號、品名" onFocus={() => itemSuggestions("")} onBlur={() => setList(null)}
    onChange={event => { onType(event.target.value); const items = itemSuggestions(event.target.value); setList(items.length ? { anchor: event.currentTarget, options: items.map(item => ({ value: item.itemNo, code: item.itemNo, text: item.name })), active: 0 } : null); }}
    onKeyDown={event => {
      if (!list || event.nativeEvent.isComposing) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setList({ ...list, active: Math.min(list.options.length - 1, Math.max(0, list.active + (event.key === "ArrowDown" ? 1 : -1))) }); }
      else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setList(null); }
      else if (event.key === "Enter") pick(list.options[list.active]!);
    }} />
    {list ? <CellSuggest label="商品候選" minWidth={320} anchor={list.anchor} options={list.options} active={list.active} onPick={pick} onClose={() => setList(null)} /> : null}</>;
}

/** 新增／修改銷售工單。單價留空由 ERP 帶入，只有特殊價格才填。 */
export function OrderForm({ original, onCancel, onDirty, onSaved }: { original: SalesOrderDetail | null; onCancel: () => void; onDirty: (dirty: boolean, busy: boolean) => void; onSaved: (order: SalesOrderDetail) => void }) {
  const compact = useCompactLayout(), requestKey = useRef(crypto.randomUUID());
  const [customer, setCustomer] = useState<SalesOrderCustomer | null>(null), [info, setInfo] = useState<SalesOrderCustomerInfo | null>(original ? { ownerName: original.ownerName, priceTax: original.priceTax } : null);
  const [form, setForm] = useState({ documentDate: original?.documentDate ?? "", invoiceKind: original?.invoiceKind ?? "GENERAL" as InvoiceKind, hidePrice: original?.hidePrice ?? false, note: original?.note ?? "" });
  const [lines, setLines] = useState<Line[]>(() => original?.lines?.map(line => ({ key: ++lineKey, itemNo: line.itemNo, text: `${line.itemNo} ${line.name}`, quantity: line.quantity ? String(line.quantity) : "", gift: line.gift ? String(line.gift) : "", unit: line.unit, price: line.price === null ? "" : String(line.price) })) ?? [blank()]);
  const [items, setItems] = useState<ReadonlyMap<string, SalesOrderItemInfo>>(new Map()), asked = useRef(new Set<string>());
  const [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false), [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  useEffect(() => { onDirty(dirty, busy); }, [dirty, busy, onDirty]);
  // 修改時沿用原本的客戶，不必重選。
  const chosen = customer ?? (original ? { id: original.customerId, customerNo: original.customerNo, shortName: original.customerName } : null);
  const patch = (next: Partial<typeof form>) => { setDirty(true); setForm(old => ({ ...old, ...next })); };
  const patchLine = (key: number, next: Partial<Line>) => { setDirty(true); setLines(old => old.map(line => line.key === key ? { ...line, ...next } : line)); };
  const codes = lines.map(line => line.itemNo).filter(Boolean).join("\n");
  useEffect(() => {
    const wanted = [...new Set(codes.split("\n"))].filter(code => code && !asked.current.has(code));
    if (!wanted.length) return;
    wanted.forEach(code => asked.current.add(code));
    loadSalesOrderItems(wanted).then(found => {
      setItems(old => new Map([...old, ...found.map(item => [item.itemNo, item] as const)]));
      setLines(old => old.map(line => { const item = found.find(row => row.itemNo === line.itemNo); return item && !item.units.some(unit => unit.value === line.unit) ? { ...line, unit: item.units[0]?.value ?? "" } : line; }));
    }, error => { wanted.forEach(code => asked.current.delete(code)); reportError(errorText(error)); });
  }, [codes, reportError]);
  const needed = useMemo(() => {
    const sum = new Map<string, number>();
    for (const line of lines) sum.set(line.itemNo, (sum.get(line.itemNo) ?? 0) + (Number(line.quantity) + Number(line.gift)) * (items.get(line.itemNo)?.units.find(unit => unit.value === line.unit)?.factor ?? 0));
    return sum;
  }, [lines, items]);
  function pickItem(key: number, option: { itemNo: string; name: string }) {
    patchLine(key, { itemNo: option.itemNo, text: `${option.itemNo} ${option.name}`, unit: items.get(option.itemNo)?.units[0]?.value ?? "" });
  }
  async function pickCustomer(next: SalesOrderCustomer | null) {
    setDirty(true); setCustomer(next); setInfo(null);
    if (next) try { setInfo(await loadSalesOrderCustomer(next.id)); } catch (error) { reportError(errorText(error)); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!chosen) { reportError("請選擇客戶"); return; }
    const filled = lines.filter(line => line.text.trim() || line.quantity || line.gift || line.price);
    const wrong = filled.findIndex(line => !line.itemNo || !(Number(line.quantity) || Number(line.gift)));
    if (!filled.length) { reportError("請至少填一項商品"); return; }
    if (wrong >= 0) { reportError(`第 ${lines.indexOf(filled[wrong]!) + 1} 列${filled[wrong]!.itemNo ? "請填數量或贈品量" : "請從選單選商品"}`); return; }
    const input: SalesOrderInput = { customerId: chosen.id, ...form, documentDate: form.documentDate || null,
      lines: filled.map(line => ({ itemNo: line.itemNo, quantity: Number(line.quantity) || 0, gift: Number(line.gift) || 0, unit: line.unit, price: line.price.trim() ? Number(line.price) : null })) };
    setBusy(true); setMessage(null);
    try { onSaved(original ? await updateSalesOrder(original.id, original.revision, input) : await createSalesOrder({ ...input, requestKey: requestKey.current })); }
    catch (error) { reportError(errorText(error)); setBusy(false); }
  }
  const add = () => { setDirty(true); setLines(old => [...old, blank()]); }, remove = (index: number) => { setDirty(true); setLines(old => old.length > 1 ? old.filter((_, at) => at !== index) : [blank()]); };
  const priceLabel = info?.priceTax ? `特殊單價（${info.priceTax}）` : "特殊單價";
  const itemCell = (line: Line) => <ItemCell line={line} disabled={busy} aria-label="商品" onType={text => patchLine(line.key, { text, itemNo: "", unit: "" })} onPick={option => pickItem(line.key, option)} />;
  const number = (line: Line, key: "quantity" | "gift" | "price", label: string) => <input className="cy-op-input cy-order-number-cell" inputMode="decimal" aria-label={label} disabled={busy} maxLength={10} placeholder={key === "price" ? "ERP 帶入" : undefined}
    value={line[key]} onChange={event => patchLine(line.key, { [key]: decimal(event.target.value) })} />;
  const unit = (line: Line) => <select className="cy-op-input" aria-label="單位" disabled={busy || !line.itemNo} value={line.unit} onChange={event => patchLine(line.key, { unit: event.target.value })}>
    {(items.get(line.itemNo)?.units ?? (line.unit ? [{ value: line.unit, text: line.unit }] : [])).map(option => <option key={option.value} value={option.value}>{option.text}</option>)}</select>;
  const stock = (line: Line) => {
    const item = items.get(line.itemNo), factor = item?.units.find(option => option.value === line.unit)?.factor;
    if (!item || item.stock === null || !factor) return <span className="cy-sheet-value cy-order-stock">{line.itemNo && item ? "—" : ""}</span>;
    const short = (needed.get(line.itemNo) ?? 0) > item.stock + 1e-9;
    return <span className={"cy-sheet-value cy-order-stock" + (short ? " is-short" : "")}>{showQuantity(item.stock / factor)}{short ? " 不足" : ""}</span>;
  };
  const note = { label: "備註", span: compact ? 2 : 1, view: "", edit: <input className="cy-op-input" value={form.note} maxLength={SALES_ORDER_NOTE_LIMIT} disabled={busy} onChange={event => patch({ note: event.target.value })} /> };
  const hidePrice = { label: "單據價格", view: "", editGroup: <CheckField label="不顯示價格" checked={form.hidePrice} disabled={busy} onChange={event => patch({ hidePrice: event.target.checked })} /> };
  const wide = "minmax(0,2fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1.25fr)";
  return <form className="cy-op-form" onKeyDown={enterAdvancesFields} onSubmit={event => void submit(event)}>
    <div className="cy-record-header cy-edit-header"><h2>{original ? "修改銷售工單" : "新增銷售工單"}</h2><div className="cy-record-actions"><button type="button" className="cy-op-button" disabled={busy} onClick={onCancel}>取消</button>
      <button type="submit" className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>{original ? "儲存" : "送出"}</button></div></div>
    <FeedbackBanner message={message} tone={tone} />
    <RecordSheet label="銷售工單" editing mobileColumns={2} rows={[
      { columns: wide, cells: [
        { label: "客戶", required: true, view: "", span: compact ? 2 : 1, editGroup: <EntityPicker label="客戶" required value={chosen} disabled={busy} clearable={!original} placeholder="客戶編號、名稱、統編" search={searchSalesOrderCustomers} getKey={row => row.id}
          getLabel={row => row.customerNo + " " + row.shortName} onSelect={row => void pickCustomer(row)} onSearchError={error => reportError(errorText(error))} /> },
        { label: "負責業務", view: "", editGroup: <span className="cy-sheet-value">{info?.ownerName || "—"}</span> },
        { label: "單據日期", view: "", edit: <DateInput density="regular" className="cy-op-input" placeholder="輸入當天" value={form.documentDate} disabled={busy} onChange={documentDate => patch({ documentDate })} /> },
        { label: "發票", view: "", editGroup: <div className="cy-order-invoice"><select className="cy-op-input" aria-label="發票" value={form.invoiceKind} disabled={busy} onChange={event => patch({ invoiceKind: event.target.value as InvoiceKind })}>
          {INVOICE_KINDS.map(kind => <option key={kind.value} value={kind.value}>{kind.label}</option>)}</select></div> }, ...(compact ? [hidePrice] : [])] },
      { columns: "minmax(0,3fr) minmax(0,1fr)", cells: compact ? [note] : [note, hidePrice] }]} />
    {compact ? <section className="cy-sheet-rows" aria-label="明細"><div className="cy-sheet-rows-heading"><h3 className="cy-sheet-rows-title">明細</h3><button type="button" className="cy-op-button compact" disabled={busy || lines.length >= SALES_ORDER_MAX_LINES} onClick={add}>＋ 新增明細</button></div>
      {/* 手機一項兩列：上面商品，下面數量、贈品、單位、單價、庫存。 */}
      <table className="cy-order-phone-lines"><colgroup><col style={{ width: 24 }} /><col style={{ width: 48 }} /><col style={{ width: 42 }} /><col style={{ width: 54 }} /><col style={{ width: 74 }} /><col /><col style={{ width: 36 }} /></colgroup>
        <thead><tr><th>#</th><th>數量</th><th>贈品</th><th>單位</th><th>特殊單價</th><th>庫存</th><th aria-label="操作" /></tr></thead>
        {lines.map((line, index) => <tbody key={line.key}><tr><td rowSpan={2} className="is-center">{index + 1}</td><td colSpan={5}>{itemCell(line)}</td><td rowSpan={2} className="is-center"><IconButton variant="table" tone="danger" icon={Icons.remove} label={`刪除第 ${index + 1} 列`} disabled={busy} onClick={() => remove(index)} /></td></tr>
          <tr><td>{number(line, "quantity", "數量")}</td><td>{number(line, "gift", "贈品量")}</td><td>{unit(line)}</td><td>{number(line, "price", priceLabel)}</td><td>{stock(line)}</td></tr></tbody>)}</table></section>
      : <RecordRows title="明細" editing busy={busy} max={SALES_ORDER_MAX_LINES} rows={lines} rowKey={line => line.key} onInsert={add} onRemove={remove} columns={[
        { label: "商品", required: true, view: line => line.text, edit: itemCell },
        { label: "數量", width: "76px", view: line => line.quantity, edit: line => number(line, "quantity", "數量") }, { label: "贈品量", width: "68px", view: line => line.gift, edit: line => number(line, "gift", "贈品量") },
        { label: "單位", width: "96px", view: line => line.unit, edit: unit }, { label: priceLabel, width: info?.priceTax ? "128px" : "96px", view: line => line.price, edit: line => number(line, "price", "特殊單價") },
        { label: "目前庫存", width: "96px", view: stock, edit: stock }]} />}
  </form>;
}

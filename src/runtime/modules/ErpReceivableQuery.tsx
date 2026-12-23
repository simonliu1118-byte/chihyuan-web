import { EXPAND_COLUMN_WIDTH } from "../../ui/actions/RowActions";
import { formatDate } from "../../ui/foundation/format";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl";
import { FormEvent, Fragment, useEffect, useRef, useState } from "react";
import { parseErpCode, parseErpNameKeyword, parseErpOrderNo } from "../../../shared/erp-name-search";
import { ERP_CUSTOMER_SEARCH_FIELDS, type ErpReceivableScope } from "../../../shared/erp-item-query";
import { erpMoney, erpNumber, groupBills } from "../../../shared/erp-sales-links";
import { ErpOrderDialog } from "./ErpOrderDialog";
import { CompactTable } from "../../ui/data/CompactTable";
import { useCompactLayout } from "../../ui/foundation/useCompactLayout";
import { ErpQueryRows } from "./ErpQueryRows";
import { ExpandToggle } from "../../ui/data/ExpandToggle";
import { ErpJobStatus, showsData } from "./ErpJobStatus";
import type { ErpJob } from "./useErpJob";

const SCOPES: { key: ErpReceivableScope; label: string }[] = [
  { key: "CUSTOMER", label: "客戶" }, { key: "SALESPERSON", label: "業務員" }, { key: "ALL", label: "全部" },
];
const BILL_COLUMNS = ["結帳單號", "日期", "業務員", "發票號碼", "應收帳款", "應收稅額", "未收帳款", "憑證"];
const BILL_WIDTHS = ["175px","110px","180px","135px","130px","115px","130px","auto"];

/**
 * 未收款 (ACRR18, user 2026-10-17): one customer (at the customer's), one 業務員 (what that person has
 * to collect) or everyone. CY Web groups the 結帳單 by customer and adds the subtotals.
 */
export function ErpReceivableQuery({ job, canSearchCustomers }: { job: ErpJob; canSearchCustomers: boolean }) {
  const compact = useCompactLayout();
  const [scope, setScope] = useState<ErpReceivableScope>("CUSTOMER");
  const [text, setText] = useState("");
  // The 憑證 opened in its own dialog; the 未收款 result above stays as it is.
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<{id:string;codes:Set<string>}|null>(null);
  const autoFollowed = useRef<string | null>(null);
  const { result, busy, submitting, setError } = job;
  const queryCustomer = (code: string) => job.start({ queryType: "RECEIVABLE", scope: "CUSTOMER", code });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (scope === "ALL") { await job.start({ queryType: "RECEIVABLE", scope: "ALL", code: null }); return; }
    const code = parseErpCode(text);
    if (code) { await job.start({ queryType: "RECEIVABLE", scope, code }); return; }
    // A customer name finds the customer first (needs ERP 客戶查詢 too).
    const keyword = scope === "CUSTOMER" && canSearchCustomers ? parseErpNameKeyword(text) : null;
    if (!keyword) { setError(scope === "CUSTOMER" ? "請輸入客戶代號（英文字母、數字或「-」）" + (canSearchCustomers ? "或客戶名稱。" : "。") : "業務員代號只能輸入 1～40 個英文字母、數字或「-」。"); return; }
    await job.start({ queryType: "CUSTOMER_NAME", keyword });
  }
  const mine = result && (result.queryType === "RECEIVABLE" || result.queryType === "CUSTOMER_NAME") ? result : null;
  useEffect(() => {
    if (!mine || mine.queryType !== "CUSTOMER_NAME" || !showsData(mine) || mine.items.length !== 1 || busy) return;
    if (autoFollowed.current === mine.id) return;
    autoFollowed.current = mine.id;
    const code = mine.items[0].find(f => f.name === "客戶代號")?.value;
    if (code) void queryCustomer(code);
  }, [mine, busy]);
  const groups = mine?.queryType === "RECEIVABLE" ? groupBills(mine.bills) : [];
  const totalUnpaid = groups.reduce((acc, g) => acc + g.unpaid, 0);
  const isOpen = (code:string) => expanded && expanded.id===mine?.id ? expanded.codes.has(code) : groups.length===1;
  const toggle = (code:string) => {
    if(!mine||mine.queryType!=="RECEIVABLE")return;
    setExpanded(current=>{
      const codes=current?.id===mine.id?new Set(current.codes):new Set(groups.length===1?groups.map(g=>g.customerCode):[]);
      if(codes.has(code))codes.delete(code);else codes.add(code);
      return {id:mine.id,codes};
    });
  };
  const billRows = (group: ReturnType<typeof groupBills>[number]) => <ErpQueryRows key={mine!.id+":"+group.customerCode} label={group.customerCode+" 結帳單"} columns={BILL_COLUMNS}
                    phoneColumns={[0,6,7]} phoneDetails={row=>group.bills[row].vouchers.map(v=>({label:"憑證",wide:true,value:v.voucherNo+"　"+formatDate(v.date)+"　"+erpMoney(v.amount)}))} tableMode="shared" columnWidths={BILL_WIDTHS} numericColumns={[4,5,6]}
                    rows={group.bills.map(b=>[b.billNo,formatDate(b.date),[b.salespersonCode,b.salespersonName].filter(Boolean).join(" "),
                      b.invoiceNo,erpMoney(b.receivable),erpMoney(b.receivableTax),erpMoney(b.unpaid),
                      b.vouchers.map(v=>v.voucherNo+"（"+formatDate(v.date)+" "+erpMoney(v.amount)+"）").join("\n")])}
                    cell={(row,column)=>column!==7?undefined:<span className="cy-erp-vouchers">
                      {group.bills[row].vouchers.map(v=>{
                        const orderNo=parseErpOrderNo(v.voucherNo);
                        return <span key={v.voucherNo}>
                          {orderNo?<button type="button" className="cy-erp-item-link" disabled={busy} onClick={()=>setOpenOrder(orderNo)}>{v.voucherNo}</button>:v.voucherNo}
                          {compact?null:<span className="cy-erp-voucher-meta">（{formatDate(v.date)} {erpMoney(v.amount)}）</span>}
                        </span>;
                      })}</span>}/>;
  return <>
    <div className="cy-op-panel cy-erp-query-box">
      <form role="search" className="cy-erp-form" onSubmit={event => void submit(event)} noValidate>
        <SegmentedControl label="查詢範圍" value={scope} disabled={busy}
          options={SCOPES.map(s => ({ value: s.key, label: s.label }))} onChange={next => { setScope(next); setError(null); }} />
        <div className="cy-erp-query-row">
          {scope !== "ALL" && <input className="cy-op-input" value={text} maxLength={40} autoComplete="off" disabled={busy} required
            aria-label={scope === "CUSTOMER" ? "客戶" : "業務員代號"}
            placeholder={scope === "CUSTOMER" ? (canSearchCustomers ? "請輸入客戶代號或名稱" : "請輸入客戶代號") : "請輸入業務員代號"}
            onChange={e => setText(e.target.value)} />}
          <button className="cy-op-button primary" type="submit" disabled={busy} aria-busy={submitting || busy || undefined}>
            {scope === "ALL" ? "查詢全部未收款" : "查詢"}
          </button>
        </div>
      </form>
    </div>
    {mine && <div className="cy-op-panel cy-erp-results" aria-live="polite">
      <ErpJobStatus result={mine} />
      {showsData(mine) && mine.queryType === "CUSTOMER_NAME" && <>
        <h3>符合的客戶（{mine.total} 筆）</h3>
        <ErpQueryRows key={mine.id} label="客戶搜尋結果" columns={ERP_CUSTOMER_SEARCH_FIELDS} phoneColumns={[0, 1, 3]} disabled={busy}
          rows={mine.items.map(row => { const v = new Map(row.map(f => [f.name, f.value])); return ERP_CUSTOMER_SEARCH_FIELDS.map(n => v.get(n) || ""); })}
          onItemSelect={code => void queryCustomer(code)} />
      </>}
      {showsData(mine) && mine.queryType === "RECEIVABLE" && <>
        <h3>未收合計 {erpMoney(totalUnpaid)}（{groups.length} 位客戶、{mine.bills.length} 張結帳單）</h3>
        {mine.truncated && <p className="cy-notice cy-notice-warning">共 {mine.total} 張，只顯示 {mine.bills.length} 張。</p>}
        {compact ? <CompactTable label="未收款客戶清單" columns={[{key:"code",label:"編號",width:66},{key:"name",label:"客戶名稱"},{key:"count",label:"張數",width:38,align:"center"},{key:"unpaid",label:"未收款",width:84,align:"right"}]}
          rows={groups.map(group=>({key:group.customerCode,label:group.customerCode+" "+group.customerName+" 結帳單",cells:{code:group.customerCode,name:group.customerName,count:group.bills.length,unpaid:erpMoney(group.unpaid)},
            expanded:!!isOpen(group.customerCode),onToggle:()=>toggle(group.customerCode),expansion:billRows(group)}))}/> :
        <div className="cy-op-table-wrap cy-erp-receivable-wrap">
          <table className="cy-op-table cy-erp-receivable-table" aria-label="未收款客戶清單">
            <colgroup><col style={{width:EXPAND_COLUMN_WIDTH}}/><col style={{width:160}}/><col/><col style={{width:100}}/><col style={{width:160}}/></colgroup>
            <thead><tr><th scope="col" aria-label="展開"/>
              <th scope="col">客戶編號</th><th scope="col">客戶名稱</th><th scope="col" className="cy-erp-receivable-count">結帳單</th><th scope="col" className="num">未收款小計</th></tr></thead>
            <tbody>{groups.map(group=>{
              const opened=isOpen(group.customerCode);
              return <Fragment key={group.customerCode}>
                <tr className="cy-erp-receivable-customer" data-open={opened||undefined}
                  tabIndex={0} onClick={()=>toggle(group.customerCode)}
                  onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==="Enter"||event.key===" ")){event.preventDefault();toggle(group.customerCode)}}}>
                  <td data-label="展開" className="cy-erp-expand-cell"><ExpandToggle expanded={opened} onToggle={()=>toggle(group.customerCode)} label={group.customerCode+" "+group.customerName+" 結帳單"}/></td>
                  <td data-label="客戶編號" className="cy-erp-receivable-code" title={group.customerCode}><strong>{group.customerCode}</strong></td>
                  <td data-label="客戶名稱" data-priority="title" className="cy-erp-receivable-name" title={group.customerName}>{group.customerName}</td>
                  <td data-label="結帳單" className="cy-erp-receivable-count">{group.bills.length} 張</td>
                  <td data-label="未收款小計" className="num cy-erp-receivable-money">{erpMoney(group.unpaid)}</td>
                </tr>
                {opened?<tr className="cy-erp-receivable-detail"><td data-label="結帳單明細" data-priority="wide" colSpan={5}>
                  {billRows(group)}
                </td></tr>:null}
              </Fragment>
            })}</tbody>
          </table>
        </div>}
        <p className="cy-erp-search-hint">金額為 ERP 原幣；未收合計由各結帳單未收帳款相加（{erpMoney(mine.bills.reduce((a, b) => a + erpNumber(b.unpaid), 0))}）。</p>
      </>}
    </div>}
    {openOrder && <ErpOrderDialog key={openOrder} orderNo={openOrder} onClose={() => setOpenOrder(null)} />}
  </>;
}

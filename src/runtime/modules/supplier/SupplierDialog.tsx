import { useEffect, useState } from "react";
import type { SupplierDetail } from "../../../../shared/supplier-erp-sync";
import { loadSupplier } from "../../api/supplier-client";
import { routeHref } from "../../navigation/route-params";
import { Loading } from "../../../ui/feedback/Loading";
import { RecordSheet, type SheetCell } from "../../../ui/forms/RecordSheet";
import { Dialog } from "../../../ui/overlays/Dialog";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import { requestSupplier } from "./supplier-events";
import "./supplier.css";

const joined = (...values: (string | undefined)[]) => values.filter(Boolean).join(" ");
const COLUMNS = "repeat(3,minmax(0,1fr))";

/** 可點的廠商名稱；沒有叫貨權限或供應商資料裡沒有這家（沒有 id）時是普通文字。 */
export function SupplierLink({ id, name, onOpen }: { id: number | null | undefined; name: string; onOpen?: (id: number) => void }) {
  return id && name && onOpen ? <button type="button" className="cy-supplier-link" onClick={() => onOpen(id)}>{name}</button> : <>{name || "—"}</>;
}

/** 供應商速查（使用者 2026-12-30）：在別的模組點廠商時看常用資料，只讀；要改或看全部欄位再開供應商頁。點開才讀這一家。 */
export function SupplierDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const [supplier, setSupplier] = useState<SupplierDetail | null>(null);
  const [failed, setFailed] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    setSupplier(null); setFailed("");
    loadSupplier(id, abort.signal).then(setSupplier, error => { if (!abort.signal.aborted) setFailed(error instanceof Error ? error.message : "讀取失敗，請稍後再試"); });
    return () => abort.abort();
  }, [id]);
  const f = supplier?.erpProfile.fields;
  const cell = (label: string, view: string | undefined, span?: number): SheetCell => ({ label, view: view ?? "", span });
  return <Dialog open size="medium" title="供應商資料" onClose={onClose}
    footer={<button type="button" className="cy-op-button primary" onClick={() => { onClose(); requestSupplier(id); window.location.hash = routeHref("ordering"); }}>開啟供應商</button>}>
    {failed ? <p role="alert">{failed}</p> : !supplier || !f ? <Loading /> : <>
      {supplier.erpMissingSince ? <p><StatusChip tone="warning">ERP 已刪除</StatusChip></p> : null}
      <RecordSheet label="供應商資料" editing={false} rows={[
        { columns: COLUMNS, cells: [cell("廠商代號", supplier.supplierNo), cell("簡稱", supplier.shortName), cell("統一編號", f.統一編號)] },
        { columns: COLUMNS, cells: [cell("公司全名", f.公司全名, 2), cell("聯絡人", f.聯絡人)] },
        { columns: COLUMNS, cells: [cell("電話", f.TEL), cell("行動電話", f.行動電話), cell("傳真", f.FAXNO)] },
        { columns: COLUMNS, cells: [cell("E-Mail", f.E_MAIL, 2), cell("付款條件", joined(f.付款條件, f.付款條件名稱))] },
        { columns: COLUMNS, cells: [cell("聯絡地址", joined(f["郵遞區號(一)"], (f["聯絡地址(一)"] ?? "") + (f["聯絡地址(二)"] ?? "")), 3)] },
        ...(supplier.ordering ? [{ columns: COLUMNS, cells: [cell("叫貨條件", supplier.ordering.conditions, 3)] }] : []),
        { columns: COLUMNS, cells: [{ label: "網站備註", span: 3, view: supplier.siteNote ? <span className="cy-supplier-note">{supplier.siteNote}</span> : "" }] },
      ]} />
    </>}
  </Dialog>;
}

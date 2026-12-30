/** 從別的模組開到 叫貨 › 供應商 的某一家；頁面還沒掛上時先記著。 */
export const SUPPLIER_OPEN_EVENT = "cyweb:open-supplier";
let requested: number | null = null;
export function requestSupplier(id: number) { requested = id; window.dispatchEvent(new CustomEvent(SUPPLIER_OPEN_EVENT)); }
export function takeSupplierRequest(): number | null { const id = requested; requested = null; return id; }

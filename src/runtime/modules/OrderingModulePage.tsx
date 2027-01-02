import { useEffect, useState } from "react";
import { ModuleSections } from "../../ui/mobile/ModuleSections";
import { ORDERING_OPEN_RESTOCK_EVENT, OrderingPage } from "./OrderingPage";
import { SUPPLIER_OPEN_EVENT, takeSupplierRequest } from "./supplier/supplier-events";
import { SupplierPage } from "./supplier/SupplierPage";

type Section = "ordering" | "suppliers";
const SECTIONS = [{ key: "ordering" as const, label: "叫貨" }, { key: "suppliers" as const, label: "供應商" }];

/**
 * 叫貨模組（V0.34.30，使用者 2026-12-27）：頁籤「叫貨／供應商」同商品／瑕疵。叫貨頁一直掛著（草稿與輪詢不中斷），
 * 供應商頁第一次打開才載入。供應商是 ERP 同步來的廠商主檔，要叫貨的在供應商頁加入（V0.34.43）。
 */
export function OrderingModulePage({ role, canRestock, canOpenItem, canCnPurchase, canPurchaseOrders }: {
  role: "ADMIN" | "SUPER_ADMIN" | "USER"; canRestock: boolean; canOpenItem: boolean; canCnPurchase: boolean; canPurchaseOrders: boolean;
}) {
  const [section, setSection] = useState<Section>("ordering");
  const [suppliersOpened, setSuppliersOpened] = useState(false);
  const [supplierFocus, setSupplierFocus] = useState<{ id: number } | null>(null);
  const [listRequest, setListRequest] = useState(0);
  const openSuppliers = () => { setSection("suppliers"); setSuppliersOpened(true); };
  // 從通知打開補貨建議時回到叫貨頁籤。
  useEffect(() => {
    const back = () => setSection("ordering");
    window.addEventListener(ORDERING_OPEN_RESTOCK_EVENT, back);
    return () => window.removeEventListener(ORDERING_OPEN_RESTOCK_EVENT, back);
  }, []);
  // 從商品頁的供應商視窗按「開啟供應商」。
  useEffect(() => {
    const open = () => { const id = takeSupplierRequest(); if (id !== null) { setSupplierFocus({ id }); setSection("suppliers"); setSuppliersOpened(true); } };
    open();
    window.addEventListener(SUPPLIER_OPEN_EVENT, open);
    return () => window.removeEventListener(SUPPLIER_OPEN_EVENT, open);
  }, []);
  return <div className="cy-supplier-module">
    <ModuleSections label="叫貨功能" sections={SECTIONS} value={section}
      onChange={key => { if (key === "suppliers") openSuppliers(); else setSection(key); }} />
    <div hidden={section !== "ordering"}>
      <OrderingPage canRestock={canRestock} canOpenItem={canOpenItem} canCnPurchase={canCnPurchase}
        shown={section === "ordering"} onOpenSupplierList={role==="SUPER_ADMIN"?()=>{setSupplierFocus(null);setListRequest(n=>n+1);openSuppliers()}:undefined} onOpenSupplier={id => { setSupplierFocus({ id }); openSuppliers(); }} />
    </div>
    {suppliersOpened ? <div hidden={section !== "suppliers"}><SupplierPage role={role} canViewOrders={canPurchaseOrders} focus={supplierFocus} listRequest={listRequest} /></div> : null}
  </div>;
}

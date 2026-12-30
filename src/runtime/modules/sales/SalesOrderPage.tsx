import { useEffect, useState } from "react";
import type { CyWebModuleCode } from "../../../../shared/modules";
import { ModuleSections } from "../../../ui/mobile/ModuleSections";
import { OrdersTab } from "./OrdersTab";
import { SALES_ORDER_OPEN_EVENT, takeSalesOrderRequest, type SalesOrderTarget } from "./sales-order-events";
import { ShippingTab } from "./ShippingTab";
import "../finance/finance.css";
import "./sales-order.css";

/** 銷售工單（使用者 2026-12-30）：業務用「工單」，內勤用「出貨作業」（獨立權限）。 */
export function SalesOrderPage({ allowedModules }: { allowedModules: ReadonlySet<CyWebModuleCode> }) {
  const shipping = allowedModules.has("ORDERS_SHIPPING");
  const [target, setTarget] = useState<{ value: SalesOrderTarget | null; key: number }>(() => ({ value: takeSalesOrderRequest(), key: 0 }));
  const [section, setSection] = useState<"orders" | "desk">(target.value && target.value !== "pricing" ? "desk" : "orders");
  useEffect(() => {
    const open = () => { const value = takeSalesOrderRequest(); if (!value) return; setTarget(old => ({ value, key: old.key + 1 })); setSection(value === "pricing" ? "orders" : "desk"); };
    window.addEventListener(SALES_ORDER_OPEN_EVENT, open);
    return () => window.removeEventListener(SALES_ORDER_OPEN_EVENT, open);
  }, []);
  const desk = shipping && section === "desk";
  return <section className="cy-finance-page">
    {shipping ? <ModuleSections label="銷售工單" sections={[{ key: "orders" as const, label: "工單" }, { key: "desk" as const, label: "出貨作業" }]} value={section} onChange={setSection} /> : null}
    {desk ? <ShippingTab key={target.key} start={target.value === "problem" || target.value === "waiting" ? target.value : null} /> : <OrdersTab key={target.key} pricing={target.value === "pricing"} />}
  </section>;
}

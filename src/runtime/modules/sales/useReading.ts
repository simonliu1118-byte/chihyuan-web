import { useEffect, useRef } from "react";
import type { SalesOrderDetail } from "../../../../shared/sales-work-order";
import { loadSalesOrder } from "../../api/sales-order-client";

const POLL_MS = 5000;
/** 正在等 ERP 讀回的工單，每 5 秒看一次那幾張；其他工單不重讀。 */
export function useReading(ids: readonly number[], onRead: (order: SalesOrderDetail) => void) {
  const key = ids.join(","), latest = useRef(onRead);
  latest.current = onRead;
  useEffect(() => {
    if (!key) return;
    let active = true;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      key.split(",").forEach(id => void loadSalesOrder(Number(id)).then(order => { if (active) latest.current(order); }, () => undefined));
    }, POLL_MS);
    return () => { active = false; window.clearInterval(timer); };
  }, [key]);
}

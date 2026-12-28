import { useEffect, useState } from "react";
import type { CyWebModuleCode } from "../../../../shared/modules";
import { ModuleSections } from "../../../ui/mobile/ModuleSections";
import { FINANCE_RECEIPTS_EVENT, takeFinanceReceiptsRequest } from "./finance-events";
import { PayablesTab } from "./PayablesTab";
import { ReceiptsTab } from "./ReceiptsTab";
import { ReceivablesTab } from "./ReceivablesTab";
import "../erp-item-query.css";
import "../store.css";
import "./finance.css";

type Section = "receivables" | "receipts" | "payables";

/** 財務（使用者 2026-12-29）：未收款、收款通知、應付帳款，各自的權限。 */
export function FinancePage({ allowedModules }: { allowedModules: ReadonlySet<CyWebModuleCode> }) {
  const submit = allowedModules.has("FINANCE_RECEIPT_NOTICE"), reconcile = allowedModules.has("FINANCE_RECONCILE");
  const sections = [
    { key: "receivables" as const, label: "未收款", allowed: allowedModules.has("ERP_RECEIVABLE_QUERY") },
    { key: "receipts" as const, label: "收款通知", allowed: submit || reconcile },
    { key: "payables" as const, label: "應付帳款", allowed: allowedModules.has("FINANCE_PAYABLE") },
  ].filter(section => section.allowed);
  const [selected, setSelected] = useState<Section>(() => takeFinanceReceiptsRequest() ? "receipts" : "receivables");
  useEffect(() => {
    const open = () => { takeFinanceReceiptsRequest(); setSelected("receipts"); };
    window.addEventListener(FINANCE_RECEIPTS_EVENT, open);
    return () => window.removeEventListener(FINANCE_RECEIPTS_EVENT, open);
  }, []);
  const active = sections.find(section => section.key === selected)?.key ?? sections[0]?.key;
  if (!active) return <section className="cy-op-panel">你目前沒有任何財務功能的權限。</section>;
  return <section className="cy-finance-page">
    <ModuleSections label="財務" sections={sections} value={active} onChange={setSelected} />
    {active === "receivables" ? <ReceivablesTab /> : active === "receipts" ? <ReceiptsTab canSubmit={submit} canReconcile={reconcile} /> : <PayablesTab />}
  </section>;
}

import type { ReactNode } from "react";
import { differenceOptions, differenceText, paymentMethodLabel, receiptDifference, type ReceiptAction, type ReceiptNotice, type ReceiptStatus } from "../../../../shared/finance";
import { erpMoney } from "../../../../shared/erp-sales-links";
import { Icons } from "../../../ui/actions/icons";
import type { FormPromptRequest } from "../../../ui/overlays/useFormPrompt";
import { StatusChip } from "../../../ui/primitives/StatusChip";
import { RECEIPT_STATUS_LABELS } from "../../../../shared/finance";

const TONE: Record<ReceiptStatus, "neutral" | "success" | "warning" | "danger" | "info"> = {
  PENDING: "warning", RECONCILED: "success", AWAITING: "info", CLEARED: "success", BOUNCED: "danger", CLOSED: "neutral", WITHDRAWN: "neutral",
};
export function ReceiptStatusChips({ row }: { row: ReceiptNotice }) {
  return <span className="cy-finance-chips"><StatusChip tone={TONE[row.status]}>{RECEIPT_STATUS_LABELS[row.status]}</StatusChip>
    {row.bounceCount > (row.status === "BOUNCED" || row.status === "CLOSED" ? 1 : 0) ? <StatusChip tone="danger">{`跳票${row.bounceCount}次`}</StatusChip> : null}
    {row.differenceAs === "OPEN" ? <StatusChip tone="warning">{receiptDifference(row.amount, row.bills) > 0 ? "溢收" : "少收"}</StatusChip> : null}
    {row.unsettled !== null ? <StatusChip tone="danger">未沖帳</StatusChip> : null}
    {row.attention ? <StatusChip tone={row.attention === "REMINDED" ? "warning" : "info"}>{row.attention === "REMINDED" ? "已提醒" : "已回覆"}</StatusChip> : null}</span>;
}

export interface ReceiptButton { action: ReceiptAction | "edit" | "settle"; label: string; icon: ReactNode; danger?: boolean }
const SETTLE: ReceiptButton = { action: "settle", label: "處理跳票", icon: Icons.check };
/** 一列的操作，固定四格：下一步、跳票、提醒／回覆、修改、復原／撤回；沒有的格子留空讓圖示對齊。 */
export function receiptButtons(row: ReceiptNotice, canSubmit: boolean, canReconcile: boolean): (ReceiptButton | null)[] {
  const s = row.status, own = row.mine && canSubmit, open = row.differenceAs === "OPEN" && (s === "RECONCILED" || s === "CLEARED");
  const step: ReceiptButton | null = !canReconcile ? null : s === "PENDING" ? { action: "reconcile", label: "已對帳", icon: Icons.check }
    : s === "AWAITING" ? { action: "clear", label: "已兌現", icon: Icons.money } : s === "BOUNCED" ? SETTLE
    : open ? { action: "difference", label: "處理差額", icon: Icons.check } : null;
  const talk: ReceiptButton | null = own && row.attention === "REMINDED" ? { action: "reply", label: "回覆會計", icon: Icons.bell }
    : canReconcile && (s === "PENDING" || s === "AWAITING" || s === "BOUNCED" || open) ? { action: "remind", label: "提醒業務", icon: Icons.bell } : null;
  const back: ReceiptButton | null = own && s === "PENDING" ? { action: "withdraw", label: "撤回通知", icon: Icons.cancel, danger: true }
    : canReconcile && s !== "PENDING" && s !== "WITHDRAWN" && !row.replacedBy ? { action: "undo", label: "回上一步", icon: Icons.undo } : null;
  const edit: ReceiptButton | null = own && s === "PENDING" ? { action: "edit", label: "修改", icon: Icons.edit } : own && s === "BOUNCED" && !canReconcile ? SETTLE : null;
  return [...(canReconcile ? [step, s === "AWAITING" ? { action: "bounce" as const, label: "跳票", icon: Icons.warning, danger: true } : null] : []), talk, ...(canSubmit ? [edit] : []), back];
}

export const receiptTitle = (row: ReceiptNotice) => `${row.customerName}　${paymentMethodLabel(row.method)} ${erpMoney(row.amount)}`;
/** 每個操作要填的內容；提醒、回覆必填。 */
export function receiptPrompt(row: ReceiptNotice, action: Exclude<ReceiptAction, "reconcile" | "represent" | "close">): FormPromptRequest {
  const base = { description: receiptTitle(row), size: "small" as const };
  const note = (label: string, required = false) => [{ name: "note", label, required, multiline: true }];
  switch (action) {
    case "remind": return { ...base, title: "提醒業務", fields: note("提醒內容", true), confirmLabel: "送出" };
    case "reply": return { ...base, title: "回覆會計", fields: note("回覆內容", true), confirmLabel: "送出" };
    case "difference": { const difference = receiptDifference(row.amount, row.bills); return { ...base, description: `${base.description}\n${differenceText(difference, null)}`, title: "處理差額",
      fields: [{ name: "differenceAs", label: "處理方式", required: true, options: differenceOptions(difference) }, ...note("說明")], confirmLabel: "結案" }; }
    case "clear": return { ...base, title: "票據已兌現", fields: note("說明"), confirmLabel: "已兌現" };
    case "bounce": return { ...base, description: base.description + (row.receiptNo ? `\nERP 收款單 ${row.receiptNo} 要沖回` : ""), title: "票據跳票", fields: note("說明"), confirmLabel: "跳票", confirmTone: "danger" };
    case "undo": return { ...base, title: "回上一步", fields: note("原因"), confirmLabel: "回上一步" };
    case "withdraw": return { ...base, title: "撤回通知", fields: note("原因"), confirmLabel: "撤回", confirmTone: "danger" };
  }
}
export const EVENT_LABELS: Record<string, string> = { create: "新增通知", edit: "修改通知", remind: "提醒業務", reply: "回覆會計", reconcile: "已對帳", difference: "處理差額", clear: "已兌現",
  bounce: "跳票", represent: "重新提示", close: "跳票結案", undo: "回上一步", withdraw: "撤回通知" };

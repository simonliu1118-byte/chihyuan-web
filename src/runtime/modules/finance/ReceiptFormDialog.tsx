import { useEffect, useRef, useState, type FormEvent } from "react";
import { FINANCE_NOTE_LIMIT, FINANCE_PHOTO_BYTES, FINANCE_PHOTO_SIDE, PAYMENT_METHODS, type CheckBank, type FinanceCustomerOption, type PaymentMethod, type ReceiptDetail, type ReceiptNotice } from "../../../../shared/finance";
import { ApiClientError } from "../../../api/client";
import { FeedbackBanner, useFeedbackMessage } from "../../../ui/feedback/FeedbackProvider";
import { DateInput } from "../../../ui/forms/DateInput";
import { RecordSheet, type SheetCell, type SheetRow } from "../../../ui/forms/RecordSheet";
import { resizeToJpeg } from "../../../ui/forms/photo-upload";
import { enterAdvancesFields } from "../../../ui/foundation/enter-advance";
import { useUnsavedChangesGuard } from "../../../ui/foundation/useUnsavedChangesGuard";
import { Dialog } from "../../../ui/overlays/Dialog";
import { useConfirmation } from "../../../ui/overlays/useConfirmation";
import { EntityPicker } from "../../../ui/pickers/EntityPicker";
import { SegmentedControl } from "../../../ui/primitives/SegmentedControl";
import { taipeiToday } from "../../../../shared/erp-query-history";
import { createReceipt, readFinanceBanks, searchFinanceCustomers, updateReceipt } from "../../api/finance-client";
import { BankDirectoryPicker } from "../BankDirectoryPicker";
import { errorText } from "./finance-events";

const input = "cy-op-input";
const NO_BANK: CheckBank = { bankCode: "", bank: "", branchCode: "", branch: "" };
const bankOf = (row: CheckBank | null | undefined): CheckBank => row ? { bankCode: row.bankCode, bank: row.bank, branchCode: row.branchCode, branch: row.branch } : NO_BANK;
const sameBank = (a: CheckBank, b: CheckBank) => a.bankCode === b.bankCode && a.bank === b.bank && a.branchCode === b.branchCode && a.branch === b.branch;

/** 新增／修改收款通知；欄位依付款方式出現。 */
export function ReceiptFormDialog({ original, replaces, onClose, onSaved }: { original: ReceiptNotice | null; /** 補收這張跳票：客戶固定，金額先帶原票。 */ replaces?: { row: ReceiptNotice; method: PaymentMethod }; onClose: () => void; onSaved: (saved: ReceiptDetail) => void }) {
  const source = original ?? replaces?.row ?? null;
  const [customer, setCustomer] = useState<FinanceCustomerOption | null>(source?.customerId ? { id: source.customerId, customerNo: source.customerNo, shortName: source.customerName } : null);
  const [form, setForm] = useState(() => ({ method: original?.method ?? replaces?.method ?? "TRANSFER" as PaymentMethod, amount: source ? String(source.amount) : "", receivedDate: original?.receivedDate ?? taipeiToday(),
    accountTail: original?.accountTail ?? "", checkNo: original?.checkNo ?? "", ...bankOf(source), dueDate: original?.dueDate ?? "", note: original?.note ?? "" }));
  /** 自動帶入的銀行與分行；使用者自己改過就不再覆蓋。 */
  const [autoBank, setAutoBank] = useState(NO_BANK);
  /** 官方清單還沒下載時改成手動輸入。 */
  const [typedBank, setTypedBank] = useState(false);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null), [removePhoto, setRemovePhoto] = useState(false);
  const [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false);
  const [message, setMessage, reportError, tone] = useFeedbackMessage<string | null>(null);
  const { confirm, confirmationDialog } = useConfirmation();
  const file = useRef<HTMLInputElement>(null);
  useUnsavedChangesGuard({ active: dirty, blocked: busy });
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  const patch = (next: Partial<typeof form>) => { setDirty(true); setForm(current => ({ ...current, ...next })); };
  const isCheck = form.method === "CHECK";
  useEffect(() => {
    if (!isCheck) return;
    let active = true;
    readFinanceBanks().then(rows => { if (active) setTypedBank(!rows.length); }, () => undefined);
    return () => { active = false; };
  }, [isCheck]);
  function chooseCustomer(next: FinanceCustomerOption | null) {
    setCustomer(next);
    const bank = bankOf(next?.lastBank);
    if (sameBank(bankOf(form), autoBank)) { patch(bank); setAutoBank(bank); } else setDirty(true);
  }
  async function pick(chosen: File | undefined) {
    if (!chosen) return;
    setMessage(null);
    try {
      const blob = await resizeToJpeg(chosen, { maxSide: FINANCE_PHOTO_SIDE, quality: 0.8 });
      if (blob.size > FINANCE_PHOTO_BYTES) throw new Error("照片過大，請重新拍攝");
      setDirty(true); setPhoto({ blob, url: URL.createObjectURL(blob) });
    } catch (error) { reportError(errorText(error)); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!customer) { reportError("請選擇客戶"); return; }
    const payload = { ...form, customerId: customer.id, amount: Number(form.amount), dueDate: form.method === "CHECK" ? form.dueDate || null : null, ...(replaces ? { replaces: { id: replaces.row.id, revision: replaces.row.revision } } : {}) };
    setBusy(true); setMessage(null);
    try {
      if (original) { onSaved(await updateReceipt(original.id, { ...payload, revision: original.revision, removePhoto: removePhoto && !photo }, photo?.blob ?? null)); return; }
      try { onSaved(await createReceipt({ ...payload, confirmDuplicate: false }, photo?.blob ?? null)); }
      catch (error) {
        if (!(error instanceof ApiClientError) || error.code !== "RECEIPT_DUPLICATE") throw error;
        if (await confirm({ title: "可能重複", description: error.message + "，仍要送出嗎？", confirmLabel: "仍要送出" }))
          onSaved(await createReceipt({ ...payload, confirmDuplicate: true }, photo?.blob ?? null));
      }
    } catch (error) { reportError(errorText(error)); } finally { setBusy(false); }
  }
  const text = (key: "accountTail" | "checkNo" | "bank" | "branch", maxLength: number, numeric = false) => <input className={input} value={form[key]} maxLength={maxLength} disabled={busy}
    inputMode={numeric ? "numeric" : undefined} data-enter-advance="true" onChange={event => patch({ ...(key === "bank" ? NO_BANK : {}), [key]: numeric ? event.target.value.replace(/\D/g, "") : event.target.value })} />;
  const hasPhoto = photo !== null || original?.photoId && !removePhoto;
  const pair = "minmax(0,1fr) minmax(0,1fr)";
  const bankCells: SheetCell[] = typedBank ? [{ label: "銀行", view: "", edit: text("bank", 60) }, { label: "分行", view: "", edit: text("branch", 60) }] : [
    { label: "銀行", view: "", editGroup: <BankDirectoryPicker label="銀行" bank value={form.bank ? { code: form.bankCode, name: form.bank } : null} disabled={busy}
      load={() => readFinanceBanks()} labelOf={item => item.name} onSelect={item => patch({ ...NO_BANK, bankCode: item?.code ?? "", bank: item?.name ?? "" })} /> },
    { label: "分行", view: "", editGroup: <BankDirectoryPicker key={form.bankCode + form.bank} label="分行" bank={false} value={form.branch ? { code: form.branchCode, name: form.branch } : null} disabled={busy}
      waiting={!form.bankCode} load={() => readFinanceBanks({ code: form.bankCode, name: form.bank })} labelOf={item => item.name}
      onSelect={item => patch({ branchCode: item?.code ?? "", branch: item?.name ?? "" })} /> }];
  const dueCell: SheetCell = { label: "到期日", required: true, view: "", edit: <DateInput density="regular" className={input} value={form.dueDate} disabled={busy} onChange={dueDate => patch({ dueDate })} /> };
  const rows: SheetRow[] = [
    { columns: pair, cells: [{ label: "客戶", span: 2, required: true, view: "", editGroup: <EntityPicker label="客戶" required value={customer} disabled={busy || !!replaces} placeholder="客戶編號、名稱、統編" search={searchFinanceCustomers} getKey={row => row.id}
      getLabel={row => [row.customerNo, row.shortName].filter(Boolean).join(" ")} onSelect={chooseCustomer} onSearchError={error => reportError(errorText(error))} /> }] },
    { columns: pair, cells: [{ label: "付款方式", span: 2, view: "", editGroup: <SegmentedControl label="付款方式" value={form.method} disabled={busy} options={PAYMENT_METHODS} onChange={method => patch({ method })} /> }] },
    { columns: pair, cells: [
      { label: form.method === "TRANSFER" ? "匯款日期" : "收款日期", required: true, view: "", edit: <DateInput density="regular" className={input} value={form.receivedDate} disabled={busy} onChange={receivedDate => patch({ receivedDate })} /> },
      { label: "金額", required: true, view: "", edit: <input className={input} inputMode="numeric" value={form.amount} maxLength={9} disabled={busy} data-enter-advance="true"
        onChange={event => patch({ amount: event.target.value.replace(/\D/g, "") })} /> }] },
    ...(form.method === "TRANSFER" ? [{ columns: pair, cells: [{ label: "帳號末五碼", span: 2, view: "", edit: text("accountTail", 5, true) }] }] : []),
    ...(form.method === "CHECK" ? [{ columns: pair, cells: [{ label: "支票號碼", required: true, view: "", edit: text("checkNo", 40) }, dueCell] }, { columns: pair, cells: bankCells }] : []),
    { columns: pair, cells: [{ label: "備註", span: 2, view: "", edit: <textarea className={input} rows={2} value={form.note} maxLength={FINANCE_NOTE_LIMIT} disabled={busy} onChange={event => patch({ note: event.target.value })} /> }] },
    { columns: pair, cells: [{ label: "照片", span: 2, view: "", editGroup: <div className="cy-finance-photo-field">
      <button type="button" className="cy-op-button compact" disabled={busy} onClick={() => file.current?.click()}>{hasPhoto ? "更換照片" : "加照片"}</button>
      {hasPhoto ? <button type="button" className="cy-op-button compact" disabled={busy} onClick={() => { setDirty(true); setPhoto(null); setRemovePhoto(true); }}>移除照片</button> : null}
      {photo ? <img src={photo.url} alt="要上傳的照片" /> : hasPhoto ? <span>已有照片</span> : null}
      <input ref={file} type="file" accept="image/*" hidden aria-label="選擇照片" onChange={event => { const chosen = event.target.files?.[0]; event.target.value = ""; void pick(chosen); }} />
    </div> }] },
  ];
  return <Dialog open size="medium" className="cy-receipt-form-dialog" title={original ? "修改收款通知" : replaces ? `補收跳票 ${replaces.row.checkNo}` : "新增收款通知"} showCloseButton={false} dismissible={false} onClose={onClose}
    footer={<div className="cy-dialog-action-row"><button type="button" className="cy-op-button" disabled={busy} onClick={onClose}>取消</button>
      <button type="submit" form="cy-receipt-form" className="cy-op-button primary" disabled={busy} aria-busy={busy || undefined}>{original ? "儲存" : "送出"}</button></div>}>
    <FeedbackBanner message={message} tone={tone} />
    <form id="cy-receipt-form" onKeyDown={enterAdvancesFields} onSubmit={event => void submit(event)}>
      <RecordSheet label="收款通知" editing labels="left" pairs rows={rows} />
    </form>
    {confirmationDialog}
  </Dialog>;
}

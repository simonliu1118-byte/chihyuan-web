import { useState } from "react";
import { createPortal } from "react-dom";
import type { ItemUnitConversionInput } from "../../../../shared/item";
import { Dialog } from "../../../ui/overlays/Dialog";
import { Field } from "../../../ui/forms/Field";
import { IconButton } from "../../../ui/actions/IconButton";
import { Icons } from "../../../ui/actions/icons";

/** Same rules the save request enforces, so the dialog can refuse a bad row before it reaches the draft. */
export function validateConversions(baseUnit: string, conversions: readonly ItemUnitConversionInput[]): string | null {
  const base = baseUnit.trim();
  const seen = new Set<string>();
  for (const row of conversions) {
    const from = row.fromUnit.trim();
    const quantity = Number(row.quantity);
    if (!from || !Number.isFinite(quantity) || quantity <= 0) return "換算來源及正數數量為必填。";
    if (from === base) return "來源不可等於基準單位";
    if (seen.has(from)) return "此單位已有換算";
    seen.add(from);
  }
  return null;
}

/** 單位換算 editor: edits a local copy and writes it to the draft only on 確定. */
export function ItemConversionDialog({ baseUnit, rows, busy, onClose, onApply }: {
  baseUnit: string;
  rows: readonly ItemUnitConversionInput[];
  busy: boolean;
  onClose: () => void;
  onApply: (rows: ItemUnitConversionInput[]) => void;
}) {
  const [local, setLocal] = useState<ItemUnitConversionInput[]>(() => rows.map(row => ({ ...row })));
  const [error, setError] = useState<string | null>(null);
  const update = (index: number, field: "fromUnit" | "quantity", value: string) =>
    setLocal(current => current.map((row, i) => i === index ? { ...row, [field]: value } : row));
  const add = () => setLocal(current => [...current, {
    fromUnit: current.length ? `單位${current.length + 1}` : "箱", quantity: "1", toUnit: baseUnit, sortOrder: current.length,
  }]);
  const apply = () => {
    const problem = validateConversions(baseUnit, local);
    if (problem) { setError(problem); return; }
    onApply(local.map((row, index) => ({ ...row, toUnit: baseUnit, sortOrder: index })));
  };
  return createPortal(<Dialog open size="small" title="單位換算" showCloseButton={false} onClose={onClose}
    footer={<>
      <button type="button" className="cy-op-button" onClick={onClose}>取消</button>
      <button type="button" className="cy-op-button primary" disabled={busy} onClick={apply}>確定</button>
    </>}>
    <div className="cy-item-conversion-mini">
      {local.map((row, index) => <div className="cy-item-conversion-mini-row" key={index}>
        <span>1</span>
        <Field label={"換算單位 " + (index + 1)} presentation="cell"><input className="cy-op-input" value={row.fromUnit} disabled={busy}
          onChange={event => update(index, "fromUnit", event.target.value)} /></Field>
        <span>=</span>
        <Field label={"換算數量 " + (index + 1)} presentation="cell"><input className="cy-op-input" inputMode="decimal" value={row.quantity} disabled={busy}
          onChange={event => update(index, "quantity", event.target.value)} /></Field>
        <span>{baseUnit}</span>
        <IconButton variant="table" tone="danger" icon={Icons.remove} label="移除換算" disabled={busy}
          onClick={() => setLocal(current => current.filter((_, i) => i !== index))} />
      </div>)}
      <button type="button" className="cy-op-button compact soft" disabled={busy} onClick={add}>＋ 換算</button>
      {error ? <p className="cy-item-conversion-error" role="alert">{error}</p> : null}
    </div>
  </Dialog>, document.body);
}

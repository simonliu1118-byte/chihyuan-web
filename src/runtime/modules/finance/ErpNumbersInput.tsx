import { splitErpNumbers, type DocumentKind } from "../../../../shared/finance";
import { IconButton } from "../../../ui/actions/IconButton";
import { Icons } from "../../../ui/actions/icons";
import { Field } from "../../../ui/forms/Field";

const parts = (number: string) => { const at = number.indexOf("-"); return { kind: number.slice(0, at), digits: number.slice(at + 1) }; };
/** 還沒打數字的列不算單號。 */
export const typedNumbers = (rows: readonly string[]) => rows.filter(row => parts(row).digits).join("、");
export const numberRows = (value: string, kinds: readonly DocumentKind[]) => {
  const rows = splitErpNumbers(value);
  return rows.length ? rows : [(kinds.find(kind => kind.isActive)?.code ?? "") + "-"];
};

/** ERP 單號（使用者 2026-12-29）：單別用選的（來自財務設定），「-」固定，只打 11 碼數字；多張一張一列。貼上完整單號會自動拆開。 */
export function ErpNumbersInput({ label, rows, kinds, disabled, onChange }: { label: string; rows: string[]; kinds: readonly DocumentKind[]; disabled: boolean; onChange: (rows: string[]) => void }) {
  const active = kinds.filter(kind => kind.isActive);
  const change = (index: number, value: string) => onChange(rows.map((row, i) => i === index ? value : row));
  function type(index: number, kind: string, raw: string) {
    const value = raw.normalize("NFKC").toUpperCase().trim(), full = /^([0-9A-Z]{3,4})-?(\d{11})$/.exec(value);
    change(index, full && active.some(option => option.code === full[1]) ? `${full[1]}-${full[2]}` : `${kind}-${value.replace(/\D/g, "").slice(0, 11)}`);
  }
  return <div className="cy-erp-numbers">{rows.map((row, index) => {
    const { kind, digits } = parts(row), name = label + (rows.length > 1 ? ` 第${index + 1}張` : "");
    return <div key={index}>
      <Field label={name + "單別"} presentation="cell"><select className="cy-op-input" value={kind} disabled={disabled} data-enter-skip="true" onChange={event => change(index, event.target.value + "-" + digits)}>
        {active.some(option => option.code === kind) ? null : <option value={kind}>{kind || "未設定"}</option>}
        {active.map(option => <option key={option.code} value={option.code}>{option.code}{option.name ? "　" + option.name : ""}</option>)}</select></Field>
      <span aria-hidden="true">-</span>
      <Field label={name} presentation="cell"><input className="cy-op-input" value={digits} disabled={disabled || !kind} inputMode="numeric" autoComplete="off" placeholder="年月日＋3碼"
        onChange={event => type(index, kind, event.target.value)} /></Field>
      {rows.length > 1 ? <IconButton variant="table" icon={Icons.remove} tone="danger" label={"移除" + name} disabled={disabled} onClick={() => onChange(rows.filter((_, i) => i !== index))} /> : null}
      {index === rows.length - 1 ? <IconButton variant="table" icon={Icons.add} label={`再加一張${label.replace("號", "")}`} disabled={disabled || !digits || rows.length >= 20} onClick={() => onChange([...rows, kind + "-"])} /> : null}
    </div>;
  })}</div>;
}

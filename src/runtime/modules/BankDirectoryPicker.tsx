import { useRef } from "react";
import { matchesBank } from "../../../shared/bank-names";
import type { BankOption } from "../../../shared/hr-bank";
import { EntityPicker } from "../../ui/pickers/EntityPicker";

/** 官方銀行／分行清單的挑選欄（薪資帳戶、收款通知共用）；清單讀一次，之後在畫面上篩。 */
export function BankDirectoryPicker({ label, bank, value, disabled, load, labelOf, waiting = false, onSelect }: {
  label: string; /** true＝銀行（可用俗稱搜尋），false＝分行。 */ bank: boolean; value: BankOption | null; disabled: boolean;
  load: (signal: AbortSignal) => Promise<BankOption[]>; labelOf: (item: BankOption) => string;
  /** 分行還沒選銀行。 */ waiting?: boolean; onSelect: (item: BankOption | null) => void;
}) {
  const cache = useRef<BankOption[] | null>(null);
  return <EntityPicker<BankOption> className="cy-bank-picker is-dense" label={label} value={value} disabled={disabled || waiting} minQueryLength={0} debounceMs={80}
    getKey={item => item.code + " " + item.name} getLabel={labelOf} onSelect={onSelect} placeholder={waiting ? "請先選擇銀行" : "選擇或搜尋" + label}
    search={async (query, signal) => {
      const items = cache.current ?? await load(signal);
      if (!signal.aborted) cache.current = items;
      return !query || value && query === labelOf(value) ? items : items.filter(item => matchesBank(item, query, bank));
    }} />;
}

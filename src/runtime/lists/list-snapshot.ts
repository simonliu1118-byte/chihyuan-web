import type { ListSnapshotHead, ListSnapshotKind } from "../../../shared/list-snapshot";
import { compareItems, itemListRow, type ItemListRow } from "../../../shared/item-list";
import { compareCustomers, customerListRow, type CustomerListRow } from "../../../shared/customer-list";
import { ApiClientError, apiRequest } from "../../api/client";

/** 網路卡住沒有回應時，過這段時間就當失敗；否則之後的檢查會一直排在它後面。 */
const TIMEOUT_MS = 20000;
const read = <T>(path: string) => apiRequest<T>(path, { signal: AbortSignal.timeout(TIMEOUT_MS) });

/** 一份完整清單：只放在這個分頁的記憶體，不寫進裝置；切換模組再回來時沿用，只補讀變動。 */
export interface ListSnapshotStore<T extends { id: number }> {
  /** 已排序的全部列；還沒載入時為 null。 */ current(): readonly T[] | null;
  /** 補讀變動（第一次會載入整份）；同時呼叫多次時，後來的合併成下一次。 */ refresh(): Promise<readonly T[]>;
  subscribe(listener: () => void): () => void;
  clear(): void;
}

function createStore<T extends { id: number }>(kind: ListSnapshotKind, parse: (raw: unknown) => T, compare: (a: T, b: T) => number): ListSnapshotStore<T> {
  const path = `/api/business/${kind}/list`, listeners = new Set<() => void>();
  let kept: { sorted: readonly T[]; at: string } | null = null, session = 0;
  let running: Promise<readonly T[]> | null = null, next: Promise<readonly T[]> | null = null;

  const merge = (rows: readonly T[], changes: readonly unknown[]) => {
    const changed = new Map(changes.map(raw => { const row = parse(raw); return [row.id, row] as const; }));
    return [...rows.filter(row => !changed.has(row.id)), ...changed.values()].sort(compare);
  };

  async function open(retry = true): Promise<{ sorted: readonly T[]; at: string }> {
    const head = await read<ListSnapshotHead>(path);
    try {
      const parts = await Promise.all(Array.from({ length: head.parts }, (_, part) =>
        read<readonly unknown[]>(`${path}/parts/${part}?version=${encodeURIComponent(head.version)}`)));
      return { sorted: merge(parts.flat().map(parse), head.changes), at: head.at };
    } catch (error) {
      // 載入途中剛好有人觸發重做：重新拿一次新的版本。
      if (retry && error instanceof ApiClientError && error.code === "LIST_VERSION_CHANGED") return open(false);
      throw error;
    }
  }

  async function run(): Promise<readonly T[]> {
    const started = session, before = kept;
    let result: { sorted: readonly T[]; at: string };
    if (before) {
      const head = await read<ListSnapshotHead>(`${path}?since=${encodeURIComponent(before.at)}`);
      const known = new Map(before.sorted.map(row => [row.id, row]));
      // 往前多抓的那幾分鐘常常是已經有的列；內容沒變就不重排、不重畫。
      const fresh = head.changes.filter(raw => { const row = parse(raw); return JSON.stringify(known.get(row.id)) !== JSON.stringify(row); });
      result = { sorted: fresh.length ? merge(before.sorted, fresh) : before.sorted, at: head.at };
    } else result = await open();
    if (started !== session) throw new DOMException("登入已變更", "AbortError");
    kept = result;
    if (result.sorted !== before?.sorted) for (const listener of listeners) listener();
    return result.sorted;
  }

  const start = () => {
    const job = run().finally(() => { if (running === job) running = null; });
    running = job;
    return job;
  };
  return {
    current: () => kept?.sorted ?? null,
    refresh() {
      if (!running) return start();
      // 進行中的那次可能在存檔之前就讀了資料庫，所以排在它後面再讀一次。
      next ??= running.catch(() => undefined).then(() => { next = null; return start(); });
      return next;
    },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    clear() { kept = null; session++; running = null; next = null; },
  };
}

export const itemListStore: ListSnapshotStore<ItemListRow> = createStore("items", itemListRow, compareItems);
export const customerListStore: ListSnapshotStore<CustomerListRow> = createStore("customers", customerListRow, compareCustomers);

/** 登出或登入失效時：前一個人的清單不留在分頁裡。 */
export function clearListSnapshots(): void {
  itemListStore.clear();
  customerListStore.clear();
}

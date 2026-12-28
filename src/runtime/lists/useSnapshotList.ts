import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ListSnapshotStore } from "./list-snapshot";

/** 畫面一次顯示的列數；往下捲再多顯示一批，不必再讀資料庫。 */
const STEP = 100;
/** 打字停下來多久才檢查有沒有人改過；畫面上的搜尋結果是立刻的。 */
const TYPING_MS = 500;
/** 切回畫面時，剛檢查過就不再檢查。 */
const FOCUS_GAP_MS = 5000;
const NONE: readonly never[] = [];

/**
 * 清單頁使用完整清單：`match` 在畫面上搜尋與篩選；換條件、存檔（`epoch`）、切回畫面時補讀變動。
 * 載入失敗時 `status` 為 `fallback`，由頁面改用原本的伺服器查詢。
 */
export function useSnapshotList<T extends { id: number }>({ store, match, query, epoch, onSettled, onError }: {
  store: ListSnapshotStore<T>;
  /** 用 useCallback 固定；條件改變才換新的函式。 */ match: (rows: readonly T[]) => readonly T[];
  query: string; epoch: number;
  /** 換條件或存檔後的最新結果，用來決定選取哪一筆。 */ onSettled: (matches: readonly T[]) => void;
  onError: (error: unknown) => void;
}) {
  const [all, setAll] = useState<readonly T[] | null>(() => store.current());
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(STEP);
  const latest = useRef({ onSettled, onError });
  latest.current = { onSettled, onError };
  const checkedAt = useRef(0), settledQuery = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    const rows = await store.refresh();
    checkedAt.current = Date.now();
    return rows;
  }, [store]);

  useEffect(() => {
    let active = true;
    const stop = store.subscribe(() => setAll(store.current()));
    void refresh().then(rows => { if (active) setAll(rows); }, error => {
      if (!active) return;
      // 手上還有先前的清單就先顯示，但要讓使用者知道這次沒有讀到最新的。
      if (store.current()) latest.current.onError(error); else setFailed(true);
    });
    const back = () => {
      if (document.visibilityState !== "visible" || !store.current() || Date.now() - checkedAt.current < FOCUS_GAP_MS) return;
      checkedAt.current = Date.now();
      void refresh().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => { active = false; stop(); document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); };
  }, [store, refresh]);

  const ready = all !== null && !failed;
  useEffect(() => { setShown(STEP); }, [match]);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    const first = settledQuery.current === null, typed = !first && settledQuery.current !== query;
    settledQuery.current = query;
    const settle = async () => {
      let rows = store.current() ?? NONE;
      // 第一次進來時掛載就在檢查了。
      if (!first) try { rows = await refresh(); } catch (error) { if (active) latest.current.onError(error); }
      if (active) latest.current.onSettled(match(rows));
    };
    const timer = window.setTimeout(() => void settle(), typed ? TYPING_MS : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [ready, match, query, epoch, store, refresh]);

  const matches = useMemo(() => all ? match(all) : NONE, [all, match]);
  const rows = useMemo(() => matches.slice(0, shown), [matches, shown]);
  return { status: failed ? "fallback" as const : ready ? "ready" as const : "loading" as const, all: all ?? NONE, rows, total: matches.length,
    hasMore: matches.length > shown, more: () => setShown(value => value + STEP),
    /** 只在背景補讀；失敗不打擾使用者。 */ check: () => { void refresh().catch(() => undefined); } };
}

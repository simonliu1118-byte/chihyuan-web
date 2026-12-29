import { useEffect, useRef, useState } from "react";
import type { FinanceSync } from "../../../../shared/finance";
import { useBehindSync } from "../useBehindSync";
import { errorText } from "./finance-events";

const POLL_MS = 5000;

/** 未收款、應付帳款共用的「立即同步」：送出後每 5 秒看一次，完成才重讀清單。 */
export function useErpRefresh({ sync, start, check, reload, onSync, onDone, onError }: {
  sync: FinanceSync | undefined; start: () => Promise<FinanceSync>; check: () => Promise<FinanceSync>;
  reload: () => Promise<void>; onSync: (sync: FinanceSync) => void; onDone: () => void; onError: (text: string) => void;
}) {
  const { announce } = useBehindSync();
  const [busy, setBusy] = useState(false), running = sync?.running ?? false;
  const latest = useRef({ check, reload, onDone, onSync });
  latest.current = { check, reload, onDone, onSync };
  useEffect(() => {
    if (!running) return;
    let alive = true;
    const timer = window.setInterval(() => void latest.current.check().then(async next => {
      if (!alive) return;
      // 輪到了，或預計時間變了，按鈕上的字跟著改。
      if (next.running) { latest.current.onSync(next); return; }
      window.clearInterval(timer);
      const { reload: read, onDone: done } = latest.current;
      await read();
      if (!next.error) done();
    }).catch(() => undefined), POLL_MS);
    return () => { alive = false; window.clearInterval(timer); };
  }, [running]);
  async function refresh() {
    setBusy(true);
    try { const started = await start(); onSync(started); announce(started.behindSync); } catch (error) { onError(errorText(error)); } finally { setBusy(false); }
  }
  return { updating: busy || running, behind: running ? sync?.behindSync ?? null : null, refresh };
}

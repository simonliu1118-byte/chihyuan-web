import { useEffect, useRef, useState } from "react";
import type { FinanceSync } from "../../../../shared/finance";
import { errorText } from "./finance-events";

const POLL_MS = 5000;

/** 未收款、應付帳款共用的「立即同步」：送出後每 5 秒看一次，完成才重讀清單。 */
export function useErpRefresh({ sync, start, check, reload, onSync, onDone, onError }: {
  sync: FinanceSync | undefined; start: () => Promise<FinanceSync>; check: () => Promise<FinanceSync>;
  reload: () => Promise<void>; onSync: (sync: FinanceSync) => void; onDone: () => void; onError: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false), running = sync?.running ?? false;
  const latest = useRef({ check, reload, onDone });
  latest.current = { check, reload, onDone };
  useEffect(() => {
    if (!running) return;
    let alive = true;
    const timer = window.setInterval(() => void latest.current.check().then(async next => {
      if (!alive || next.running) return;
      window.clearInterval(timer);
      const { reload: read, onDone: done } = latest.current;
      await read();
      if (!next.error) done();
    }).catch(() => undefined), POLL_MS);
    return () => { alive = false; window.clearInterval(timer); };
  }, [running]);
  async function refresh() {
    setBusy(true);
    try { onSync(await start()); } catch (error) { onError(errorText(error)); } finally { setBusy(false); }
  }
  return { updating: busy || running, refresh };
}

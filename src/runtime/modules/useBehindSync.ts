import { useCallback, useState } from "react";
import { behindSyncText, type ErpBehindSync } from "../../../shared/erp-item-query";
import { useFeedback } from "../../ui/feedback/FeedbackProvider";

/** 排在全量同步後面時不必一直問，10 秒看一次。 */
export const BEHIND_POLL_MS = 10000;

/**
 * 「ERP操作」的同步排在正在跑的全量同步後面時（使用者 2026-12-30）：送出當下跳出說明，之後按鈕上一直寫著預計幾點輪到。
 */
export function useBehindSync() {
  const notify = useFeedback();
  const [behind, setBehind] = useState<ErpBehindSync | null>(null);
  const announce = useCallback((next: ErpBehindSync | null | undefined) => {
    setBehind(next ?? null);
    if (next) notify(behindSyncText(next), "已加入查詢佇列", { replace: true });
  }, [notify]);
  const update = useCallback((next: ErpBehindSync | null | undefined) => setBehind(next ?? null), []);
  return { behind, announce, update };
}

import { useSyncExternalStore } from "react";

/** Whether the background 登入與權限 check is currently failing. Shown as a small header icon, never a dialog (user 2026-12-12). */
let down = false;
const listeners = new Set<() => void>();
export function setConnectionDown(value: boolean) {
  if (down === value) return;
  down = value;
  for (const listener of listeners) listener();
}
export function useConnectionDown(): boolean {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => down, () => false);
}

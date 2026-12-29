import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "../../api/client";

/** Items in the person's order; items the order does not know (new modules, new grants) keep their default order at the end. */
export function orderNavigation<T extends { key: string }>(items: readonly T[], keys: readonly string[]): T[] {
  const place = new Map(keys.map((key, index) => [key, index]));
  return [...items].sort((a, b) => (place.get(a.key) ?? keys.length) - (place.get(b.key) ?? keys.length));
}

const cacheKey = (employeeId: string) => `cy-nav-order:${employeeId}`;
function readCache(employeeId: string): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(cacheKey(employeeId)) ?? "[]");
    return Array.isArray(value) ? value.filter((key): key is string => typeof key === "string") : [];
  } catch { return []; }
}
function writeCache(employeeId: string, keys: readonly string[]) {
  try { window.localStorage.setItem(cacheKey(employeeId), JSON.stringify(keys)); } catch { /* the server copy is enough */ }
}

/**
 * The signed-in person's 業務模組 order, the same on every device. Read once after login (never with the periodic
 * permission refresh); this browser's copy only keeps the menu from jumping while that read is on its way.
 */
export function useNavigationOrder(employeeId: string, onError: (error: unknown) => void) {
  const [keys, setKeys] = useState<readonly string[]>(() => readCache(employeeId));
  useEffect(() => {
    const controller = new AbortController();
    void apiRequest<{ keys: string[] }>("/api/navigation-order", { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted && Array.isArray(result.keys)) { setKeys(result.keys); writeCache(employeeId, result.keys); } })
      .catch(() => { /* keeps this browser's copy, or the default order */ });
    return () => controller.abort();
  }, [employeeId]);
  const save = useCallback((next: readonly string[]) => {
    const before = keys;
    setKeys(next);
    void apiRequest("/api/navigation-order", { method: "PUT", json: { keys: next } })
      .then(() => writeCache(employeeId, next))
      .catch((error: unknown) => { setKeys(before); onError(error); });
  }, [employeeId, keys, onError]);
  return [keys, save] as const;
}

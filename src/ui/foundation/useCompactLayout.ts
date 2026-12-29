import { useSyncExternalStore } from "react";

const query = "(max-width: 820px)";
const subscribe = (media: MediaQueryList, changed: () => void) => {
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};
/** Presentation only. Business state and authorization stay with their existing owners. */
export function useCompactLayout() {
  return useSyncExternalStore(subscribeCompact, isCompact, () => false);
}
const subscribeCompact = (changed: () => void) => subscribe(window.matchMedia(query), changed), isCompact = () => window.matchMedia(query).matches;
const wideQuery = "(min-width: 1500px)";
const subscribeWide = (changed: () => void) => subscribe(window.matchMedia(wideQuery), changed), isWide = () => window.matchMedia(wideQuery).matches;
/** 大螢幕：欄位多的表格可以給長文字欄多一點寬度，免得折行。 */
export function useWideLayout() { return useSyncExternalStore(subscribeWide, isWide, () => true); }

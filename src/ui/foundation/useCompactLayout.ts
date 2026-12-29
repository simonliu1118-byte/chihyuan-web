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

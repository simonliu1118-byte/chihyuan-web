import { useEffect } from "react";

/**
 * Fired after any module setting is saved, so open pages reload their dropdown lists at once
 * (user 2026-11-03: a category added from 設定 must appear in the customer form without a reload).
 */
export const SETTINGS_SAVED_EVENT = "cyweb:settings-saved";
export function useSettingsSaved(reload: () => void) {
  useEffect(() => {
    window.addEventListener(SETTINGS_SAVED_EVENT, reload);
    return () => window.removeEventListener(SETTINGS_SAVED_EVENT, reload);
  }, [reload]);
}

/**
 * Asks a page's settings gear to open straight on one tab (user 2026-12-13: the bell's
 * 「品名標籤待確認」 line opens 商品設定 on 品名標籤, not just the 商品 page).
 * The request is held briefly so a gear that mounts after the route change still sees it;
 * a stale request (navigation cancelled, then the page opened later) is dropped.
 */
export const OPEN_MODULE_SETTINGS_EVENT = "cyweb:open-module-settings";
const OPEN_REQUEST_TTL_MS = 15_000;
let pendingOpen: { module: string; section: string; at: number } | null = null;
export function requestModuleSettings(module: string, section: string) {
  pendingOpen = { module, section, at: Date.now() };
  window.dispatchEvent(new CustomEvent(OPEN_MODULE_SETTINGS_EVENT));
}
export function takeModuleSettingsRequest(module: string): string | null {
  if (!pendingOpen || pendingOpen.module !== module) return null;
  const request = pendingOpen;
  pendingOpen = null;
  return Date.now() - request.at <= OPEN_REQUEST_TTL_MS ? request.section : null;
}

import { useEffect, useLayoutEffect, useRef, type DetailedHTMLProps, type HTMLAttributes, type MouseEvent } from "react";
import type { NavigationGroup, NavigationItem } from "../foundation/navigation";
import { useThemePreference } from "../foundation/ThemeToggle";
import { navigationIcon } from "./navigation-icons";

/**
 * Left navigation. Look, phone drawer, focus and keyboard live in the shared CYID Web Component `<cy-side-nav>`
 * (CYID docs/SHARED_SIDE_NAV.md), loaded once at runtime through the same-origin `/_cyid/ui/side-nav/v1.js` forward.
 * This file is only the React binding: nothing of the navigation is copied here.
 */
export interface SideNavProps {
  appName: string;
  subtitle?: string;
  navigation: readonly NavigationGroup[];
  activeKey?: string;
  onHome?: () => void;
  onNavigate?: (item: NavigationItem) => void;
  /** ✓ of a sortable group: its item keys in the new order. */
  onReorder?: (group: string, keys: string[]) => void;
}

/** The module is served by the Worker at runtime (CYID via IDENTITY), so the bundler must not resolve it. Loaded once. */
const SIDE_NAV_MODULE = "/_cyid/ui/side-nav/v1.js";
let sideNavLoad: Promise<unknown> | null = null;
function loadSideNav(): Promise<unknown> {
  if (typeof window === "undefined" || customElements.get("cy-side-nav")) return Promise.resolve();
  sideNavLoad ??= import(/* @vite-ignore */ SIDE_NAV_MODULE).catch(() => { sideNavLoad = null; });
  return sideNavLoad;
}

interface SideNavElement extends HTMLElement { groups: unknown; }
declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      "cy-side-nav": DetailedHTMLProps<HTMLAttributes<SideNavElement>, SideNavElement>;
      "cy-nav-toggle": DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & { for?: string };
    }
  }
}

const NAV_ID = "cy-side-nav";
/** ≡ of the phone top bar (hidden on desktop by the component). */
export function SideNavToggle() { return <cy-nav-toggle for={NAV_ID} />; }

export function SideNav({ appName, subtitle, navigation, activeKey, onHome, onNavigate, onReorder }: SideNavProps) {
  const ref = useRef<SideNavElement>(null);
  const preference = useThemePreference();
  const items = navigation.flatMap(group => group.items);
  // Handlers change every render; the element keeps one set of listeners that reads the latest ones.
  const latest = useRef({ items, onHome, onNavigate, onReorder });
  latest.current = { items, onHome, onNavigate, onReorder };
  useEffect(() => { void loadSideNav(); }, []);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const select = (event: Event) => {
      const item = latest.current.items.find(candidate => candidate.key === (event as CustomEvent<{ key: string }>).detail.key);
      if (!item || item.external || !latest.current.onNavigate) return; // the link opens by itself
      event.preventDefault(); // App.tsx asks about unsaved edits before the hash changes
      latest.current.onNavigate(item);
    };
    const home = (event: Event) => { event.preventDefault(); latest.current.onHome?.(); };
    const reorder = (event: Event) => {
      const { group, keys } = (event as CustomEvent<{ group: string; keys: string[] }>).detail;
      latest.current.onReorder?.(group, keys);
    };
    element.addEventListener("cy-nav-select", select);
    element.addEventListener("cy-nav-home", home);
    element.addEventListener("cy-nav-reorder", reorder);
    return () => {
      element.removeEventListener("cy-nav-select", select);
      element.removeEventListener("cy-nav-home", home);
      element.removeEventListener("cy-nav-reorder", reorder);
    };
  }, []);

  // Set imperatively: React would treat an object value as a string attribute until the element is defined.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.groups = navigation.map(group => ({ key: group.key, label: group.label, sortable: group.sortable, items: group.items.map(item => ({
      key: item.key, label: item.label, href: item.href, title: item.description, disabled: item.disabled, external: item.external,
      iconSrc: item.iconSrc, icon: navigationIcon(item.key),
    })) }));
  }, [navigation]);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const set = (name: string, value: string | undefined) => { if (value === undefined) element.removeAttribute(name); else element.setAttribute(name, value); };
    set("app-name", appName);
    set("brand", "suite"); // CY Web only; every other site shows 「志遠 ChihYuan」 above its own name (user 2026-12-27)
    set("subtitle", subtitle);
    set("home-href", "#home");
    set("active", activeKey);
    set("theme", preference === "system" ? undefined : preference);
  }, [appName, subtitle, activeKey, preference]);

  function followFallback(event: MouseEvent<HTMLAnchorElement>, item: NavigationItem) {
    if (item.disabled) { event.preventDefault(); return; }
    if (item.external || !onNavigate || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(item);
  }
  // Children are the fallback, shown only when the module cannot load: plain links with the same guarded navigation.
  return <cy-side-nav ref={ref} id={NAV_ID}>
    {items.map(item => <a key={item.key} href={item.href} aria-current={item.key === activeKey ? "page" : undefined}
      target={item.external ? "_blank" : undefined} rel={item.external ? "noopener noreferrer" : undefined}
      onClick={event => followFallback(event, item)}>{item.label}</a>)}
  </cy-side-nav>;
}

import { useEffect, useLayoutEffect, useRef, type DetailedHTMLProps, type HTMLAttributes, type ReactNode } from "react";
import { useThemePreference } from "../foundation/ThemeToggle";

/**
 * Top-right person button. The visual and keyboard behaviour live in the shared CYID Web Component
 * `<cy-account-menu>` (CYID docs/SHARED_ACCOUNT_MENU.md), loaded once at runtime (dynamic import, not bundled) through the same-origin
 * `/_cyid/ui/account-menu/v1.js` forward. This file is only the React binding: nothing of the menu is copied here.
 */
export interface AccountMenuProps {
  displayName: string;
  /** Kept for callers; the component derives 超級管理員／管理員／一般使用者 from `role` (same wording). */
  roleLabel?: string;
  /** SUPER_ADMIN / ADMIN / USER. The component tints avatar and role label itself (colours are locked there). */
  role: string;
  /** Hide the name beside the avatar (phones). */
  compact?: boolean;
  signingOut?: boolean;
  /** Phone only: the appearance switch lives here as a row 「外觀」 (the desktop top bar has its own switch). */
  appearance?: ReactNode;
  onAccount: () => void;
  onTodos: () => void;
  onLogout: () => void;
}

/** The module is served by the Worker at runtime (CYID via IDENTITY), so the bundler must not resolve it. Loaded once. */
const ACCOUNT_MENU_MODULE = "/_cyid/ui/account-menu/v1.js";
let accountMenuLoad: Promise<unknown> | null = null;
export function loadAccountMenu(): Promise<unknown> {
  if (typeof window === "undefined" || customElements.get("cy-account-menu")) return Promise.resolve();
  accountMenuLoad ??= import(/* @vite-ignore */ ACCOUNT_MENU_MODULE).catch(() => { accountMenuLoad = null; });
  return accountMenuLoad;
}

interface AccountMenuElement extends HTMLElement { items: { id: string; label: string; danger?: boolean; disabled?: boolean }[]; }

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      "cy-account-menu": DetailedHTMLProps<HTMLAttributes<AccountMenuElement>, AccountMenuElement>;
    }
  }
}

/** Order and wording are fixed by the CY Web standard (登出 is added by the component). */
const MENU_ITEMS = [{ id: "todos", label: "我的待辦事項" }, { id: "account", label: "我的資料" }];

export function AccountMenu({ displayName, roleLabel, role, compact, signingOut, appearance, onAccount, onTodos, onLogout }: AccountMenuProps) {
  const ref = useRef<AccountMenuElement>(null);
  useEffect(() => { void loadAccountMenu(); }, []);
  const preference = useThemePreference();
  // Event handlers change every render; the element keeps one set of listeners that reads the latest ones.
  const latest = useRef({ onAccount, onTodos, onLogout });
  latest.current = { onAccount, onTodos, onLogout };

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // The module loads at runtime: a property set before the element is defined would become a plain own property that
    // hides the component's `items` setter, so the entries vanished (V0.34.7). Set it once the element is defined.
    let alive = true;
    void customElements.whenDefined("cy-account-menu").then(() => {
      if (!alive) return;
      if (Object.prototype.hasOwnProperty.call(element, "items")) delete (element as Partial<AccountMenuElement>).items;
      element.items = MENU_ITEMS;
    });
    const select = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id === "todos") latest.current.onTodos();
      else if (id === "account") latest.current.onAccount();
    };
    const logout = () => latest.current.onLogout();
    element.addEventListener("cy-account-select", select);
    element.addEventListener("cy-account-logout", logout);
    return () => { alive = false; element.removeEventListener("cy-account-select", select); element.removeEventListener("cy-account-logout", logout); };
  }, []);

  // Attributes are set imperatively: React would otherwise treat names such as `role` or `compact` as properties.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const set = (name: string, value: string | undefined) => { if (value === undefined) element.removeAttribute(name); else element.setAttribute(name, value); };
    set("display-name", displayName);
    set("role", role);
    set("role-label", roleLabel || undefined);
    set("compact", compact ? "" : undefined);
    set("signing-out", signingOut ? "" : undefined);
    set("theme", preference === "system" ? undefined : preference);
  }, [displayName, role, roleLabel, compact, signingOut, preference]);

  // Children are the fallback (shown until the module upgrades the element, or when it cannot load): plain name and 登出.
  return <cy-account-menu ref={ref}>
    <span className="cy-account-fallback">{displayName}</span>
    <button type="button" className="cy-account-fallback" disabled={signingOut} onClick={onLogout}>登出</button>
    {appearance ? <span slot="appearance" className="cy-account-appearance-slot">{appearance}</span> : null}
  </cy-account-menu>;
}

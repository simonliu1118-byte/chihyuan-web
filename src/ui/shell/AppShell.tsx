import { useEffect, useRef, useState, type PropsWithChildren, type ReactNode } from "react";
import { Icons } from "../actions/icons";
import { useCompactLayout } from "../foundation/useCompactLayout";
import type { NavigationGroup, NavigationItem } from "../foundation/navigation";

export interface AppShellProps {
  appName: string;
  pageTitle: string;
  pageDescription?: string;
  /** Page-level tools. Desktop: right after the title. Phone: in the top-bar right cluster, before the bell. */
  pageTools?: ReactNode;
  systemNotice?: ReactNode;
  subtitle?: string;
  navigation: readonly NavigationGroup[];
  activeNavigationKey?: string;
  /** Top-right controls, left to right: appearance switch (desktop only; phones keep it in the person's menu), then the person's menu. */
  appearance?: ReactNode;
  account?: ReactNode;
  notifications?: ReactNode;
  onHome?: () => void;
  onNavigate?: (item: NavigationItem) => void;
}

const navIconPaths: Record<string, string[]> = {
  home: ["M3 11 12 3l9 8","M5 10v11h14V10","M9 21v-7h6v7"],
  account: ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8","M4 21c0-4 3.6-6 8-6s8 2 8 6"],
  announcements: ["M3 5h18v14H3z","M7 9h10M7 13h10M7 17h6"],
  customers: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2","M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8","M22 21v-2a4 4 0 0 0-3-3.87","M16 3.13a4 4 0 0 1 0 7.75"],
  items: ["m12 2 9 5-9 5-9-5 9-5Z","m3 7 9 5 9-5","M3 7v10l9 5 9-5V7","M12 12v10"],
  defects: ["m10.3 3.9-8.4 14.6A2 2 0 0 0 3.6 21h16.8a2 2 0 0 0 1.7-2.5L13.7 3.9a2 2 0 0 0-3.4 0Z","M12 9v4","M12 17h.01"],
  orders: ["M8 2v4","M16 2v4","M4 6h16","M4 4h16v18H4z","M8 11h8","M8 15h6"],
  outsourcing: ["M10 17h4V5H2v12h3","M14 9h4l4 4v4h-3","M5 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0","M15 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0","M14 17V9"],
  // Every nav item has its own glyph; add one here when adding a module (no fallback reuse).
  ordering: ["M3 4h2l2.2 11h10.6L20 7H6.2","M9 20a1 1 0 1 0 0-.01","M17 20a1 1 0 1 0 0-.01"],
  store: ["M3 9 4.5 4h15L21 9","M3 9h18","M5 9v11h14V9","M10 20v-5h4v5"],
  worklogs: ["M5 3h11v18H5z","M8 7h5","M8 11h5","m14 18 5-5 2 2-5 5h-2z"],
  hr: ["M3 5h18v14H3z","M9 10a2 2 0 1 0 0-.01","M6 16c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4","M14 10h4","M14 14h4"],
  "erp-item-query": ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16","m21 21-4.4-4.4"],
  "bot-center": ["M8 4h8","M12 2v2","M5 8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V8Z","M9 11h.01","M15 11h.01","M9 16h6","M2 10v5","M22 10v5"],
  identity: ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z","M9 12l2 2 4-4"],
  settings: ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8","M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2 2-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21h-3v-.8a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1-2-2 .1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 5.6 14H5v-3h.6A1.7 1.7 0 0 0 7.2 10a1.7 1.7 0 0 0-.3-1.9l-.1-.1 2-2 .1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6V4h3v.8a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1 2 2-.1.1a1.7 1.7 0 0 0-.3 1.9A1.7 1.7 0 0 0 21 11h.5v3H21a1.7 1.7 0 0 0-1.6 1Z"],
  audit: ["M3 12a9 9 0 1 0 3-6.7","M3 3v6h6","M12 7v5l3 2"],
  backups: ["M3 5h18v6H3z","M3 13h18v6H3z","M7 8h.01","M7 16h.01"],
  programs: ["M3 3h7v7H3z","M14 3h7v7h-7z","M3 14h7v7h-7z","M14 14h7v7h-7z"],
  external: ["M14 3h7v7","M10 14 21 3","M21 13v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h7"]
};
function NavIcon({ name, size = 16, className = "cy-shell-nav-icon" }: { name: string; size?: number; className?: string }) {
  const paths = navIconPaths[name] ?? (name.startsWith("web-") ? navIconPaths.external : navIconPaths.programs);
  return <svg className={className} viewBox="0 0 24 24" width={size} height={size}
    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true">{paths.map((d, i) => <path key={i} d={d} />)}</svg>;
}

export function AppShell({
  appName,
  pageTitle,
  pageDescription,
  pageTools,
  systemNotice,
  subtitle,
  navigation,
  activeNavigationKey,
  appearance,
  account,
  notifications,
  onHome,
  onNavigate,
  children,
}: PropsWithChildren<AppShellProps>) {
  const [menuOpen, setMenuOpen] = useState(false);
  const compact = useCompactLayout();
  const menuButton = useRef<HTMLButtonElement>(null);
  const drawerPanel = useRef<HTMLElement>(null);

  useEffect(() => { setMenuOpen(false); }, [pageTitle, compact]);
  // Phone drawer: focus moves into the panel on open and back to ≡ on close; the page behind does not scroll.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (!compact) return;
    if (menuOpen) {
      wasOpen.current = true;
      const previous = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      (drawerPanel.current?.querySelector<HTMLElement>(".is-active") ?? drawerPanel.current?.querySelector<HTMLElement>("a,button"))?.focus({ preventScroll: true });
      return () => { document.body.style.overflow = previous; };
    }
    if (wasOpen.current) { wasOpen.current = false; menuButton.current?.focus({ preventScroll: true }); }
  }, [menuOpen, compact]);

  // One click rule for every module link (sidebar row or phone drawer row).
  function followItem(event: React.MouseEvent<HTMLAnchorElement>, item: NavigationItem) {
    if (item.disabled) { event.preventDefault(); return; }
    if (item.external) { setMenuOpen(false); return; }
    if (!onNavigate || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (item.key === activeNavigationKey) setMenuOpen(false);
    onNavigate(item);
  }
  function goHome() { setMenuOpen(false); onHome?.(); }
  const groups = navigation.filter(group => group.items.length > 0);
  const externalMark = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M14 3h7v7M10 14 21 3M21 13v7H3V3h8" /></svg>;
  const brand = <button type="button" className="cy-shell-brand-home" title="返回首頁" onClick={goHome}><img className="cy-shell-brand-mark" src="/icon.svg" alt="" aria-hidden="true" />
    <span><span className="cy-shell-brand-name">{appName}</span>{subtitle ? <span className="cy-shell-brand-subtitle">{subtitle}</span> : null}</span>
  </button>;
  const navGroups = <nav className="cy-shell-nav-groups" aria-label="模組導覽">
      {compact ? <div className="cy-shell-nav-group"><div className="cy-shell-nav-items">
        <a className={["cy-shell-nav-item", activeNavigationKey === "home" ? "is-active" : ""].filter(Boolean).join(" ")} href="#home"
          aria-current={activeNavigationKey === "home" ? "page" : undefined}
          onClick={event => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); goHome(); }}>
          <NavIcon name="home" /><span>首頁</span></a>
      </div></div> : null}
      {groups.map((group, index) => <div key={group.key}
        className={["cy-shell-nav-group", group.dividerBefore && index > 0 ? "has-divider" : ""].filter(Boolean).join(" ")}>
        {group.label ? <div className="cy-shell-nav-label">{group.label}</div> : null}
        <div className="cy-shell-nav-items">{group.items.map(item => <a key={item.key}
          className={["cy-shell-nav-item", item.key === activeNavigationKey ? "is-active" : ""].filter(Boolean).join(" ")}
          href={item.href} target={item.external ? "_blank" : undefined} rel={item.external ? "noopener noreferrer" : undefined}
          aria-label={item.external ? item.label+"（另開新分頁）" : undefined}
          aria-current={item.key === activeNavigationKey ? "page" : undefined}
          aria-disabled={item.disabled || undefined} data-disabled={item.disabled || undefined} title={item.description}
          onClick={event => followItem(event, item)}>{item.iconSrc ? <img className="cy-shell-nav-icon cy-shell-nav-app-icon" src={item.iconSrc} width="18" height="18" alt="" /> : <NavIcon name={item.key} />}<span>{item.label}</span>{item.external ? externalMark : null}</a>)}</div>
      </div>)}
    </nav>;
  return (
    <div className="cy-app-shell">
      <a className="cy-skip-link" href="#cy-main-content" onClick={(event) => {
        // Hash identifies the current module; moving focus must not route away.
        event.preventDefault();
        document.getElementById("cy-main-content")?.focus();
      }}>
        跳到主要內容
      </a>

      {!compact ? <aside className="cy-shell-nav" aria-label="主要導覽"><div className="cy-shell-brand">{brand}</div>{navGroups}</aside> : null}

      <div className="cy-shell-workspace">
        <header className="cy-shell-topbar">
          {compact ? <button ref={menuButton} type="button" className="cy-shell-menu-toggle" aria-label="開啟模組選單" title="選單"
            aria-haspopup="dialog" aria-expanded={menuOpen} aria-controls="cy-shell-drawer" onClick={() => setMenuOpen(true)}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button> : null}
          <div className="cy-shell-topbar-heading">
            <h1 className="cy-shell-topbar-title">{pageTitle}</h1>
            {!compact && pageTools ? <div className="cy-shell-page-tools">{pageTools}</div> : null}
            {!compact && pageDescription ? <p className="cy-shell-topbar-description">{pageDescription}</p> : null}
          </div>
          <div className="cy-shell-topbar-end">{compact ? pageTools : null}{notifications}{appearance}{account}</div>
        </header>

        {systemNotice ? <div className="cy-shell-global-notice">{systemNotice}</div> : null}
        <main className="cy-shell-main" id="cy-main-content" tabIndex={-1}>
          {children}
        </main>
      </div>
      {compact ? <div id="cy-shell-drawer" className={["cy-shell-drawer", menuOpen ? "is-open" : ""].filter(Boolean).join(" ")} inert={!menuOpen}>
        <div className="cy-shell-drawer-backdrop" aria-hidden="true" onClick={() => setMenuOpen(false)} />
        <aside ref={drawerPanel} className="cy-shell-drawer-panel" role="dialog" aria-modal="true" aria-label="模組選單"
          onKeyDown={event => {
            if (event.key === "Escape") { event.stopPropagation(); setMenuOpen(false); return; }
            if (event.key !== "Tab") return;
            const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>("a[href],button:not(:disabled)")];
            const first = focusable[0], last = focusable.at(-1);
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
          }}>
          <div className="cy-shell-brand">{brand}
            <button type="button" className="cy-shell-drawer-close" aria-label="收起選單" title="收起選單" onClick={() => setMenuOpen(false)}>{Icons.close}</button>
          </div>
          {navGroups}
        </aside>
      </div> : null}
    </div>
  );
}

import { useMemo, type PropsWithChildren, type ReactNode } from "react";
import { useCompactLayout } from "../foundation/useCompactLayout";
import type { NavigationGroup, NavigationItem } from "../foundation/navigation";
import { SideNav, SideNavToggle } from "./SideNav";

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
  /** Top-right: the person's menu, which also holds the shared appearance switch. */
  account?: ReactNode;
  notifications?: ReactNode;
  onHome?: () => void;
  onNavigate?: (item: NavigationItem) => void;
  onReorderNavigation?: (group: string, keys: string[]) => void;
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
  account,
  notifications,
  onHome,
  onNavigate,
  onReorderNavigation,
  children,
}: PropsWithChildren<AppShellProps>) {
  const compact = useCompactLayout();
  // Phones have no other way to 首頁 than the brand, so the drawer lists it first.
  const groups = useMemo(() => {
    const visible = navigation.filter(group => group.items.length > 0);
    return compact ? [{ key: "home", items: [{ key: "home", label: "首頁", href: "#home" }] }, ...visible] : visible;
  }, [navigation, compact]);
  const follow = (item: NavigationItem) => { if (item.key === "home") onHome?.(); else onNavigate?.(item); };
  return (
    <div className="cy-app-shell">
      <a className="cy-skip-link" href="#cy-main-content" onClick={(event) => {
        // Hash identifies the current module; moving focus must not route away.
        event.preventDefault();
        document.getElementById("cy-main-content")?.focus();
      }}>
        跳到主要內容
      </a>

      <SideNav appName={appName} subtitle={subtitle} navigation={groups} activeKey={activeNavigationKey} onHome={onHome} onNavigate={follow} onReorder={onReorderNavigation} />

      <div className="cy-shell-workspace">
        <header className="cy-shell-topbar">
          <SideNavToggle />
          <div className="cy-shell-topbar-heading">
            <h1 className="cy-shell-topbar-title">{pageTitle}</h1>
            {!compact && pageTools ? <div className="cy-shell-page-tools">{pageTools}</div> : null}
            {!compact && pageDescription ? <p className="cy-shell-topbar-description">{pageDescription}</p> : null}
          </div>
          <div className="cy-shell-topbar-end">{compact ? pageTools : null}{notifications}{account}</div>
        </header>

        {systemNotice ? <div className="cy-shell-global-notice">{systemNotice}</div> : null}
        <main className="cy-shell-main" id="cy-main-content" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}

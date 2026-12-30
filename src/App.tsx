import { routeHref } from "./runtime/navigation/route-params";
import { Loading } from "./ui/feedback/Loading";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiClientError, apiRequest } from "./api/client";
import { usageRatio, type D1UsageReport } from "../shared/cloudflare-usage";
import { QUARTERLY_REMINDER_RECHECK_MS, taiwanQuarter, type QuarterlyRehearsalReminder } from "../shared/backup-quarterly";
import { checkModuleAccess } from "./access/module-access-client";
import { orderNavigation, useNavigationOrder } from "./runtime/navigation/navigation-order";
import { AuthGate } from "./auth/AuthGate";
import type { AuthSession, WorkspaceRole } from "./auth/auth-client";
import { SharedIdentityPage } from "./identity/SharedIdentityPage";
import { MyProfilePage } from "./runtime/modules/MyProfilePage";
import { effectiveModules, CYWEB_MODULES, moduleCodesForRoute, type CyWebModuleCode } from "../shared/modules";
import { verifiedProgramCatalog } from "../shared/program-catalog";
import type { NavigationGroup } from "./ui/foundation/navigation";
import { programIcons } from "./runtime/modules/program-icons";
import { webApplicationNavigation, type WebApplicationEntry } from "./runtime/navigation/web-app-navigation";
import { AppShell } from "./ui/shell/AppShell";
import { AccountMenu } from "./ui/shell/AccountMenu";
import { useCompactLayout } from "./ui/foundation/useCompactLayout";
import { FinanceSettingsButton } from "./runtime/modules/finance/FinanceSettings";
import { ModuleSettingsButton } from "./runtime/modules/ModuleSettingsPanel";
import { AuditOperationalPage } from "./runtime/modules/AuditOperationalPage";
import { CustomerOperationalPage } from "./runtime/modules/CustomerOperationalPage";
import { ItemsModulePage } from "./runtime/modules/ItemsModulePage";
import { priceDeskLink } from "./runtime/modules/item/price-desk-link";
import { ERP_OPEN_CATEGORY_EVENT, ErpItemQueryPage } from "./runtime/modules/ErpItemQueryPage";
import { ERP_QUERY_DONE_EVENT, ErpPageVisibleContext, type ErpQueryDoneDetail } from "./runtime/modules/useErpJob";
import { useToastQueue } from "./ui/feedback/useToastQueue";
import { ErpHeldPrompt } from "./runtime/modules/ErpHeldPrompt";
import { ToastRegion } from "./ui/feedback/ToastRegion";
import {ORDERING_OPEN_RESTOCK_EVENT} from "./runtime/modules/OrderingPage";
import {OrderingModulePage} from "./runtime/modules/OrderingModulePage";
import {StorePage} from "./runtime/modules/StorePage";
import { ErpFailedPrompt } from "./runtime/modules/ErpFailedPrompt";

import { OutsourcingOperationalPage } from "./runtime/modules/OutsourcingOperationalPage";
import { SalesOrderPage } from "./runtime/modules/sales/SalesOrderPage";
import { SalesOrderSettingsButton } from "./runtime/modules/sales/SalesOrderSettings";
import { WorkLogOperationalPage } from "./runtime/modules/WorkLogOperationalPage";
import { BackupOperationalPage } from "./runtime/modules/BackupOperationalPage";
import { ProgramCatalogPage } from "./runtime/modules/ProgramCatalogPage";
import { BotCenterPage } from "./runtime/modules/BotCenterPage";
import {HomePage} from "./runtime/modules/HomePage";
import {MyTodosPage} from "./runtime/modules/MyTodosPage";
import {AnnouncementsPage} from "./runtime/modules/AnnouncementsPage";
import {NotificationBell} from "./runtime/modules/NotificationBell";
import {ConnectionIndicator} from "./ui/shell/ConnectionIndicator";
import { FinancePage } from "./runtime/modules/finance/FinancePage";
import { HrOperationalPage } from "./runtime/modules/HrOperationalPage";
import {HrAttendanceCorrections} from './runtime/modules/HrAttendanceCorrections';
import { HrSettingsButton } from "./runtime/modules/HrSettingsButton";
import { MODULE_SWITCH_COPY, UnsavedChangesBoundary, useNavigationGuard } from "./ui/foundation/useUnsavedChangesGuard";
import { createGuardedHashNavigation } from "./ui/foundation/guarded-hash-navigation";
import { FeedbackProvider, useFeedback, useFeedbackMessage } from "./ui/feedback/FeedbackProvider";

type AppRoute = "home" | "announcements" | "my-todos" | "hr" | "customers" | "items" | "defects" | "orders" | "outsourcing" | "worklogs" | "erp-item-query" | "bot-center" | "ordering" | "store" | "finance" | "audit" | "identity" | "account" | "backups" | "programs";

// One source of truth for the topbar titles.
const PAGE_META: Record<AppRoute, { title: string }> = {
  home:{title:"首頁"},
  announcements:{title:"公告與通知"},
  "my-todos":{title:"我的待辦事項"},
  hr: { title:"人事" },
  customers: { title:"客戶" },
  items: { title:"商品" },
  defects: { title:"瑕疵" },
  orders: { title:"銷售工單" },
  outsourcing: { title:"委外/代工" },
  finance: { title:"財務" },
  worklogs: { title:"工作日誌" },
  "erp-item-query": { title:"ERP 查詢" },
  "bot-center": { title:"BOT 管理中心" },
  ordering: {title:"叫貨"},
  store: {title:"門市"},
  identity: { title:"帳號與系統" },
  account: { title:"我的資料" },
  audit: { title:"異動紀錄" },
  backups: { title:"備份管理" },
  programs: { title:"CY 程式" },
};

const baseNavigation: readonly NavigationGroup[] = [
  // 首頁 is the CY brand row at the top (user 2026-11-09); 公告與通知 sits with ERP／BOT in one block, no gap.
  {
    key: "erp-query", items: [
      { key: "account", label: "我的資料", href: "#account" },
      { key: "announcements", label: "公告與通知", href: "#announcements" },
      // ERP 查詢已隱藏（使用者 2026-12-29）；確認不再需要後移除，在那之前仍可用 #erp-item-query 打開。
      { key: "bot-center", label: "BOT 管理中心", href: "#bot-center" },
    ],
  },
  {
    key: "business", label: "業務模組", sortable: true,
    items: [
      { key: "customers", label: "客戶", href: "#customers" },
      { key: "items", label: "商品", href: "#items" },
      { key: "orders", label: "銷售工單", href: "#orders" },
      { key: "ordering", label: "叫貨", href: "#ordering" },
      { key: "store", label: "門市", href: "#store" },
      { key: "outsourcing", label: "委外/代工", href: "#outsourcing" },
      { key: "finance", label: "財務", href: "#finance" },
      { key: "worklogs", label: "工作日誌", href: "#worklogs" },
      { key: "hr", label: "人事", href: "#hr" },
    ],
  },
  {
    key: "administration", label: "系統管理",
    dividerBefore: true,
    items: [
      { key: "identity", label: "帳號與系統", href: "#identity" },
      { key: "audit", label: "異動紀錄", href: "#audit" },
      { key: "backups", label: "備份管理", href: "#backups" },
    ],
  },
];

/** 工具: the program catalog page is fixed; web App entries come from the identity provider's registration. */
function programsNavigation(webApps: readonly WebApplicationEntry[]): NavigationGroup {
  return {
    key: "tools", label: "工具", items: [
      { key: "programs", label: "CY 程式", href: "#programs" },
      ...webApplicationNavigation(webApps, verifiedProgramCatalog.programs, programIcons),
    ],
  };
}

const routes = new Set<AppRoute>([
  "home",
  "announcements",
  "my-todos",
  "hr",
  "customers",
  "items",
  "defects",
  "orders",
  "outsourcing",
  "finance",
  "worklogs",
  "erp-item-query",
  "bot-center",
  "ordering",
  "store",
  "identity",
  "account",
  "audit",
  "backups",
  "programs",
]);

function currentRoute(): AppRoute {
  const hash = window.location.hash.replace(/^#/, "").split("?")[0];
  // The old bookmark routes to Ordering, where Restock is now a drawer.
  const value = (hash === "restock-assist" ? "ordering" : hash) as AppRoute;
  return routes.has(value) ? value : "home";
}

function accountPermissionLabel(role: WorkspaceRole): string {
  if (role === "SUPER_ADMIN") return "超級管理員";
  if (role === "ADMIN") return "管理員";
  return "一般使用者";
}

function messageOf(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.code === "ACCESS_DENIED") return "你目前沒有此 CY Web 模組的使用權。";
    if (error.code === "IDENTITY_UNAVAILABLE") return "帳號服務目前無法確認模組權限。";
    return error.message || error.code;
  }
  return "目前無法確認模組權限。";
}

function OperationalApp({
  session,
  logout,
  signingOut,
}: {
  session: AuthSession;
  logout: () => Promise<void>;
  signingOut: boolean;
}) {
  const [route, setRoute] = useState<AppRoute>(currentRoute);
  const moduleAccess = session.moduleAccess;
  const [hrCorrectionAccess,setHrCorrectionAccess]=useState<boolean|null>(null);
  useEffect(()=>{
    if(session.user.workspaceRole!=='ADMIN'){setHrCorrectionAccess(false);return;}
    const controller=new AbortController();
    void apiRequest<{stores:unknown[]}>('/api/business/hr/attendance-corrections/capabilities',{signal:controller.signal})
      .then(r=>{if(!controller.signal.aborted)setHrCorrectionAccess(r.stores.length>0);})
      .catch(()=>{if(!controller.signal.aborted)setHrCorrectionAccess(false);});
    return()=>controller.abort();
  },[session.user.workspaceRole,moduleAccess]);
  // Registered web Apps for the 工具 section: loaded once after login, no polling. A failure shows none and never breaks the nav.
  const [webApps, setWebApps] = useState<readonly WebApplicationEntry[]>([]);
  const [webAppsLoaded, setWebAppsLoaded] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void apiRequest<{ applications: WebApplicationEntry[] }>("/api/sso/applications", { signal: controller.signal })
      .then(r => { if (!controller.signal.aborted && Array.isArray(r.applications)) setWebApps(r.applications); })
      .catch(() => { if (!controller.signal.aborted) setWebApps([]); })
      .finally(() => { if (!controller.signal.aborted) setWebAppsLoaded(true); });
    return () => controller.abort();
  }, []);
  const notify = useFeedback();
  const [usageReport, setUsageReport] = useState<D1UsageReport | null>(null);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageRequested, setUsageRequested] = useState(false);
  const [dismissedUsageDay, setDismissedUsageDay] = useState<string | null>(null);
  const [quarterlyReminder, setQuarterlyReminder] = useState<QuarterlyRehearsalReminder | null>(null);
  const [dismissedQuarter, setDismissedQuarter] = useState<string | null>(null);
  useEffect(() => {
    if (session.user.workspaceRole !== "SUPER_ADMIN") return;
    let active = true, lastCheck = 0, lastQuarter = "";
    const refresh = (force = false) => {
      if (!active) return;
      const quarter = taiwanQuarter(new Date().toISOString());
      const now = Date.now();
      if (!force && now - lastCheck < QUARTERLY_REMINDER_RECHECK_MS && lastQuarter === quarter) return;
      lastCheck = now; lastQuarter = quarter;
      void apiRequest<QuarterlyRehearsalReminder>("/api/admin/backups/quarterly-reminder")
        .then(data => { if (active) setQuarterlyReminder(data); })
        .catch(() => { if (active) setQuarterlyReminder(null); });
    };
    refresh();
    // Read-only, rate-limited recheck: on login and at most once per 24 hours; a new Taiwan quarter is checked promptly.
    const visible = () => { if (document.visibilityState === "visible") refresh(); };
    const verified = () => refresh(true);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("cyweb:rehearsal-verified", verified);
    const timer = window.setInterval(() => refresh(), QUARTERLY_REMINDER_RECHECK_MS);
    return () => {
      active = false; document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("cyweb:rehearsal-verified", verified);
      window.clearInterval(timer);
    };
  }, [session.user.workspaceRole, session.user.workspaceId]);
  const refreshUsage = useCallback(async () => {
    setUsageLoading(true);
    try {
      const report = await apiRequest<D1UsageReport>("/api/business/usage/d1?days=7");
      setUsageReport(report); setUsageError(null);
    } catch (error) {
      setUsageError(error instanceof ApiClientError ? error.code : "USAGE_UNAVAILABLE");
      setUsageReport(null);
    } finally { setUsageLoading(false); }
  }, []);
  useEffect(() => { if (route !== "identity") setUsageRequested(false); }, [route]);
  useEffect(() => {
    if (session.user.workspaceRole !== "SUPER_ADMIN") return;
    void refreshUsage();
    const timer = window.setInterval(() => { void refreshUsage(); }, 30 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [session.user.workspaceRole, refreshUsage]);
  const previousAccess = useRef(moduleAccess);
  const [moduleAccessError, , setModuleAccessError] = useFeedbackMessage<string | null>(null);
  const [routeAccess, setRouteAccess] = useState<"idle" | "checking" | "allowed" | "denied">("idle");
  const [checkedRoute, setCheckedRoute] = useState<AppRoute | null>(null);
  const { canLeave: guardCanLeave, cancel } = useNavigationGuard();
  const canLeave = useCallback(() => guardCanLeave(MODULE_SWITCH_COPY), [guardCanLeave]);
  const compact = useCompactLayout();
  const pendingRecordHash = useRef<string | null>(null);
  const guardedNavigation = useMemo(() => createGuardedHashNavigation<AppRoute>({
    initial: currentRoute(), canLeave, commit: setRoute,
    write: (next, replace) => {
      const requested = pendingRecordHash.current;
      const href = requested && requested.slice(1).split("?")[0] === next ? requested : routeHref(next);
      if (replace) window.history.replaceState(null, "", href);
      else window.location.hash = href;
    },
  }), [canLeave]);

  const allowedModules = useMemo(
    // The grants in effect: a sub-grant counts only with the grants it requires.
    () => new Set<CyWebModuleCode>(effectiveModules(moduleAccess?.allowedModules ?? [])),
    [moduleAccess],
  );

  const [businessOrder, saveBusinessOrder] = useNavigationOrder(session.user.employeeId,
    useCallback((error: unknown) => notify(`目錄順序沒有儲存：${messageOf(error)}`, "danger"), [notify]));
  const navigation = useMemo<readonly NavigationGroup[]>(() => {
    const erp = baseNavigation.find(group => group.key === "erp-query")!;
    const business = baseNavigation.find(group => group.key === "business")!;
    const administration = baseNavigation.find(group => group.key === "administration")!;
    const erpItems = erp.items.filter(item => item.key === "announcements" || item.key === "account" ||
      moduleCodesForRoute(item.key).some(code => allowedModules.has(code)));
    const businessItems = business.items.filter(item => item.key === "hr"
      ? session.user.workspaceRole === "SUPER_ADMIN" || hrCorrectionAccess===true
      : moduleCodesForRoute(item.key).some(code => allowedModules.has(code)));
    const adminItems = administration.items.filter(item =>
      item.key === "backups" ? session.user.workspaceRole === "SUPER_ADMIN"
        : session.user.workspaceRole === "ADMIN" || session.user.workspaceRole === "SUPER_ADMIN");
    return [
      { ...erp, items: erpItems },
      { ...business, items: orderNavigation(businessItems, businessOrder) },
      { ...administration, items: adminItems },
      programsNavigation(webApps),
    ];
  }, [allowedModules, session.user.workspaceRole,hrCorrectionAccess,webApps,businessOrder]);

  useEffect(() => {
    const handleHashChange = () => {
      pendingRecordHash.current = window.location.hash;
      void guardedNavigation.request(currentRoute(), "hash").finally(() => { pendingRecordHash.current = null; });
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [guardedNavigation]);

  useEffect(() => {
    if (!moduleAccess) return;
    const previous = previousAccess.current;
    previousAccess.current = moduleAccess;
    const routeNow = route;
    const routeCodes = moduleCodesForRoute(routeNow);
    const adminOnly = routeNow === "audit" || routeNow === "identity";
    const adminAllowed = session.user.workspaceRole === "ADMIN" || session.user.workspaceRole === "SUPER_ADMIN";

    if (!window.location.hash) {
      // Login always lands on the protected work center, not the first allowed business module.
      window.location.hash = "#home";
      return;
    }

    if ((routeCodes.length && !routeCodes.some((code) => allowedModules.has(code))) || (adminOnly && !adminAllowed)
      || (routeNow === "backups" && session.user.workspaceRole !== "SUPER_ADMIN")
      || (routeNow === "hr" && session.user.workspaceRole !== "SUPER_ADMIN" && hrCorrectionAccess===false)) {
      cancel();
      guardedNavigation.replace("account");
      // A page opened by several grants (ERP 查詢) is named by its page title.
      const label = routeCodes.length > 1 ? PAGE_META[routeNow].title
        : CYWEB_MODULES.find(item => item.code === routeCodes[0])?.label;
      const revoked = routeCodes.some((code) => previous?.allowedModules.includes(code));
      notify(label
        ? revoked ? `「${label}」模組的使用權已被取消，已退出該模組並返回「我的帳號」。尚未儲存的內容不會自動送出。` : `你目前沒有「${label}」模組的使用權，已返回「我的帳號」。`
        : "你的管理權限已變更，已返回「我的帳號」。尚未儲存的內容不會自動送出。", "權限變更", { replace: true });
    }
  }, [moduleAccess, allowedModules, session.user.workspaceRole, guardedNavigation, cancel, notify, route,hrCorrectionAccess]);

  // The grant this page is checked with: one the member holds (any of the page's grants opens it).
  const routeCodes = moduleCodesForRoute(route);
  const routeModuleCode = routeCodes.find((code) => allowedModules.has(code)) ?? routeCodes[0] ?? null;
  const routeAllowed = !routeModuleCode || allowedModules.has(routeModuleCode);
  useEffect(() => {
    const moduleCode = routeModuleCode;
    if (!moduleCode || !routeAllowed) {
      setRouteAccess("idle");
      return;
    }
    if (checkedRoute === route && routeAccess === "allowed") return;
    let cancelled = false;
    setCheckedRoute(route);
    setRouteAccess("checking");
    void checkModuleAccess(moduleCode)
      .then(() => {
        if (!cancelled) setRouteAccess("allowed");
      })
      .catch((error) => {
        if (cancelled) return;
        setRouteAccess("denied");
        setModuleAccessError(messageOf(error));
      });
    return () => { cancelled = true; };
  }, [route, routeAllowed, routeModuleCode, moduleAccess]);

  function navigate(next:string,params:Record<string,string|number>={}){
    if(!routes.has(next as AppRoute))return;
    const target=next as AppRoute,href=routeHref(target,params);
    if(target===route){
      if(window.location.hash===href)return;
      void canLeave().then(allowed=>{if(allowed)window.location.hash=href});
      return;
    }
    pendingRecordHash.current=href;
    void guardedNavigation.request(target,"link").finally(()=>{pendingRecordHash.current=null});
  }

  let content: React.ReactNode;
  const role = session.user.workspaceRole;
  const moduleCode = routeModuleCode;
  const adminAllowed = session.user.workspaceRole === "ADMIN" || session.user.workspaceRole === "SUPER_ADMIN";
  if ((route === "audit" || route === "identity") && !adminAllowed || (route === "hr" && role !== "SUPER_ADMIN" && hrCorrectionAccess!==true)) {
    content = <Loading />;
  } else if (moduleCode && (!routeAllowed || routeAccess !== "allowed" || checkedRoute !== route)) {
    content = routeAccess === "denied"
      ? <section className="cy-op-panel"><h2>目前無法確認模組權限</h2><p>{moduleAccessError ?? "請重新整理頁面後再試。"}</p></section>
      : <Loading />;
  } else if (route === "home") content = <HomePage displayName={session.user.displayName} onNavigate={navigate} shortcuts={navigation.flatMap(group=>group.items)
    .filter(item=>!item.external&&!["home","account","announcements","identity","audit","backups","programs"].includes(item.key))
    .map(item=>({key:item.key,label:item.label}))}/>;
  else if (route === "my-todos") content = <MyTodosPage />;
  else if (route === "announcements") content = <AnnouncementsPage canPublishCompany={allowedModules.has("ANNOUNCEMENT_PUBLISH")} canSendPersonal={allowedModules.has("PERSONAL_NOTICE_SEND")}/>;
  else if (route === "hr") content = role==='SUPER_ADMIN'?<HrOperationalPage />:<HrAttendanceCorrections/>;
  else if (route === "customers") content = <CustomerOperationalPage role={role} canViewOrders={allowedModules.has("ERP_CUSTOMER_QUERY")} canViewReceivables={allowedModules.has("ERP_RECEIVABLE_QUERY")} />;
  else if (route === "items" || route === "defects") content = <ItemsModulePage route={route}
    canItems={allowedModules.has("ITEMS")} canDefects={allowedModules.has("DEFECTS")}
    canViewCustomers={allowedModules.has("CUSTOMERS")} canViewCost={allowedModules.has("ITEMS_COST_MARGIN")}
    canViewErpCost={allowedModules.has("ERP_ITEM_COST")} canAdminSync={adminAllowed} canViewSuppliers={allowedModules.has("ORDERING")}
    priceDesk={priceDeskLink(verifiedProgramCatalog.programs, webAppsLoaded ? webApps : null)}/>;
  else if (route === "orders") content = <SalesOrderPage allowedModules={allowedModules} />;
  else if (route === "finance") content = <FinancePage allowedModules={allowedModules} />;
  else if (route === "outsourcing") content = <OutsourcingOperationalPage />;
  else if (route === "worklogs") content = <WorkLogOperationalPage />;
  else if (route === "erp-item-query") content = null; // the kept ERP 查詢 page below
  else if (route === "bot-center") content = <BotCenterPage />;
  else if (route === "ordering") content = null; // kept-mounted Ordering surface below
  else if (route === "store") content = <StorePage role={role} allowedModules={allowedModules} />;
  else if (route === "identity") content = <SharedIdentityPage session={session}
    showUsage={usageRequested && role === "SUPER_ADMIN"}
    usage={role === "SUPER_ADMIN" ? {report:usageReport,error:usageError,loading:usageLoading,onRefresh:refreshUsage} : undefined} />;
  else if (route === "account") content = <MyProfilePage session={session} />;
  else if (route === "programs") content = <ProgramCatalogPage />;
  else if (route === "backups") content = session.user.workspaceRole === "SUPER_ADMIN" ? <BackupOperationalPage session={session} /> : <section className="cy-op-panel">需要最高管理員權限。</section>;
  else content = <AuditOperationalPage role={role === "SUPER_ADMIN" ? "SUPER_ADMIN" : "ADMIN"} />;

  // The Ordering drawer's ERP job must stay alive across module switches for notifications and return.
  const orderingShown=route==="ordering"&&content===null;
  const [orderingOpened,setOrderingOpened]=useState(false);
  useEffect(()=>{if(orderingShown)setOrderingOpened(true)},[orderingShown]);

  // ERP 查詢 stays mounted once opened (user 2026-10-27: switching modules must not close it); its
  // queries keep running and a finished one is announced while another module or category is open.
  const erpShown = route === "erp-item-query" && content === null;
  const erpAllowed = moduleCodesForRoute("erp-item-query").some(code => allowedModules.has(code));
  const [erpOpened, setErpOpened] = useState(false);
  useEffect(() => { if (erpShown) setErpOpened(true); }, [erpShown]);
  const { toasts, pushToast, dismissToast } = useToastQueue(10000);
  useEffect(() => {
    const done = (event: Event) => {
      const detail = (event as CustomEvent<ErpQueryDoneDetail>).detail;
      const isStocktakeSync = detail.queryType === "STOCKTAKE_SYNC";
      // Stocktake sync uses the same top-right toast as ERP queries even while its page is visible.
      // Other ERP categories keep the original hidden-page-only rule.
      if (detail.visible && !isStocktakeSync) return;
      const failed = detail.status === "FAILED" || detail.status === "EXPIRED";
      const id = pushToast({
        tone: failed ? "danger" : "success",
        title: isStocktakeSync
          ? `ERP盤點單同步${failed ? "失敗" : "完成"}`
          : `${detail.label}查詢${failed ? "失敗" : detail.status === "NOT_FOUND" ? "完成（查無資料）" : "完成"}`,
        message: <>{failed && detail.message ? <span>{detail.message} </span> : null}
          <button className="cy-op-button compact" type="button" onClick={() => {
            dismissToast(id);
            void guardedNavigation.request(detail.queryType==="RESTOCK"?"ordering":detail.route as AppRoute, "link").then(() => {
              if(detail.queryType==="RESTOCK")window.setTimeout(()=>window.dispatchEvent(new Event(ORDERING_OPEN_RESTOCK_EVENT)),0);
              else if(!isStocktakeSync)window.dispatchEvent(new CustomEvent(ERP_OPEN_CATEGORY_EVENT,{detail:detail.key}));
            });
          }}>查看</button></>,
      });
    };
    window.addEventListener(ERP_QUERY_DONE_EVENT, done);
    return () => window.removeEventListener(ERP_QUERY_DONE_EVENT, done);
  }, [pushToast, dismissToast, guardedNavigation]);

  const usageToday = usageReport?.today;
  const usageDate = usageToday?.date ?? "";
  const dismissKey = "cyweb:d1-usage-dismissed:" + usageDate;
  let dismissedInSession = false;
  if (usageDate) {
    try { dismissedInSession = window.sessionStorage.getItem(dismissKey) === "1"; } catch { /* blocked storage */ }
  }
  const readRatio = usageReport ? usageRatio(usageToday!.rowsRead, usageReport.limits.rowsReadPerDay) : 0;
  const writeRatio = usageReport ? usageRatio(usageToday!.rowsWritten, usageReport.limits.rowsWrittenPerDay) : 0;
  const isReadPrimary = readRatio >= writeRatio;
  const primaryKey = isReadPrimary ? "rowsRead" : "rowsWritten";
  const topDatabase = usageToday?.databases.reduce<typeof usageToday.databases[number] | undefined>(
    (top, db) => !top || db[primaryKey] > top[primaryKey] ? db : top, undefined);
  const databaseShare = topDatabase && usageToday?.[primaryKey]
    ? Math.round(topDatabase[primaryKey] / usageToday[primaryKey] * 100) : 0;
  const showUsageAlert = role === "SUPER_ADMIN" && !usageError && usageToday
    && usageToday.level !== "ok" && dismissedUsageDay !== usageDate && !dismissedInSession;
  const backupBanner = role === "SUPER_ADMIN" && quarterlyReminder?.incompleteCopies?.length
    ? <div className="cy-notice cy-notice-danger" role="alert">
      <strong>排程備份逾時未驗證（{quarterlyReminder.incompleteCopies.join("、")}）</strong>
      <button className="cy-op-button compact" type="button" onClick={() => {
        void guardedNavigation.request("backups", "link");
      }}>前往備份管理</button>
    </div> : null;
  const quarterlyBanner = role === "SUPER_ADMIN" && quarterlyReminder?.due
    && dismissedQuarter !== quarterlyReminder.quarter
    ? <div className="cy-notice cy-notice-warning" role="status">
      <strong>季度隔離還原演練待完成（{quarterlyReminder.quarter}）</strong>
      <span>請核對備份、準備經核准的空白隔離目標後，執行本季一次人工驗證；不會自動還原或開啟備份排程。</span>
      <button className="cy-op-button compact" type="button" onClick={() => {
        void guardedNavigation.request("backups", "link");
      }}>前往備份管理</button>
      <button className="cy-op-button compact" type="button" onClick={() => setDismissedQuarter(quarterlyReminder.quarter)}>本次先關閉</button>
    </div> : null;
  const usageBanner = showUsageAlert
    ? <div role="status" className={"cy-notice cy-usage-alert " + (usageToday.level === "danger" ? "cy-notice-danger" : "cy-notice-warning")}>
      <span>今日 D1 {isReadPrimary ? "讀取" : "寫入"}已用 {Math.round(Math.max(readRatio,writeRatio)*100)}%
        {topDatabase && databaseShare ? "（" + topDatabase.name + " 占 " + databaseShare + "%）" : ""}
        ，每日 08:00（台灣時間）重置</span>
      <button className="cy-op-button compact" type="button" onClick={() => {
        setUsageRequested(true); void guardedNavigation.request("identity", "link");
      }}>查看</button>
      <button className="cy-op-button compact" type="button" aria-label="關閉用量警示" onClick={() => {
        try { window.sessionStorage.setItem(dismissKey, "1"); } catch { /* still dismiss in memory */ }
        setDismissedUsageDay(usageDate);
      }}>關閉</button>
    </div> : null;

  return (
    <AppShell
      systemNotice={backupBanner || usageBanner || quarterlyBanner ? <>{backupBanner}{quarterlyBanner}{usageBanner}</> : null}
      appName="志遠企業管理系統"
      // 商品 and 瑕疵 are two tabs of one module: the header stays 「商品」 with its settings gear on both (user 2026-12-09).
      pageTitle={PAGE_META[route==="defects"?"items":route].title}
      pageTools={route === "hr" && role==='SUPER_ADMIN' ? <HrSettingsButton />
        : route === "customers" ? <ModuleSettingsButton key={route} role={role} label="客戶" only={role==="USER"?["customer_category","customer_status","department"]:["customer_category","customer_status","department","erp_salesperson"]} />
        : route === "items" || route === "defects" ? <ModuleSettingsButton key="items" settingsKey="items" role={role} label="商品" allowUser={allowedModules.has("ITEMS_NAME_TAG_NOTICE")}
          only={role==="USER"?["item_name_tag"]:["item_name_tag","item_category_group","item_platform",...(role==="SUPER_ADMIN"?["item_margin" as const]:[])]} />
        : route === "worklogs" ? <ModuleSettingsButton key={route} role={role} label="工作日誌" settingsKey="worklogs" only={["worklog-types","worklog-categories","worklog-platforms","scoring"]} />
        : route === "orders" && allowedModules.has("ORDERS_SHIPPING") ? <SalesOrderSettingsButton />
        : route === "finance" && (allowedModules.has("FINANCE_RECONCILE") || allowedModules.has("FINANCE_PAYABLE")) ? <FinanceSettingsButton allowedModules={allowedModules} />
        : undefined}
      subtitle="CY Web"
      navigation={navigation}
      activeNavigationKey={route==="defects"?"items":route}
      onHome={()=>navigate("home")}
       onNavigate={item => navigate(item.key)}
       onReorderNavigation={(_group, keys) => saveBusinessOrder(keys)}
       notifications={<><ConnectionIndicator/><NotificationBell isSuperAdmin={session.user.workspaceRole==="SUPER_ADMIN"} onNavigate={navigate} priceDesk={priceDeskLink(verifiedProgramCatalog.programs, webAppsLoaded ? webApps : null)}/></>}
      account={<AccountMenu displayName={session.user.displayName}
        role={session.user.workspaceRole} roleLabel={accountPermissionLabel(session.user.workspaceRole)} compact={compact}
        signingOut={signingOut} onAccount={() => navigate("account")} onTodos={()=>navigate("my-todos")} onLogout={() => void logout()} />}
    >
      {moduleAccessError && route === "account" ? <div className="cy-notice cy-notice-warning"><div className="cy-notice-title">模組權限狀態</div><div className="cy-notice-body">{moduleAccessError}</div></div> : null}
      {content}
      {allowedModules.has("ORDERING")&&(orderingOpened||orderingShown)?<div className="cy-kept-page" hidden={!orderingShown}>
        <ErpPageVisibleContext.Provider value={orderingShown}>
          <OrderingModulePage role={session.user.workspaceRole} canRestock={allowedModules.has("ERP_RESTOCK_ASSIST")} canOpenItem={allowedModules.has("ITEMS")} canCnPurchase={allowedModules.has("ORDERING_CN_PURCHASE")} canPurchaseOrders={allowedModules.has("ERP_SUPPLIER_QUERY")}/>
        </ErpPageVisibleContext.Provider>
      </div>:null}
      {erpAllowed && (erpOpened || erpShown) && <div className="cy-kept-page" hidden={!erpShown}>
        <ErpPageVisibleContext.Provider value={erpShown}><ErpItemQueryPage allowedModules={allowedModules} /></ErpPageVisibleContext.Provider>
      </div>}
      <ToastRegion toasts={toasts} onDismiss={dismissToast} label="ERP 查詢通知" />
      <ErpHeldPrompt />
      <ErpFailedPrompt />
    </AppShell>
  );
}

export default function App() {
  return (
    <FeedbackProvider><AuthGate>
      {(session, logout, signingOut) => (
        <UnsavedChangesBoundary key={`${session.user.workspaceId}:${session.user.employeeId}`}><OperationalApp session={session} logout={logout} signingOut={signingOut} /></UnsavedChangesBoundary>
      )}
    </AuthGate></FeedbackProvider>
  );
}

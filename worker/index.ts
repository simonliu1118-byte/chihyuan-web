import { WorkerEntrypoint } from "cloudflare:workers";
import type { HealthData } from "../shared/api";
import { CYWEB_CRON, cywebCronTasks } from "../shared/cyweb-cron";
import {updateBankDirectory} from "./hr/hr-bank-directory";
import {scheduledPayrollUpdate,updateHolidays,updateLaws,officialUpdatePeriod} from "./hr/hr-official-updates";
import { rollHrCurrentValues } from "./hr/hr-current-values";
import { backupService, type BackupRuntimeEnv } from "./backup/runtime";
import { handleBackupRoute } from "./http/backup-routes";
import { handleSettingsAuditRoute } from "./http/settings-audit-routes";
import { handleIdentityUiRoute } from "./http/identity-ui-routes";
import { handleSsoRoute } from "./http/sso-routes";
import { handleApplicationOrderRoute } from "./http/application-order-routes";
import { handleAuthRoute, type IdentityRuntimeEnv } from "./http/auth-routes";
import { handleIdentityManagementRoute } from "./http/identity-management-routes";
import { handleModuleAccessRoute } from "./http/module-access-routes";
import { handleNavigationOrderRoute } from "./http/navigation-order-routes";
import { groupManagedSystemAccess } from "./http/module-access-group-routes";
import { handleCyInvoiceRecoveryRoute, type CyInvoiceRecoveryEnv } from "./http/cyinvoice-recovery-routes";
import { handleBusinessApiRoute } from "./http/business-api-routes";
import { handleHrRoute } from "./http/hr-routes";
import {handleOrderingRoute} from "./http/ordering-routes";
import {handleSupplierRoute} from "./http/supplier-routes";
import {handleFinanceRoute} from "./http/finance-routes";
import {handleSalesOrderRoute} from "./http/sales-order-routes";
import {handleErpMissingRoute} from "./http/erp-missing-routes";
import {handleStoreRoute} from "./http/store-routes";
import {handleStoreRepairRoute} from "./http/store-repair-routes";
import {handleStoreEquipmentRoute} from "./http/store-equipment-routes";
import {handleStoreStocktakeRoute} from "./http/store-stocktake-routes";
import {handleStoreMonthlyRoute} from "./http/store-monthly-routes";
import {ensureMonthlyRows} from "./store/monthly-service";
import { handleUsageRoute } from "./http/usage-routes";
import { handleBusinessApiPhase2Route } from "./http/business-api-phase2-routes";
import { handleProgramCatalogRoute } from "./http/program-catalog-routes";
import { handleErpSyncRoute } from "./http/erp-sync-routes";
import { handleErpItemQueryRoute, type ErpBridgeEnv } from "./http/erp-item-query-routes";
import { handleBotCenterRoute, cleanupReviewImages, purgeOldBotHistory } from "./http/bot-center-routes";
import { handleHomeHubRoute } from "./http/home-hub-routes";
import {deliverReviewPushes,cleanupReviewPushes,type BotPushEnv} from "./bot/review-push";
import { runErpHousekeeping } from "./http/erp-housekeeping";
import { failure, success } from "./http/response";
import { updateProgramCatalog } from "./programs/release-catalog";
import { readPriceDeskItems, readPriceDeskPriceChanges, type PriceDeskItem, type PriceDeskPriceChange } from "./item/item-price-desk-reader";
import { replacePriceDeskAlerts, type PriceDeskAlertResult } from "./item/item-price-desk-alerts";

interface Env extends IdentityRuntimeEnv, BackupRuntimeEnv, ErpBridgeEnv, CyInvoiceRecoveryEnv, BotPushEnv {
  ASSETS?: Fetcher;
  HR_FILES?: R2Bucket;
  ITEM_FILES?: R2Bucket;
  CF_ACCOUNT_ID?: string;
  CF_USAGE_API_TOKEN?: string;
}

async function health(env: Env, requestId: string): Promise<Response> {
  try {
    await env.DB.prepare("SELECT 1 AS ok").first();
    const data: HealthData = {
      service: "cyweb",
      database: "ok",
      time: new Date().toISOString(),
      identityConsumerVersion: env.IDENTITY_CONSUMER_VERSION ?? null,
      version: env.SOURCE_VERSION ?? null,
      sourceCommit: env.SOURCE_COMMIT ?? null,
    };
    return success(data, requestId);
  } catch {
    return failure(
      { code: "SERVICE_UNAVAILABLE", message: "Local database is not ready" },
      requestId,
      503,
    );
  }
}

async function routeRequest(request: Request, env: Env, url: URL,ctx?:ExecutionContext): Promise<Response> {
  const requestId = crypto.randomUUID();

  if (request.method === "GET" && url.pathname === "/api/health") {
    return health(env, requestId);
  }

  // Public (no login): the shared account-menu, side-nav and theme-switch components served by CYID, forwarded without any credentials.
  const identityUiResponse = await handleIdentityUiRoute(request, env, url);
  if (identityUiResponse) return identityUiResponse;

  const ssoResponse = await handleSsoRoute(request, env, requestId);
  if (ssoResponse) return ssoResponse;

  const authResponse = await handleAuthRoute(request, env, requestId);
  if (authResponse) return authResponse;

  const groupManaged = await groupManagedSystemAccess(request, env, requestId);
  if (groupManaged) return groupManaged;

  const applicationOrderResponse = await handleApplicationOrderRoute(request, env, requestId);
  if (applicationOrderResponse) return applicationOrderResponse;

  const identityResponse = await handleIdentityManagementRoute(request, env, requestId);
  if (identityResponse) return identityResponse;

  const recoveryResponse = await handleCyInvoiceRecoveryRoute(request, env, requestId);
  if (recoveryResponse) return recoveryResponse;

  const moduleAccessResponse = await handleModuleAccessRoute(request, env, requestId);
  if (moduleAccessResponse) return moduleAccessResponse;

  const navigationOrderResponse = await handleNavigationOrderRoute(request, env, requestId);
  if (navigationOrderResponse) return navigationOrderResponse;

  const programResponse = await handleProgramCatalogRoute(request, env, requestId);
  if (programResponse) return programResponse;

  const backupResponse = await handleBackupRoute(request, env, requestId);
  if (backupResponse) return backupResponse;

  const settingsAuditResponse = await handleSettingsAuditRoute(request, env, requestId);
  if (settingsAuditResponse) return settingsAuditResponse;

  const erpSyncResponse = await handleErpSyncRoute(request, env, requestId);
  if (erpSyncResponse) return erpSyncResponse;

  const erpResponse = await handleErpItemQueryRoute(request, env, requestId);
  if (erpResponse) return erpResponse;

  const usageResponse = await handleUsageRoute(request, env, requestId);
  if (usageResponse) return usageResponse;

  // 叫貨 › 供應商（V0.34.30）與叫貨同一個網址前綴，要排在叫貨前面。
  const supplierResponse = await handleSupplierRoute(request, env, requestId);
  if (supplierResponse) return supplierResponse;
  const erpMissingResponse = await handleErpMissingRoute(request, env, requestId);
  if (erpMissingResponse) return erpMissingResponse;
  const financeResponse = await handleFinanceRoute(request, env, requestId);
  if (financeResponse) return financeResponse;
  const salesOrderResponse = await handleSalesOrderRoute(request, env, requestId);
  if (salesOrderResponse) return salesOrderResponse;
  const orderingResponse = await handleOrderingRoute(request, env, requestId);
  if(orderingResponse)return orderingResponse;
  const stocktakeResponse = await handleStoreStocktakeRoute(request,env,requestId);
  if(stocktakeResponse)return stocktakeResponse;
  const monthlyResponse = await handleStoreMonthlyRoute(request,env,requestId);
  if(monthlyResponse)return monthlyResponse;
  const repairResponse=await handleStoreRepairRoute(request,env,requestId);
  if(repairResponse)return repairResponse;
  const equipmentResponse=await handleStoreEquipmentRoute(request,env,requestId);
  if(equipmentResponse)return equipmentResponse;
  const storeResponse = await handleStoreRoute(request, env, requestId);
  if (storeResponse) return storeResponse;
  const hrResponse = await handleHrRoute(request, env, requestId, ctx);
  if (hrResponse) return hrResponse;

  const hubResponse = await handleHomeHubRoute(request, env, requestId);
  if (hubResponse) return hubResponse;

  const botResponse = await handleBotCenterRoute(request, env, requestId,ctx);
  if (botResponse) return botResponse;

  const businessResponse = await handleBusinessApiRoute(request, env, requestId);
  if (businessResponse) return businessResponse;

  const businessPhase2Response = await handleBusinessApiPhase2Route(request, env, requestId);
  if (businessPhase2Response) return businessPhase2Response;

  if (url.pathname.startsWith("/api/")) {
    return failure({ code: "NOT_FOUND", message: "API route not found" }, requestId, 404);
  }

  if (env.ASSETS) return env.ASSETS.fetch(request);
  return failure({ code: "NOT_FOUND", message: "Route not found" }, requestId, 404);
}

/**
 * 價格觀測室 reads items through a Service Binding to this named entrypoint (RPC only, no
 * public route). Read-only, fixed field list without cost / margin / wholesale prices.
 */
export class PriceDeskReader extends WorkerEntrypoint<Env> {
  async getItemByNo(itemNo: string): Promise<PriceDeskItem | null> {
    return (await readPriceDeskItems(this.env.DB, [itemNo]))[0] ?? null;
  }
  async getItemsByNos(itemNos: string[]): Promise<PriceDeskItem[]> {
    return readPriceDeskItems(this.env.DB, Array.isArray(itemNos) ? itemNos : []);
  }
  async getPriceChanges(itemNo: string): Promise<PriceDeskPriceChange[]> {
    return readPriceDeskPriceChanges(this.env.DB, itemNo);
  }
}

/**
 * 價格觀測室通知（第二階段）: 價格觀測室 sends the whole list of items to look at, by Service Binding RPC only
 * (no public route). Only 品號 and an opaque signature are stored, never a price; see worker/item/item-price-desk-alerts.ts.
 */
export class PriceDeskNotifier extends WorkerEntrypoint<Env> {
  async replaceAlerts(alerts: unknown): Promise<PriceDeskAlertResult> {
    return replacePriceDeskAlerts(this.env.DB, alerts, new Date().toISOString());
  }
}

async function scheduledBackup(env: Env, scheduledTime: number): Promise<void> {
  if (env.BACKUP_SCHEDULE_ENABLED !== "true") return;
  const service = backupService(env);
  if (service) await service.scheduled({ now: new Date(scheduledTime).toISOString(), actorMemberId: null, requestId: crypto.randomUUID() });
}

export default {
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    if (controller.cron !== CYWEB_CRON) return;
    const tasks = cywebCronTasks(controller.scheduledTime), now = new Date(controller.scheduledTime).toISOString();
    // Independent jobs on one tick: one failing never skips another; any failure still fails the run.
    const jobs: Promise<unknown>[] = [runErpHousekeeping(env.DB, controller.scheduledTime)];
    if(env.BOT_PUSH_ENCRYPTION_KEY)jobs.push((async()=>{await deliverReviewPushes(env,{now});await cleanupReviewPushes(env,now)})());
    jobs.push(cleanupReviewImages(env, now));
    if (tasks.storeMonthly) jobs.push(ensureMonthlyRows(env.DB, now));
    if (tasks.hrCurrentValues) jobs.push(rollHrCurrentValues(env.DB, now));
    if (tasks.botRetention) jobs.push(purgeOldBotHistory(env, now));
    if (tasks.programCatalog) jobs.push(updateProgramCatalog(env.DB, now));
    if (tasks.backup) jobs.push(scheduledBackup(env, controller.scheduledTime));
    if(tasks.hrOfficialUpdates){const period=officialUpdatePeriod(now);jobs.push(scheduledPayrollUpdate(env.DB,now),updateHolidays(env.DB,now,null,fetch,period),updateLaws(env.DB,now,fetch,period),updateBankDirectory(env.DB,now,null,fetch,period));}
    const failed = (await Promise.allSettled(jobs)).find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (failed) throw failed.reason;
  },
  async fetch(request: Request, env: Env,ctx:ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol === "http:" && !loopback) {
      url.protocol = "https:";
      return new Response(null, {
        status: 308,
        headers: { location: url.toString(), "cache-control": "no-store" },
      });
    }
    const response = await routeRequest(request, env, url,ctx);
    if (url.protocol !== "https:" || loopback) return response;
    const secured = new Response(response.body, response);
    secured.headers.set("strict-transport-security", "max-age=31536000");
    return secured;
  },
} satisfies ExportedHandler<Env>;

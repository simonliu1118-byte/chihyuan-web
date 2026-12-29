import { runningFullSync } from "../erp/full-sync-first";
import { itemVendorSources } from "../item/item-vendor-codes";
import { ItemPlatformMarginRulesService } from "../item/item-platform-margin-rules";
import { checkModuleAccess } from "../auth/app-access";
import type { CustomerSearchQuery } from "../../shared/customer";
import type { DefectSearchQuery, DefectListStatus } from "../../shared/defect";
import type { ItemSearchQuery } from "../../shared/item";
import { requireModuleAccess, type ModuleGateSuccess } from "../auth/guard";
import { readErpSalespeople, saveErpSalesperson } from "../customer/erp-salesperson";
import { customerSyncRuns, queueCustomerRefresh, startCustomerSync } from "../customer/customer-erp-sync";
import { CustomerService, CustomerServiceError } from "../customer/customer-service";
import { CustomerRelatedService, CustomerRelatedServiceError } from "../customer/customer-related-service";
import { DefectService, DefectServiceError } from "../defect/defect-service";
import { handleItemPhotos } from "../item/item-photos";
import { ItemService, ItemServiceError } from "../item/item-service";
import { itemsNotFoundCount, itemSyncSettings, startItemRecheck, startItemSync } from "../item/item-erp-sync";
import { listCategoryGroups, saveCategoryGroup } from "../item/item-category-groups";
import { ItemNameTagError, listNameTags, saveNameTag } from "../item/item-name-tags";
import { publicErpProfile, type ItemSyncRun } from "../../shared/item-erp-sync";
import { BusinessLookupService } from "../reference/business-lookup-service";
import { handleListSnapshot } from "../lists/list-snapshot";
import { FieldValidationError } from "../validation/fields";
import { identityClient, type IdentityRuntimeEnv } from "./auth-routes";
import { failure, success } from "./response";

type BusinessModule = "CUSTOMERS" | "ITEMS" | "DEFECTS" | "ORDERING";

type Guarded = { gate: ModuleGateSuccess } | { response: Response };

function isGuardedResponse(value: Guarded): value is { response: Response } {
  return "response" in value;
}

async function requireBusinessModule(
  request: Request,
  env: IdentityRuntimeEnv,
  requestId: string,
  moduleCode: BusinessModule,
): Promise<Guarded> {
  const provider = identityClient(env);
  if (!provider) {
    return {
      response: failure(
        { code: "IDENTITY_UNAVAILABLE", message: "Identity provider is unavailable" },
        requestId,
        503,
      ),
    };
  }
  const gate = await requireModuleAccess(provider, env.DB, request, moduleCode);
  if (!gate.ok) {
    const message = gate.code === "ACCESS_DENIED"
      ? "Module access denied"
      : gate.code === "IDENTITY_UNAVAILABLE"
        ? "Identity provider is unavailable"
        : "Authentication required";
    return { response: failure({ code: gate.code, message }, requestId, gate.status) };
  }
  return { gate };
}

/** 可複選的篩選：同一參數可重複，最多 100 個；只有一個時回單一值。 */
function positiveIntegers(url: URL, field: string): number | readonly number[] | undefined {
  const values = [...new Set(url.searchParams.getAll(field).filter(value => value !== "").map(value => positiveInteger(value, field)!))];
  if (values.length > 100) throw new FieldValidationError({ [field]: "篩選項目太多" });
  return values.length > 1 ? values : values[0];
}

function positiveInteger(value: string | null, field: string): number | undefined {
  if (value == null || value === "") return undefined;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new FieldValidationError({ [field]: "必須是正整數" });
  }
  return parsed;
}

function boundedLimit(value: string | null): number | undefined {
  if (value == null || value === "") return undefined;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > 100) {
    throw new FieldValidationError({ limit: "必須是 1～100 的整數" });
  }
  return parsed;
}

function booleanQuery(value: string | null, field: string): boolean | undefined {
  if (value == null || value === "") return undefined;
  if (value === "true" || value === "1") return true;
  if (value === "false" || value === "0") return false;
  throw new FieldValidationError({ [field]: "必須是 true 或 false" });
}

function dateQuery(value: string | null, field: string): string | undefined {
  if (value == null || value === "") return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new FieldValidationError({ [field]: "日期格式必須為 YYYY-MM-DD" });
  }
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year
    || parsed.getUTCMonth() !== month - 1
    || parsed.getUTCDate() !== day
  ) {
    throw new FieldValidationError({ [field]: "日期無效" });
  }
  return value;
}

function customerSearch(url: URL): CustomerSearchQuery {
  return {
    q: url.searchParams.get("q")?.trim() || undefined,
    customerCategoryId: positiveIntegers(url, "customerCategoryId"),
    customerStatusId: positiveIntegers(url, "customerStatusId"),
    regionId: positiveIntegers(url, "regionId"),
    ownerDepartmentId: positiveIntegers(url, "ownerDepartmentId"),
    ownerEmployeeId: positiveIntegers(url, "ownerEmployeeId"),
    erpDeleted: url.searchParams.get("erpDeleted") === "1" || undefined,
    hasCode: url.searchParams.get("hasCode") === "yes" ? "yes" : url.searchParams.get("hasCode") === "no" ? "no" : undefined,
    limit: boundedLimit(url.searchParams.get("limit")),
    cursor: url.searchParams.get("cursor")?.trim() || undefined,
  };
}

function itemSearch(url: URL): ItemSearchQuery {
  const nameTags = [...new Set(url.searchParams.getAll("nameTag"))];
  if (nameTags.length > 200 || nameTags.some((tag) => tag.length > 20)) throw new FieldValidationError({ nameTag: "標籤篩選無效" });
  const erpCategories = [...new Set(url.searchParams.getAll("erpCategory").map((code) => code.trim()).filter(Boolean))];
  if (erpCategories.length > 300 || erpCategories.some((code) => code.length > 40)) throw new FieldValidationError({ erpCategory: "分類篩選無效" });
  return {
    nameTags: nameTags.length ? nameTags : undefined,
    q: url.searchParams.get("q")?.trim() || undefined,
    itemCategoryId: positiveInteger(url.searchParams.get("itemCategoryId"), "itemCategoryId"),
    erpCategories: erpCategories.length ? erpCategories : undefined,
    isActive: booleanQuery(url.searchParams.get("isActive"), "isActive"),
    limit: boundedLimit(url.searchParams.get("limit")),
    cursor: url.searchParams.get("cursor")?.trim() || undefined,
  };
}

function defectStatuses(values: readonly string[]): DefectListStatus[] | undefined {
  const codes = [...new Set(values.filter(Boolean))];
  if (codes.some((code) => !["created", "processing", "resolved", "voided"].includes(code))) throw new FieldValidationError({ statusCode: "瑕疵狀態無效" });
  return codes.length ? codes as DefectListStatus[] : undefined;
}

function defectSearch(url: URL): DefectSearchQuery {
  const reportedFrom = dateQuery(url.searchParams.get("reportedFrom"), "reportedFrom");
  const reportedTo = dateQuery(url.searchParams.get("reportedTo"), "reportedTo");
  if (reportedFrom && reportedTo && reportedFrom > reportedTo) {
    throw new FieldValidationError({ reportedTo: "結束日期不可早於開始日期" });
  }
  return {
    q: url.searchParams.get("q")?.trim() || undefined,
    customerId: positiveInteger(url.searchParams.get("customerId"), "customerId"),
    itemId: positiveInteger(url.searchParams.get("itemId"), "itemId"),
    ownerEmployeeId: positiveInteger(url.searchParams.get("ownerEmployeeId"), "ownerEmployeeId"),
    statusCodes: defectStatuses(url.searchParams.getAll("statusCode")),
    includeInvalid: booleanQuery(url.searchParams.get("includeInvalid"), "includeInvalid"),
    reportedFrom,
    reportedTo,
    limit: boundedLimit(url.searchParams.get("limit")),
    cursor: url.searchParams.get("cursor")?.trim() || undefined,
  };
}

function routeId(value: string, field: string): number {
  const parsed = positiveInteger(value, field);
  if (parsed == null) throw new FieldValidationError({ [field]: "必須是正整數" });
  return parsed;
}

async function jsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new FieldValidationError({ _request: "Request body must be valid JSON" });
  }
}

function isWorkspaceAdmin(role: ModuleGateSuccess["principal"]["workspaceRole"]): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

function actorRef(gate: ModuleGateSuccess) {
  return {
    appMemberId: gate.member.id,
    employeeNo: gate.member.employeeNo,
    displayName: gate.principal.displayName,
  };
}

function knownBusinessFailure(error: unknown, requestId: string): Response | null {
  if (error instanceof FieldValidationError) {
    return failure(
      { code: "VALIDATION_ERROR", message: "Request validation failed", fields: error.fields },
      requestId,
      422,
    );
  }
  if (
    error instanceof CustomerServiceError
    || error instanceof CustomerRelatedServiceError
    || error instanceof ItemServiceError
    || error instanceof DefectServiceError
  ) {
    return failure({ code: error.code, message: error.message }, requestId, error.status);
  }
  return null;
}

async function handleCustomers(
  request: Request,
  env: IdentityRuntimeEnv,
  requestId: string,
  url: URL,
): Promise<Response | null> {
  if (!url.pathname.startsWith("/api/business/customers")) return null;
  const guarded = await requireBusinessModule(request, env, requestId, "CUSTOMERS");
  if (isGuardedResponse(guarded)) return guarded.response;
  const service = new CustomerService(env.DB);
  const related = new CustomerRelatedService(env.DB);
  const lookups = new BusinessLookupService(env.DB);
  const context = {
    actorMemberId: guarded.gate.member.id,
    now: new Date().toISOString(),
    requestId,
  };

  if (request.method === "GET" && url.pathname === "/api/business/customers/lookups") {
    return success(await lookups.customerLookups(actorRef(guarded.gate)), requestId);
  }

  if (request.method === "GET" && url.pathname === "/api/business/customers/item-options") {
    const q = url.searchParams.get("q")?.trim() ?? "";
    const limit = boundedLimit(url.searchParams.get("limit")) ?? 50;
    return success(await lookups.customerItemOptions(q, limit), requestId);
  }

  if (request.method === "GET" && url.pathname.startsWith("/api/business/customers/list")) {
    const response = await handleListSnapshot(env.DB, "customers", url.pathname.slice("/api/business/customers/list".length), url, requestId, context.now);
    if (response) return response;
  }

  if (request.method === "GET" && url.pathname === "/api/business/customers/item-quote-summary") {
    const itemId = positiveInteger(url.searchParams.get("itemId"), "itemId");
    if (!itemId) throw new FieldValidationError({ itemId: "必須指定商品" });
    return success(await related.itemQuoteSummary(itemId), requestId);
  }

  if (request.method === "GET" && url.pathname === "/api/business/customers/tax-id-check") {
    const taxId = url.searchParams.get("taxId");
    const exclude = positiveInteger(url.searchParams.get("excludeCustomerId"), "excludeCustomerId") ?? null;
    return success(await service.checkTaxId(taxId, exclude), requestId);
  }

  // 客戶 ERP 同步（V0.34.22）：管理員看最近紀錄、手動提出一次全量同步；每天也會自動同步。
  if (url.pathname === "/api/business/customers/erp-sync") {
    if (guarded.gate.principal.workspaceRole === "USER")
      return failure({code:"ACCESS_DENIED",message:"僅管理員可管理 ERP 同步"},requestId,403);
    if (request.method === "GET") {
      const agent = await env.DB.prepare("SELECT agent_version FROM erp_item_agent_status WHERE id=1").first<{agent_version:string|null}>();
      return success({runs:await customerSyncRuns(env.DB,20),agentVersion:agent?.agent_version ?? null},requestId);
    }
    if (request.method === "POST") {
      const id = await startCustomerSync(env.DB,context.now,"manual",context.actorMemberId);
      if (!id) return failure({code:"CUSTOMER_SYNC_ACTIVE",message:"已有客戶全量同步在排隊或執行中"},requestId,409);
      return success({id},requestId,{status:202});
    }
  }

  if (url.pathname === "/api/business/customers/erp-salespeople") {
    if (guarded.gate.principal.workspaceRole === "USER") return failure({code:"ACCESS_DENIED",message:"僅管理員可管理業務代號"},requestId,403);
    if (request.method === "GET") return success(await readErpSalespeople(env.DB),requestId);
    if (request.method === "PUT") return success(await saveErpSalesperson(env.DB,await jsonBody(request),{actorMemberId:context.actorMemberId,now:context.now,requestId}),requestId);
  }

  // 單一客戶「立即更新」（V0.34.29，比照商品頁）：回傳查詢工作 id，畫面輪詢 /api/erp/item-queries/:id。
  const refreshMatch = /^\/api\/business\/customers\/(\d+)\/erp-refresh$/.exec(url.pathname);
  if (refreshMatch && request.method === "POST") {
    const queued = await queueCustomerRefresh(env.DB, routeId(refreshMatch[1], "customerId"), context.actorMemberId, context.now);
    if ("id" in queued) return success({id:queued.id,behindSync:await runningFullSync(env.DB)},requestId,{status:202});
    if (queued.error === "NOT_FOUND") return failure({code:"NOT_FOUND",message:"找不到這位客戶"},requestId,404);
    if (queued.error === "NO_CODE") return failure({code:"CUSTOMER_NO_CODE",message:"這位客戶還沒有客戶代號，ERP 沒有資料可以更新"},requestId,409);
    return failure({code:"ERP_AGENT_OUTDATED",message:"公司電腦的查詢程式版本太舊，還不能更新客戶"},requestId,409);
  }

  if (url.pathname === "/api/business/customers") {
    if (request.method === "GET") return success(await service.search(customerSearch(url)), requestId);
    if (request.method === "POST") return success(await service.create(await jsonBody(request), context), requestId, { status: 201 });
  }

  let match = /^\/api\/business\/customers\/(\d+)\/visits$/.exec(url.pathname);
  if (match) {
    const customerId = routeId(match[1], "customerId");
    if (request.method === "GET") {
      return success(await related.listVisits(customerId, {
        limit: boundedLimit(url.searchParams.get("limit")),
        cursor: url.searchParams.get("cursor")?.trim() || undefined,
      }), requestId);
    }
    if (request.method === "POST") {
      return success(await related.createVisit(customerId, await jsonBody(request), context), requestId, { status: 201 });
    }
  }

  match = /^\/api\/business\/customers\/(\d+)\/visits\/(\d+)$/.exec(url.pathname);
  if (match) {
    const customerId = routeId(match[1], "customerId");
    const visitId = routeId(match[2], "visitId");
    if (request.method === "PATCH") {
      return success(await related.updateVisit(customerId, visitId, await jsonBody(request), context), requestId);
    }
    if (request.method === "DELETE") {
      await related.deleteVisit(customerId, visitId, await jsonBody(request), context);
      return success({ deleted: true, customerId, visitId }, requestId);
    }
  }

  match = /^\/api\/business\/customers\/(\d+)\/frequent-items$/.exec(url.pathname);
  if (match) {
    const customerId = routeId(match[1], "customerId");
    if (request.method === "GET") {
      const limit = boundedLimit(url.searchParams.get("limit")) ?? 100;
      return success({ items: await related.listFrequentItems(customerId, limit) }, requestId);
    }
    if (request.method === "POST") {
      const frequentItemId = await related.createFrequentItem(customerId, await jsonBody(request), context);
      return success({ customerId, frequentItemId }, requestId, { status: 201 });
    }
  }

  match = /^\/api\/business\/customers\/(\d+)\/frequent-items\/(\d+)$/.exec(url.pathname);
  if (match) {
    const customerId = routeId(match[1], "customerId");
    const frequentItemId = routeId(match[2], "frequentItemId");
    if (request.method === "PATCH") {
      await related.updateFrequentItem(customerId, frequentItemId, await jsonBody(request), context);
      return success({ updated: true, customerId, frequentItemId }, requestId);
    }
    if (request.method === "DELETE") {
      await related.deleteFrequentItem(customerId, frequentItemId, await jsonBody(request));
      return success({ deleted: true, customerId, frequentItemId }, requestId);
    }
  }

  match = /^\/api\/business\/customers\/(\d+)\/quotes\/batch$/.exec(url.pathname);
  if (match && request.method === "POST") {
    const customerId = routeId(match[1], "customerId");
    return success(await related.createQuoteBatch(customerId, await jsonBody(request), context), requestId, { status: 201 });
  }

  match = /^\/api\/business\/customers\/(\d+)\/quotes$/.exec(url.pathname);
  if (match) {
    const customerId = routeId(match[1], "customerId");
    if (request.method === "GET") {
      return success(await related.listQuotes(customerId, {
        limit: boundedLimit(url.searchParams.get("limit")),
        cursor: url.searchParams.get("cursor")?.trim() || undefined,
      }), requestId);
    }
    if (request.method === "POST") {
      return success(await related.createQuote(customerId, await jsonBody(request), context), requestId, { status: 201 });
    }
  }

  match = /^\/api\/business\/customers\/(\d+)\/quotes\/(\d+)\/correct$/.exec(url.pathname);
  if (match && request.method === "POST") {
    const customerId = routeId(match[1], "customerId");
    const quoteId = routeId(match[2], "quoteId");
    return success(await related.correctQuote(customerId, quoteId, await jsonBody(request), context), requestId);
  }

  match = /^\/api\/business\/customers\/(\d+)\/quotes\/(\d+)$/.exec(url.pathname);
  if (match && request.method === "GET") {
    const customerId = routeId(match[1], "customerId");
    const quoteId = routeId(match[2], "quoteId");
    return success(await related.getQuoteDetail(customerId, quoteId), requestId);
  }

  match = /^\/api\/business\/customers\/(\d+)\/number$/.exec(url.pathname);
  if (match && request.method === "POST") {
    const customerId = routeId(match[1], "customerId");
    return success(await service.changeCustomerNumber(customerId, await jsonBody(request), context), requestId);
  }

  match = /^\/api\/business\/customers\/(\d+)$/.exec(url.pathname);
  if (!match) return null;
  const customerId = routeId(match[1], "customerId");
  if (request.method === "GET") return success(await service.getDetail(customerId), requestId);
  if (request.method === "PATCH") return success(await service.update(customerId, await jsonBody(request), context), requestId);
  return null;
}

async function handleItems(
  request: Request,
  env: IdentityRuntimeEnv & { ITEM_FILES?: R2Bucket },
  requestId: string,
  url: URL,
): Promise<Response | null> {
  if (!url.pathname.startsWith("/api/business/items")) return null;
  let guarded = await requireBusinessModule(request, env, requestId, "ITEMS");
  // 叫貨打品名要能選到商品：清單只有編號、名稱與分類，沒有成本與價格，有叫貨權限就能讀（使用者 2026-12-29）。
  if (isGuardedResponse(guarded) && guarded.response.status === 403 && request.method === "GET" && /^\/api\/business\/items\/list(\/parts\/\d+)?$/.test(url.pathname))
    guarded = await requireBusinessModule(request, env, requestId, "ORDERING");
  if (isGuardedResponse(guarded)) return guarded.response;
  const service = new ItemService(env.DB);
  const lookups = new BusinessLookupService(env.DB);
  const context = {
    actorMemberId: guarded.gate.member.id,
    now: new Date().toISOString(),
    requestId,
  };

  if (request.method === "GET" && url.pathname.startsWith("/api/business/items/list")) {
    const response = await handleListSnapshot(env.DB, "items", url.pathname.slice("/api/business/items/list".length), url, requestId, context.now);
    if (response) return response;
  }

  const canCost = (await checkModuleAccess(env.DB, guarded.gate.principal, "ITEMS_COST_MARGIN")).allowed;
  const canErpCost = (await checkModuleAccess(env.DB, guarded.gate.principal, "ERP_ITEM_COST")).allowed;
  const canMargin = canCost && canErpCost;
  const costDenied = () => failure({code:"ACCESS_DENIED",message:"沒有商品成本及毛利分析權限"}, requestId, 403);
  const erpOnly = () => failure({code:"ERP_ITEM_READ_ONLY",message:"商品請在 ERP 修改"},requestId,403);
  const visibleItem = <T extends {cost:string|null;costTaxMode:unknown;erpProfile?:import("../../shared/item-erp-sync").ErpItemProfile|null}>(item:T):T =>
    ({...item,cost:canErpCost?item.cost:null,costTaxMode:canCost?item.costTaxMode:null,
      ...(item.erpProfile&&!canErpCost?{erpProfile:publicErpProfile(item.erpProfile)}:{})});

  if (url.pathname === "/api/business/items/erp-sync") {
    if (guarded.gate.principal.workspaceRole === "USER")
      return failure({code:"ACCESS_DENIED",message:"僅管理員可管理 ERP 同步"},requestId,403);
    if (request.method === "GET") {
      const columns = `id,kind,trigger_type,started_at,completed_at,status,read_count,added_count,updated_count,
        retired_count,restored_count,failed_count,error_message,kind='ITEM_SYNC' AND work_json IS NOT NULL AS recheck`;
      const [settings,runs,oldest,latestFull,ongoing,notFound] = await Promise.all([
        itemSyncSettings(env.DB),
        env.DB.prepare(`SELECT ${columns} FROM item_erp_sync_runs ORDER BY started_at DESC,id DESC LIMIT 50`).all<ItemSyncRun>(),
        env.DB.prepare(`SELECT c.checked_at FROM item_erp_detail_checks c INDEXED BY idx_item_erp_detail_oldest
          JOIN items i ON i.id=c.item_id WHERE i.is_active=1 ORDER BY c.checked_at,c.item_id LIMIT 1`)
          .first<{checked_at:string}>(),
        env.DB.prepare(`SELECT ${columns} FROM item_erp_sync_runs WHERE kind='ITEM_SYNC' AND status<>'running' AND work_json IS NULL
          ORDER BY started_at DESC,id DESC LIMIT 1`).first<ItemSyncRun>(),
        env.DB.prepare(`SELECT ${columns} FROM item_erp_sync_runs WHERE status='running' ORDER BY started_at DESC,id DESC`).all<ItemSyncRun>(),
        itemsNotFoundCount(env.DB),
      ]);
      const active=new Set(ongoing.results.map(run=>run.id));
      return success({settings,latestFull,runs:[...ongoing.results,...runs.results.filter(run=>!active.has(run.id))],
        oldestCheckedAt:oldest?.checked_at||null,notFound},requestId);
    }
    if (request.method === "POST") {
      if (url.searchParams.get("scope")==="missing") {
        const started = await startItemRecheck(env.DB,context.now);
        if (started==="started") return success({started:true},requestId,{status:202});
        return started==="none" ? failure({code:"ITEM_SYNC_NOTHING",message:"沒有 ERP 查不到的商品"},requestId,409)
          : failure({code:"ITEM_SYNC_ACTIVE",message:"已有商品同步在排隊或執行中"},requestId,409);
      }
      const id = await startItemSync(env.DB,context.now,"manual",context.actorMemberId);
      if (!id) return failure({code:"ITEM_SYNC_ACTIVE",message:"已有全量商品同步在排隊或執行中"},requestId,409);
      return success({id},requestId,{status:202});
    }
    if (request.method === "PUT") {
      const raw = await jsonBody(request) as {detailLimit?:unknown;detailTime?:unknown};
      if (!raw || !Number.isInteger(raw.detailLimit) || Number(raw.detailLimit)<1 || Number(raw.detailLimit)>1000 ||
        typeof raw.detailTime!=="string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(raw.detailTime))
        return failure({code:"INVALID_ITEM_SYNC_SETTINGS",message:"庫別批次請填 1～1000 筆，時段請填 HH:mm"},requestId,422);
      await env.DB.prepare(`INSERT INTO item_erp_sync_settings(id,detail_limit,detail_time) VALUES(1,?1,?2)
        ON CONFLICT(id) DO UPDATE SET detail_limit=excluded.detail_limit,detail_time=excluded.detail_time`)
        .bind(raw.detailLimit,raw.detailTime).run();
      return success(await itemSyncSettings(env.DB),requestId);
    }
  }
  if (url.pathname === "/api/business/items/name-tags") {
    // 商品設定 › 品名標籤：管理員以上，或有「品名標籤通知」權限的人（user 2026-12-12）。
    if (guarded.gate.principal.workspaceRole === "USER" && !(await checkModuleAccess(env.DB, guarded.gate.principal, "ITEMS_NAME_TAG_NOTICE")).allowed)
      return failure({code:"ACCESS_DENIED",message:"沒有管理品名標籤的權限"},requestId,403);
    if (request.method === "GET") return success({tags:await listNameTags(env.DB)},requestId);
    if (request.method === "PUT") {
      try { return success({tags:await saveNameTag(env.DB,await jsonBody(request),context.actorMemberId,context.now,requestId)},requestId); }
      catch (error) {
        if (error instanceof ItemNameTagError) return failure({code:error.code,message:error.message},requestId,error.status);
        throw error;
      }
    }
  }
  if (url.pathname === "/api/business/items/category-groups") {
    // 商品設定 › 商品大類：管理員以上（user 2026-12-28）。
    if (guarded.gate.principal.workspaceRole === "USER") return failure({code:"ACCESS_DENIED",message:"沒有管理商品大類的權限"},requestId,403);
    if (request.method === "GET") return success({groups:await listCategoryGroups(env.DB)},requestId);
    if (request.method === "PUT") return success({groups:await saveCategoryGroup(env.DB,await jsonBody(request),context.actorMemberId,context.now,requestId)},requestId);
  }
  const platformRules = /^\/api\/business\/items\/platform-margin-rules\/(\d+)$/.exec(url.pathname);
  if (platformRules) {
    if (!canCost) return costDenied();
    const platformId=routeId(platformRules[1],"platformId"),rules=new ItemPlatformMarginRulesService(env.DB);
    if (request.method==="GET") return success(await rules.get(platformId),requestId);
    if (request.method==="PUT") {
      if (guarded.gate.principal.workspaceRole!=="SUPER_ADMIN") return failure({code:"ACCESS_DENIED",message:"僅超級管理員可修改平台費用"},requestId,403);
      return success(await rules.save(platformId,await jsonBody(request),context),requestId);
    }
  }

  if (request.method === "GET" && url.pathname === "/api/business/items/lookups") {
    return success(await lookups.itemLookups(actorRef(guarded.gate), url.searchParams.get("listOptions") !== "0"), requestId);
  }
  if (request.method === "GET" && url.pathname === "/api/business/items/platforms") {
    return success(await service.getPlatforms(),requestId);
  }

  if (request.method === "GET" && url.pathname === "/api/business/items/vendor-sources") {
    return success(await itemVendorSources(env.DB),requestId);
  }

  if (url.pathname === "/api/business/items") {
    if (request.method === "GET") {
      const result = await service.search(itemSearch(url));
      return success({...result,items:result.items.map(visibleItem)}, requestId);
    }
    if (request.method === "POST") {
      return erpOnly();
    }
  }

  const margin = /^\/api\/business\/items\/(\d+)\/margin$/.exec(url.pathname);
  if (margin && request.method === "GET") {
    if (!canMargin) return costDenied();
    return success(await service.getMargin(routeId(margin[1], "itemId")), requestId);
  }

  const priceHistory=/^\/api\/business\/items\/(\d+)\/price-history$/.exec(url.pathname);
  if(priceHistory && request.method==="GET") {
    const history = await service.listPriceHistory(routeId(priceHistory[1],"itemId"));
    if (canCost && canErpCost) return success(history, requestId);
    const publicFields = (fields:Record<string,string|null>) => Object.fromEntries(Object.entries(fields).filter(([key])=>
      (key!=="成本"||canErpCost)&&(key!=="成本稅別"||canCost)));
    return success(history.map(row=>({...row,before:publicFields(row.before),after:publicFields(row.after)}))
      .filter(row=>Object.keys(row.before).length||Object.keys(row.after).length), requestId);
  }
  let match = /^\/api\/business\/items\/(\d+)\/number-history$/.exec(url.pathname);
  if (match && request.method === "GET") {
    const itemId = routeId(match[1], "itemId");
    const limit = boundedLimit(url.searchParams.get("limit")) ?? 50;
    return success(await service.listNumberHistory(itemId, limit), requestId);
  }

  match = /^\/api\/business\/items\/(\d+)\/number$/.exec(url.pathname);
  if (match && ["POST","PUT","PATCH","DELETE"].includes(request.method)) return erpOnly();

  // 商品照片: ITEMS access (already required above) reads; saving needs the same access as editing site fields.
  const photoRoute = /^\/api\/business\/items\/(\d+)\/photos(\/.*)?$/.exec(url.pathname);
  if (photoRoute) {
    await service.getDetail(routeId(photoRoute[1], "itemId"));
    const member = guarded.gate.member;
    return await handleItemPhotos(request, env.DB, env.ITEM_FILES, routeId(photoRoute[1], "itemId"), photoRoute[2] ?? "",
      { memberId: member.id, memberName: member.displayName?.trim() || member.employeeNo || "", now: context.now, requestId })
      ?? failure({ code: "NOT_FOUND", message: "找不到資源" }, requestId, 404);
  }

  match = /^\/api\/business\/items\/(\d+)$/.exec(url.pathname);
  if (!match) return null;
  const itemId = routeId(match[1], "itemId");
  if (request.method === "GET") {
    const item=await service.getDetail(itemId);
    return success(canMargin?{...visibleItem(item),margin:await service.marginFor(item)}:visibleItem(item),requestId);
  }
  if (["POST","PUT","DELETE"].includes(request.method)) return erpOnly();
  if (request.method === "PATCH") {
    const raw = await jsonBody(request);
    const website = new Set(["expectedRevision","costTaxMode","clinicPrice","notes","unitConversions","wholesalePrices","onlinePrices","platformFeeCategories","vendorCodes"]);
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).some(key=>!website.has(key))) return erpOnly();
    if (!canCost && Object.hasOwn(raw,"costTaxMode")) return costDenied();
    const next = await service.updateWebsite(itemId,raw as Record<string,unknown>,context);
    return success(visibleItem(next),requestId);
  }
  return null;
}

async function handleDefects(
  request: Request,
  env: IdentityRuntimeEnv,
  requestId: string,
  url: URL,
): Promise<Response | null> {
  if (!url.pathname.startsWith("/api/business/defects")) return null;
  const guarded = await requireBusinessModule(request, env, requestId, "DEFECTS");
  if (isGuardedResponse(guarded)) return guarded.response;
  const service = new DefectService(env.DB);
  const lookups = new BusinessLookupService(env.DB);
  const context = {
    actorMemberId: guarded.gate.member.id,
    now: new Date().toISOString(),
    requestId,
    allowAdministrativeDelete: isWorkspaceAdmin(guarded.gate.principal.workspaceRole),
  };

  if (url.pathname === "/api/business/defects") {
    if (request.method === "GET") return success(await service.search(defectSearch(url)), requestId);
    if (request.method === "POST") return success(await service.create(await jsonBody(request), context), requestId, { status: 201 });
  }

  if (request.method === "GET" && url.pathname === "/api/business/defects/lookups") {
    return success(await lookups.defectLookups(actorRef(guarded.gate), {
      customerId: positiveInteger(url.searchParams.get("customerId"), "customerId"),
      itemId: positiveInteger(url.searchParams.get("itemId"), "itemId"),
      ownerId: positiveInteger(url.searchParams.get("ownerId"), "ownerId"),
      customerQuery: url.searchParams.get("customerQ")?.trim() ?? "",
      itemQuery: url.searchParams.get("itemQ")?.trim() ?? "",
      limit: boundedLimit(url.searchParams.get("limit")) ?? 100,
    }), requestId);
  }

  let match = /^\/api\/business\/defects\/(\d+)\/(start-processing|resolve|reopen|invalidate)$/.exec(url.pathname);
  if (match && request.method === "POST") {
    const defectId = routeId(match[1], "defectId");
    const body = await jsonBody(request);
    if (match[2] === "start-processing") return success(await service.startProcessing(defectId, body, context), requestId);
    if (match[2] === "resolve") return success(await service.resolve(defectId, body, context), requestId);
    if (match[2] === "reopen") return success(await service.reopen(defectId, body, context), requestId);
    return success(await service.invalidate(defectId, body, context), requestId);
  }

  match = /^\/api\/business\/defects\/(\d+)$/.exec(url.pathname);
  if (!match) return null;
  const defectId = routeId(match[1], "defectId");
  if (request.method === "GET") return success(await service.getDetail(defectId), requestId);
  if (request.method === "PATCH") return success(await service.update(defectId, await jsonBody(request), context), requestId);
  if (request.method === "DELETE") {
    await service.deleteCreated(defectId, await jsonBody(request), context);
    return success({ deleted: true, defectId }, requestId);
  }
  return null;
}

export async function handleBusinessApiRoute(
  request: Request,
  env: IdentityRuntimeEnv & { ITEM_FILES?: R2Bucket },
  requestId: string,
): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/business/")) return null;

  try {
    return await handleCustomers(request, env, requestId, url)
      ?? await handleItems(request, env, requestId, url)
      ?? await handleDefects(request, env, requestId, url);
  } catch (error) {
    const known = knownBusinessFailure(error, requestId);
    if (known) return known;
    throw error;
  }
}

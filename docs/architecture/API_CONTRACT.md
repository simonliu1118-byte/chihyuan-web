# CY Web API Contract — Initial Foundation

> Status: implementation contract for the initial Worker/API foundation. Business-module request/response fields are added incrementally from the Final Data Dictionary.

## 1. Scope

CY Web exposes same-origin application APIs under `/api/*` from the Cloudflare Worker.

The browser UI and Worker share TypeScript response contracts where practical. Server-side authorization and validation remain authoritative; browser validation is presentation/convenience only.

## 2. Response envelope

Every JSON API response uses one of two outer shapes.

Success:

```json
{
  "ok": true,
  "data": {},
  "requestId": "..."
}
```

Failure:

```json
{
  "ok": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "fields": {
      "shortName": "Required"
    }
  },
  "requestId": "..."
}
```

`fields` is optional and is used only when field-specific feedback is useful.

The canonical TypeScript outer contract lives at `shared/api.ts`.

## 3. Request correlation

The Worker creates one `requestId` per request and returns it in the API envelope. The identifier is for troubleshooting/correlation; it is not a business ID and must not be used as an authorization token.

Do not put secrets, credentials, personal data or full request bodies into a request ID or generic error message.

## 4. Cache behavior

`GET /api/programs` authenticates the existing CYID Session, then reads the D1 singleton catalog shared by all Worker instances. It never contacts GitHub or initiates a refresh. A separate 03:00 Asia/Taipei cron performs at most one claimed refresh batch per scheduled day, retaining the last successful snapshot on failure. The response adds `automaticUpdate: { status: "pending" | "ready" | "failed" | "overdue", lastAttemptAt: string | null, nextUpdateAt: string }`; `checkedAt` remains the last successful confirmation (or the verified source snapshot before the first run). No browser refresh endpoint exists. The page reads once on entry and once after the next daily run when left open, with no manual update button. Before the first cron it shows the verified snapshot as pending; it does not invent a successful run.

Authenticated browsers may request `GET /api/auth/me?include=module-access` to receive the existing `user`/`expiresAt` plus `moduleAccess: { modules, allowedModules, implicitAll }`. The snapshot resolves the current CYID principal once and uses the existing app-local access service; it grants no additional access and accepts no browser authority input. Plain `GET /api/auth/me` retains its existing shape. Both use `no-store` and existing 401/503 and cookie-clearing semantics.

Business/API responses are returned with `Cache-Control: no-store` unless a later endpoint has an explicit safe caching design.

Static Web assets may use Cloudflare/Vite asset caching independently. Dynamic Customer, Order, WorkLog and other business data must not accidentally inherit static-asset caching behavior.

## 5. Initial HTTP status/error mapping

| HTTP | Stable error use |
| ---: | --- |
| 400 | malformed request / invalid JSON / unsupported request shape |
| 401 | no valid authenticated session |
| 403 | authenticated but not authorized |
| 404 | route or requested record not found |
| 409 | state/revision conflict, duplicate unique business key, or incompatible concurrent update |
| 422 | well-formed request that fails field/domain validation |
| 429 | rate/abuse control when introduced |
| 500 | unexpected internal error; do not leak stack/internal details to client |
| 503 | required dependency/service temporarily unavailable |

Stable `error.code` values are application contracts. Human `message` text may be localized/refined without changing the code.

## 6. Optimistic concurrency

Mutable business aggregates that carry `revision` require the client to send the revision it edited.

If the stored revision changed before update, the API rejects the stale write with HTTP `409` and a stable conflict error code. The UI then asks the user to reload/compare rather than silently overwriting another person's newer change.

Exact UI presentation is intentionally deferred to the UI/UX phase.

## 7. Validation boundary

The Worker validates:

- required fields and value shape;
- stable workflow codes;
- numeric/date constraints;
- referenced IDs where required;
- cross-row/domain rules not expressible safely as D1 constraints;
- authorization for protected actions.

D1 constraints are a second line of protection, not the only validation layer.

## 8. List/search direction

Business-list APIs should use bounded page sizes and server-side search/filtering instead of loading the entire D1 dataset into the browser as the Legacy GAS client did.

Initial conventions:

- `limit` has a server-controlled maximum;
- stable sort order is explicit;
- pagination token/cursor is opaque to the client where cursor pagination is used;
- search terms are treated as data, never interpolated into SQL;
- module-specific filters use explicit query parameters/contracts rather than one unrestricted SQL-like filter language.

The exact page size and cursor fields may be tuned per module after the first real list endpoint is implemented.

## 9. Health endpoint

`GET /api/health` is the initial non-business smoke endpoint.

It verifies that the Worker can reach its D1 binding using a non-sensitive query and returns no business data.

It does not prove that every schema migration or business module is ready; those checks remain part of deployment/acceptance.

### 9.1 Shared account menu component — `GET|HEAD /_cyid/ui/account-menu/v1.js` (V0.34.7)

Public (no login, no cookies). The Worker forwards to CYID `GET /ui/account-menu/v1.js` through the existing `IDENTITY` Service Binding with a fresh request that carries only `If-None-Match`; Cookie, Authorization and every session header are never forwarded. The response is the provider body with only `Content-Type`, `Cache-Control`, `ETag` (and `304`) plus `X-Content-Type-Options: nosniff`; the CYID address never appears. Provider failure, non-200/304 status, timeout (3 s) or a missing binding returns `502` (the page falls back to a plain name + 登出). Other methods return `405`. Implemented in `worker/http/identity-ui-routes.ts`, routed before every login-gated handler.

`GET|HEAD /_cyid/ui/side-nav/v1.js` (V0.34.27) forwards the shared left navigation (`/ui/side-nav/v1.js`, consumer standard §23) under exactly the same rules, and `/_cyid/ui/theme-switch/v1.js` the shared appearance switch (`/ui/theme-switch/v1.js`, §24). No other provider path is forwarded.

## 10. Security/error hygiene

- Never return secrets, credentials, SQL text, stack traces or raw provider errors to the browser.
- Log only the minimum diagnostic metadata needed for troubleshooting.
- Authentication/authorization failures do not reveal protected record details.
- Audit events and operational logs are separate concerns; an API error does not automatically become a business Audit event.

## 11. CY Web Module Access

CY Web business-module entry uses server-authoritative, application-local Module Access. Workspace Role and CYID Application Access are separate dimensions.

Current fixed business modules:

```text
CUSTOMERS
ITEMS
DEFECTS
ORDERS
OUTSOURCING
WORKLOGS
```

Endpoints:

| Method | Path | Authority | Purpose |
| --- | --- | --- | --- |
| GET | `/api/module-access` | any authenticated CY Web Employee | return current effective business modules; Super Admin receives implicit all |
| GET | `/api/module-access/check/:moduleCode` | authenticated + requested module grant | authoritative module-entry check; returns 403 `ACCESS_DENIED` when absent |
| GET | `/api/module-access/admin` | Identity Admin / Super Admin | return direct Employee × Module grants for account-management UI |
| PUT | `/api/module-access/admin/employees/:employeeId/modules/:moduleCode` | Identity Admin / Super Admin | enable/disable one direct Module Access grant; 409 `MODULE_ACCESS_GROUP_MANAGED` for a group member |
| PUT | `/api/module-access/admin/employees/:employeeId/group` | Identity Admin / Super Admin | `{ groupId: number \| null }`: join one 權限群組 (its systems and modules replace the person's) or leave (current access kept); returns `applicationSyncFailed` |
| POST | `/api/module-access/admin/groups` | Identity Admin / Super Admin | create a group `{ name, modules, applications }` (201; `MODULE_ACCESS_GROUP_NAME_TAKEN`; the core application is refused) |
| PATCH | `/api/module-access/admin/groups/:groupId` | Identity Admin / Super Admin | `{ name, modules, applications, expectedRevision }`; materializes every member's grants and syncs CYID system access (`MODULE_ACCESS_GROUP_REVISION_CONFLICT` on a stale revision); returns `applicationSyncFailed` |
| DELETE | `/api/module-access/admin/groups/:groupId` | Identity Admin / Super Admin | `{ expectedRevision }`; members leave the group and keep their current access |
| POST | `/api/module-access/admin/groups/:groupId/sync` | Identity Admin / Super Admin | re-apply the group's systems in CYID for every member; returns `applicationSyncFailed` |

Mutation rules:

- normal ADMIN cannot call Module Access administration APIs;
- Identity Admin cannot change their own Module Access;
- Super Admin Module Access is implicit/all-enabled and cannot be converted into ordinary stored grants;
- target Employee/role is revalidated against current CYID authority on every mutation;
- grant mutation and CY Web audit event are written in one D1 batch;
- changes affect subsequent module checks immediately and do not require re-login;
- browser navigation filtering is convenience only; protected Worker/business routes must call the server-side Module Access guard before reading or mutating protected data.

The admin snapshot also returns `groups` (`id, name, modules, applications, revision, memberCount`) and `memberships` (`employee_id, group_id`). 權限群組 (BD-057) is administration state only: group writes update the members' `app_member_module_access` rows in the same batch, so the runtime checks above are unchanged. System access stays in CYID: the Worker syncs it after the D1 write (`applicationSyncFailed` lists members CYID did not update), and `PUT /api/identity/admin/employees/:id/applications/:applicationId` answers 409 `MODULE_ACCESS_GROUP_MANAGED` to an access admin for a group member.

`app_tags / app_tag_modules / app_member_tags` are not forward authorization sources. The authoritative store is `app_member_module_access`.

## 12. Protected Business HTTP API — Phase 1

CY Web 0.5 Phase 1 exposes the existing D1 domain services for Customer, Item and Defect through same-origin Worker APIs.

Every route below resolves the current CYID session and requires the matching **current server-side CY Web Module Access before the domain service is touched**.

### Customer — `CUSTOMERS`

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/business/customers` | bounded search/list |
| POST | `/api/business/customers` | create Customer |
| GET | `/api/business/customers/:customerId` | detail |
| PATCH | `/api/business/customers/:customerId` | revision-gated update |
| POST | `/api/business/customers/:customerId/number` | controlled ERP Customer-number assignment/correction/clear |
| GET | `/api/business/customers/tax-id-check` | duplicate Tax ID preflight |
| GET | `/api/business/customers/item-options` | bounded active Item picker under CUSTOMERS authority |

### Item — `ITEMS`

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/business/items` | bounded search/list |
| POST | `/api/business/items` | create Item |
| GET | `/api/business/items/:itemId` | detail |
| PATCH | `/api/business/items/:itemId` | revision-gated update |
| GET | `/api/business/items/:itemId/number-history` | Item number history |
| POST | `/api/business/items/:itemId/number` | controlled Item number change |
| GET／PUT | `/api/erp/sync` | V0.35.12：六個每日同步（客戶、供應商、未收款、應付帳款、商品全量、商品庫別輪替）的時間、平常與最長分鐘、上次結果、查不到的商品數、對不到的代號。PUT `{times,limit}` 存開始時間（`HH:mm`）與每晚個數（1–1000），有變的項目各寫一筆異動。僅 ADMIN 以上。取代 `/api/business/items/erp-sync`、`/api/business/customers/erp-sync`、`/api/business/ordering/supplier-sync` |
| GET／POST | `/api/erp/sync/:kind`、POST `/api/erp/sync/missing-items` | V0.35.12：最近 10 次紀錄；立即同步與只重查查不到的商品，回 202。409 `ERP_SYNC_ACTIVE`／`ERP_AGENT_OFFLINE`／`ERP_AGENT_OUTDATED`／`ERP_SYNC_NOTHING`。僅 ADMIN 以上 |
| GET | `/api/business/customers`（篩選） | `GET /api/business/customers` 預設不列 ERP 已刪除，`erpDeleted=1` 只列已刪除；V0.34.26 起分類、狀態、地區、部門、負責人員可重複帶多個值（同欄位為「或」），`erpDeleted=1` 加狀態時兩者都列。已同步客戶的 ERP 欄位 PATCH 時維持 ERP 值；`POST .../:customerId/number` 回 409 `CUSTOMER_NO_ERP_MANAGED`。僅 ADMIN 以上 |
| GET／PUT | `/api/business/customers/erp-salespeople` | V0.35.11：ERP 業務人員代號對照，管理員以上。GET 回 `rows`（代號、名稱、成員、客戶數）與可選成員；PUT `{code,name,memberId}` 儲存一個代號（都空白＝取消）並馬上套用到使用該代號的 ERP 客戶。 |
| POST | `/api/business/customers/:customerId/erp-refresh` | V0.34.29：單一客戶「立即更新」。排入一筆不屬於全量同步的 `CUSTOMER_SYNC`（`{codes:[客戶代號]}`）回 202 `{id}`，畫面用 `GET /api/erp/item-queries/:id` 輪詢；同一成員同一客戶已在排隊時回同一個 id。沒有客戶代號 409 `CUSTOMER_NO_CODE`；query 程式版本太舊 409 `ERP_AGENT_OUTDATED`。ERP 查無不標刪除。V0.34.29 起 `GET /api/business/customers` 照客戶代號由小到大排、沒有代號的在最後（新建的在前），多 `hasCode=yes\|no`；清單項目多 `erpSalesperson`（ERP 業務人員代號）；`erp-sync` 的 `runs[].codes` 為該次成功同步的業務人員／型態別／通路別代號、客戶數與是否對得到（`null`＝0117 之前）。所有可看客戶的成員 |
| GET／POST | `/api/business/erp-missing` | V0.35.4：ERP 同步查不到的資料，只有超級管理員。GET 回清單；POST `{decision:"DELETED"\|"KEEP", rows:[{entity,id}]}`，回最新清單 |
| GET／PUT | `/api/business/finance/document-kinds` | 收款單單別，需對帳權限。PUT `{list:"receipt", rows, revision}` 整份取代 |
| GET | `/api/business/ordering/item?itemCode=`、`/item-units?itemCode=` | V0.35.6：品號查品名與單位 `{item_name,unit}`（先商品，再進貨輔助銷貨資料；查不到 `null`）；能選的單位 `[{value,text}]`，基本單位在前。`GET /api/business/items/list*` 有商品或叫貨權限都可以讀 |
| GET | `/api/business/items/vendor-sources` | V0.35.7：商品頁能選的廠商 `[{id,name}]`（使用中的叫貨來源）。商品明細多 `vendorCodes:[{sourceId,sourceName,code,name}]`；`PATCH /api/business/items/:id` 可送 `vendorCodes`（整份取代，沒送就不動；同一廠商不可重複、至少填一欄、停止叫貨的廠商不能新加）。 |
| GET | `/api/business/ordering/suppliers` | V0.34.30：叫貨 › 供應商清單，全部一次回（照廠商代號 A→Z，含 ERP 已刪除，畫面篩），項目 `{id,supplierNo,shortName,fullName,taxId,category,categoryName,paymentTerm,paymentTermName,purchaser,purchaserName,erpMissingSince}`；超過 3000 家 409 `SUPPLIER_LIMIT`。模組 `ORDERING` |
| GET／PATCH | `/api/business/ordering/suppliers/:id` | V0.34.30：明細（另有 `erpProfile`、`erpSyncedAt`、`siteNote`、`revision`、`updatedAt`、`updatedBy`）。PATCH `{revision,siteNote}` 只改網站備註（≤1000 字），版本不符 409 `VERSION_CONFLICT`，寫稽核 `supplier.note_updated`。模組 `ORDERING` |
| POST | `/api/business/ordering/suppliers/:id/ordering` | V0.34.43：`{action:"add"\|"remove"\|"stop"\|"resume"}` 加入、移除、停止、恢復叫貨廠商，回供應商明細（`ordering`：`{sourceId,active,hasHistory,conditions}` 或 null）。有叫貨紀錄不能 remove；有草稿內容或未到貨不能 stop，皆 409 `SUPPLIER_ORDERING`。稽核 `supplier.ordering_*`。V0.34.44 起僅 SUPER_ADMIN，其餘 403 `ACCESS_DENIED`。明細 PATCH 可另帶 `orderingConditions`（≤500 字）。`GET /sources` 的廠商另有 `supplier`；`POST /sources` 不再收 `VENDOR`。模組 `ORDERING` |
| POST | `/api/business/ordering/suppliers/:id/erp-refresh` | V0.34.30：單一供應商立即更新，排入 `SUPPLIER_SYNC`（`{codes:[廠商代號]}`）回 202 `{id}`，用 `GET /api/erp/item-queries/:id` 輪詢；query 程式版本太舊 409 `ERP_AGENT_OUTDATED`。ERP 查無不標刪除。模組 `ORDERING` |
| GET | `/api/business/finance/receivables`、`/receivables/customers/:code`、`/receivables/sync` | V0.35.0：未收款 `{sync,customers}`；`sync` 為 `{fetchedAt,running,error}` |
| POST | `/api/business/finance/receivables/refresh` | V0.35.0：立即更新，回 202 `sync`；公司電腦沒連線回 409 `ERP_AGENT_OFFLINE` |
| GET／POST | `/api/business/finance/receipts` | V0.35.0：`?scope=open\|done\|all&from&to`，最多 500 筆；新增為 multipart（`payload` JSON、選填 `photo`），可能重複回 409 `RECEIPT_DUPLICATE`，帶 `confirmDuplicate:true` 重送。V0.35.5：補收跳票帶 `replaces:{id,revision}`，原票同時結案；只有對帳權限也可以 |
| GET／PATCH | `/api/business/finance/receipts/:id` | V0.35.0：明細含 `events`；修改同新增格式並帶 `revision` |
| POST | `/api/business/finance/receipts/:id/actions`、`/seen` | V0.35.0：`{revision,action,note}`；V0.35.5 `represent`（重新提示）另帶 `dueDate`；`seen` 清掉業務的提醒 |
| GET | `/api/business/finance/receipts/:id/photo`、`/customers?q=` | V0.35.0：照片；選客戶（20 筆） |
| GET | `/api/business/finance/receipts/:id/bills` | V0.35.10：對帳可勾的結帳單 `[{no,unpaid,date,invoiceNo}]` |
| GET | `/api/business/finance/payables`、`/payables/sync` | V0.35.10：`{sync,rows,separate}`；`rows[]` 含 `tax` 與 `vouchers:[[號碼,日期,未稅,稅額]]` |
| POST | `/api/business/finance/payables/refresh`、`/payables/separate` | V0.35.10：立即同步回 202 `sync`（409 `ERP_AGENT_OFFLINE`／`ERP_AGENT_OUTDATED`）；分開列的廠商 `{supplierNos}`，最多 20 家，整份取代 |
| POST | `/api/business/finance/payables/marks`、`/marks/clear` | V0.35.10：`{payableNos,mark:"RECONCILED"\|"PAID"\|"TAIPEI",method,paidDate,note}`，一次最多 5,000 張 |

> **商品唯讀（V0.33.0 起）：** 商品資料由高雄 ERP 同步，`POST /api/business/items`、`POST|PUT|DELETE /api/business/items/:itemId`、`.../number` 一律回 403 `ERP_ITEM_READ_ONLY`（「商品請在 ERP 修改」），超級管理員亦同。`PATCH /api/business/items/:itemId` 只接受網站欄位（`expectedRevision`、`costTaxMode`、`clinicPrice`、`notes`、`unitConversions`、`wholesalePrices`、`onlinePrices`、`platformFeeCategories`）；`wholesalePrices[]` 每筆 `{condition?, unit, price, sortOrder}`（V0.33.39：`condition` 為文字、可省略、≤200 字；`unit` 為銷售單位；同一 condition＋unit 不可重複，回 422 `wholesalePrices.N.unit`）；其他欄位（含 `storePrice`，V0.33.4 起由 ERP 售價定價一帶入）回 403。成本與 ERP 成本欄位仍依 `ERP_ITEM_COST`／`ITEMS_COST_MARGIN` 過濾。同步與單筆「立即更新」（`POST /api/erp/item-queries` 帶 `refreshItemMaster:true`）才會寫入 ERP 欄位。

Workflow lists (Defect, Sales Work Order, WorkLog) return optional `statusCounts` on a request without `cursor`: an object of status code → record count for the same filters and authority scope, ignoring only the status filter. Statuses with no records are omitted. Later pages never repeat it, so the counts stay those of the query that started the list.

### Defect — `DEFECTS`

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/business/defects` | bounded search/list; `statusCode` may repeat, `voided`＝已作廢 (V0.34.37), without it voided records are hidden unless `includeInvalid=true`; first page adds `statusCounts` including `voided` |
| GET | `/api/business/defects/lookups` | bounded Customer / Item / owner picker data under DEFECTS authority |
| POST | `/api/business/defects` | create Defect report |
| GET | `/api/business/defects/:defectId` | detail |
| PATCH | `/api/business/defects/:defectId` | revision-gated edit |
| POST | `/api/business/defects/:defectId/start-processing` | created → processing |
| POST | `/api/business/defects/:defectId/resolve` | processing → resolved |
| POST | `/api/business/defects/:defectId/reopen` | resolved → processing |
| POST | `/api/business/defects/:defectId/invalidate` | durable invalidation |
| DELETE | `/api/business/defects/:defectId` | delete still-created report under service rules |

### Authorization and mutation context

- Missing/invalid provider session → `401 AUTH_REQUIRED/AUTH_INVALID`.
- CYID unavailable → `503 IDENTITY_UNAVAILABLE`.
- Authenticated Employee without the matching Module Access → `403 ACCESS_DENIED`.
- Super Admin retains implicit all-module access.
- Mutation `actorMemberId` always comes from the authorized CY Web `app_members` projection returned by the Module Access guard; it is never accepted from browser JSON.
- Destructive Defect administrative delete authority is derived from the current Workspace Role, not a client flag.
- Domain validation, D1 constraints, optimistic `revision` checks and existing Audit logic remain in the established service/persistence layer.

Browser navigation filtering is not sufficient authorization. Directly calling any `/api/business/*` endpoint still performs the server-side Module Access check.

Phase 1 established the protected domain API boundary. React transport migration is tracked separately below; Item and Customer have now moved to Worker API → D1 while Defect and later modules still retain temporary browser-local presentation adapters.

Order / Outsourcing / WorkLog protected routes follow this same boundary in the next API phase.

## 13. Protected Business HTTP API — Phase 2

CY Web 0.5 Phase 2 exposes the existing D1 domain services for Sales Work Order, Outsourcing and WorkLog through the same server-authoritative boundary used by Phase 1.

Every route below resolves the current CYID session and requires the matching current CY Web Module Access **before** the domain service is constructed or touched.

### Sales Work Order — `ORDERS`

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/business/orders` | bounded search/list; `statusCode` may repeat (any match, V0.34.36); first page adds `statusCounts` |
| POST | `/api/business/orders` | create draft order |
| GET | `/api/business/orders/:orderId` | detail |
| PATCH | `/api/business/orders/:orderId` | revision-gated draft update |
| DELETE | `/api/business/orders/:orderId` | administrative hard delete under service rules |
| POST | `/api/business/orders/:orderId/erp` | fill/correct ERP number |
| POST | `/api/business/orders/:orderId/waiting-stock` | transition to waiting stock |
| POST | `/api/business/orders/:orderId/picked` | mark picked |
| POST | `/api/business/orders/:orderId/shipped` | mark shipped |
| POST | `/api/business/orders/:orderId/reverse-shipment` | administrative shipment reversal |
| POST | `/api/business/orders/:orderId/void` | void order under workflow rules |

### Outsourcing — `OUTSOURCING`

> V0.32.0 起代工單沒有「確認出庫／收貨／計價／付款」狀態動作，改為發料、收回驗收、入庫、對帳單（見 [CONTRACTOR_OUTSOURCING_MODULE_CONTRACT.md](CONTRACTOR_OUTSOURCING_MODULE_CONTRACT.md)）。V0.33.18 起協力廠商可停用、BOM 一成品一份、單價有生效日歷史。下表為目前實際路由（以 `worker/http/business-api-phase2-routes.ts` 為準）；寫入皆帶 `expectedRevision`。

Scoped references:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/business/outsourcing/lookups` | bounded active/selected Item projection with allowed units + current actor under OUTSOURCING authority |

Contractor（協力廠商）:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/business/outsourcing/contractors` | bounded contractor search/list |
| POST | `/api/business/outsourcing/contractors` | create contractor（`phone`＝連絡電話1、`phone2`＝連絡電話2） |
| GET | `/api/business/outsourcing/contractors/:contractorId` | detail（含各商品現行單價與歷史筆數） |
| PATCH | `/api/business/outsourcing/contractors/:contractorId` | revision-gated update |
| DELETE | `/api/business/outsourcing/contractors/:contractorId` | 僅 ADMIN 以上（否則 403 `CONTRACTOR_DELETE_NOT_ALLOWED`）；從未被代工單、對帳單、庫存異動使用才可刪除，否則 409 `CONTRACTOR_IN_USE`（「此廠商已有代工資料，無法刪除，可改為停用」）；寫稽核 |
| POST | `/api/business/outsourcing/contractors/:contractorId/active` | 停用／啟用（`{expectedRevision,isActive}`），寫稽核；停用廠商不能被選為新單據的廠商 |
| PUT | `/api/business/outsourcing/contractors/:contractorId/prices` | set current contractor price（同時寫入單價歷史） |
| POST | `/api/business/outsourcing/contractors/:contractorId/price-adjustments` | 調價：新增一筆含生效日的單價歷史（`contractor_price.adjusted`）；今天生效者同步現行價，未來生效者到期才成為現行價 |
| GET | `/api/business/outsourcing/contractors/:contractorId/prices/:itemId/history` | 該商品的單價歷史（生效日、單價、計價單位、備註、設定人） |

BOM / stock:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/business/outsourcing/boms` | bounded BOM search/list |
| POST | `/api/business/outsourcing/boms` | create BOM（一成品一份；成品已有 BOM 時拒絕） |
| GET | `/api/business/outsourcing/boms/:bomId` | detail |
| PATCH | `/api/business/outsourcing/boms/:bomId` | revision-gated update |
| DELETE | `/api/business/outsourcing/boms/:bomId` | 從未被使用才可刪除，否則 409 `BOM_IN_USE` |
| POST | `/api/business/outsourcing/boms/:bomId/active` | 停用／啟用 |
| GET／POST | `/api/business/outsourcing/stock?contractorId=...[&showAll=true]` | GET 廠商料件結餘；POST 退料／盤點調整 |
| GET | `/api/business/outsourcing/stock/groups?contractorId=...` | 依尚未結案代工單成品 BOM 分組的庫存（含「約能做 N」） |
| GET | `/api/business/outsourcing/stock/history?contractorId=...` | 庫存異動歷程（最近 100 筆） |

Outsourcing order（發料、收回驗收、入庫）:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/business/outsourcing/orders` | search/list（`q`、`contractorId`、`dateFrom`、`dateTo` 工單日期，V0.34.37），最多 100 筆、無游標、不回 `statusCounts`；每筆帶即時算出的 `statusCode`、`flags` 與各成品入庫進度，狀態篩選與筆數由前端依旗標計算 |
| POST | `/api/business/outsourcing/orders` | 建立代工單（成品的 BOM 自動帶入） |
| GET | `/api/business/outsourcing/orders/:orderId` | detail（成品、發料、收回驗收、入庫單） |
| PATCH | `/api/business/outsourcing/orders/:orderId` | 修改（尚無發料與驗收時） |
| DELETE | `/api/business/outsourcing/orders/:orderId` | 刪除沒有任何發料／驗收紀錄的代工單 |
| GET | `/api/business/outsourcing/orders/:orderId/issue-suggestion` | 建議發料數量 |
| POST | `/api/business/outsourcing/orders/:orderId/consumption-preview` | 入庫前預覽 BOM 扣料 |
| POST | `/api/business/outsourcing/orders/:orderId/issues` | 發料 |
| POST | `/api/business/outsourcing/orders/:orderId/inspections` | 收回驗收（可帶「直接入庫」，同一個 D1 batch 建立入庫單） |
| PATCH | `/api/business/outsourcing/orders/:orderId/inspections/:inspectionId` | 修改驗收（已入庫的部分不可改） |
| POST | `/api/business/outsourcing/orders/:orderId/stock-ins` | 建立入庫單（BOM 扣料、單價依入庫日解析並快照、扣款金額） |
| POST | `/api/business/outsourcing/orders/:orderId/(issues\|inspections\|stock-ins)/:entryId/cancel` | 取消發料／驗收／入庫單（取消入庫單沖回扣料；已進已確認對帳單者拒絕） |
| POST | `/api/business/outsourcing/orders/:orderId/(close\|reopen)` | 結案（原因必填）／重新開啟 |

Statement（對帳付款）:

| Method | Path | Purpose |
| --- | --- | --- |
| GET／POST | `/api/business/outsourcing/statements?contractorId=...` | 對帳單列表（`dateFrom`、`dateTo` V0.34.37：月結比對對帳月份、單次比對對帳日期）／建立（選入庫明細，月結依入庫日） |
| GET | `/api/business/outsourcing/statements/unbilled?contractorId=...[&month=YYYY-MM]` | 尚未對帳的入庫明細 |
| GET／PATCH／DELETE | `/api/business/outsourcing/statements/:statementId` | 明細／草稿修改（單價、其他費用、折讓、自動扣款列說明與金額）／刪除草稿 |
| POST | `/api/business/outsourcing/statements/:statementId/(confirm\|unconfirm\|payments)` | 確認、取消確認（尚無付款時）、新增付款 |
| DELETE | `/api/business/outsourcing/statements/:statementId/payments/:paymentId` | 刪除單筆付款（留 Audit） |

### WorkLog — `WORKLOGS`

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/business/worklogs` | bounded search/list; ordinary users are scoped to self; `statusCode` and `employeeId` may repeat (V0.34.37); first page adds `statusCounts` |
| POST | `/api/business/worklogs` | create own WorkLog |
| GET | `/api/business/worklogs/:workLogId` | detail under current access context |
| PATCH | `/api/business/worklogs/:workLogId` | update own created WorkLog |
| DELETE | `/api/business/worklogs/:workLogId` | owner/admin delete under service rules |
| GET | `/api/business/worklogs/configuration` | active configuration; inactive values only for administration |
| GET | `/api/business/worklogs/statistics` | statistics; ordinary users are scoped to self |
| POST | `.../:workLogId/submit` | owner submits for review |
| POST | `.../:workLogId/withdraw` | owner withdraws pending review |
| POST | `.../:workLogId/review` | ADMIN / Super Admin review |
| POST | `.../:workLogId/cancel-review` | ADMIN / Super Admin cancel review |

### Server-derived authority

- Order hard-delete and shipment-reversal capability comes from current Workspace Role.
- Contractor hard-delete capability comes from current Workspace Role（ADMIN 以上）；V0.32.0 起已沒有「出庫更正／出庫取消」動作，取消發料／驗收／入庫單由模組授權者操作。
- WorkLog cross-employee read, review and administrative-delete capability comes from current Workspace Role.
- The browser cannot submit or elevate these permission flags.
- Mutation actor is always the authorized CY Web member projection returned by the Module Access guard.

Normal module users retain the workflow actions permitted by the domain service. ADMIN with the matching Module Access receives the module-level administrative actions defined by current CY Web rules; Super Admin remains implicit all-module.

### Reference generation

The current canonical data model requires unique order/work-log references but does not yet define a final human business-number format for Sales Work Order, Outsourcing Order or WorkLog.

Phase 2 therefore generates bounded unique internal references from Worker-side cryptographic UUID material. It **does not** promote preview strings such as `PREVIEW-*` or invent an ERP/business numbering policy.

If a later product decision defines a formal numbering sequence, the reference-provider interface is the replacement boundary; API authorization and domain workflow do not need to change.

Phase 2 still does not switch React business pages away from localStorage. Frontend transport migration is the next stage after all six business modules have protected Worker/D1 APIs.

## 14. Frontend transport-readiness APIs

Before React business pages move off the temporary localStorage runtime, the Worker exposes the canonical lookup and Customer-related operations that the current UI requires.

All endpoints below remain behind the owning module's current server-side Module Access guard.

### Customer module lookup — `CUSTOMERS`

`GET /api/business/customers/lookups`

Returns only the Customer module's required read references:

- current actor `appMemberId / employeeNo / displayName`;
- departments;
- customer categories;
- customer statuses;
- regions.

The endpoint does **not** return App Tags, WorkLog scoring configuration or unrelated Settings administration data.

Customer lifecycle in D1 uses `customer_status_id`. The temporary localStorage-only `isActive` field is not a canonical Customer authority and must not be reintroduced into D1 merely to preserve the old local UI.

### Customer transport-readiness operations — `CUSTOMERS`

`GET /api/business/customers/item-options` returns a bounded active-Item picker projection for Customer quote/frequent-item workflows. It stays behind `CUSTOMERS` Module Access and therefore does **not** require the user to also hold `ITEMS` Module Access. The projection is read-only and exposes only `id / itemNo / name / spec / baseUnit`.

`POST /api/business/customers/:customerId/number` is the controlled ERP Customer-number mutation. It requires the current Customer `revision`, enforces uniqueness, increments the aggregate revision, and records Shared Audit. Ordinary Customer `PATCH` continues to reject a Customer-number change.

### Customer related operations — `CUSTOMERS`

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/business/customers/:customerId/visits` | bounded visit history |
| POST | `/api/business/customers/:customerId/visits` | create visit |
| PATCH | `/api/business/customers/:customerId/visits/:visitId` | revision-gated visit update |
| DELETE | `/api/business/customers/:customerId/visits/:visitId` | revision-gated visit delete |
| GET | `/api/business/customers/:customerId/frequent-items` | frequent-item list |
| POST | `/api/business/customers/:customerId/frequent-items` | create frequent item |
| PATCH | `/api/business/customers/:customerId/frequent-items/:frequentItemId` | updated-at-gated update |
| DELETE | `/api/business/customers/:customerId/frequent-items/:frequentItemId` | updated-at-gated delete |
| GET | `/api/business/customers/:customerId/quotes` | bounded quote history |
| POST | `/api/business/customers/:customerId/quotes` | create quote |
| POST | `/api/business/customers/:customerId/quotes/batch` | atomic multi-item quote creation |
| GET | `/api/business/customers/:customerId/quotes/:quoteId` | quote detail |
| POST | `/api/business/customers/:customerId/quotes/:quoteId/correct` | correction preserving quote history |

Mutation actor IDs always come from the authorized `CUSTOMERS` Module Access guard. The browser cannot select an arbitrary audit actor.

### Item module lookup — `ITEMS`

`GET /api/business/items/lookups`

Returns:

- current actor `appMemberId / employeeNo / displayName`;
- canonical Item categories, including active state and hierarchy metadata.

The endpoint intentionally excludes unrelated Settings data.

### Settings read model alignment

`SettingsSnapshot` includes canonical `regions` in addition to departments, Customer categories/statuses and Item categories. Regions remain controlled reference data; adding them to the read model does not make them a normal editable structural lookup.

These transport-readiness endpoints remove the need for React forms to derive canonical IDs from local seed labels. The next frontend migration phase must send canonical lookup IDs and domain revisions supplied by D1.

## 15. React transport cutover — Item

Item is the first business React page whose forward data authority is Worker API → D1 rather than the temporary browser-local runtime.

The Item page uses:

- `GET /api/business/items/lookups`;
- `GET /api/business/items`;
- `GET /api/business/items/:itemId`;
- `POST /api/business/items`;
- `PATCH /api/business/items/:itemId`;
- `POST /api/business/items/:itemId/number`;
- `GET /api/business/items/:itemId/number-history`.

Browser requirements:

- canonical `itemCategoryId` is sent instead of a local category-name label;
- persisted fixed-point values cross the browser/API boundary as decimal strings;
- update and controlled Item-number mutation send the current `revision`;
- stale writes surface the Worker conflict response instead of overwriting local state;
- API failure never falls back to `localStorage` Item writes;
- the page does not read Defect-derived counts unless the user separately holds `DEFECTS` authority and a later cross-module contract explicitly allows that projection.

The legacy `LocalItem` type may remain temporarily because not-yet-migrated Order/Outsourcing local fixtures reference Item IDs. Its presence in the local schema does not make it Item-module authority.

Global runtime presentation must describe this as a mixed migration state until the remaining business pages also use Worker/D1.


## 16. React transport cutover — Customer

Customer is the second business React page whose forward data authority is Worker API → D1 rather than the temporary browser-local runtime.

The Customer page uses:

- `GET /api/business/customers/lookups`;
- `GET /api/business/customers/item-options`;
- `GET /api/business/customers`;
- `GET /api/business/customers/:customerId`;
- `POST /api/business/customers`;
- `PATCH /api/business/customers/:customerId`;
- `GET /api/business/customers/tax-id-check`;
- `POST /api/business/customers/:customerId/number`;
- Customer Visit / Frequent Item / Quote related endpoints from section 14.

Browser requirements:

- canonical lookup IDs are sent for category/status/region rather than local display labels;
- `customer_status_id` remains the Customer lifecycle/status authority; the retired local-only `isActive` flag is not recreated as D1 authority;
- duplicate Tax ID save requires the server preflight/confirmation contract;
- profile and related-record updates carry the server concurrency token (`revision` or `updatedAt`) required by that aggregate;
- ERP Customer-number assignment/correction/clear uses the controlled number endpoint and cannot be smuggled through ordinary profile update;
- Customer quote/frequent-item selection uses the Customer-scoped Item picker and does not require separate `ITEMS` Module Access;
- API failure never falls back to `localStorage` Customer writes;
- the former browser-local hard-delete/deactivate simulation is not carried forward without a canonical server lifecycle/delete contract;
- Shared Audit remains the durable mutation history; until a dedicated Audit read UI is added, the Customer page must not fabricate an activity history from local browser state.

Legacy Customer fixture types may remain temporarily because not-yet-migrated modules can still reference Customer IDs in their browser-local fixtures. Their presence does not make Customer-module data browser-authoritative.

## 17. React transport cutover — Defect

Defect is the third business React page whose forward data authority is Worker API → D1 rather than the temporary browser-local runtime.

The Defect page uses:

- `GET /api/business/defects/lookups`;
- `GET /api/business/defects`;
- `GET /api/business/defects/:defectId`;
- `POST /api/business/defects`;
- `PATCH /api/business/defects/:defectId`;
- explicit lifecycle endpoints for start-processing / resolve / reopen / invalidate;
- `DELETE /api/business/defects/:defectId` for the existing created-only service rule.

Browser requirements:

- Customer / Item / owner choices use bounded server projections under `DEFECTS` Module Access; the page does not read Customer or Item browser-local stores as authority;
- create/update send canonical IDs and current `revision` values supplied by D1;
- status is never a freely editable client field; lifecycle changes use the dedicated server actions;
- invalidation remains a durable overlay, not a fourth workflow status;
- hard-delete eligibility and administrative authority remain server-derived;
- stale writes surface Worker conflict responses instead of silently overwriting newer state;
- API failure never falls back to `localStorage` Defect writes.

Legacy `LocalDefect` fixtures may remain temporarily only where not-yet-migrated browser-local modules still need fictional development relationships. Their presence does not make Defect-module data browser-authoritative.

## 18. React transport cutover — Sales Work Order

Sales Work Order is the fourth business React page whose forward data authority is Worker API → D1 rather than the temporary browser-local runtime.

The Order page uses:

- `GET /api/business/orders/lookups` for bounded Customer / Item / operator projections under `ORDERS` Module Access;
- `GET /api/business/orders` and `GET /api/business/orders/:orderId`;
- `POST /api/business/orders` and `PATCH /api/business/orders/:orderId`;
- `POST /api/business/orders/:orderId/erp` for ERP fill/correction;
- `POST /api/business/orders/:orderId/waiting-stock`;
- `POST /api/business/orders/:orderId/picked`;
- `POST /api/business/orders/:orderId/shipped`;
- `POST /api/business/orders/:orderId/reverse-shipment`;
- `POST /api/business/orders/:orderId/void`;
- `DELETE /api/business/orders/:orderId` for the existing server-authorized draft-delete rule.

Browser requirements:

- Customer / Item / operator choices come from the `ORDERS`-guarded lookup projection and do not require separate `CUSTOMERS` or `ITEMS` Module Access;
- selected Item options include the base unit plus allowed conversion units needed for line validation;
- quantities and unit prices stay decimal strings across the browser/API boundary;
- draft update, ERP fill/correction, lifecycle actions and delete carry the current D1 `revision`;
- first ERP fill and later ERP correction use the dedicated action; ordinary draft PATCH never mutates ERP relationship state;
- shipment reversal and hard-delete authority remain server-derived from the current principal; browser button visibility is not authorization;
- workflow state changes use explicit server actions rather than a generic client-side status setter;
- API failure never falls back to `localStorage` Sales Work Order writes.

Legacy `LocalSalesOrder` fixtures may remain temporarily only because the not-yet-migrated local runtime is still being dismantled module by module. The active `#orders` route does not use those fixtures as authority.

## 19. React transport cutover — Contractor / BOM / Outsourcing

Outsourcing is the fifth business React page whose active route uses Worker API → D1 rather than browser-local business authority. 流程於 V0.32.0、介面於 V0.33.18 改版，現行路由見 §13 Outsourcing 表。

The integrated page uses:

- `GET /api/business/outsourcing/lookups` for current actor and bounded active/selected Item options with allowed units;
- Contractor list/detail/price/price-history reads and writes under `/api/business/outsourcing/contractors`;
- BOM list/detail reads and writes under `/api/business/outsourcing/boms`;
- stock, order（發料／收回驗收／入庫）and statement endpoints from the §13 tables.

Browser requirements:

- Item selection is an `OUTSOURCING`-guarded read projection and does not require separate `ITEMS` Module Access;
- the current authenticated actor is used as the operator; the page does not offer arbitrary Employee impersonation;
- quantities and Contractor Price values remain decimal strings across the API boundary;
- edits, cancellations, stock-ins and statement actions carry the current D1 revision;
- contractor stock is represented only by `contractor_stock_movements`; the browser never maintains a second stock balance authority;
- BOM consumption, price resolution by stock-in date, deduction amounts and statement totals are computed/validated by the domain service;
- API failure never falls back to browser-local Outsourcing, Contractor, BOM or stock writes.

## WorkLog protected lifecycle transport

- `POST /api/business/worklogs/:workLogId/submit`
- `POST /api/business/worklogs/:workLogId/withdraw`
- `POST /api/business/worklogs/:workLogId/review`
- `POST /api/business/worklogs/:workLogId/cancel-review`

All operations use existing WORKLOGS Module Access, member ownership, administrative review permission and optimistic revision checks. No browser-local persistence fallback exists.

## Settings / Audit HTTP transport

ADMIN / SUPER_ADMIN may read `GET /api/admin/settings` and `GET /api/admin/audit`. USER and invalid/revoked/unavailable Identity are rejected before a detailed projection is read. The local App member must remain active. Actor and authority are constructed server-side; request-body role/actor fields cannot elevate authority.

| Route | Methods | Mutation authority |
| --- | --- | --- |
| `/api/admin/settings/lookups/{kind}[/{id}]` | POST / PATCH | SUPER_ADMIN |
| `/api/admin/settings/worklog-categories[/{id}]` | POST / PATCH | ADMIN / SUPER_ADMIN |
| `/api/admin/settings/worklog-platforms[/{id}]` | POST / PATCH | ADMIN / SUPER_ADMIN |
| `/api/admin/settings/{worklog-types\|worklog-categories\|worklog-platforms\|worklog-scoring-rows}/order` | PUT `{ids}` | ADMIN / SUPER_ADMIN |
| `/api/admin/settings/worklog-scoring-rows` | PUT | ADMIN / SUPER_ADMIN |
| `/api/admin/settings/worklog-scoring-config` | PUT | ADMIN / SUPER_ADMIN |
| `/api/admin/settings/app-tags[/{id}]` | POST / PATCH | SUPER_ADMIN; metadata only |

Lookup kind is one of department/customer_category/customer_status/item_category. Existing SettingsService validation, `expectedUpdatedAt` / `expectedRevision`, deactivation and shared Audit semantics remain authoritative. The UI exposes structural, WorkLog and scoring maintenance, and reads historical App-tag metadata; Module Access stays in account management.

Detailed Audit accepts bounded `limit` 1–200 and optional entityType/entityKey/action/actorEmployeeId/occurredFrom/occurredTo. Codes, IDs and time ranges are validated before querying the single existing AuditService. Writes, user-scoped bypasses and browser-local audit lists are not provided.

## Program catalog HTTP transport

`GET /api/programs` requires only a provider-resolved valid CYID Session. USER, ADMIN and SUPER_ADMIN may read it without business Module Access or local D1 membership checks. Invalid Session returns 401; unavailable Identity returns 503; other methods return 405 after authentication. The route neither writes D1 nor grants application access.

The usual success envelope contains `programs`, `checkedAt` and `current`. Entries contain ID/name/platform/icon/description, nullable version/publishedAt/releaseUrl/downloadUrl/websiteUrl. Unreleased entries keep all release/link fields null. `current=false` identifies the last verified public snapshot when bounded live GitHub lookups fail; callers must label its versions as confirmed rather than latest. A newest formal desktop release without a verified compiled ZIP has a null download URL. Only fixed public CYapps release families and exact known assets are accepted; external metadata cannot supply arbitrary links.

## Backup management HTTP transport

SUPER_ADMIN with a provider-resolved current Session and active app membership may use:

| Route | Method | Result |
| --- | --- | --- |
| `/api/admin/backups` | GET | Latest 50 logical backup events with nested R2/GCS copy status and server-derived retry eligibility |
| `/api/admin/backups` | POST | Create one manual event requesting both providers; return current history and the backup ID |
| `/api/admin/backups/{backupId}/retry` | POST | Retry a requested pending/failed GCS copy from existing verified R2 bytes; return current history |

The shared `BackupHistory` projection exposes IDs/time/version/counts/digest/status only, excluding storage resource identifiers, credentials and object prefixes. `configured=false` still permits scoped history reads and disables mutations; mutations fail with `BACKUP_NOT_CONFIGURED`. Workspace and actor are resolved server-side, never from request bodies. An HTTP success returns the resulting catalog state and does not assert that both provider copies succeeded. Clients display per-provider outcomes and do not automatically repeat a failed/ambiguous mutation.

Recovery rehearsal remains an internal operator/test primitive. It validates selected immutable bytes with R2 preference/GCS fallback and catalog agreement, checks the isolated target is empty/schema-compatible, requires actor/authority and two explicit selection/target acknowledgements, then creates and verifies a separate both-provider pre-restore safety set before target writes. Reconciliation and structured source Audit are required. No public restore/delete/download/upload endpoint is exposed. Internal authority inputs are trusted caller context; this is not evidence of deployed Identity-backed live restore authorization or a completed destructive restore UI.

Release lookup failures may include optional `refreshFailure` with an allowlisted code and HTTP status only. It never contains external response bodies, exception text, headers or credentials. This diagnostic is authenticated with the same route; it does not change the confirmed-snapshot UI or claim that refresh succeeded.

The program reader retains the shared D1 catalog during failures, with `current=false` and the original verification time. Only the daily 03:00 Asia/Taipei scheduled producer queries GitHub; a durable daily claim prevents duplicate batches across Worker isolates and failed days are not retried. The next scheduled day can update the catalog. Newly listed source-owned programs use their verified source snapshot when absent from older shared results; existing release fields remain intact and `automaticUpdate.status="pending"` until the complete list is checked by a daily run. Names, descriptions and icons always come from current source. The ERP auto-input family accepts only `cyerp-auto-input-vX.Y.Z` and `CYERPAutoInput_VX.Y.Z.zip`; OCR model releases are not product releases. The ERP auto-query family accepts only `cyerp-auto-query-vX.Y.Z` and `CYERPAutoQuery_VX.Y.Z.zip`. A listed program whose verified source snapshot has no formal version stays pending (no download link, no `MISSING` failure) until its first matching release appears; a program that already has a verified version still fails as `MISSING` if its release disappears.


### WO-0.9.13 Change log (Admin only)

- `GET /api/admin/audit` keeps existing filters `entityType`, `entityKey`, `action`, `actorEmployeeId`, `occurredFrom`, `occurredTo`, `limit`; adds `entityTypes` (comma separated), `q` (searches entity key and before/after JSON names), `cursor` (opaque descending timestamp/id pagination) and `relatedCustomerId` (strictly scopes customer record and attributable related events). All filtering occurs server-side. V0.35.12: `entityTypes` accepts up to 90 types and `actorEmployeeIds` up to 50 members; auto-saved ordering drafts and unconfirmed roster saves are never returned.
- Response `{ events: AuditEvent[], nextCursor: string|null, actors: { id, employeeNo, displayName }[] }`; each event adds `actor:{ id,employeeNo,displayName }|null`. UI never uses actor numeric ID as a label. `limit` maximum 200; exact actor, entity and date filters still supported.
- Admin or Super Admin only; USER remains 403. Each authorized audit read may refresh existing `app_members.display_name` from the caller's CYID snapshot; failure to retrieve snapshot is non-fatal. No CYID mutation, and no change to audit event writes or schema.
- Human-readable frontend view uses `change-log-labels.ts`; raw technical JSON is visible in the UI only to SUPER_ADMIN.

### Customer Quote Batch V0.9.14

`POST /api/business/customers/:customerId/quotes/batch` accepts `{ quoteDate: "YYYY-MM-DD", note?: string, lines: [{ itemId, quantity, unit, unitPrice, note? }] }` (1–100 lines). Quantities and prices are canonical four-decimal strings; unit must be present. All rows are validated against active Items and the existing quote rules before writing. Rows are grouped by Item: one customer quote per Item, with multiple quantity/price breaks when the same Item occurs more than once (up to 10 breaks per Item). All quote rows, price breaks and one `customer_item_quote / created` audit per quote (metadata includes `customerId`) are written in **one D1 batch**, atomically; on any validation or database error no partial success is returned. The response contains the created quote details. The pre-existing single-create and correction APIs remain supported.

`GET /api/business/customers/:customerId/quotes` includes `priceBreaks` for each summary row (quantity, unit, unitPrice, note, sortOrder) so the UI can group by quote date and render every price tier.

### Item-scoped quote history summary (V0.9.15)

`GET /api/business/customers/item-quote-summary?itemId=<positive item id>` requires the existing **CUSTOMERS** module grant. The Item page must not call this endpoint without that grant. Returns:

```ts
{ customerCount: number; groups: Array<{
  unit: string;
  breaks: Array<{ quantity: number; unitPrice: number }>;
  latestQuoteDate: string;
  customers: Array<{
    customerId: number; customerNo: string | null; shortName: string;
    quoteDate: string; quoteId: number;
  }>;
}> }
```

Each customer's latest quote for the Item is selected by `quote_date DESC, id DESC`. All price tiers (unit, exact scaled quantity, exact scaled unit price) are sorted and compared as a complete schedule: only exactly identical schedules are grouped, without comparing or converting prices across units. Each group sorts customers by latest quote date (and quote ID) descending, groups by latest date descending. This is read-only; no quote correction, ERP quote number, migration or total calculation is added.


## WO-0.9.16 — ERP 查詢稽核顯示

異動紀錄查詢接受選填 `includeErpQueries`，預設 `false`，不回傳 `entity_type = 'erp_item_query'`。僅 `SUPER_ADMIN` 可要求 `true`；其他角色傳入 `true` 仍視為 `false`。啟用後 ERP 查詢僅顯示完成／失敗／逾時事件，不顯示送出（`created`）事件；V0.34.33 起自動查詢成功改顯示每日一筆 `erp_item_query.daily_summary`。`erp_item_agent.*` 管理事件維持顯示；此篩選不修改稽核資料寫入或資料表。


## WO-0.9.20 人事模組第一期 API

人事與薪資僅限已驗證的 CYID `SUPER_ADMIN`，`/api/business/hr/*` 不參與模組授權；V0.21.0兩條下班時間更正路徑另允許具名門市授權ADMIN，不開放完整人事或薪資。提供員工主檔／子表、狀態異動、年資不計期間、薪資異動、週年制特休年度查詢、可綁定使用者、津貼類型與最低工資設定；完整方法／路徑／隱私契約詳見 [HR_MODULE_CONTRACT.md](HR_MODULE_CONTRACT.md)。一般員工 GET 只回遮罩證號；完整證號須額外 POST reveal 並寫稽核，稽核不記原文。非超管不得檢視人事事件。


## WO-0.9.21 — Cloudflare D1 帳號用量（只讀）

`GET /api/business/usage/d1?days=7`：只允許 CYID `SUPER_ADMIN`；未登入 401、其他角色 403。days 僅接受 1–31，預設 7；超出回 422 `USAGE_INVALID_DAYS`。

回傳既有 `{ ok, data, requestId }` envelope；`data` 包含 `fetchedAt`、`limits`、`today {date,rowsRead,rowsWritten,level,databases[]}` 及 `days[]`。每日日期為 UTC，台灣時間 08:00 重置；資料庫依今日讀取量排序，資料庫 UUID 無名稱時只顯示前八碼；每日無資料補零。

Worker 以 `CF_ACCOUNT_ID`（var）及 `CF_USAGE_API_TOKEN`（secret）只讀呼叫 Cloudflare GraphQL Analytics 及帳號 D1 database list，不進 D1；每個 days 組合於 Cache API 快取十分鐘。缺乏設定 503 `USAGE_NOT_CONFIGURED`；上游失敗、逾時 503 `USAGE_UNAVAILABLE`，不回傳 token 或上游內文。前端只有超管可載入及查看，不存歷史、不寄通知。

GraphQL 結構以 [Cloudflare 官方 D1 Metrics and Analytics](https://developers.cloudflare.com/d1/observability/metrics-analytics/) 為準：`d1AnalyticsAdaptiveGroups`、`sum.rowsRead`、`sum.rowsWritten`、`sum.readQueries`、`sum.writeQueries`，`dimensions.date`、`dimensions.databaseId`。

## WO-0.9.24 — 人事第二期 2a API
僅限 CYID `SUPER_ADMIN`，不經模組授權。新增門市／職稱／班別／國定假日維護、`GET/PUT /api/business/hr/rosters/:storeId/:month`、`PATCH .../staff`、`GET/PUT /api/business/hr/employees/:id/attendance?month=`、`GET /api/business/hr/attendance/anomalies?storeId=&month=`。一般回應沿用 `{ok,data,requestId}`，違規或待核准 409，`error.code` 為 `HR_ROSTER_VIOLATION`／`HR_ROSTER_CONSECUTIVE` 並含 `error.items[]`。核准重送 `approve:[{employeeId,kind,startDate,endDate}]`。所有儲存與稽核同批交易；無薪資、請假、加班計算或員工自助入口。詳見 [HR_MODULE_CONTRACT.md](HR_MODULE_CONTRACT.md)。

## WO-0.9.25 人事第二期 2b
全部須 CYID SUPER_ADMIN。GET /api/business/hr/leave/summary?year=&storeId=；GET /api/business/hr/employees/:id/leave?year=；POST /api/business/hr/leave-requests；POST /api/business/hr/leave-requests/:batchId/cancel；POST /api/business/hr/leave-requests/:batchId/attachments；GET /api/business/hr/leave-attachments/:id；GET/POST/PATCH /api/business/hr/settings/leave-types；PATCH /api/business/hr/annual-leave-years/:id/notice；POST /api/business/hr/employees/:id/comp-time；POST /api/business/hr/comp-time/:kind/:id/extend；POST /api/business/hr/comp-time/overtime/:id/settle。補休不足 409 HR_COMP_INSUFFICIENT、假額不足 409 HR_LEAVE_QUOTA、已有正式假單擋 409 HR_LEAVE_FORM_EXISTS。R2 缺少綁定 503 HR_FILES_UNAVAILABLE。詳見 HR_MODULE_CONTRACT.md。

## 班表確認與班表異動（V0.33.24）
`POST /api/business/hr/rosters/:storeId/:month/confirm`（CYID SUPER_ADMIN，不可取消）；確認後 `PUT /api/business/hr/rosters/:storeId/:month` 必須帶 `amend:{reason}`，否則 409 `HR_CONFLICT`「班表已確認，請按「班表異動」並填寫異動原因」。`GET` 多回 `confirmation` 與 `snapshot`。`GET /api/business/hr/leave-requests/:batchId/cancel-plan`；`POST .../cancel` 新增選填 `replacements[]`、`approve[]`。任何已登入帳號 `GET /api/business/hr/me/roster?month=`：本人門市整張班表，該月未確認回 `{confirmed:false}`。月結 `POST .../close` 在該月結束前回 409「這個月還沒結束，不能月結鎖定」。詳見 HR_MODULE_CONTRACT.md「班表確認與班表異動」。

## 商品毛利查詢（V0.19.0，已審查並部署）

`GET /api/business/items/:id/margin`：沿用 CYID session 及 ITEMS 模組權限；401 未登入、403 無權限、404 無商品。唯讀，無新增的 AI 或寫入權限。商品新增／更新成本稅別必填 inclusive／exclusive／no_tax，空值或舊 none 回欄位驗證 422；舊資料 NULL 仍可讀。

回應 envelope 沿用現有 `success`，data 型別為 `shared/item-margin.ts` 的 ItemMarginResult：itemId、revision、baseUnit、originalCost、costTaxMode、payment、inputTax、netCost、costStatus，及 rows（channel＝store／clinic／wholesale、unit、price、netCost、status、exclusive／inclusive）。每個有效解讀含 netSales、grossProfit、grossMarginPercent、negative。

衍生金額／百分比為兩位小數字串，缺資料為 null，零收入的百分比為 null；原始成本及售價沿用主檔最多四位小數字串。門市 exclusive 為 null。查詢參數不覆寫成本、售價或稅別。來源由 ItemRepository 同一商品 id 的 batch 讀取，回應不含網路毛利。

### V0.19.0 Build1：商品成本及毛利次級權限

新增ITEMS_COST_MARGIN（商品－成本及毛利分析），route:null且依附ITEMS，授權／群組勾選及連動取消比照ORDERING_CN_PURCHASE。SUPER_ADMIN依既有全授權；USER／ADMIN不自動取得。僅ITEMS者成本及稅別兩欄保留位置、內容空白（非破折號或待補），毛利入口及內容完全不顯示。商品列表／詳情／修改／改號回應的cost與costTaxMode為null，margin回403，成本歷史及全域Audit的成本事件不提供（含搜尋）。

無次級權限的一般商品PATCH不得提供cost／costTaxMode（即使null）；由server保留現存值，舊待補NULL亦不猜測，其他欄位／售價仍可更新。具權限者成本稅別維持三選一必填。新增商品需選成本稅別，故無成本權限者新增停用、POST403，交具權限者建立。0070擴充既有授權表CHECK且保留原授權，不自動替員工加授權；由既有權限管理者自行設定。

## V0.20.0 商品網路毛利與手動設定（已審查並部署）

GET `/api/business/items/:id` 在具有ITEMS及ITEMS_COST_MARGIN時附加`margin`（原非網路結果＋`online`）；同一商品aggregate只讀一次。`online`各平台含主檔price、rules及revision、basic／activity、basicShipping／shipping、basicTiers／tiers。兩tiers陣列分別對應基本、基本＋活動；每列含minimum／maximum及各券coupons端點，端點含門檻orderAmount、折讓比例discountRatio、商品折抵itemDiscount、result及theoretical。金額／百分比為兩位小數字串，零收入比率null。沒有設定或成本時不虛構結果。舊GET `/:id/margin`保留相同後端核心，前端不再另呼叫。

GET／PUT `/api/business/items/platform-margin-rules/:platformId`：GET要求商品＋成本權限；PUT另要求SUPER_ADMIN，使用既有Session，沒有AI委派入口。規則schema以`shared/item-online-margin.ts`為準，只有基本／活動費目、shipping、tiers、coupons及platformId／revision。未建規則GET回revision0空草稿，實際分析標待設定；PUT須明確填基本／活動費目，無費用填0。revision為必要版本，成功＋1；落後409且current／versions／Audit全部不寫。費目／滿件每類最多100筆、券最多500張，所有數值後端驗證。

券互斥、與滿件並用；每券比較本門檻至下一不同門檻減1的比例分攤，最後固定／封頂券理論上界與無上限折數券區分。百分比費用按優惠後含稅價、固定費與運費按單件、支出額直接扣除。詳見[實作規格](../development/ITEM_MARGIN_PHASE2_DESIGN.md)。無成本權限詳情不帶margin、cost及costTaxMode為null、兩接口403；泛用Audit不含毛利正文。

網路費用後結果型別為`ContributionValue`（`contributionAmount`／`contributionMarginPercent`），與原商品基本毛利`MarginValue`（`grossProfit`／`grossMarginPercent`）明確區分，畫面仍以「毛利」方便閱讀；兩者共用同一精確計算核心。

## V0.20.1 平台獨立品類費率（已審查並部署）

規則新增`categoryFees`陣列，項目為PlatformFee加穩定字串id；蝦皮與Mo+分別保存在各platformId的規則中。舊規則沒有此欄時讀為空陣列。每平台上限100品類、名稱同平台不重複、金額／上下限與普通費率同驗證，跨平台可同名。

GET `/api/business/items/platforms`既有平台回應新增`feeCategories: [{id,name}]`，只公開設定完成的品類選項，不回費率金額。商品詳情新增`platformFeeCategories: [{platformId,categoryId}]`，create／PATCH可選填；省略保持原選擇、空陣列明確清空，且每平台最多一個。只允許對應平台已設定品類，無效或跨平台422；商品revision409時選擇不變。只有ITEMS權限亦可選品類，但cost／costTaxMode仍null、不回margin，無法讀或寫受保護費率接口。

毛利每平台新增`categoryFee`（所選費率或null），加入基本及基本＋活動兩欄。該平台缺品類時status為「請先選擇品類」，該平台的basic／activity／運費結果為null、區間空；其他通路不受影響。品類變更及完整規則／版本／Audit原子提交；刪除使用中品類422並rollback，穩定id使改名不影響商品。

## V0.21.0 每月薪資及指定更正（已審查並部署；流程於 V0.28.0 重整）

新增`/api/business/hr/payroll/*`、`/settings/payroll-rules`、`/settings/attendance-correction-grants`，全部超管。`/attendance-corrections`及`/attendance-corrections/capabilities`為唯一具名ADMIN門市更正例外；Session及啟用帳號仍必須驗證，USER無更正能力。完整方法、revision／來源快照／Audit、錯誤及未涵蓋情境見[HR_PAYROLL_CONTRACT](HR_PAYROLL_CONTRACT.md)。尚未合併／部署。

V0.21.0 Build2：超管新增GET／POST `/payroll/legal-cases/:employeeId`（expectedId、核對來源）、GET／POST／PATCH `/payroll/corrections/:employeeId?month=YYYY-MM`（追加差額requestKey／撤銷revision）與GET `/payroll/employer-supplement?month=YYYY-MM&unit=...`；均沿前述`/api/business/hr`前綴及既有SA gate。calculate可帶非每月bonusAmount，同日給付，來源同時含給付日profile、補充保費版、已發薪年累計及差額。沒有AI寫入或政府申報接口；細節與邊界仍以[薪資契約](HR_PAYROLL_CONTRACT.md)為準。

## V0.33.x 人事 API 補充（V0.33.8–V0.33.21）

皆沿用 `/api/business/hr` 前綴與 CYID `SUPER_ADMIN` gate（除非另註）；完整契約見 [HR_MODULE_CONTRACT.md](HR_MODULE_CONTRACT.md)、[HR_PAYROLL_CONTRACT.md](HR_PAYROLL_CONTRACT.md)。

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| POST／GET | `/employees/:id/files/:kind`、`/employees/:id/files/:kind/:fileId` | V0.33.8：相片（`portrait`）與人事資料表（`personnel-form`），每類一個有效檔案，換檔以上一版 ID 防衝突（409） |
| GET | `/members` | V0.33.11：每筆新增 `boundEmployee`（已綁定的人事資料員編與姓名）；新增／修改人事資料綁定已被綁定的帳號回 409「此帳號已綁定 XXXX 姓名」 |
| PATCH／DELETE | `/employees/:id/salary-records/:salaryId` | V0.33.11：修改／刪除薪資紀錄（稽核 `hr_salary_record.updated`／`.deleted`）；已用於已確認或已發薪薪資的紀錄回 409 鎖定 |
| GET／POST／PATCH／DELETE | `/settings/salary-item-types` | V0.33.12：薪資項目（`kind` 津貼／獎金）；已使用的項目不可修改名稱／性質或刪除（409），只能停用；回傳每筆 `used` |
| GET／POST | `/rosters/:storeId/:month/close`、`/rosters/:storeId/:month/reopen` | V0.33.16：GET 讀月結狀態與阻擋項目；POST `close` 月結（有阻擋項目回 409 `HR_MONTH_CLOSE_BLOCKED`，`items` 列出阻擋項目）；POST `reopen` 解除月結，`reason` 必填，稽核 `hr_month_close.reopened`。月結後該門市員工當月的班表、打卡、加班與補休結清、請假與銷假寫入回 409「YYYY/MM 已月結，請先解除月結」；確認薪資須先月結 |
| PUT | `/rosters/:storeId/:month` | V0.33.15：變動格可帶 `storeSupport`（非店長／門市人員的班別日勾選「支援門市」；店長、門市勾選回 422 欄位 `storeSupport`）；班別 `POST／PATCH /settings/shift-types` 可帶 `isFlexible` |
| POST | `/payroll/calculate` | V0.33.11：可帶 `extraEarnings`（本月加給，最多 10 筆，`itemTypeId` 須為獎金性質） |
| GET／POST | `/settings/payroll-rules` | V0.33.20：一般健保改經公司電腦 Agent 下載（`OFFICIAL_DOWNLOAD`），狀態可為「等待公司電腦下載健保表」；補充保費與一般健保分開保存狀態（`health_supplement`） |

## V0.33.22 商品品名標籤與「品名標籤通知」權限

- 新增 `ITEMS_NAME_TAG_NOTICE`（商品－品名標籤通知），route:null，`MODULE_REQUIREMENTS` 依附 `ITEMS`：沒有商品就不生效，授權／群組儲存缺 `ITEMS` 回 409 `MODULE_REQUIREMENT_MISSING`，關閉 `ITEMS` 時一併關閉（回應 `alsoDisabled`），機制同 `ITEMS_COST_MARGIN`。帳號與權限矩陣顯示為「└ 品名標籤通知」，排在商品的其他次級欄之後。SUPER_ADMIN 依既有隱含全授權（矩陣顯示「超級管理員擁有全部權限」）；USER／ADMIN 不自動取得。
- 鈴鐺：對 `checkModuleAccess(ITEMS_NAME_TAG_NOTICE)` 通過的人（含 SUPER_ADMIN）即時多一行「品名標籤待確認 N 個」（`kind:"nameTag"`，`counts.nameTags`），不寫 `hub_notices`，見 HOME_HUB.md。
- `GET /api/business/items/lookups` 新增 `nameTags`：已確認且非「不是標籤」的標籤 → 分類。
- `GET /api/business/items/name-tags`（需 `ITEMS`；角色 ADMIN 以上，或有 `ITEMS_NAME_TAG_NOTICE` 的人；其他 USER 回 403）：`{tags:[{tag,kind,status,suggestedKind,itemCount}...]}`，待確認排最前面。`PUT` 同一路徑，body `{tag,kind}`：待確認→確認，或修改已確認標籤的分類；`kind` 不合法 422 `ITEM_NAME_TAG_INVALID`、標籤不存在 404 `ITEM_NAME_TAG_NOT_FOUND`；寫 Audit `item_name_tag.confirmed`／`item_name_tag.kind_changed`。
- 商品大類（V0.34.35）：`GET /api/business/items/category-groups`（需 `ITEMS`、角色 ADMIN 以上）回 `{groups:[{prefix,name|null,categories:[分類名稱…]}]}`；`PUT` 同一路徑 body `{prefix,name}`，名稱 1～10 字且不可重複，否則 422；寫 Audit `item_category_group.renamed`。`lookups` 多 `erpCategoryGroups`（代號第一碼 → 名稱）；`GET /api/business/items` 的 `erpCategory` 可重複（最多 300 個，任一符合）。

## V0.33.29 價格觀測室通知

- `/api/hub/reminders`、`/api/hub/summary`：`counts` 新增 `priceDesk`（計入 `total`）；`items` 新增 `kind:"priceDesk"`，帶 `itemNos`。只給 Workspace 角色 ADMIN／SUPER_ADMIN 且有 `ITEMS` 的人。
- `POST /api/hub/price-desk/seen`，body `{itemNos:string[]}`（1–100 個）：把這些品號目前的提醒記為看過，回 `{ok:true}`。資格不符 403；格式不對 400 `HUB_INVALID`「品號清單不正確」。
- Service Binding RPC `PriceDeskNotifier.replaceAlerts`（不是 HTTP），見 ITEM_MODULE_CONTRACT.md。

## V0.33.36 出貨方式（免運計畫）毛利區間

- 平台規則新增選填 `deliveryMethods[]`（最多 5 筆）：`{name, feePercent, shippingFee, freeThreshold}`。`name` 必填、同平台不重複；`feePercent` 0～100（最多 4 位小數）；`shippingFee` 0 以上；`freeThreshold` 0 以上或 `null`（＝每單都付運費）。舊規則沒有此欄＝`[]`，GET 一律回陣列。
- 有 `deliveryMethods` 時 `shipping.enabled` 必須是 `false`，否則 422「已設出貨方式時，「賣家負擔運費」請選否（運費改寫在出貨方式裡）」。
- 毛利回應每個 `ContributionValue` 在有出貨方式時多 `byDelivery[]`：`{name, netSales, contributionAmount, contributionMarginPercent, negative}`，每種出貨方式一筆。外層四個欄位＝其中毛利最低的那筆。滿件＋優惠券的 `minimum` 取外層最低、`maximum` 取 `byDelivery` 中毛利最高者所在的端點。
- 每件扣：`單價 × feePercent%` ＋ `shippingFee × 單價 ÷ max(freeThreshold, 訂單金額)`（`freeThreshold` 為 null 或 0 時分母＝訂單金額）。訂單金額：無折扣＝單價；滿件＝單價×件數；優惠券端點＝max(券門檻或上界, 這幾件扣券後金額)；無上限端點＝不攤運費。
- 沒有新 API、沒有 migration。

## V0.33.35 品類活動時費率

- 平台規則 `categoryFees[]` 每筆新增選填 `activityValue`（字串，0 以上、最多 4 位小數，同 `value` 驗證；`null`／空字串／省略＝不存）。計算方式、`minimum`／`maximum` 與 `value` 共用。
- 毛利回應的 `categoryFee` 原樣帶出 `activityValue`。`basic`／`basicShipping`／`basicTiers`／`couponOnlyBasic` 用 `value`；`activity`／`shipping`／`tiers`／`couponOnly` 在有 `activityValue` 時改用它，否則仍用 `value`。
- 舊規則沒有此欄＝沒填，結果與 V0.33.34 相同。沒有新 API、沒有 migration。

## V0.33.34 人事法規修改提案

- `GET /api/business/hr/settings/legal-proposals`：提案清單（待確認在前，最多 100 筆；每筆含 `changes[]`（附假別名稱）、`lawName`／`lawUrl`、`status`、`decidedBy`、`decidedByName`、`decisionNote`）。`POST /api/business/hr/settings/legal-proposals/{id}/confirm`：重新驗證白名單與 `from`，成功回 `{applied:n}`；`from` 已變回 409；內容違反白名單 422；已處理 409。`POST …/{id}/reject` body `{note}`（必填，≤500 字）。
- 權限：SUPER_ADMIN，或 `checkModuleAccess(HR_LEGAL_CONFIRM)` 通過者；其餘 403。`GET /settings/legal-updates` 對持有人唯讀開放。
- 新模組 `HR_LEGAL_CONFIRM`（人事－法規更新確認，route:null、無前置權限，SUPER_ADMIN 隱含擁有）；`/api/hub/reminders`、`/summary` 多 `counts.legalProposals` 與 `kind:"legalProposal"`。

### 門市訂購加入叫貨單 (V0.34.3)

Module `STORE_CUSTOMER_ORDERS` **and** `ORDERING` (403 `ACCESS_DENIED` without the latter). `GET /api/business/store/orders/:id/ordering-links` → `{lines:[{lineId,linked,sourceName,orderingOrderId,sent}]}`. `POST /api/business/store/orders/:id/ordering` body `{requestKey,expectedVersion,sourceId,lineIds}`: only a 訂購 (REGISTERED) order; active source; lines not yet linked. In one D1 batch (guarded by the 門市訂購 version and the draft version) it adds the lines to the source's current draft (pickDraft; created if none): a non-closed line with the same `item_code` (or same name when the store line has no 品號) gets the quantity added and 「客人 數量」 appended to its note with 「、」, otherwise a new line is inserted; the merged note must stay <= 300 characters (422 otherwise, nothing written). The 門市訂購 version is not bumped; a `加入叫貨單` event is written to its history. Replaying the same `requestKey` returns the order unchanged. `POST /api/business/ordering/orders/:id/send` additionally advances every 門市訂購 whose lines are ALL linked to sent 叫貨單 (still REGISTERED) to ORDERED / callResult ORDERED with 叫貨日 = latest Taipei sent date, version+1, event `自動登記叫貨` 「叫貨單送出，自動登記已叫貨」, in the same batch; voiding a draft drops its links.

`DELETE /api/business/store/orders/:id/ordering/:storeLineId` body `{requestKey,expectedVersion}` (same two grants): only while the linked 叫貨單 is a DRAFT (409 once sent). In one guarded batch it subtracts the linked quantity from the 叫貨 line (deletes the line when nothing is left), removes that customer's 「客人 數量」 segment from the note, deletes the link, bumps the draft version and writes `移除叫貨單` to the 門市訂購 history; the line can then be added again.

### Stocktake manual records (V0.33.54)

`GET /api/business/store/stocktake/records?before=` merges ERP-archived records and hand-entered ones, newest 盤點日期 first (10 per page; cursor `date|id` for ERP rows, `date|M|id` for manual rows). Every row carries `source` (`ERP`|`MANUAL`); ERP and manual ids are separate spaces. Manual rows add `manual:{content,firstPerson,recountPerson,note,createdName,createdAt,updatedAt,canManage}`. `POST /records/manual`, `PUT|DELETE /records/manual/:id` (module `STORE_STOCKTAKE`): body `{recordDate (required YYYY-MM-DD), content (required, <=2000), sheetNo (<=40), firstPerson (<=40), recountPerson (<=40), note (<=500)}`; invalid input is 422 `STOCKTAKE_INVALID`, a missing row 404 `STOCKTAKE_NOT_FOUND`. Edit and delete are allowed for the creator or ADMIN/SUPER_ADMIN only (403 `ACCESS_DENIED`); ERP-archived records are read-only. Each write is one D1 batch with a `stocktake_record` audit event (`stocktake.manual_record_created|updated|deleted`).

### Application order (V0.33.52)

`GET|PUT /api/identity/admin/application-order` (`worker/http/application-order-routes.ts`): Workspace SUPER_ADMIN only (403 `ACCESS_DENIED` otherwise, enforced by the Worker). `PUT {order: string[]}` replaces the whole list (ids match `^[A-Z0-9_-]{2,64}$`, unique, at most 100, never the core App; else 400 `INVALID_APPLICATION_ORDER`) in one D1 batch with one `application_order.updated` audit event (before/after order); an unchanged list writes nothing. `GET /api/sso/applications` (sidebar 「工具」) returns Apps in this order, unlisted ones after it alphabetically by name. The 已登記的系統 table shows core first, the ordered web Apps (draggable, 上移／下移), then Apps without 登入回跳網址 alphabetically and fixed. CYID is not changed.

### Item photos (V0.33.47)

需 CYID session 及 ITEMS 模組權限（401／403），商品不存在 404。清單也附在 `GET /api/business/items/:id` 的 `photos`（V0.35.9，商品頁用這個）；`GET /api/business/items/:id/photos` → `{photos:[{id,position,width,height,bytes,createdAt,createdByName}]}`；`GET …/photos/:fileId` 與 `…/photos/:fileId/thumb` 回 `image/jpeg`（`cache-control: private, max-age=3600`）。`PUT …/photos`（multipart）：`manifest`＝`{previous:[fileId…], slots:[{id}|{upload:"u0"}]}`（最多 3 個，順序即位置，第 1 個為封面），上傳欄位 `u0` 與 `u0-thumb` 為 JPEG（照片長邊 ≤1080、≤3 MB；縮圖長邊 ≤320、≤400 KB）。`previous` 必須等於目前的 id 順序，否則 409「照片已被修改」；超過 3 張、非 JPEG、檔案過大 400／413；沒有任何變更時不寫稽核。回 `{photos}`。未綁定 `ITEM_FILES` 回 503。

### WorkLog return and log types (V0.34.11)

`POST /api/business/worklogs/:workLogId/return` body `{expectedRevision, reason}` (module `WORKLOGS`, ADMIN / SUPER_ADMIN, never the owner): `pending_review` → `created`; `reason` is required (≤1000, 422 otherwise), stale revision 409. Detail adds `returnReason`, `returnedAt`, `returnedByName` (cleared by the next submit); list and detail add `typeName` (null when `typeCode` is not in the list). Configuration adds `types` (active only unless `includeInactive` by an administrator). Create/update reject (422 `typeCode`) a value that is not an active type while any type is active, except an unchanged stored value. Settings: `POST /api/admin/settings/worklog-types` `{code,name,sortOrder?}` and `PATCH /api/admin/settings/worklog-types/:id` `{name,sortOrder,isActive,expectedUpdatedAt}` (ADMIN / SUPER_ADMIN, table `work_log_types`); the settings snapshot adds `workLogTypes`.

### WorkLog multiple platforms and platform colour (V0.34.13)

Entries in create/update take `platformIds: number[]` (0–10, no duplicates); `platformId` is read only when `platformIds` is absent (older pages). A platform must exist and be active, except one already saved on the same WorkLog (422 `entries.N.platformIds`). Detail entries return `platformIds` (stored order, table `work_log_entry_platforms`) and the deprecated `platformId` (first one or null). Configuration platforms and the settings `workLogPlatforms` add `color` (`#rrggbb` or null). `POST /api/admin/settings/worklog-platforms` accepts `color`; `PATCH …/:id` accepts `color` (omitted = unchanged, null = none).

Settings creates may omit `code` (lookups, work-log types/categories/platforms): the server generates it and it never changes. An omitted `sortOrder` means last on create and unchanged on update. The `…/order` routes above take every row id in display order (409 stale list, 422 malformed).

## V0.34.41 完整清單（商品、客戶）

權限與各模組的 `GET` 相同；`{kind}` 為 `items` 或 `customers`。

| 路徑 | 用途 |
|---|---|
| `GET /api/business/{kind}/list` | 打開時：`version`、`parts`（段數）、`at`（伺服器時間）、`changes`（清單做好之後有變動的列）；沒有清單或變動超過 200 筆時先重做 |
| `GET /api/business/{kind}/list?since={at}` | 之後的檢查：只回 `changes` 與新的 `at`；`since` 一律用伺服器上次給的 `at`，格式不符回 422 |
| `GET /api/business/{kind}/list/parts/{n}?version=` | 第 n 段；版本已被取代時回 409 `LIST_VERSION_CHANGED`，畫面重新拿一次 |

伺服器比對變動時往前多抓 5 分鐘，避免寫入時間早於上次檢查的列被漏掉。`GET /api/business/items/lookups?listOptions=0` 不計算分類與使用中的標籤（改由清單算出）。原本的 `GET /api/business/{kind}` 搜尋保留，供清單載入失敗時與其他畫面使用。

## V0.35.13 左邊目錄順序

- `GET /api/navigation-order`：登入者自己的「業務模組」順序 `{ keys: string[] }`，沒設過為空陣列。
- `PUT /api/navigation-order`：`{ keys }`，最多 40 個不重複的模組鍵；整份取代。只存本人的，不需要模組權限，也不給任何權限，不記異動。

#!/usr/bin/env python3
"""Validate protected business HTTP route boundaries across all CY Web modules."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read(path: str) -> str:
    target = ROOT / path
    if not target.is_file():
        raise AssertionError(f"missing required file: {path}")
    return target.read_text(encoding="utf-8")


def assert_guard_before_service(source: str, handler: str, module: str, service: str) -> None:
    start = source.find(f"async function {handler}")
    if start < 0:
        raise AssertionError(f"missing route handler: {handler}")
    next_handler = source.find("\nasync function ", start + 1)
    block = source[start:next_handler if next_handler >= 0 else len(source)]
    guard = block.find(f'requireBusinessModule(request, env, requestId, "{module}")')
    service_pos = block.find(f"new {service}(env.DB")
    if guard < 0:
        raise AssertionError(f"{handler} does not require {module} Module Access")
    if service_pos < 0:
        raise AssertionError(f"{handler} does not call {service}")
    if guard > service_pos:
        raise AssertionError(f"{handler} touches the business service before authorization")


def main() -> int:
    routes = read("worker/http/business-api-routes.ts")
    phase2 = read("worker/http/business-api-phase2-routes.ts")
    lookup_contract = read("shared/business-lookups.ts")
    lookup_service = read("worker/reference/business-lookup-service.ts")
    index = read("worker/index.ts")
    api_doc = read("docs/architecture/API_CONTRACT.md")

    assert_guard_before_service(routes, "handleCustomers", "CUSTOMERS", "CustomerService")
    assert_guard_before_service(routes, "handleCustomers", "CUSTOMERS", "CustomerRelatedService")
    assert_guard_before_service(routes, "handleCustomers", "CUSTOMERS", "BusinessLookupService")
    assert_guard_before_service(routes, "handleItems", "ITEMS", "ItemService")
    assert_guard_before_service(routes, "handleItems", "ITEMS", "BusinessLookupService")
    assert_guard_before_service(routes, "handleDefects", "DEFECTS", "DefectService")
    assert_guard_before_service(routes, "handleDefects", "DEFECTS", "BusinessLookupService")
    assert_guard_before_service(phase2, "handleOutsourcing", "OUTSOURCING", "ContractorService")
    assert_guard_before_service(phase2, "handleOutsourcing", "OUTSOURCING", "BusinessLookupService")
    assert_guard_before_service(phase2, "handleWorkLogs", "WORKLOGS", "WorkLogService")

    for token in (
        "requireModuleAccess",
        "knownBusinessFailure",
        "FieldValidationError",
        "CustomerServiceError",
        "CustomerRelatedServiceError",
        "CustomerRelatedService",
        "BusinessLookupService",
        "ItemServiceError",
        "DefectServiceError",
        "actorMemberId: guarded.gate.member.id",
        "allowAdministrativeDelete: isWorkspaceAdmin",
    ):
        if token not in routes:
            raise AssertionError(f"phase 1 business HTTP boundary missing: {token}")

    for token in (
        "CustomerModuleLookups",
        "CustomerItemOption",
        "DefectModuleLookups",
        "OutsourcingModuleLookups",
        "ItemModuleLookups",
        "BusinessActorRef",
    ):
        if token not in lookup_contract:
            raise AssertionError(f"business lookup contract missing: {token}")

    for token in (
        "customerLookups",
        "customerItemOptions",
        "defectLookups",
        "outsourcingLookups",
        "itemLookups",
        "FROM departments",
        "FROM customer_categories",
        "FROM customer_statuses",
        "FROM regions",
        "FROM item_categories",
    ):
        if token not in lookup_service:
            raise AssertionError(f"business lookup service missing: {token}")

    for forbidden in ("app_tags", "work_log_scoring", "work_log_categories", "work_log_platforms", "work_log_types"):
        if forbidden in lookup_service:
            raise AssertionError(f"business lookup service exposes unrelated settings source: {forbidden}")

    for token in (
        "requireModuleAccess",
        "knownFailure",
        "BusinessLookupService",
        "ContractorServiceError",
        "BomServiceError",
        "OutsourcingFlowService",
        "WorkLogServiceError",
        "actorMemberId: guarded.gate.member.id",
        "allowReview: admin",
        "allowCrossEmployeeRead: admin",
        'new WorkLogService(env.DB)',
        'service.review(workLogId, body, context)',
        'worklog_scoring',
    ):
        if token not in phase2:
            raise AssertionError(f"phase 2 business HTTP boundary missing: {token}")

    for endpoint in (
        "/api/business/customers",
        "/api/business/customers/lookups",
        "/api/business/items",
        "/api/business/items/lookups",
        "/api/business/defects",
        "/api/business/defects/lookups",
    ):
        if endpoint not in routes:
            raise AssertionError(f"phase 1 business HTTP route missing: {endpoint}")
        if endpoint not in api_doc:
            raise AssertionError(f"API contract missing business route: {endpoint}")

    for endpoint in (
        "/api/business/customers/:customerId/number",
        "/api/business/customers/:customerId/visits",
        "/api/business/customers/:customerId/frequent-items",
        "/api/business/customers/:customerId/quotes",
    ):
        if endpoint not in api_doc:
            raise AssertionError(f"API contract missing parameterized Customer route: {endpoint}")

    for endpoint in (
        "/api/business/outsourcing/lookups",
        "/api/business/outsourcing/contractors",
        "/api/business/outsourcing/boms",
        "/api/business/outsourcing/stock",
        "/api/business/outsourcing/orders",
        "/api/business/worklogs",
    ):
        if endpoint not in phase2:
            raise AssertionError(f"phase 2 business HTTP route missing: {endpoint}")
        if endpoint not in api_doc:
            raise AssertionError(f"API contract missing phase 2 business route: {endpoint}")

    for action in (
        "lookups",
        "item-options",
        "tax-id-check",
        "visits",
        "frequent-items",
        "quotes",
        "correct",
        "number-history",
        "start-processing",
        "invalidate",
    ):
        if action not in routes:
            raise AssertionError(f"phase 1 business action route missing: {action}")

    for action in (
        "issues",
        "inspections",
        "stock-ins",
        "statements",
        "confirm",
        "payments",
        "submit",
        "review",
        "cancel-review",
    ):
        if action not in phase2:
            raise AssertionError(f"phase 2 business action route missing: {action}")

    # 銷售工單（V0.36.0）有自己的路由檔：工單與出貨作業各自要權限。
    sales = (ROOT / "worker/http/sales-order-routes.ts").read_text(encoding="utf-8")
    for token in ('"/api/business/orders"', '"ORDERS"', '"ORDERS_SHIPPING"', "requireIdentity", "checkModuleAccess"):
        if token not in sales:
            raise AssertionError(f"sales order HTTP boundary missing: {token}")
    for endpoint in ("/api/business/orders", "/api/business/orders/desk", "/api/business/orders/batch", "/api/business/orders/settings"):
        if endpoint not in api_doc:
            raise AssertionError(f"API contract missing sales order route: {endpoint}")
    if "handleSalesOrderRoute" not in index:
        raise AssertionError("Worker index does not route sales orders")
    if "handleBusinessApiRoute" not in index:
        raise AssertionError("Worker index does not route protected business API phase 1")
    if "handleBusinessApiPhase2Route" not in index:
        raise AssertionError("Worker index does not route protected business API phase 2")

    if "navigation" in api_doc.lower() and "server-side" not in api_doc.lower():
        raise AssertionError("API contract must keep browser navigation separate from authorization")

    print("PASS protected Customer / Item / Defect / Order / Outsourcing / WorkLog HTTP API boundary")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"FAIL protected business HTTP API validation: {exc}", file=sys.stderr)
        raise

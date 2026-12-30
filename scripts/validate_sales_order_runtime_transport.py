#!/usr/bin/env python3
"""Validate that the Sales Work Order React route is Worker/D1 authoritative."""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODULE = "src/runtime/modules/sales/"


def read(path: str) -> str:
    target = ROOT / path
    if not target.is_file():
        raise AssertionError(f"missing required file: {path}")
    return target.read_text(encoding="utf-8")


def main() -> int:
    try:
        app, client, route = read("src/App.tsx"), read("src/runtime/api/sales-order-client.ts"), read("worker/http/sales-order-routes.ts")
        pages = "\n".join(path.read_text(encoding="utf-8") for path in sorted((ROOT / MODULE).glob("*.ts*")))
        if 'route === "orders"' not in app or "<SalesOrderPage" not in app:
            raise AssertionError("App does not route ORDERS to the Sales Order page")
        for forbidden in ("useLocalDatabase", "mutateLocalDatabase", "../local-database", "localStorage", "nextLocalId"):
            if forbidden in pages:
                raise AssertionError(f"Sales Order page depends on browser-local authority: {forbidden}")
        for token in ("searchSalesOrders", "loadSalesOrder", "createSalesOrder", "updateSalesOrder", "actOnSalesOrder", "batchSalesOrders", "loadSalesOrderDesk", "saveSalesOrderSettings"):
            if token not in pages or token not in client:
                raise AssertionError(f"Sales Order runtime operation missing: {token}")
        for token in ('"/api/business/orders"', "requestKey", "revision"):
            if token not in client:
                raise AssertionError(f"Sales Order client contract missing: {token}")
        for token in ("requireIdentity", 'checkModuleAccess(db, gate.principal, "ORDERS")', 'checkModuleAccess(db, gate.principal, "ORDERS_SHIPPING")', "if (!orders.allowed) return denied()", "if (!who.shipping) return denied()"):
            if token not in route:
                raise AssertionError(f"Sales Order server access boundary missing: {token}")
    except AssertionError as exc:
        print(f"FAIL Sales Work Order runtime transport validation: {exc}", file=sys.stderr)
        return 1
    print("PASS Sales Work Order React route uses Worker API -> D1 with no browser-local fallback")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

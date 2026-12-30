#!/usr/bin/env python3
"""Structural checks for the 銷售工單 (V0.36.0) schema and its shared rules."""
from __future__ import annotations

import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read(path: str) -> str:
    target = ROOT / path
    if not target.is_file():
        raise AssertionError(f"missing required file: {path}")
    return target.read_text(encoding="utf-8")


def need(text: str, tokens: tuple[str, ...], label: str) -> None:
    for token in tokens:
        if token not in text:
            raise AssertionError(f"{label} missing: {token}")


def validate_source() -> None:
    need(read("shared/sales-work-order.ts"), ("SALES_ORDER_STATUSES", "SALES_ORDER_STEPS", "salesOrderProgress", "salesOrderActions", "lineDifferences", "pricesApplied", "SALES_ORDER_CONTENT_DAYS = 10"), "shared rules")
    orders = read("worker/sales-order/orders.ts")
    need(orders, ("nextEntityIdSql", "AND revision=?", "erp_query_id IS NULL", "ON CONFLICT(request_key) DO NOTHING", "salesOrderActions", "AuditService"), "order service")
    if "DELETE FROM sales_work_orders" in orders:
        raise AssertionError("sales work orders are never deleted")
    need(read("worker/sales-order/erp-read.ts"), ("settleErpRead", "clearFinishedContent", "lines_json=NULL"), "ERP read-back")
    need(read("docs/architecture/SALES_WORK_ORDER_MODULE_CONTRACT.md"), ("ORDERS_SHIPPING", "0133_sales_orders_v2", "待核價", "10 天"), "module contract")


def validate_schema() -> None:
    conn = sqlite3.connect(":memory:")
    for path in sorted((ROOT / "migrations").glob("*.sql")):
        conn.executescript(path.read_text(encoding="utf-8"))
    conn.execute("PRAGMA foreign_keys = ON")
    now = "2026-12-30T00:00:00Z"
    conn.execute("INSERT INTO app_members(id,identity_employee_id,employee_no,created_at,updated_at) VALUES(1,'emp-1','E001',?,?)", (now, now))
    conn.execute("INSERT INTO customers(id,customer_no,short_name,created_at,updated_at) VALUES(1,'C001','示範診所',?,?)", (now, now))

    def insert(key: str, status: str, erp_no: str | None = None, finished: str | None = None) -> None:
        conn.execute("""INSERT INTO sales_work_orders(request_key,customer_id,customer_no,customer_name,owner_member_id,invoice_kind,status_code,erp_no,stages_json,finished_at,created_at,created_by,updated_at)
            VALUES(?,1,'C001','示範診所',1,'GENERAL',?,?,'[]',?,?,1,?)""", (key, status, erp_no, finished, now, now))

    def refused(message: str, *values: str | None) -> None:
        try:
            insert(*values)  # type: ignore[arg-type]
        except sqlite3.IntegrityError:
            return
        raise AssertionError(message)

    insert("request-1", "printing", "230X-1")
    refused("same request key accepted twice", "request-1", "waiting")
    refused("one ERP number linked to two open orders", "request-2", "printing", "230X-1")
    refused("unknown status accepted", "request-3", "unknown")
    refused("finished status without finish time", "request-4", "shipped")
    insert("request-5", "voided", "230X-1", now)
    conn.close()


def main() -> int:
    try:
        validate_source()
        validate_schema()
    except (AssertionError, sqlite3.Error) as exc:
        print(f"FAIL sales work order foundation: {exc}", file=sys.stderr)
        return 1
    print("PASS sales work order source and schema contracts")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

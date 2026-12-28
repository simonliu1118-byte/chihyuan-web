-- V0.34.43 叫貨的廠商就是 ERP 供應商（使用者 2026-12-28）：一家供應商最多一個叫貨廠商。
-- 名稱、付款條件、備註都由供應商來；公司內部來源為空。
ALTER TABLE ordering_sources ADD COLUMN supplier_id INTEGER REFERENCES suppliers(id) ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE UNIQUE INDEX idx_ordering_sources_supplier ON ordering_sources(supplier_id) WHERE supplier_id IS NOT NULL;

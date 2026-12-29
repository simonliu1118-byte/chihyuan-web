-- V0.35.8 收款對帳（使用者 2026-12-30）：會計從 ERP 未收款勾結帳單，隔天還沒沖掉就提醒。
-- bills_json 是對帳當時勾的結帳單與未收金額；difference_as 是溢收、少收的處理方式，OPEN＝還沒決定。
ALTER TABLE finance_receipt_notices ADD COLUMN bills_json TEXT CHECK (bills_json IS NULL OR json_valid(bills_json));
ALTER TABLE finance_receipt_notices ADD COLUMN difference_as TEXT CHECK (difference_as IS NULL OR difference_as IN ('OPEN','CREDIT','REFUND','PARTIAL','DEDUCT'));
-- WAIT＝等下一次未收款更新；OVERDUE＝更新後還在未收款。沖掉就清成 NULL。
ALTER TABLE finance_receipt_notices ADD COLUMN erp_check TEXT CHECK (erp_check IS NULL OR erp_check IN ('WAIT','OVERDUE'));
ALTER TABLE finance_receipt_notices ADD COLUMN erp_left REAL;
CREATE INDEX idx_finance_receipts_erp_check ON finance_receipt_notices(erp_check) WHERE erp_check IS NOT NULL;
CREATE INDEX idx_finance_receipts_difference ON finance_receipt_notices(id) WHERE difference_as = 'OPEN';

-- 往來紀錄多一種動作 difference（處理差額），重建 CHECK，保留既有紀錄。
CREATE TABLE finance_receipt_events_next (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  notice_id INTEGER NOT NULL REFERENCES finance_receipt_notices(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('create','edit','remind','reply','reconcile','difference','clear','bounce','represent','close','undo','withdraw')),
  status_to TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 500),
  member_id INTEGER REFERENCES app_members(id),
  occurred_at TEXT NOT NULL
);
INSERT INTO finance_receipt_events_next SELECT id,notice_id,action,status_to,body,member_id,occurred_at FROM finance_receipt_events;
DROP TABLE finance_receipt_events;
ALTER TABLE finance_receipt_events_next RENAME TO finance_receipt_events;
CREATE INDEX idx_finance_receipt_events_notice ON finance_receipt_events(notice_id, id);

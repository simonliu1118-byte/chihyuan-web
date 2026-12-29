-- V0.35.5 跳票處理（使用者 2026-12-29）：同一張票可以重新提示；換票、改匯款、改現金會開一筆新通知，用 replaces_id 連回原票。
ALTER TABLE finance_receipt_notices ADD COLUMN bounce_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE finance_receipt_notices ADD COLUMN replaces_id INTEGER REFERENCES finance_receipt_notices(id) ON DELETE SET NULL;
UPDATE finance_receipt_notices SET bounce_count=1 WHERE status IN ('BOUNCED','CLOSED');
-- 一張跳票同時只有一筆有效的補收通知。
CREATE UNIQUE INDEX idx_finance_receipts_replaces ON finance_receipt_notices(replaces_id)
  WHERE replaces_id IS NOT NULL AND status <> 'WITHDRAWN';

-- 往來紀錄多一種動作 represent（重新提示），重建 CHECK，保留既有紀錄。
CREATE TABLE finance_receipt_events_next (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  notice_id INTEGER NOT NULL REFERENCES finance_receipt_notices(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('create','edit','remind','reply','reconcile','clear','bounce','represent','close','undo','withdraw')),
  status_to TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 500),
  member_id INTEGER REFERENCES app_members(id),
  occurred_at TEXT NOT NULL
);
INSERT INTO finance_receipt_events_next SELECT id,notice_id,action,status_to,body,member_id,occurred_at FROM finance_receipt_events;
DROP TABLE finance_receipt_events;
ALTER TABLE finance_receipt_events_next RENAME TO finance_receipt_events;
CREATE INDEX idx_finance_receipt_events_notice ON finance_receipt_events(notice_id, id);

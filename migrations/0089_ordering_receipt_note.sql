-- 到貨備註: optional free text (API limit 200 characters) on each ordering receipt; existing receipts get ''.
ALTER TABLE ordering_receipts ADD COLUMN note TEXT NOT NULL DEFAULT '';

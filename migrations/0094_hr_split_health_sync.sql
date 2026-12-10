-- Keep existing check timestamps, versions and leases when adding an independent supplement source.
ALTER TABLE hr_payroll_sync_state RENAME TO hr_payroll_sync_state_before_split;
CREATE TABLE hr_payroll_sync_state (
 kind TEXT PRIMARY KEY CHECK(kind IN('labor','pension','health','tax','health_supplement')),
 checked_at TEXT NOT NULL,success_at TEXT,error TEXT NOT NULL DEFAULT '',blocking INTEGER NOT NULL DEFAULT 0 CHECK(blocking IN(0,1)),
 lease_until TEXT,revision INTEGER NOT NULL DEFAULT 1
);
INSERT INTO hr_payroll_sync_state SELECT kind,checked_at,success_at,error,blocking,lease_until,revision FROM hr_payroll_sync_state_before_split;
DROP TABLE hr_payroll_sync_state_before_split;

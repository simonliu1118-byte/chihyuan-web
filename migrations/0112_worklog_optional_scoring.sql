-- Existing logs used mandatory scoring. New inserts copy the member preference.
ALTER TABLE app_members ADD COLUMN worklog_scoring INTEGER NOT NULL DEFAULT 0 CHECK(worklog_scoring IN (0,1));
ALTER TABLE work_logs ADD COLUMN scoring_enabled INTEGER NOT NULL DEFAULT 1 CHECK(scoring_enabled IN (0,1));
ALTER TABLE work_logs ADD COLUMN return_reason TEXT;
ALTER TABLE work_log_entries ADD COLUMN note TEXT;

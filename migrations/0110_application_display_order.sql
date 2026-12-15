-- V0.33.52: the order of the registered web Apps in the sidebar 「工具」 group, set by drag in
-- 帳號與權限 → 系統與安全 → 已登記的系統. CYID is not changed; CY Web keeps only an ordered list of App ids.
-- An App missing from this table (newly registered) is shown after the ordered ones, alphabetically.
-- A save replaces the whole list in one D1 batch together with its audit event.
CREATE TABLE application_display_order (
 application_id TEXT PRIMARY KEY CHECK(length(application_id) BETWEEN 2 AND 64),
 position INTEGER NOT NULL UNIQUE CHECK(position BETWEEN 1 AND 100),
 updated_at TEXT NOT NULL,
 updated_by INTEGER NOT NULL
);

-- V0.33.34 人事法規修改提案（使用者 2026-12-14）：人事法規有修正時，由 AI（Claude）核對後「提案」修改設定值，
-- 超級管理員或有「人事－法規更新確認」權限的人只按「確認套用」或「退回」，不自己輸入法定數值。
-- changes_json 是白名單變更陣列：[{"target":"leave_type","code":"婚","field":"quota_days","from":8,"to":14}]；
-- 白名單（只有假別的額度、期間、事件額度選項、法定依據文字）由程式強制，不在資料庫。decided_by 是 app_members.id。
CREATE TABLE hr_legal_change_proposals (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 law_key TEXT CHECK(law_key IS NULL OR law_key GLOB 'law:*'),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
 summary TEXT NOT NULL CHECK(length(summary) BETWEEN 1 AND 2000),
 legal_source TEXT NOT NULL CHECK(length(legal_source) BETWEEN 1 AND 1000),
 changes_json TEXT NOT NULL CHECK(json_valid(changes_json) AND json_type(changes_json)='array'),
 proposed_by TEXT NOT NULL CHECK(length(proposed_by) BETWEEN 1 AND 60),
 proposed_at TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','applied','rejected')),
 decided_by INTEGER,
 decided_at TEXT,
 decision_note TEXT CHECK(decision_note IS NULL OR length(decision_note)<=500)
);
CREATE INDEX idx_hr_legal_proposals_status ON hr_legal_change_proposals(status,proposed_at);

-- 新增可授權的模組「人事－法規更新確認」（HR_LEGAL_CONFIRM）：重建 module_code CHECK，保留既有授權。
ALTER TABLE app_member_module_access RENAME TO app_member_module_access_before_legal_confirm;
CREATE TABLE app_member_module_access (
 member_id INTEGER NOT NULL,
 module_code TEXT NOT NULL CHECK(module_code IN (
 'CUSTOMERS','ITEMS','ITEMS_COST_MARGIN','ITEMS_NAME_TAG_NOTICE','DEFECTS','ORDERS','OUTSOURCING','WORKLOGS',
 'ERP_ITEM_QUERY','ERP_CUSTOMER_QUERY','ERP_RECEIVABLE_QUERY','ERP_ITEM_COST',
 'ERP_SUPPLIER_QUERY','ERP_RESTOCK_ASSIST','ORDERING','ORDERING_CN_PURCHASE','STORE_CUSTOMER_ORDERS',
 'STORE_STOCKTAKE','STORE_MONTHLY_TODOS','STORE_REPAIRS','BOT_CENTER',
 'ANNOUNCEMENT_PUBLISH','PERSONAL_NOTICE_SEND','HR_LEGAL_CONFIRM')),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN(0,1)),
 updated_at TEXT NOT NULL,
 updated_by INTEGER,
 PRIMARY KEY(member_id,module_code),
 FOREIGN KEY(member_id) REFERENCES app_members(id) ON DELETE CASCADE,
 FOREIGN KEY(updated_by) REFERENCES app_members(id) ON DELETE RESTRICT
);
INSERT INTO app_member_module_access SELECT * FROM app_member_module_access_before_legal_confirm;
DROP TABLE app_member_module_access_before_legal_confirm;
CREATE INDEX idx_app_member_module_access_enabled ON app_member_module_access(member_id,enabled,module_code);

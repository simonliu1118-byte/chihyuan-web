-- V0.33.45: 待施行的法規修正。法律已公布但「施行日期由行政院定之」時，新規定先寫在程式裡，
-- 施行日期留空（NULL＝照舊規定）；超級管理員在人事法規頁填上施行日期後才生效。
CREATE TABLE hr_legal_schedules (
 key TEXT PRIMARY KEY CHECK(length(key) BETWEEN 1 AND 60),
 law_key TEXT NOT NULL CHECK(law_key GLOB 'law:*'),
 effective_date TEXT CHECK(effective_date IS NULL OR effective_date GLOB '[12][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
 updated_at TEXT,
 updated_by INTEGER
);
INSERT INTO hr_legal_schedules(key,law_key,effective_date) VALUES('gender-equality-2026','law:gender',NULL);
-- 性別平等工作法第 16 條之 1 育兒假：施行日期空著時假單不可選；不給薪、不影響全勤。
INSERT INTO hr_leave_types(code,name,sort_order,is_statutory,is_active,quota_days,quota_period,pay_ratio,legal_basis,updated_at)
VALUES('育','育兒假',19,1,1,60,'event',0,'性別平等工作法第16條之1（115/12/02 修正，施行日期由行政院定之）',CURRENT_TIMESTAMP);

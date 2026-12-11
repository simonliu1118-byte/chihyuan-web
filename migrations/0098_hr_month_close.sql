-- 人事月結：門市＋月份一列即代表已月結；解除月結時刪除該列並寫稽核紀錄。
-- 月結後，該門市員工在該月的班表、出勤、請假、加班補休不可再異動；確認薪資須先月結。
CREATE TABLE hr_month_closes (
 store_id INTEGER NOT NULL REFERENCES hr_stores(id),
 month TEXT NOT NULL CHECK(length(month)=7),
 closed_at TEXT NOT NULL,
 closed_by INTEGER NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY(store_id,month)
);

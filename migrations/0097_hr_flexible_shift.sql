-- 彈性班別：店長、業務等沒有固定上下班時間的人，每天算一個 8 小時正常工作日，不依打卡判斷遲到、早退、曠職、缺卡或加班。
-- start_time／end_time 為 NOT NULL，因此彈性班別存名義值 09:00–18:00（休息 12:00–13:00），程式不會使用。
ALTER TABLE hr_shift_types ADD COLUMN is_flexible INTEGER NOT NULL DEFAULT 0 CHECK(is_flexible IN(0,1));
INSERT INTO hr_shift_types(code,name,start_time,end_time,break_start,break_end,normal_minutes,sort_order,is_active,is_flexible,updated_at)
VALUES('彈','彈性','09:00','18:00','12:00','13:00',480,(SELECT COALESCE(MAX(sort_order),0)+1 FROM hr_shift_types),1,1,CURRENT_TIMESTAMP);
-- 支援門市：非店長／門市的人員在班別日勾選後，該日計入每日門市人力。
ALTER TABLE hr_schedule_days ADD COLUMN store_support INTEGER NOT NULL DEFAULT 0 CHECK(store_support IN(0,1));

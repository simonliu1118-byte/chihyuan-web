-- V0.33.33: the first fetch of a law is a baseline, not a review item. Rows whose revision is older than
-- 2026-06-20 were first-time baselines of the 2026-12-14 run; clear their 待核對 flag. Rows revised after
-- 2026-06-20 (real recent amendments) stay flagged. Data only; no schema change.
UPDATE hr_official_update_state SET review_required=0
WHERE key LIKE 'law:%' AND revision<>'' AND revision<'2026-06-20' AND review_required=1;

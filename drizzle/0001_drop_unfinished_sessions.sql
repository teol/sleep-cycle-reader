-- Unfinished sessions are no longer imported; remove those stored by earlier versions.
-- Keep this condition in step with isUnfinished() in server/import.ts.
DELETE FROM `sleep_nights` WHERE `in_bed` = 0 AND `wake_time` <= `bedtime`;

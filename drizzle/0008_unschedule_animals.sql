-- The plan-ahead schedule was replaced by live cooking runs; animals waiting in it are prepared again.
UPDATE "animals" SET "status" = 'prepared' WHERE "status" = 'scheduled';

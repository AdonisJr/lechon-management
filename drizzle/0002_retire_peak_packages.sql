-- Seasons are gone: one set of packages all year, edited when prices change.
-- Peak packages stop being offered; they stay in the table because past bookings point to them.
UPDATE "packages" SET "active" = false WHERE "season" = 'peak';

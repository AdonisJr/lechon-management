-- Custom SQL migration file, put your code below! --
-- LABOR on a whole pig is priced from its kilos (the rates are in Settings). Other products keep their packages.
UPDATE "products" SET "labor_by_weight" = true WHERE lower("name") = 'whole pig';

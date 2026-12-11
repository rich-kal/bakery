-- Zpřísnění schématu po review PR #22 (issue #25). Původní migraci 20261211084219_domain_model
-- neměníme, už je aplikovaná. Prisma NOT NULL u `Int[]` ani CHECK ve schématu neumí, proto ručně;
-- `prisma migrate diff` je ignoruje, takže drift nevzniká.

-- Dny v týdnu: NULL by obešel CHECK `<@ ARRAY[1..7]`. Existující NULL převedeme na prázdné pole.
UPDATE "Product" SET "bakeDays" = '{}' WHERE "bakeDays" IS NULL;
ALTER TABLE "Product" ALTER COLUMN "bakeDays" SET DEFAULT ARRAY[]::INTEGER[];
ALTER TABLE "Product" ALTER COLUMN "bakeDays" SET NOT NULL;

UPDATE "Settings" SET "openDays" = '{}' WHERE "openDays" IS NULL;
ALTER TABLE "Settings" ALTER COLUMN "openDays" SET DEFAULT ARRAY[]::INTEGER[];
ALTER TABLE "Settings" ALTER COLUMN "openDays" SET NOT NULL;

-- Telefon normalizovaný jako `normalizePhone()` (src/common/phone.ts): +420 a 9 číslic, nezačíná 0 ani 1.
-- Selže, pokud v DB už je nenormalizované číslo; to je záměr (data opravit, ne obejít).
ALTER TABLE "Order" ADD CONSTRAINT "Order_phone_check" CHECK ("phone" ~ '^\+420[2-9][0-9]{8}$');

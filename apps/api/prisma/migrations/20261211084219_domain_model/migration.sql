-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('NEW', 'PICKED_UP', 'NO_SHOW', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OrderSource" AS ENUM ('WEB', 'PHONE', 'COUNTER');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('OWNER', 'STAFF');

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "priceHalere" INTEGER NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'ks',
    "bakeDays" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
    "dailyLimit" INTEGER,
    "bufferPcs" INTEGER NOT NULL DEFAULT 0,
    "bufferPct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "pickupDate" DATE NOT NULL,
    "pickupSlot" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "note" TEXT,
    "status" "OrderStatus" NOT NULL DEFAULT 'NEW',
    "source" "OrderSource" NOT NULL DEFAULT 'WEB',
    "cancelToken" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pickedUpAt" TIMESTAMP(3),

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "priceHalere" INTEGER NOT NULL,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "cutoffTime" TEXT NOT NULL DEFAULT '14:00',
    "daysAhead" INTEGER NOT NULL DEFAULT 7,
    "pickupSlots" TEXT[],
    "openDays" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
    "closingTime" TEXT NOT NULL DEFAULT '17:00',
    "bakeryName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "address" TEXT NOT NULL,

    CONSTRAINT "Settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClosedDay" (
    "date" DATE NOT NULL,
    "reason" TEXT,

    CONSTRAINT "ClosedDay_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "Role" NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Order_cancelToken_key" ON "Order"("cancelToken");

-- CreateIndex
CREATE INDEX "Order_pickupDate_status_idx" ON "Order"("pickupDate", "status");

-- CreateIndex
CREATE INDEX "Order_phone_idx" ON "Order"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Order_pickupDate_code_key" ON "Order"("pickupDate", "code");

-- CreateIndex
CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem"("orderId");

-- CreateIndex
CREATE INDEX "OrderItem_productId_idx" ON "OrderItem"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- CHECK omezení: Prisma je ve schématu neumí, proto ručně. `prisma migrate diff`
-- je ignoruje, takže drift nevzniká. Při změně sloupců zkontroluj i tato omezení.
-- ---------------------------------------------------------------------------

-- Peníze v haléřích nejsou záporné.
ALTER TABLE "Product" ADD CONSTRAINT "Product_priceHalere_check" CHECK ("priceHalere" >= 0);
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_priceHalere_check" CHECK ("priceHalere" >= 0);

-- Položka objednávky má aspoň jeden kus.
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_quantity_check" CHECK ("quantity" > 0);

-- Denní limit: null = bez limitu, jinak nezáporný.
ALTER TABLE "Product" ADD CONSTRAINT "Product_dailyLimit_check" CHECK ("dailyLimit" IS NULL OR "dailyLimit" >= 0);

-- Rezerva na pult: kusy nezáporné, podíl 0–1 (0.1 = 10 %).
ALTER TABLE "Product" ADD CONSTRAINT "Product_bufferPcs_check" CHECK ("bufferPcs" >= 0);
ALTER TABLE "Product" ADD CONSTRAINT "Product_bufferPct_check" CHECK ("bufferPct" BETWEEN 0 AND 1);

-- Dny v týdnu 1 = pondělí … 7 = neděle. Sloupce jsou NOT NULL (výše), jinak by NULL obešel `<@`.
ALTER TABLE "Product" ADD CONSTRAINT "Product_bakeDays_check" CHECK ("bakeDays" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]);
ALTER TABLE "Settings" ADD CONSTRAINT "Settings_openDays_check" CHECK ("openDays" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]);

-- Telefon normalizovaný jako `normalizePhone()` (src/common/phone.ts): +420 a 9 číslic, nezačíná 0 ani 1.
ALTER TABLE "Order" ADD CONSTRAINT "Order_phone_check" CHECK ("phone" ~ '^\+420[2-9][0-9]{8}$');

-- Nastavení je jediný řádek.
ALTER TABLE "Settings" ADD CONSTRAINT "Settings_singleton_check" CHECK ("id" = 1);

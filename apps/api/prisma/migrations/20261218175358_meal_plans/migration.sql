-- CreateEnum
CREATE TYPE "PlanType" AS ENUM ('weekly', 'monthly');

-- CreateEnum
CREATE TYPE "PlanMealStatus" AS ENUM ('scheduled', 'skipped', 'out_for_delivery', 'delivered', 'missed');

-- AlterTable
ALTER TABLE "kitchen_partners" ADD COLUMN     "offers_plans" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "plan_meal_price_paise" INTEGER NOT NULL DEFAULT 9900,
ADD COLUMN     "plan_slots" "MealSlotCode"[] DEFAULT ARRAY['lunch', 'dinner']::"MealSlotCode"[],
ADD COLUMN     "plan_thali" TEXT;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "subscription_id" TEXT;

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "address_id" TEXT,
ADD COLUMN     "cancelled_at" TIMESTAMPTZ,
ADD COLUMN     "meal_price_paise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "meal_slot" "MealSlotCode" NOT NULL DEFAULT 'lunch',
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "plan_type" "PlanType" NOT NULL DEFAULT 'weekly';

-- CreateTable
CREATE TABLE "subscription_meals" (
    "id" TEXT NOT NULL,
    "subscription_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" "PlanMealStatus" NOT NULL DEFAULT 'scheduled',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "subscription_meals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "subscription_meals_date_idx" ON "subscription_meals"("date");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_meals_subscription_id_date_key" ON "subscription_meals"("subscription_id", "date");

-- CreateIndex
CREATE INDEX "payments_subscription_id_idx" ON "payments"("subscription_id");

-- CreateIndex
CREATE INDEX "subscriptions_partner_id_idx" ON "subscriptions"("partner_id");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "kitchen_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "customer_addresses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_meals" ADD CONSTRAINT "subscription_meals_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

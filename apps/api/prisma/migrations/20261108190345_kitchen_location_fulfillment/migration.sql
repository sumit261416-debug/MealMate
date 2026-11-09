-- CreateEnum
CREATE TYPE "FulfillmentType" AS ENUM ('delivery', 'pickup');

-- AlterTable
ALTER TABLE "customer_addresses" ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "kitchen_partners" ADD COLUMN     "address" TEXT,
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION,
ADD COLUMN     "offers_delivery" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "offers_pickup" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "distance_meters" INTEGER,
ADD COLUMN     "fulfillment" "FulfillmentType" NOT NULL DEFAULT 'delivery';

-- CreateIndex
CREATE INDEX "customer_addresses_latitude_longitude_idx" ON "customer_addresses"("latitude", "longitude");

-- CreateIndex
CREATE INDEX "kitchen_partners_latitude_longitude_idx" ON "kitchen_partners"("latitude", "longitude");

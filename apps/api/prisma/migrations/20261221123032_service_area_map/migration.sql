-- CreateEnum
CREATE TYPE "ServiceAreaKind" AS ENUM ('city', 'area');

-- AlterTable
ALTER TABLE "service_areas" ADD COLUMN     "city" TEXT,
ADD COLUMN     "kind" "ServiceAreaKind" NOT NULL DEFAULT 'city',
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION,
ADD COLUMN     "paused_at" TIMESTAMPTZ,
ADD COLUMN     "paused_message" TEXT,
ADD COLUMN     "radius_meters" INTEGER NOT NULL DEFAULT 15000,
ADD COLUMN     "state" TEXT;

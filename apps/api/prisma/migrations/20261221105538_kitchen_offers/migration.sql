-- AlterTable
ALTER TABLE "kitchen_partners" ADD COLUMN     "offer_ends_at" TIMESTAMPTZ,
ADD COLUMN     "offer_max_paise" INTEGER,
ADD COLUMN     "offer_min_order_paise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "offer_percent" INTEGER;

-- AlterTable
ALTER TABLE "menu_items" ADD COLUMN     "offer_price_paise" INTEGER;

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "original_price_paise" INTEGER;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "discount_paise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "offer_label" TEXT;

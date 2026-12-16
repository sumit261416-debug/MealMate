-- AlterTable
ALTER TABLE "payments" ADD COLUMN "provider_order_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_order_id_key" ON "payments"("provider_order_id");

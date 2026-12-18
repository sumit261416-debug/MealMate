-- CreateEnum
CREATE TYPE "AdminPermission" AS ENUM ('dashboard', 'partners', 'customers', 'menus', 'orders', 'deliveries', 'refunds', 'payments', 'service_config', 'support', 'app_content', 'audit');

-- AlterEnum
ALTER TYPE "RoleName" ADD VALUE 'employee';

-- CreateTable
CREATE TABLE "employee_permissions" (
    "user_id" TEXT NOT NULL,
    "permission" "AdminPermission" NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_permissions_pkey" PRIMARY KEY ("user_id","permission")
);

-- AddForeignKey
ALTER TABLE "employee_permissions" ADD CONSTRAINT "employee_permissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

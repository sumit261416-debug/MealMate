-- Password reset codes move to otp_codes. Old codes lived 30 minutes at most, so dropping
-- password_resets only ends codes that were in flight.
-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('signup', 'password_reset');

-- DropForeignKey
ALTER TABLE "password_resets" DROP CONSTRAINT "password_resets_user_id_fkey";

-- DropTable
DROP TABLE "password_resets";

-- CreateTable
CREATE TABLE "otp_codes" (
    "id" TEXT NOT NULL,
    "purpose" "OtpPurpose" NOT NULL,
    "target" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "attempts_left" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "otp_codes_purpose_target_created_at_idx" ON "otp_codes"("purpose", "target", "created_at");

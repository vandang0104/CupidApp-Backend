/*
  Warnings:

  - You are about to drop the column `job` on the `profiles` table. All the data in the column will be lost.
  - You are about to drop the column `school` on the `profiles` table. All the data in the column will be lost.
  - You are about to drop the `password_reset_otps` table. If the table is not empty, all the data it contains will be lost.

*/
-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('REGISTER', 'RESET_PASSWORD');

-- DropForeignKey
ALTER TABLE "password_reset_otps" DROP CONSTRAINT "password_reset_otps_user_id_fkey";

-- DropIndex
DROP INDEX "profiles_latitude_longitude_idx";

-- AlterTable
ALTER TABLE "interests" ADD COLUMN     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "icon" TEXT,
ADD COLUMN     "is_preset" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "preferences" ADD COLUMN     "max_height_cm" INTEGER,
ADD COLUMN     "min_height_cm" INTEGER,
ALTER COLUMN "max_age" SET DEFAULT 60,
ALTER COLUMN "max_distance_km" SET DEFAULT 15;

-- AlterTable
ALTER TABLE "profiles" DROP COLUMN "job",
DROP COLUMN "school",
ADD COLUMN     "city_id" INTEGER,
ADD COLUMN     "height_cm" INTEGER,
ALTER COLUMN "birth_date" DROP NOT NULL,
ALTER COLUMN "gender" DROP NOT NULL;

-- DropTable
DROP TABLE "password_reset_otps";

-- CreateTable
CREATE TABLE "email_otps" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "purpose" "OtpPurpose" NOT NULL,
    "code_hash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "verified_at" TIMESTAMP(3),
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_otps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cities" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "is_popular" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "cities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preference_interests" (
    "user_id" UUID NOT NULL,
    "interest_id" INTEGER NOT NULL,

    CONSTRAINT "preference_interests_pkey" PRIMARY KEY ("user_id","interest_id")
);

-- CreateIndex
CREATE INDEX "email_otps_email_purpose_created_at_idx" ON "email_otps"("email", "purpose", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "cities_name_key" ON "cities"("name");

-- CreateIndex
CREATE INDEX "profiles_city_id_idx" ON "profiles"("city_id");

-- AddForeignKey
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preference_interests" ADD CONSTRAINT "preference_interests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "preferences"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preference_interests" ADD CONSTRAINT "preference_interests_interest_id_fkey" FOREIGN KEY ("interest_id") REFERENCES "interests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interests" ADD CONSTRAINT "interests_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

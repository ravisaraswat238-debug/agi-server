/*
  Warnings:

  - You are about to drop the `BankAccount` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `Event` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `Organiser` table. If the table is not empty, all the data it contains will be lost.

*/
-- CreateEnum
CREATE TYPE "public"."ReportType" AS ENUM ('GEMSTONE', 'DIAMOND', 'JEWELLERY', 'GOLD', 'RUDRAKSHA');

-- DropForeignKey
ALTER TABLE "public"."BankAccount" DROP CONSTRAINT "BankAccount_organiserId_fkey";

-- DropForeignKey
ALTER TABLE "public"."Event" DROP CONSTRAINT "Event_organiserId_fkey";

-- DropTable
DROP TABLE "public"."BankAccount";

-- DropTable
DROP TABLE "public"."Event";

-- DropTable
DROP TABLE "public"."Organiser";

-- CreateTable
CREATE TABLE "public"."Report" (
    "id" TEXT NOT NULL,
    "reportNumber" TEXT NOT NULL,
    "type" "public"."ReportType" NOT NULL,
    "qrCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ReportAsset" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."GemstoneReport" (
    "reportId" TEXT NOT NULL,
    "weight" TEXT NOT NULL,
    "dimension" TEXT,
    "shape" TEXT,
    "colour" TEXT,
    "refractiveIndex" TEXT,
    "specificGravity" TEXT,
    "hardness" TEXT,
    "comments" TEXT,
    "identificationName" TEXT
);

-- CreateTable
CREATE TABLE "public"."DiamondReport" (
    "reportId" TEXT NOT NULL,
    "weight" TEXT NOT NULL,
    "dimension" TEXT,
    "shape" TEXT,
    "colour" TEXT,
    "clarity" TEXT,
    "symmetry" TEXT,
    "girdle" TEXT,
    "fluorescence" TEXT,
    "comments" TEXT,
    "identificationName" TEXT
);

-- CreateTable
CREATE TABLE "public"."JewelleryReport" (
    "reportId" TEXT NOT NULL,
    "description" TEXT,
    "grossWeight" TEXT,
    "stoneWeight" TEXT,
    "metalWeight" TEXT,
    "shape" TEXT,
    "colour" TEXT,
    "clarity" TEXT,
    "finish" TEXT,
    "comments" TEXT
);

-- CreateTable
CREATE TABLE "public"."GoldReport" (
    "reportId" TEXT NOT NULL,
    "description" TEXT,
    "weight" TEXT,
    "shape" TEXT,
    "colour" TEXT,
    "clarity" TEXT,
    "finish" TEXT,
    "polish" TEXT,
    "symmetry" TEXT,
    "comments" TEXT
);

-- CreateTable
CREATE TABLE "public"."RudrakshaReport" (
    "reportId" TEXT NOT NULL,
    "weight" TEXT,
    "shape" TEXT,
    "dimensions" TEXT,
    "faces" TEXT,
    "artificialFaces" TEXT,
    "colour" TEXT,
    "identification" TEXT,
    "comments" TEXT
);

-- CreateIndex
CREATE UNIQUE INDEX "Report_reportNumber_key" ON "public"."Report"("reportNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Report_qrCode_key" ON "public"."Report"("qrCode");

-- CreateIndex
CREATE UNIQUE INDEX "GemstoneReport_reportId_key" ON "public"."GemstoneReport"("reportId");

-- CreateIndex
CREATE UNIQUE INDEX "DiamondReport_reportId_key" ON "public"."DiamondReport"("reportId");

-- CreateIndex
CREATE UNIQUE INDEX "JewelleryReport_reportId_key" ON "public"."JewelleryReport"("reportId");

-- CreateIndex
CREATE UNIQUE INDEX "GoldReport_reportId_key" ON "public"."GoldReport"("reportId");

-- CreateIndex
CREATE UNIQUE INDEX "RudrakshaReport_reportId_key" ON "public"."RudrakshaReport"("reportId");

-- AddForeignKey
ALTER TABLE "public"."ReportAsset" ADD CONSTRAINT "ReportAsset_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "public"."Report"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."GemstoneReport" ADD CONSTRAINT "GemstoneReport_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "public"."Report"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."DiamondReport" ADD CONSTRAINT "DiamondReport_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "public"."Report"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."JewelleryReport" ADD CONSTRAINT "JewelleryReport_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "public"."Report"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."GoldReport" ADD CONSTRAINT "GoldReport_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "public"."Report"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."RudrakshaReport" ADD CONSTRAINT "RudrakshaReport_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "public"."Report"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Create sequence for Report.reportNumber (idempotent)
CREATE SEQUENCE IF NOT EXISTS public.report_number_seq;

-- CreateEnum
CREATE TYPE "public"."ReportType" AS ENUM ('GEMSTONE', 'DIAMOND', 'JEWELLERY', 'GOLD', 'RUDRAKSHA');

-- CreateEnum
CREATE TYPE "public"."ReportStatus" AS ENUM ('DRAFT', 'ISSUED', 'REVOKED');

-- CreateTable
CREATE TABLE "public"."AdminUser" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT,
    "phone" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Report" (
    "id" TEXT NOT NULL,
    "type" "public"."ReportType" NOT NULL,
    "reportNumber" VARCHAR(32) NOT NULL DEFAULT ('AGI' || lpad(nextval('public.report_number_seq')::text, 7, '0')),
    "qrCode" VARCHAR(24) NOT NULL,
    "status" "public"."ReportStatus" NOT NULL DEFAULT 'ISSUED',
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issuedByUserId" TEXT,
    "templateCardVersion" TEXT NOT NULL,
    "templateA4Version" TEXT NOT NULL,
    "renderSnapshot" JSONB,
    "specimenImageBucket" TEXT NOT NULL DEFAULT 'cloudinary',
    "specimenImageKey" TEXT NOT NULL,
    "specimenImageMime" TEXT NOT NULL,
    "specimenImageSize" INTEGER,
    "specimenImageWidth" INTEGER,
    "specimenImageHeight" INTEGER,
    "specimenImageSha256" TEXT,
    "specimenImageUrl" TEXT,
    "specimenImageVersion" INTEGER,
    "specimenImageFormat" TEXT,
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
    "templateVersion" TEXT NOT NULL,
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
CREATE UNIQUE INDEX "AdminUser_email_key" ON "public"."AdminUser"("email");

-- CreateIndex
CREATE UNIQUE INDEX "AdminUser_phone_key" ON "public"."AdminUser"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Report_reportNumber_key" ON "public"."Report"("reportNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Report_qrCode_key" ON "public"."Report"("qrCode");

-- CreateIndex
CREATE INDEX "Report_issuedByUserId_idx" ON "public"."Report"("issuedByUserId");

-- CreateIndex
CREATE INDEX "ReportAsset_reportId_idx" ON "public"."ReportAsset"("reportId");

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
ALTER TABLE "public"."Report" ADD CONSTRAINT "Report_issuedByUserId_fkey" FOREIGN KEY ("issuedByUserId") REFERENCES "public"."AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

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

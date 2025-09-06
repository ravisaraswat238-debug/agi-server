-- AlterTable
ALTER TABLE "public"."Report" ALTER COLUMN "reportNumber" SET DEFAULT ('AGI' || lpad(nextval('public.report_number_seq')::text, 7, '0'));

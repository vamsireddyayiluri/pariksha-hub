-- CreateEnum
CREATE TYPE "candidate"."ApplicationStatus" AS ENUM ('DRAFT', 'SUBMITTED');

-- AlterTable
ALTER TABLE "candidate"."Applicant" ADD COLUMN     "address" TEXT,
ADD COLUMN     "applicationStatus" "candidate"."ApplicationStatus" NOT NULL DEFAULT 'DRAFT',
ADD COLUMN     "category" VARCHAR(40),
ADD COLUMN     "dateOfBirth" DATE,
ADD COLUMN     "email" VARCHAR(254),
ADD COLUMN     "examCode" VARCHAR(80),
ADD COLUMN     "fullName" VARCHAR(160),
ADD COLUMN     "homeDistrict" VARCHAR(120),
ADD COLUMN     "phone" VARCHAR(32),
ADD COLUMN     "submittedAt" TIMESTAMPTZ(3),
ADD COLUMN     "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "waiverReason" TEXT,
ADD COLUMN     "waiverRequestedAt" TIMESTAMPTZ(3),
ADD COLUMN     "waiverReviewNote" TEXT,
ADD COLUMN     "waiverReviewedAt" TIMESTAMPTZ(3),
ADD COLUMN     "waiverReviewedBy" VARCHAR(120);

-- CreateIndex
CREATE INDEX "Applicant_applicationStatus_createdAt_idx" ON "candidate"."Applicant"("applicationStatus", "createdAt");

-- CreateIndex
CREATE INDEX "Applicant_waiverStatus_waiverRequestedAt_idx" ON "candidate"."Applicant"("waiverStatus", "waiverRequestedAt");

-- CreateIndex
CREATE INDEX "Applicant_homeDistrict_createdAt_idx" ON "candidate"."Applicant"("homeDistrict", "createdAt");


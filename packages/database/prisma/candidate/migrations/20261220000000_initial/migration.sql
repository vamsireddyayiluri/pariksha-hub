-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "candidate";

-- CreateEnum
CREATE TYPE "candidate"."WaiverStatus" AS ENUM ('NOT_REQUESTED', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "candidate"."Applicant" (
    "id" UUID NOT NULL,
    "applicantNumber" VARCHAR(40) NOT NULL,
    "applicationAt" TIMESTAMPTZ(3) NOT NULL,
    "districtPreferences" JSONB NOT NULL,
    "hasAccessibilityNeeds" BOOLEAN NOT NULL DEFAULT false,
    "requiresGroundFloorSeat" BOOLEAN NOT NULL DEFAULT false,
    "requiresScribe" BOOLEAN NOT NULL DEFAULT false,
    "waiverStatus" "candidate"."WaiverStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Applicant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate"."FeeWaiverApproval" (
    "id" UUID NOT NULL,
    "applicantId" UUID NOT NULL,
    "eventId" VARCHAR(128) NOT NULL,
    "approvedBy" VARCHAR(120) NOT NULL,
    "approvedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FeeWaiverApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate"."OutboxMessage" (
    "id" UUID NOT NULL,
    "eventId" VARCHAR(128) NOT NULL,
    "type" VARCHAR(160) NOT NULL,
    "version" INTEGER NOT NULL,
    "correlationId" VARCHAR(128) NOT NULL,
    "causationId" VARCHAR(128),
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "producer" VARCHAR(100) NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseOwner" VARCHAR(128),
    "leaseExpiresAt" TIMESTAMPTZ(3),
    "publishedAt" TIMESTAMPTZ(3),
    "lastError" TEXT,

    CONSTRAINT "OutboxMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate"."InboxMessage" (
    "eventId" VARCHAR(128) NOT NULL,
    "type" VARCHAR(160) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InboxMessage_pkey" PRIMARY KEY ("eventId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Applicant_applicantNumber_key" ON "candidate"."Applicant"("applicantNumber");

-- CreateIndex
CREATE INDEX "Applicant_applicationAt_id_idx" ON "candidate"."Applicant"("applicationAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FeeWaiverApproval_applicantId_key" ON "candidate"."FeeWaiverApproval"("applicantId");

-- CreateIndex
CREATE UNIQUE INDEX "FeeWaiverApproval_eventId_key" ON "candidate"."FeeWaiverApproval"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxMessage_eventId_key" ON "candidate"."OutboxMessage"("eventId");

-- CreateIndex
CREATE INDEX "OutboxMessage_publishedAt_availableAt_leaseExpiresAt_create_idx" ON "candidate"."OutboxMessage"("publishedAt", "availableAt", "leaseExpiresAt", "createdAt");


-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "admit_card";

-- CreateEnum
CREATE TYPE "admit_card"."AdmitCardStatus" AS ENUM ('QUEUED', 'GENERATING', 'READY', 'FAILED', 'REPLACED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "admit_card"."AdmitCardQueueIntent" AS ENUM ('URGENT', 'BULK');

-- CreateTable
CREATE TABLE "admit_card"."AdmitCardJob" (
    "id" UUID NOT NULL,
    "candidateId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "queueIntent" "admit_card"."AdmitCardQueueIntent" NOT NULL,
    "priority" INTEGER NOT NULL,
    "correlationId" VARCHAR(128) NOT NULL,
    "inputHash" CHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "admit_card"."AdmitCardStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseOwner" VARCHAR(128),
    "leaseExpiresAt" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdmitCardJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admit_card"."AdmitCard" (
    "id" UUID NOT NULL,
    "candidateId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "admit_card"."AdmitCardStatus" NOT NULL,
    "objectKey" VARCHAR(512) NOT NULL,
    "checksum" VARCHAR(128) NOT NULL,
    "verificationToken" CHAR(64) NOT NULL,
    "generatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AdmitCard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admit_card"."OutboxMessage" (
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
CREATE TABLE "admit_card"."InboxMessage" (
    "eventId" VARCHAR(128) NOT NULL,
    "type" VARCHAR(160) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InboxMessage_pkey" PRIMARY KEY ("eventId")
);

-- CreateIndex
CREATE INDEX "AdmitCardJob_status_queueIntent_availableAt_priority_leaseE_idx" ON "admit_card"."AdmitCardJob"("status", "queueIntent", "availableAt", "priority", "leaseExpiresAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AdmitCardJob_candidateId_version_key" ON "admit_card"."AdmitCardJob"("candidateId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "AdmitCard_objectKey_key" ON "admit_card"."AdmitCard"("objectKey");

-- CreateIndex
CREATE UNIQUE INDEX "AdmitCard_verificationToken_key" ON "admit_card"."AdmitCard"("verificationToken");

-- CreateIndex
CREATE UNIQUE INDEX "AdmitCard_candidateId_version_key" ON "admit_card"."AdmitCard"("candidateId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxMessage_eventId_key" ON "admit_card"."OutboxMessage"("eventId");

-- CreateIndex
CREATE INDEX "OutboxMessage_publishedAt_availableAt_leaseExpiresAt_create_idx" ON "admit_card"."OutboxMessage"("publishedAt", "availableAt", "leaseExpiresAt", "createdAt");


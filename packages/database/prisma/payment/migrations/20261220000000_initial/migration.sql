-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "payment";

-- CreateEnum
CREATE TYPE "payment"."PaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'WAIVED', 'REFUNDED');

-- CreateTable
CREATE TABLE "payment"."ExamFeePayment" (
    "id" UUID NOT NULL,
    "applicantId" UUID NOT NULL,
    "feeType" VARCHAR(40) NOT NULL DEFAULT 'EXAM',
    "amountPaise" INTEGER NOT NULL,
    "status" "payment"."PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "gatewayTransactionId" VARCHAR(160),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ExamFeePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment"."GatewayCallback" (
    "id" UUID NOT NULL,
    "gatewayTransactionId" VARCHAR(160) NOT NULL,
    "status" VARCHAR(40) NOT NULL,
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GatewayCallback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment"."OutboxMessage" (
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
CREATE TABLE "payment"."InboxMessage" (
    "eventId" VARCHAR(128) NOT NULL,
    "type" VARCHAR(160) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InboxMessage_pkey" PRIMARY KEY ("eventId")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExamFeePayment_gatewayTransactionId_key" ON "payment"."ExamFeePayment"("gatewayTransactionId");

-- CreateIndex
CREATE INDEX "ExamFeePayment_status_createdAt_idx" ON "payment"."ExamFeePayment"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExamFeePayment_applicantId_feeType_key" ON "payment"."ExamFeePayment"("applicantId", "feeType");

-- CreateIndex
CREATE UNIQUE INDEX "GatewayCallback_gatewayTransactionId_key" ON "payment"."GatewayCallback"("gatewayTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxMessage_eventId_key" ON "payment"."OutboxMessage"("eventId");

-- CreateIndex
CREATE INDEX "OutboxMessage_publishedAt_availableAt_leaseExpiresAt_create_idx" ON "payment"."OutboxMessage"("publishedAt", "availableAt", "leaseExpiresAt", "createdAt");


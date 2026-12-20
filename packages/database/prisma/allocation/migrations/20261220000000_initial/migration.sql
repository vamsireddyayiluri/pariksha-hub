-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "allocation";

-- CreateTable
CREATE TABLE "allocation"."CentreShiftCapacity" (
    "id" UUID NOT NULL,
    "centreId" UUID NOT NULL,
    "shiftId" VARCHAR(40) NOT NULL,
    "seatsCapacity" INTEGER NOT NULL,
    "seatsUsed" INTEGER NOT NULL DEFAULT 0,
    "accessibilityCapacity" INTEGER NOT NULL DEFAULT 0,
    "accessibilityUsed" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CentreShiftCapacity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation"."SeatAssignment" (
    "id" UUID NOT NULL,
    "applicantId" UUID NOT NULL,
    "allocationRunId" UUID NOT NULL,
    "centreId" UUID NOT NULL,
    "shiftId" VARCHAR(40) NOT NULL,
    "seatNumber" INTEGER NOT NULL,
    "preferenceRank" INTEGER NOT NULL,
    "groundFloorSeat" BOOLEAN NOT NULL DEFAULT false,
    "assignedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SeatAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation"."AllocationRun" (
    "id" UUID NOT NULL,
    "runKey" VARCHAR(128) NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "correlationId" VARCHAR(128) NOT NULL,
    "applicantInput" JSONB NOT NULL,
    "capacityInput" JSONB NOT NULL,
    "assignedCount" INTEGER NOT NULL DEFAULT 0,
    "unassignedApplicantIds" JSONB NOT NULL DEFAULT '[]',
    "inputHash" CHAR(64) NOT NULL,
    "requestedAt" TIMESTAMPTZ(3) NOT NULL,
    "startedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "lastError" TEXT,

    CONSTRAINT "AllocationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation"."AllocationJob" (
    "id" UUID NOT NULL,
    "allocationRunId" UUID NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMPTZ(3) NOT NULL,
    "leaseOwner" VARCHAR(128),
    "leaseExpiresAt" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AllocationJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation"."OutboxMessage" (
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
CREATE TABLE "allocation"."InboxMessage" (
    "eventId" VARCHAR(128) NOT NULL,
    "type" VARCHAR(160) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InboxMessage_pkey" PRIMARY KEY ("eventId")
);

-- CreateIndex
CREATE UNIQUE INDEX "CentreShiftCapacity_centreId_shiftId_key" ON "allocation"."CentreShiftCapacity"("centreId", "shiftId");

-- CreateIndex
CREATE UNIQUE INDEX "SeatAssignment_applicantId_key" ON "allocation"."SeatAssignment"("applicantId");

-- CreateIndex
CREATE INDEX "SeatAssignment_allocationRunId_idx" ON "allocation"."SeatAssignment"("allocationRunId");

-- CreateIndex
CREATE INDEX "SeatAssignment_centreId_shiftId_idx" ON "allocation"."SeatAssignment"("centreId", "shiftId");

-- CreateIndex
CREATE UNIQUE INDEX "SeatAssignment_centreId_shiftId_seatNumber_key" ON "allocation"."SeatAssignment"("centreId", "shiftId", "seatNumber");

-- CreateIndex
CREATE UNIQUE INDEX "AllocationRun_runKey_key" ON "allocation"."AllocationRun"("runKey");

-- CreateIndex
CREATE UNIQUE INDEX "AllocationRun_inputHash_key" ON "allocation"."AllocationRun"("inputHash");

-- CreateIndex
CREATE INDEX "AllocationRun_status_requestedAt_idx" ON "allocation"."AllocationRun"("status", "requestedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AllocationJob_allocationRunId_key" ON "allocation"."AllocationJob"("allocationRunId");

-- CreateIndex
CREATE INDEX "AllocationJob_status_availableAt_leaseExpiresAt_createdAt_idx" ON "allocation"."AllocationJob"("status", "availableAt", "leaseExpiresAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxMessage_eventId_key" ON "allocation"."OutboxMessage"("eventId");

-- CreateIndex
CREATE INDEX "OutboxMessage_publishedAt_availableAt_leaseExpiresAt_create_idx" ON "allocation"."OutboxMessage"("publishedAt", "availableAt", "leaseExpiresAt", "createdAt");

-- AddForeignKey
ALTER TABLE "allocation"."SeatAssignment" ADD CONSTRAINT "SeatAssignment_allocationRunId_fkey" FOREIGN KEY ("allocationRunId") REFERENCES "allocation"."AllocationRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation"."AllocationJob" ADD CONSTRAINT "AllocationJob_allocationRunId_fkey" FOREIGN KEY ("allocationRunId") REFERENCES "allocation"."AllocationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;


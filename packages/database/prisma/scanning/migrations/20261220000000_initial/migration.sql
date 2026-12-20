-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "scanning";

-- CreateEnum
CREATE TYPE "scanning"."UploadBatchStatus" AS ENUM ('RECEIVING', 'ASSEMBLING', 'COMPLETE', 'FAILED');

-- CreateEnum
CREATE TYPE "scanning"."SheetStatus" AS ENUM ('RECEIVED', 'NEEDS_REVIEW', 'ACCEPTED', 'REJECTED');

-- CreateTable
CREATE TABLE "scanning"."UploadBatch" (
    "id" UUID NOT NULL,
    "hubId" VARCHAR(80) NOT NULL,
    "batchKey" VARCHAR(160) NOT NULL,
    "manifestHash" VARCHAR(128),
    "manifest" JSONB NOT NULL,
    "totalChunks" INTEGER NOT NULL,
    "status" "scanning"."UploadBatchStatus" NOT NULL DEFAULT 'RECEIVING',
    "correlationId" VARCHAR(128) NOT NULL,
    "assemblyAttempts" INTEGER NOT NULL DEFAULT 0,
    "leaseOwner" VARCHAR(128),
    "leaseExpiresAt" TIMESTAMPTZ(3),
    "assemblyStartedAt" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "UploadBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scanning"."UploadChunk" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "checksum" VARCHAR(128) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "objectKey" VARCHAR(512) NOT NULL,
    "uploadedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UploadChunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scanning"."AnswerSheet" (
    "id" UUID NOT NULL,
    "candidateId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "contentHash" VARCHAR(128) NOT NULL,
    "objectKey" VARCHAR(512) NOT NULL,
    "status" "scanning"."SheetStatus" NOT NULL DEFAULT 'RECEIVED',
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnswerSheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scanning"."SheetOccurrence" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "answerSheetId" UUID NOT NULL,
    "sequenceIndex" INTEGER NOT NULL,
    "contentHash" VARCHAR(128) NOT NULL,
    "candidateId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SheetOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scanning"."OutboxMessage" (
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
CREATE TABLE "scanning"."InboxMessage" (
    "eventId" VARCHAR(128) NOT NULL,
    "type" VARCHAR(160) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InboxMessage_pkey" PRIMARY KEY ("eventId")
);

-- CreateIndex
CREATE INDEX "UploadBatch_status_leaseExpiresAt_createdAt_idx" ON "scanning"."UploadBatch"("status", "leaseExpiresAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "UploadBatch_hubId_batchKey_key" ON "scanning"."UploadBatch"("hubId", "batchKey");

-- CreateIndex
CREATE UNIQUE INDEX "UploadChunk_objectKey_key" ON "scanning"."UploadChunk"("objectKey");

-- CreateIndex
CREATE INDEX "UploadChunk_batchId_chunkIndex_idx" ON "scanning"."UploadChunk"("batchId", "chunkIndex");

-- CreateIndex
CREATE UNIQUE INDEX "UploadChunk_batchId_chunkIndex_key" ON "scanning"."UploadChunk"("batchId", "chunkIndex");

-- CreateIndex
CREATE UNIQUE INDEX "AnswerSheet_contentHash_key" ON "scanning"."AnswerSheet"("contentHash");

-- CreateIndex
CREATE UNIQUE INDEX "AnswerSheet_objectKey_key" ON "scanning"."AnswerSheet"("objectKey");

-- CreateIndex
CREATE INDEX "AnswerSheet_batchId_receivedAt_idx" ON "scanning"."AnswerSheet"("batchId", "receivedAt");

-- CreateIndex
CREATE INDEX "AnswerSheet_candidateId_receivedAt_idx" ON "scanning"."AnswerSheet"("candidateId", "receivedAt");

-- CreateIndex
CREATE INDEX "SheetOccurrence_answerSheetId_idx" ON "scanning"."SheetOccurrence"("answerSheetId");

-- CreateIndex
CREATE INDEX "SheetOccurrence_contentHash_idx" ON "scanning"."SheetOccurrence"("contentHash");

-- CreateIndex
CREATE UNIQUE INDEX "SheetOccurrence_batchId_sequenceIndex_key" ON "scanning"."SheetOccurrence"("batchId", "sequenceIndex");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxMessage_eventId_key" ON "scanning"."OutboxMessage"("eventId");

-- CreateIndex
CREATE INDEX "OutboxMessage_publishedAt_availableAt_leaseExpiresAt_create_idx" ON "scanning"."OutboxMessage"("publishedAt", "availableAt", "leaseExpiresAt", "createdAt");

-- AddForeignKey
ALTER TABLE "scanning"."SheetOccurrence" ADD CONSTRAINT "SheetOccurrence_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "scanning"."UploadBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scanning"."SheetOccurrence" ADD CONSTRAINT "SheetOccurrence_answerSheetId_fkey" FOREIGN KEY ("answerSheetId") REFERENCES "scanning"."AnswerSheet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


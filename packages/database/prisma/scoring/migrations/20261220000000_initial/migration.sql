-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "scoring";

-- CreateEnum
CREATE TYPE "scoring"."AnswerKeyStatus" AS ENUM ('PROVISIONAL', 'FINAL', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "scoring"."RescoreJobStatus" AS ENUM ('PENDING', 'RUNNING', 'NORMALIZING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "scoring"."AnswerKeyVersion" (
    "id" UUID NOT NULL,
    "shiftId" VARCHAR(40) NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "scoring"."AnswerKeyStatus" NOT NULL,
    "questionCount" INTEGER NOT NULL,
    "answers" JSONB NOT NULL,
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnswerKeyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scoring"."NormalizationRun" (
    "id" UUID NOT NULL,
    "rescoreJobId" UUID,
    "shiftId" VARCHAR(40) NOT NULL,
    "version" INTEGER NOT NULL,
    "scoredCandidateCount" INTEGER NOT NULL,
    "scoredPopulationHash" VARCHAR(128) NOT NULL,
    "shiftMean" DECIMAL(16,8) NOT NULL,
    "shiftStandardDeviation" DECIMAL(16,8) NOT NULL,
    "overallMean" DECIMAL(16,8) NOT NULL,
    "overallStandardDeviation" DECIMAL(16,8) NOT NULL,
    "roundingPolicy" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NormalizationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scoring"."Score" (
    "id" UUID NOT NULL,
    "sheetId" UUID NOT NULL,
    "sourceImageHash" VARCHAR(128) NOT NULL,
    "sourceImageObjectKey" VARCHAR(512) NOT NULL,
    "shiftId" VARCHAR(40) NOT NULL,
    "answerKeyVersion" INTEGER NOT NULL,
    "normalizationRunId" UUID NOT NULL,
    "normalizationVersion" INTEGER NOT NULL,
    "rawMarkQuarter" INTEGER NOT NULL,
    "normalizedMark" DECIMAL(12,2) NOT NULL,
    "wrongAnswers" INTEGER NOT NULL,
    "explanation" JSONB NOT NULL,
    "scoredAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Score_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scoring"."RescoreJob" (
    "id" UUID NOT NULL,
    "shiftId" VARCHAR(40) NOT NULL,
    "sourceAnswerKeyVersion" INTEGER NOT NULL,
    "targetAnswerKeyVersion" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "scoring"."RescoreJobStatus" NOT NULL DEFAULT 'PENDING',
    "targetItemCount" INTEGER NOT NULL,
    "processedItemCount" INTEGER NOT NULL DEFAULT 0,
    "normalizedItemCount" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseOwner" VARCHAR(128),
    "leaseExpiresAt" TIMESTAMPTZ(3),
    "startedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "failureReason" TEXT,
    "correlationId" VARCHAR(128) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RescoreJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scoring"."RescoreItem" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "sheetId" UUID NOT NULL,
    "sourceImageHash" VARCHAR(128) NOT NULL,
    "sourceImageObjectKey" VARCHAR(512) NOT NULL,
    "previousRawQuarter" INTEGER NOT NULL,
    "revisedRawQuarter" INTEGER NOT NULL,
    "wrongAnswers" INTEGER NOT NULL,
    "explanation" JSONB NOT NULL,
    "normalized" BOOLEAN NOT NULL DEFAULT false,
    "rescoredAt" TIMESTAMPTZ(3) NOT NULL,
    "normalizedAt" TIMESTAMPTZ(3),

    CONSTRAINT "RescoreItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scoring"."OutboxMessage" (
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
CREATE TABLE "scoring"."InboxMessage" (
    "eventId" VARCHAR(128) NOT NULL,
    "type" VARCHAR(160) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InboxMessage_pkey" PRIMARY KEY ("eventId")
);

-- CreateIndex
CREATE UNIQUE INDEX "AnswerKeyVersion_shiftId_version_key" ON "scoring"."AnswerKeyVersion"("shiftId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "NormalizationRun_rescoreJobId_key" ON "scoring"."NormalizationRun"("rescoreJobId");

-- CreateIndex
CREATE UNIQUE INDEX "NormalizationRun_shiftId_version_key" ON "scoring"."NormalizationRun"("shiftId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "NormalizationRun_id_shiftId_version_key" ON "scoring"."NormalizationRun"("id", "shiftId", "version");

-- CreateIndex
CREATE INDEX "Score_normalizationRunId_normalizedMark_idx" ON "scoring"."Score"("normalizationRunId", "normalizedMark");

-- CreateIndex
CREATE UNIQUE INDEX "Score_sheetId_answerKeyVersion_normalizationVersion_key" ON "scoring"."Score"("sheetId", "answerKeyVersion", "normalizationVersion");

-- CreateIndex
CREATE INDEX "RescoreJob_status_leaseExpiresAt_createdAt_idx" ON "scoring"."RescoreJob"("status", "leaseExpiresAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RescoreJob_shiftId_sourceAnswerKeyVersion_targetAnswerKeyVe_key" ON "scoring"."RescoreJob"("shiftId", "sourceAnswerKeyVersion", "targetAnswerKeyVersion");

-- CreateIndex
CREATE INDEX "RescoreItem_jobId_normalized_sheetId_idx" ON "scoring"."RescoreItem"("jobId", "normalized", "sheetId");

-- CreateIndex
CREATE UNIQUE INDEX "RescoreItem_jobId_sheetId_key" ON "scoring"."RescoreItem"("jobId", "sheetId");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxMessage_eventId_key" ON "scoring"."OutboxMessage"("eventId");

-- CreateIndex
CREATE INDEX "OutboxMessage_publishedAt_availableAt_leaseExpiresAt_create_idx" ON "scoring"."OutboxMessage"("publishedAt", "availableAt", "leaseExpiresAt", "createdAt");

-- AddForeignKey
ALTER TABLE "scoring"."NormalizationRun" ADD CONSTRAINT "NormalizationRun_rescoreJobId_fkey" FOREIGN KEY ("rescoreJobId") REFERENCES "scoring"."RescoreJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scoring"."Score" ADD CONSTRAINT "Score_shiftId_answerKeyVersion_fkey" FOREIGN KEY ("shiftId", "answerKeyVersion") REFERENCES "scoring"."AnswerKeyVersion"("shiftId", "version") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scoring"."Score" ADD CONSTRAINT "Score_normalizationRunId_shiftId_normalizationVersion_fkey" FOREIGN KEY ("normalizationRunId", "shiftId", "normalizationVersion") REFERENCES "scoring"."NormalizationRun"("id", "shiftId", "version") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scoring"."RescoreItem" ADD CONSTRAINT "RescoreItem_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "scoring"."RescoreJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


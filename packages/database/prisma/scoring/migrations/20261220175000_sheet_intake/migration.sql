CREATE TYPE "scoring"."SheetScoringStatus" AS ENUM (
  'PENDING_ANSWERS',
  'QUEUED',
  'RUNNING',
  'SCORED',
  'QUARANTINED',
  'FAILED'
);

CREATE TABLE "scoring"."SheetCandidateLink" (
    "id" UUID NOT NULL,
    "sheetId" UUID NOT NULL,
    "candidateId" UUID NOT NULL,
    "sourceBatchId" UUID NOT NULL,
    "hubId" VARCHAR(80) NOT NULL,
    "batchKey" VARCHAR(160),
    "shiftId" VARCHAR(40),
    "contentHash" VARCHAR(128) NOT NULL,
    "objectKey" VARCHAR(512) NOT NULL,
    "firstSeenAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "SheetCandidateLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "scoring"."SheetScoringJob" (
    "id" UUID NOT NULL,
    "linkId" UUID NOT NULL,
    "eventId" VARCHAR(128) NOT NULL,
    "correlationId" VARCHAR(128) NOT NULL,
    "status" "scoring"."SheetScoringStatus" NOT NULL DEFAULT 'PENDING_ANSWERS',
    "answers" JSONB,
    "answerKeyVersion" INTEGER,
    "rawMarkQuarter" INTEGER,
    "wrongAnswers" INTEGER,
    "explanation" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseOwner" VARCHAR(128),
    "leaseExpiresAt" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "scoredAt" TIMESTAMPTZ(3),
    CONSTRAINT "SheetScoringJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SheetCandidateLink_sheetId_key" ON "scoring"."SheetCandidateLink"("sheetId");
CREATE UNIQUE INDEX "SheetCandidateLink_contentHash_key" ON "scoring"."SheetCandidateLink"("contentHash");
CREATE INDEX "SheetCandidateLink_candidateId_firstSeenAt_idx" ON "scoring"."SheetCandidateLink"("candidateId", "firstSeenAt");
CREATE INDEX "SheetCandidateLink_shiftId_sheetId_idx" ON "scoring"."SheetCandidateLink"("shiftId", "sheetId");
CREATE UNIQUE INDEX "SheetScoringJob_linkId_key" ON "scoring"."SheetScoringJob"("linkId");
CREATE INDEX "SheetScoringJob_status_leaseExpiresAt_createdAt_idx" ON "scoring"."SheetScoringJob"("status", "leaseExpiresAt", "createdAt");

ALTER TABLE "scoring"."SheetScoringJob"
ADD CONSTRAINT "SheetScoringJob_linkId_fkey"
FOREIGN KEY ("linkId") REFERENCES "scoring"."SheetCandidateLink"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

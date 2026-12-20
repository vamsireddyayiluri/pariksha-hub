-- AlterTable
ALTER TABLE "scoring"."Score" ADD COLUMN     "candidateId" UUID;

-- CreateIndex
CREATE INDEX "Score_candidateId_idx" ON "scoring"."Score"("candidateId");

-- CreateIndex
CREATE INDEX "Score_candidateId_scoredAt_idx" ON "scoring"."Score"("candidateId", "scoredAt");


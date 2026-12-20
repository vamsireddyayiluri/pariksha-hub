CREATE TABLE "scanning"."Hub" (
    "id" VARCHAR(80) NOT NULL,
    "createdBy" VARCHAR(120) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Hub_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "scanning"."HubOperatorLink" (
    "hubId" VARCHAR(80) NOT NULL,
    "operatorId" VARCHAR(120) NOT NULL,
    "boundAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HubOperatorLink_pkey" PRIMARY KEY ("hubId", "operatorId")
);

INSERT INTO "scanning"."Hub" ("id", "createdBy")
SELECT DISTINCT "hubId", "hubId"
FROM "scanning"."UploadBatch"
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "scanning"."HubOperatorLink" ("hubId", "operatorId")
SELECT DISTINCT "hubId", "hubId"
FROM "scanning"."UploadBatch"
ON CONFLICT ("hubId", "operatorId") DO NOTHING;

CREATE INDEX "HubOperatorLink_operatorId_hubId_idx"
ON "scanning"."HubOperatorLink"("operatorId", "hubId");

ALTER TABLE "scanning"."UploadBatch"
ADD CONSTRAINT "UploadBatch_hubId_fkey"
FOREIGN KEY ("hubId") REFERENCES "scanning"."Hub"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "scanning"."HubOperatorLink"
ADD CONSTRAINT "HubOperatorLink_hubId_fkey"
FOREIGN KEY ("hubId") REFERENCES "scanning"."Hub"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

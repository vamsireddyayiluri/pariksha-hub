import {
  Prisma,
  type AnswerKeyVersion,
  type NormalizationRun,
  type ScoringPrismaClient,
} from '@parikshahub/database/scoring';
import { ConflictError, NotFoundError } from '@parikshahub/shared';
import type { AnswerExplanation, AnswerKeyQuestion, ScoreChange } from './engine';

export type RescoreJobStatus = 'PENDING' | 'RUNNING' | 'NORMALIZING' | 'SUCCEEDED' | 'FAILED';

export interface RescoreJobView {
  id: string;
  shiftId: string;
  sourceAnswerKeyVersion: number;
  targetAnswerKeyVersion: number;
  reason: string;
  status: RescoreJobStatus;
  targetItemCount: number;
  processedItemCount: number;
  normalizedItemCount: number;
  attempts: number;
  leaseOwner: string | null;
  leaseExpiresAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  failureReason: string | null;
  correlationId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SourceScoreView {
  sheetId: string;
  sourceImageHash: string;
  sourceImageObjectKey: string;
  shiftId: string;
  answerKeyVersion: number;
  rawMarkQuarter: number;
  wrongAnswers: number;
  explanation: Prisma.JsonValue;
}

export interface RescoreItemView extends Omit<SourceScoreView, 'answerKeyVersion' | 'rawMarkQuarter' | 'wrongAnswers'> {
  id: string;
  jobId: string;
  previousRawQuarter: number;
  revisedRawQuarter: number;
  wrongAnswers: number;
  explanation: Prisma.JsonValue;
  normalized: boolean;
}

export interface NormalizationStatistics {
  mean: Prisma.Decimal;
  standardDeviation: Prisma.Decimal;
  count: number;
}

export interface RevisionCreation {
  answerKey: AnswerKeyVersion;
  job: RescoreJobView;
}

export interface FinalKeyView {
  shiftId: string;
  version: number;
  questionCount: number;
  questions: AnswerKeyQuestion[];
}

export interface RescoreJobListInput {
  page: number;
  pageSize: number;
  shiftId?: string;
  status?: RescoreJobStatus;
}

export interface ScoreListInput {
  page: number;
  pageSize: number;
  sheetId?: string;
  shiftId?: string;
  answerKeyVersion?: number;
  normalizationVersion?: number;
}

export interface ScoreView {
  id: string;
  sheetId: string;
  candidateId: string | null;
  sourceImageHash: string;
  sourceImageObjectKey: string;
  shiftId: string;
  answerKeyVersion: number;
  normalizationVersion: number;
  normalizationRunId: string;
  rawMarkQuarter: number;
  normalizedMark: Prisma.Decimal;
  wrongAnswers: number;
  explanation: Prisma.JsonValue;
  scoredAt: Date;
}

export interface CandidateScoreChange {
  jobId: string;
  sheetId: string;
  shiftId: string;
  reason: string;
  sourceAnswerKeyVersion: number;
  targetAnswerKeyVersion: number;
  previousRawQuarter: number;
  revisedRawQuarter: number;
  wrongAnswers: number;
  explanation: Prisma.JsonValue;
  rescoredAt: Date;
  normalized: boolean;
}

export interface CandidateScoreView {
  id: string;
  shiftId: string;
  answerKeyVersion: number;
  normalizationVersion: number;
  normalizationRunId: string;
  rawMarkQuarter: number;
  normalizedMark: Prisma.Decimal;
  wrongAnswers: number;
  explanation: Prisma.JsonValue;
  scoredAt: Date;
}

export interface CandidateScoreChangeView {
  jobId: string;
  shiftId: string;
  reason: string;
  sourceAnswerKeyVersion: number;
  targetAnswerKeyVersion: number;
  previousRawQuarter: number;
  revisedRawQuarter: number;
  wrongAnswers: number;
  explanation: Prisma.JsonValue;
  rescoredAt: Date;
  normalized: boolean;
}

export interface CandidateAssociation {
  sheetId: string;
  candidateId: string;
  updatedScoreCount: number;
}

export interface RevisedItem {
  source: SourceScoreView;
  revisedRawQuarter: number;
  wrongAnswers: number;
  questions: AnswerExplanation[];
  changes: ScoreChange[];
}

export interface ScoreWrite {
  item: RescoreItemView;
  score: {
    sourceImageHash: string;
    sourceImageObjectKey: string;
    shiftId: string;
    answerKeyVersion: number;
    normalizationRunId: string;
    normalizationVersion: number;
    rawMarkQuarter: number;
    normalizedMark: Prisma.Decimal;
    wrongAnswers: number;
    explanation: Prisma.InputJsonValue;
    scoredAt: Date;
  };
}

export interface ScoringRepository {
  listJobs(input: RescoreJobListInput): Promise<{ items: RescoreJobView[]; total: number }>;
  listScores(input: ScoreListInput): Promise<{ items: ScoreView[]; total: number }>;
  findScoreRevisions(sheetId: string): Promise<ScoreView[]>;
  findCandidateChanges(sheetId: string): Promise<CandidateScoreChange[]>;
  associateCandidate(sheetId: string, candidateId: string): Promise<CandidateAssociation>;
  findScoresForCandidate(candidateId: string): Promise<CandidateScoreView[]>;
  findChangesForCandidate(candidateId: string): Promise<CandidateScoreChangeView[]>;
  listFinalKeys(): Promise<FinalKeyView[]>;
  createRevision(input: {
    shiftId: string;
    questions: readonly AnswerKeyQuestion[];
    reason: string;
    correlationId: string;
  }, now: Date): Promise<RevisionCreation>;
  findJob(id: string): Promise<RescoreJobView>;
  claimJob(workerId: string, now: Date, leaseMs: number): Promise<RescoreJobView | null>;
  renewLease(jobId: string, workerId: string, now: Date, leaseMs: number): Promise<void>;
  releaseLease(jobId: string, workerId: string, now: Date): Promise<void>;
  getKey(shiftId: string, version: number): Promise<AnswerKeyVersion>;
  getNextSourceScore(job: RescoreJobView): Promise<SourceScoreView | null>;
  saveRescoreItem(job: RescoreJobView, revised: RevisedItem, now: Date): Promise<void>;
  getJobStatistics(jobId: string): Promise<NormalizationStatistics>;
  getOverallStatistics(job: RescoreJobView): Promise<NormalizationStatistics>;
  getOrCreateNormalizationRun(
    job: RescoreJobView,
    shiftStats: NormalizationStatistics,
    overallStats: NormalizationStatistics,
    now: Date,
  ): Promise<NormalizationRun>;
  getNormalizationBatch(jobId: string, limit: number): Promise<RescoreItemView[]>;
  saveNormalizedScores(
    job: RescoreJobView,
    workerId: string,
    writes: readonly ScoreWrite[],
    now: Date,
    leaseMs: number,
  ): Promise<void>;
  completeJob(job: RescoreJobView, workerId: string, now: Date): Promise<RescoreJobView>;
  failJob(jobId: string, workerId: string, reason: string, now: Date): Promise<void>;
}

export class PrismaScoringRepository implements ScoringRepository {
  constructor(private readonly prisma: ScoringPrismaClient) {}

  async listJobs(
    input: RescoreJobListInput,
  ): Promise<{ items: RescoreJobView[]; total: number }> {
    const where = { shiftId: input.shiftId, status: input.status };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.rescoreJob.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      }),
      this.prisma.rescoreJob.count({ where }),
    ]);
    return { items, total };
  }

  async listScores(
    input: ScoreListInput,
  ): Promise<{ items: ScoreView[]; total: number }> {
    const filters = Prisma.sql`
      (${input.sheetId ?? null}::uuid IS NULL OR "sheetId" = ${input.sheetId ?? null}::uuid)
      AND (${input.shiftId ?? null}::varchar IS NULL OR "shiftId" = ${input.shiftId ?? null}::varchar)
      AND (${input.answerKeyVersion ?? null}::int IS NULL OR "answerKeyVersion" = ${input.answerKeyVersion ?? null}::int)
      AND (${input.normalizationVersion ?? null}::int IS NULL OR "normalizationVersion" = ${input.normalizationVersion ?? null}::int)
    `;
    const [items, counts] = await this.prisma.$transaction([
      this.prisma.$queryRaw<ScoreView[]>(Prisma.sql`
        SELECT "id", "sheetId", "candidateId", "sourceImageHash", "sourceImageObjectKey",
               "shiftId", "answerKeyVersion", "normalizationVersion", "normalizationRunId",
               "rawMarkQuarter", "normalizedMark", "wrongAnswers", "explanation", "scoredAt"
        FROM "scoring"."Score"
        WHERE ${filters}
        ORDER BY "scoredAt" DESC, "sheetId" ASC
        OFFSET ${(input.page - 1) * input.pageSize}
        LIMIT ${input.pageSize}
      `),
      this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS "total"
        FROM "scoring"."Score"
        WHERE ${filters}
      `),
    ]);
    return { items, total: counts[0]?.total ?? 0 };
  }

  async findScoreRevisions(sheetId: string): Promise<ScoreView[]> {
    return this.prisma.$queryRaw<ScoreView[]>`
      SELECT "id", "sheetId", "candidateId", "sourceImageHash", "sourceImageObjectKey",
             "shiftId", "answerKeyVersion", "normalizationVersion", "normalizationRunId",
             "rawMarkQuarter", "normalizedMark", "wrongAnswers", "explanation", "scoredAt"
      FROM "scoring"."Score"
      WHERE "sheetId" = ${sheetId}::uuid
      ORDER BY "answerKeyVersion", "normalizationVersion", "scoredAt"
    `;
  }

  async findCandidateChanges(sheetId: string): Promise<CandidateScoreChange[]> {
    const changes = await this.prisma.$queryRaw<CandidateScoreChange[]>`
      SELECT item."jobId", item."sheetId", job."shiftId", job."reason",
             job."sourceAnswerKeyVersion", job."targetAnswerKeyVersion",
             item."previousRawQuarter", item."revisedRawQuarter", item."wrongAnswers",
             item."explanation", item."rescoredAt", item."normalized"
      FROM "scoring"."RescoreItem" item
      JOIN "scoring"."RescoreJob" job ON job."id" = item."jobId"
      WHERE item."sheetId" = ${sheetId}::uuid
      ORDER BY item."rescoredAt", item."id"
    `;
    if (changes.length === 0) throw new NotFoundError('No score changes found for the sheet');
    return changes;
  }

  async associateCandidate(sheetId: string, candidateId: string): Promise<CandidateAssociation> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${sheetId}))`;
        const scores = await tx.$queryRaw<Array<{ candidateId: string | null }>>`
          SELECT "candidateId"
          FROM "scoring"."Score"
          WHERE "sheetId" = ${sheetId}::uuid
          ORDER BY "answerKeyVersion", "normalizationVersion"
          FOR UPDATE
        `;
        if (scores.length === 0) throw new NotFoundError('Scored sheet not found');

        const boundCandidateIds = new Set(
          scores
            .map((score) => score.candidateId)
            .filter((bound): bound is string => bound !== null),
        );
        if (boundCandidateIds.size > 1 || (
          boundCandidateIds.size === 1 && !boundCandidateIds.has(candidateId)
        )) {
          throw new ConflictError('Scored sheet is already associated with a different candidate');
        }

        const update = await tx.$executeRaw`
          UPDATE "scoring"."Score"
          SET "candidateId" = ${candidateId}::uuid
          WHERE "sheetId" = ${sheetId}::uuid
            AND ("candidateId" IS NULL OR "candidateId" = ${candidateId}::uuid)
        `;
        return { sheetId, candidateId, updatedScoreCount: update };
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  async findScoresForCandidate(candidateId: string): Promise<CandidateScoreView[]> {
    return this.prisma.$queryRaw<CandidateScoreView[]>`
      SELECT "id", "shiftId", "answerKeyVersion", "normalizationVersion",
             "normalizationRunId", "rawMarkQuarter", "normalizedMark",
             "wrongAnswers", "explanation", "scoredAt"
      FROM "scoring"."Score"
      WHERE "candidateId" = ${candidateId}::uuid
      ORDER BY "scoredAt", "answerKeyVersion", "normalizationVersion", "id"
    `;
  }

  async findChangesForCandidate(candidateId: string): Promise<CandidateScoreChangeView[]> {
    return this.prisma.$queryRaw<CandidateScoreChangeView[]>`
      SELECT item."jobId", job."shiftId", job."reason",
             job."sourceAnswerKeyVersion", job."targetAnswerKeyVersion",
             item."previousRawQuarter", item."revisedRawQuarter", item."wrongAnswers",
             item."explanation", item."rescoredAt", item."normalized"
      FROM "scoring"."RescoreItem" item
      JOIN "scoring"."RescoreJob" job ON job."id" = item."jobId"
      WHERE EXISTS (
        SELECT 1
        FROM "scoring"."Score" score
        WHERE score."sheetId" = item."sheetId"
          AND score."candidateId" = ${candidateId}::uuid
      )
      ORDER BY item."rescoredAt", item."id"
    `;
  }

  async listFinalKeys(): Promise<FinalKeyView[]> {
    const keys = await this.prisma.answerKeyVersion.findMany({
      where: { status: 'FINAL' },
      orderBy: [{ publishedAt: 'desc' }, { shiftId: 'asc' }],
      take: 50,
    });
    return keys.map((key) => ({
      shiftId: key.shiftId,
      version: key.version,
      questionCount: key.questionCount,
      questions: parseStoredQuestions(key.answers),
    }));
  }

  async createRevision(
    input: { shiftId: string; questions: readonly AnswerKeyQuestion[]; reason: string; correlationId: string },
    now: Date,
  ): Promise<RevisionCreation> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.shiftId}))`;
        const current = await tx.answerKeyVersion.findFirst({
          where: { shiftId: input.shiftId, status: 'FINAL' },
          orderBy: { version: 'desc' },
        });
        if (!current) {
          throw new NotFoundError(`No final answer key exists for shift ${input.shiftId}`);
        }

        const populationCounts = await tx.$queryRaw<Array<{ count: number }>>`
          SELECT COUNT(DISTINCT "sheetId")::int AS "count"
          FROM "scoring"."Score"
          WHERE "shiftId" = ${input.shiftId}
            AND "answerKeyVersion" = ${current.version}
        `;
        const targetItemCount = populationCounts[0]?.count ?? 0;
        if (targetItemCount === 0) {
          throw new ConflictError('Cannot revise a key with no scored sheets');
        }
        const duplicate = await tx.answerKeyVersion.findUnique({
          where: { shiftId_version: { shiftId: input.shiftId, version: current.version + 1 } },
        });
        if (duplicate) {
          throw new ConflictError('A newer answer-key version already exists');
        }
        const answerKey = await tx.answerKeyVersion.create({
          data: {
            shiftId: input.shiftId,
            version: current.version + 1,
            status: 'PROVISIONAL',
            questionCount: input.questions.length,
            answers: input.questions as unknown as Prisma.InputJsonValue,
            publishedAt: now,
            createdAt: now,
          },
        });
        const jobs = await tx.$queryRaw<RescoreJobView[]>`
          INSERT INTO "scoring"."RescoreJob" (
            "id", "shiftId", "sourceAnswerKeyVersion", "targetAnswerKeyVersion",
            "reason", "status", "targetItemCount", "correlationId", "createdAt", "updatedAt"
          )
          VALUES (
            gen_random_uuid(), ${input.shiftId}, ${current.version}, ${answerKey.version},
            ${input.reason}, 'PENDING'::"scoring"."RescoreJobStatus",
            ${targetItemCount}, ${input.correlationId}, ${now}, ${now}
          )
          RETURNING *
        `;
        const job = jobs[0];
        if (!job) {
          throw new ConflictError('Unable to create the rescore job');
        }
        await tx.outboxMessage.create({
          data: {
            eventId: `revised-key:${job.id}`,
            type: 'scoring.key.revised',
            version: 1,
            correlationId: input.correlationId,
            causationId: `answer-key:${answerKey.id}`,
            occurredAt: now,
            producer: 'scoring-service',
            payload: {
              jobId: job.id,
              shiftId: input.shiftId,
              sourceAnswerKeyVersion: current.version,
              targetAnswerKeyVersion: answerKey.version,
              reason: input.reason,
            },
            createdAt: now,
            availableAt: now,
          },
        });
        return { answerKey, job };
      },
      { isolationLevel: 'Serializable' },
    );
  }

  async findJob(id: string): Promise<RescoreJobView> {
    const jobs = await this.prisma.$queryRaw<RescoreJobView[]>`
      SELECT * FROM "scoring"."RescoreJob" WHERE "id" = ${id}::uuid
    `;
    const job = jobs[0];
    if (!job) throw new NotFoundError('Rescore job not found');
    return job;
  }

  async claimJob(workerId: string, now: Date, leaseMs: number): Promise<RescoreJobView | null> {
    const leaseExpiresAt = new Date(now.getTime() + leaseMs);
    const jobs = await this.prisma.$queryRaw<RescoreJobView[]>`
      WITH candidate AS (
        SELECT "id"
        FROM "scoring"."RescoreJob"
        WHERE "status" IN ('PENDING'::"scoring"."RescoreJobStatus",
                           'RUNNING'::"scoring"."RescoreJobStatus",
                           'NORMALIZING'::"scoring"."RescoreJobStatus")
          AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= ${now})
        ORDER BY "createdAt", "id"
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      UPDATE "scoring"."RescoreJob" AS job
      SET "leaseOwner" = ${workerId},
          "leaseExpiresAt" = ${leaseExpiresAt},
          "attempts" = job."attempts" + 1,
          "status" = CASE WHEN job."status" = 'PENDING'::"scoring"."RescoreJobStatus"
                          THEN 'RUNNING'::"scoring"."RescoreJobStatus" ELSE job."status" END,
          "startedAt" = COALESCE(job."startedAt", ${now}),
          "updatedAt" = ${now}
      FROM candidate
      WHERE job."id" = candidate."id"
      RETURNING job.*
    `;
    return jobs[0] ?? null;
  }

  async renewLease(jobId: string, workerId: string, now: Date, leaseMs: number): Promise<void> {
    const result = await this.prisma.$executeRaw`
      UPDATE "scoring"."RescoreJob"
      SET "leaseExpiresAt" = ${new Date(now.getTime() + leaseMs)}, "updatedAt" = ${now}
      WHERE "id" = ${jobId}::uuid AND "leaseOwner" = ${workerId}
    `;
    if (result !== 1) throw new ConflictError('Rescore job lease was lost');
  }

  async releaseLease(jobId: string, workerId: string, now: Date): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE "scoring"."RescoreJob"
      SET "leaseOwner" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = ${now}
      WHERE "id" = ${jobId}::uuid AND "leaseOwner" = ${workerId}
    `;
  }

  async getKey(shiftId: string, version: number): Promise<AnswerKeyVersion> {
    const key = await this.prisma.answerKeyVersion.findUnique({
      where: { shiftId_version: { shiftId, version } },
    });
    if (!key) throw new NotFoundError('Answer-key version not found');
    return key;
  }

  async getNextSourceScore(job: RescoreJobView): Promise<SourceScoreView | null> {
    const scores = await this.prisma.$queryRaw<SourceScoreView[]>`
      SELECT DISTINCT ON (score."sheetId")
             score."sheetId", score."sourceImageHash", score."sourceImageObjectKey",
             score."shiftId", score."answerKeyVersion", score."rawMarkQuarter",
             score."wrongAnswers", score."explanation"
      FROM "scoring"."Score" score
      WHERE score."shiftId" = ${job.shiftId}
        AND score."answerKeyVersion" = ${job.sourceAnswerKeyVersion}
        AND NOT EXISTS (
          SELECT 1 FROM "scoring"."RescoreItem" item
          WHERE item."jobId" = ${job.id}::uuid AND item."sheetId" = score."sheetId"
        )
      ORDER BY score."sheetId", score."normalizationVersion" DESC, score."scoredAt" DESC
      LIMIT 1
    `;
    return scores[0] ?? null;
  }

  async saveRescoreItem(job: RescoreJobView, revised: RevisedItem, now: Date): Promise<void> {
    const explanation = JSON.stringify({ questions: revised.questions, changes: revised.changes });
    await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`
          INSERT INTO "scoring"."RescoreItem" (
            "id", "jobId", "sheetId", "sourceImageHash", "sourceImageObjectKey",
            "previousRawQuarter", "revisedRawQuarter", "wrongAnswers", "explanation", "rescoredAt"
          )
          VALUES (
            gen_random_uuid(), ${job.id}::uuid, ${revised.source.sheetId}::uuid,
            ${revised.source.sourceImageHash}, ${revised.source.sourceImageObjectKey},
            ${revised.source.rawMarkQuarter}, ${revised.revisedRawQuarter},
            ${revised.wrongAnswers}, ${explanation}::jsonb, ${now}
          )
          ON CONFLICT ("jobId", "sheetId") DO NOTHING
        `;
        await tx.$executeRaw`
          UPDATE "scoring"."RescoreJob"
          SET "processedItemCount" = (
                SELECT COUNT(*)::int FROM "scoring"."RescoreItem" WHERE "jobId" = ${job.id}::uuid
              ),
              "updatedAt" = ${now},
              "status" = 'RUNNING'::"scoring"."RescoreJobStatus"
          WHERE "id" = ${job.id}::uuid
        `;
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  async getJobStatistics(jobId: string): Promise<NormalizationStatistics> {
    const rows = await this.prisma.$queryRaw<Array<{ count: number; mean: Prisma.Decimal | null; standardDeviation: Prisma.Decimal | null }>>`
      SELECT COUNT(*)::int AS "count",
             AVG("revisedRawQuarter"::numeric / 4) AS "mean",
             STDDEV_POP("revisedRawQuarter"::numeric / 4) AS "standardDeviation"
      FROM "scoring"."RescoreItem"
      WHERE "jobId" = ${jobId}::uuid
    `;
    const row = rows[0];
    if (!row || row.count === 0 || row.mean === null || row.standardDeviation === null) {
      throw new ConflictError('Normalization population is incomplete');
    }
    return { count: row.count, mean: row.mean, standardDeviation: row.standardDeviation };
  }

  async getOverallStatistics(job: RescoreJobView): Promise<NormalizationStatistics> {
    const rows = await this.prisma.$queryRaw<Array<{ count: number; mean: Prisma.Decimal | null; standardDeviation: Prisma.Decimal | null }>>`
      SELECT COUNT(*)::int AS "count",
             AVG("quarterMarks"::numeric / 4) AS "mean",
             STDDEV_POP("quarterMarks"::numeric / 4) AS "standardDeviation"
      FROM (
        SELECT item."revisedRawQuarter" AS "quarterMarks"
        FROM "scoring"."RescoreItem" item
        WHERE item."jobId" = ${job.id}::uuid
        UNION ALL
        SELECT score."rawMarkQuarter" AS "quarterMarks"
        FROM "scoring"."Score" score
        JOIN "scoring"."AnswerKeyVersion" answerKey
          ON answerKey."shiftId" = score."shiftId"
         AND answerKey."version" = score."answerKeyVersion"
        WHERE score."shiftId" <> ${job.shiftId}
          AND answerKey."status" = 'FINAL'::"scoring"."AnswerKeyStatus"
      ) population
    `;
    const row = rows[0];
    if (!row || row.count === 0 || row.mean === null || row.standardDeviation === null) {
      throw new ConflictError('Overall normalization population is incomplete');
    }
    return { count: row.count, mean: row.mean, standardDeviation: row.standardDeviation };
  }

  async getOrCreateNormalizationRun(
    job: RescoreJobView,
    shiftStats: NormalizationStatistics,
    overallStats: NormalizationStatistics,
    now: Date,
  ): Promise<NormalizationRun> {
    const populationHashRows = await this.prisma.$queryRaw<Array<{ hash: string }>>`
      SELECT md5(string_agg("sheetId"::text || ':' || "revisedRawQuarter"::text, ',' ORDER BY "sheetId")) AS "hash"
      FROM "scoring"."RescoreItem"
      WHERE "jobId" = ${job.id}::uuid
    `;
    const populationHash = populationHashRows[0]?.hash;
    if (!populationHash) throw new ConflictError('Cannot fingerprint the normalization population');
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.$queryRaw<NormalizationRun[]>`
        SELECT * FROM "scoring"."NormalizationRun" WHERE "rescoreJobId" = ${job.id}::uuid
      `;
      if (existing[0]) return existing[0];
      const versionRows = await tx.$queryRaw<Array<{ version: number }>>`
        SELECT COALESCE(MAX("version"), 0) + 1 AS "version"
        FROM "scoring"."NormalizationRun"
        WHERE "shiftId" = ${job.shiftId}
      `;
      const version = versionRows[0]?.version ?? 1;
      const runs = await tx.$queryRaw<NormalizationRun[]>`
        INSERT INTO "scoring"."NormalizationRun" (
          "id", "rescoreJobId", "shiftId", "version", "scoredCandidateCount",
          "scoredPopulationHash", "shiftMean", "shiftStandardDeviation",
          "overallMean", "overallStandardDeviation", "roundingPolicy", "createdAt"
        )
        VALUES (
          gen_random_uuid(), ${job.id}::uuid, ${job.shiftId}, ${version}, ${shiftStats.count},
          ${populationHash}, ${shiftStats.mean}, ${shiftStats.standardDeviation},
          ${overallStats.mean}, ${overallStats.standardDeviation},
          'ROUND_HALF_UP_2DP', ${now}
        )
        RETURNING *
      `;
      const run = runs[0];
      if (!run) throw new ConflictError('Unable to create normalization run');
      await tx.$executeRaw`
        UPDATE "scoring"."RescoreJob"
        SET "status" = 'NORMALIZING'::"scoring"."RescoreJobStatus", "updatedAt" = ${now}
        WHERE "id" = ${job.id}::uuid
      `;
      return run;
    }, { isolationLevel: 'Serializable' });
  }

  async getNormalizationBatch(jobId: string, limit: number): Promise<RescoreItemView[]> {
    return this.prisma.$queryRaw<RescoreItemView[]>`
      SELECT *
      FROM "scoring"."RescoreItem"
      WHERE "jobId" = ${jobId}::uuid AND "normalized" = FALSE
      ORDER BY "sheetId"
      LIMIT ${limit}
    `;
  }

  async saveNormalizedScores(
    job: RescoreJobView,
    workerId: string,
    writes: readonly ScoreWrite[],
    now: Date,
    leaseMs: number,
  ): Promise<void> {
    if (writes.length === 0) return;
    await this.prisma.$transaction(async (tx) => {
      for (const write of writes) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${write.item.sheetId}))`;
        const linkedScores = await tx.$queryRaw<Array<{ candidateId: string }>>`
          SELECT "candidateId"
          FROM "scoring"."Score"
          WHERE "sheetId" = ${write.item.sheetId}::uuid
            AND "candidateId" IS NOT NULL
          FOR UPDATE
        `;
        const linkedCandidates = new Set(linkedScores.map((score) => score.candidateId));
        if (linkedCandidates.size > 1) {
          throw new ConflictError('Scored sheet has inconsistent candidate associations');
        }
        const candidateId = linkedCandidates.values().next().value ?? null;
        await tx.$executeRaw`
          INSERT INTO "scoring"."Score" (
            "id", "sheetId", "candidateId", "sourceImageHash", "sourceImageObjectKey",
            "shiftId", "answerKeyVersion", "normalizationRunId", "normalizationVersion",
            "rawMarkQuarter", "normalizedMark", "wrongAnswers", "explanation", "scoredAt"
          )
          VALUES (
            gen_random_uuid(), ${write.item.sheetId}::uuid, ${candidateId}::uuid,
            ${write.score.sourceImageHash}, ${write.score.sourceImageObjectKey},
            ${write.score.shiftId}, ${write.score.answerKeyVersion},
            ${write.score.normalizationRunId}::uuid, ${write.score.normalizationVersion},
            ${write.score.rawMarkQuarter}, ${write.score.normalizedMark},
            ${write.score.wrongAnswers}, ${JSON.stringify(write.score.explanation)}::jsonb,
            ${write.score.scoredAt}
          )
          ON CONFLICT ("sheetId", "answerKeyVersion", "normalizationVersion") DO UPDATE
          SET "candidateId" = COALESCE(EXCLUDED."candidateId", "Score"."candidateId"),
              "sourceImageHash" = EXCLUDED."sourceImageHash",
              "sourceImageObjectKey" = EXCLUDED."sourceImageObjectKey",
              "normalizationRunId" = EXCLUDED."normalizationRunId",
              "rawMarkQuarter" = EXCLUDED."rawMarkQuarter",
              "normalizedMark" = EXCLUDED."normalizedMark",
              "wrongAnswers" = EXCLUDED."wrongAnswers",
              "explanation" = EXCLUDED."explanation",
              "scoredAt" = EXCLUDED."scoredAt"
        `;
        await tx.$executeRaw`
          UPDATE "scoring"."RescoreItem"
          SET "normalized" = TRUE, "normalizedAt" = ${now}
          WHERE "id" = ${write.item.id}::uuid AND "jobId" = ${job.id}::uuid
        `;
      }
      const leases = await tx.$queryRaw<Array<{ count: number }>>`
        UPDATE "scoring"."RescoreJob"
        SET "normalizedItemCount" = (
              SELECT COUNT(*)::int FROM "scoring"."RescoreItem"
              WHERE "jobId" = ${job.id}::uuid AND "normalized" = TRUE
            ),
            "leaseExpiresAt" = ${new Date(now.getTime() + leaseMs)},
            "updatedAt" = ${now}
        WHERE "id" = ${job.id}::uuid AND "leaseOwner" = ${workerId}
        RETURNING 1 AS "count"
      `;
      if (leases.length !== 1) throw new ConflictError('Rescore job lease was lost');
    }, { isolationLevel: 'ReadCommitted' });
  }

  async completeJob(job: RescoreJobView, workerId: string, now: Date): Promise<RescoreJobView> {
    return this.prisma.$transaction(async (tx) => {
      const state = await tx.$queryRaw<Array<{ processed: number; normalized: number }>>`
        SELECT
          COUNT(*)::int AS "processed",
          COUNT(*) FILTER (WHERE "normalized")::int AS "normalized"
        FROM "scoring"."RescoreItem"
        WHERE "jobId" = ${job.id}::uuid
      `;
      const counts = state[0];
      if (!counts || counts.processed !== job.targetItemCount || counts.normalized !== counts.processed) {
        throw new ConflictError('Cannot complete the rescore barrier before every sheet is normalized');
      }
      const jobs = await tx.$queryRaw<RescoreJobView[]>`
        UPDATE "scoring"."RescoreJob"
        SET "status" = 'SUCCEEDED'::"scoring"."RescoreJobStatus",
            "processedItemCount" = ${counts.processed},
            "normalizedItemCount" = ${counts.normalized},
            "completedAt" = ${now},
            "leaseOwner" = NULL,
            "leaseExpiresAt" = NULL,
            "updatedAt" = ${now}
        WHERE "id" = ${job.id}::uuid
          AND "leaseOwner" = ${workerId}
          AND "status" <> 'SUCCEEDED'::"scoring"."RescoreJobStatus"
        RETURNING *
      `;
      const completed = jobs[0];
      if (!completed) return this.findJob(job.id);
      await tx.answerKeyVersion.update({
        where: {
          shiftId_version: {
            shiftId: job.shiftId,
            version: job.sourceAnswerKeyVersion,
          },
        },
        data: { status: 'SUPERSEDED' },
      });
      await tx.answerKeyVersion.update({
        where: {
          shiftId_version: {
            shiftId: job.shiftId,
            version: job.targetAnswerKeyVersion,
          },
        },
        data: { status: 'FINAL' },
      });
      await tx.outboxMessage.create({
        data: {
          eventId: `rescore-complete:${job.id}`,
          type: 'scoring.rescore.completed',
          version: 1,
          correlationId: job.correlationId,
          causationId: `job:${job.id}`,
          occurredAt: now,
          producer: 'scoring-worker',
          payload: {
            jobId: job.id,
            shiftId: job.shiftId,
            targetAnswerKeyVersion: job.targetAnswerKeyVersion,
            scoredCandidateCount: counts.normalized,
            normalizationVersion: (await tx.$queryRaw<Array<{ version: number }>>`
              SELECT "version" FROM "scoring"."NormalizationRun"
              WHERE "rescoreJobId" = ${job.id}::uuid
            `)[0]?.version,
          },
          createdAt: now,
          availableAt: now,
        },
      });
      return completed;
    }, { isolationLevel: 'Serializable' });
  }

  async failJob(jobId: string, workerId: string, reason: string, now: Date): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const jobs = await tx.$queryRaw<RescoreJobView[]>`
        UPDATE "scoring"."RescoreJob"
        SET "status" = 'FAILED'::"scoring"."RescoreJobStatus",
            "failureReason" = ${reason},
            "completedAt" = ${now},
            "leaseOwner" = NULL,
            "leaseExpiresAt" = NULL,
            "updatedAt" = ${now}
        WHERE "id" = ${jobId}::uuid AND "leaseOwner" = ${workerId}
          AND "status" NOT IN ('SUCCEEDED'::"scoring"."RescoreJobStatus",
                               'FAILED'::"scoring"."RescoreJobStatus")
        RETURNING *
      `;
      const failed = jobs[0];
      if (!failed) return;
      await tx.outboxMessage.create({
        data: {
          eventId: `rescore-failed:${failed.id}`,
          type: 'scoring.rescore.failed',
          version: 1,
          correlationId: failed.correlationId,
          causationId: `job:${failed.id}`,
          occurredAt: now,
          producer: 'scoring-worker',
          payload: {
            jobId: failed.id,
            shiftId: failed.shiftId,
            targetAnswerKeyVersion: failed.targetAnswerKeyVersion,
            reason,
            publishedResults: false,
          },
          createdAt: now,
          availableAt: now,
        },
      });
    }, { isolationLevel: 'ReadCommitted' });
  }
}

function parseStoredQuestions(value: Prisma.JsonValue): AnswerKeyQuestion[] {
  if (!Array.isArray(value)) {
    throw new ConflictError('Stored answer-key questions are invalid');
  }
  return value.map((question) => {
    if (
      typeof question !== 'object' ||
      question === null ||
      !('questionNumber' in question) ||
      typeof question.questionNumber !== 'number' ||
      !('status' in question) ||
      (question.status !== 'ACTIVE' && question.status !== 'DROPPED') ||
      !('correctOptions' in question) ||
      !Array.isArray(question.correctOptions) ||
      !question.correctOptions.every((option) => typeof option === 'string')
    ) {
      throw new ConflictError('Stored answer-key questions are invalid');
    }
    return {
      questionNumber: question.questionNumber,
      status: question.status,
      correctOptions: question.correctOptions,
    };
  });
}

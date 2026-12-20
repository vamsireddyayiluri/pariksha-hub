import { createLogger } from '@parikshahub/shared';
import type { ScoringPrismaClient } from '@parikshahub/database/scoring';
import type { EventEnvelope } from '@parikshahub/events';
import { describe, expect, test } from 'vitest';
import { SheetScoringIntake } from '../../../services/scoring-service/src/sheetIntake';

const sheetId = '4ca7c74d-fc2d-4c0d-83d2-fb5b2e38b001';
const candidateId = '5ca7c74d-fc2d-4c0d-83d2-fb5b2e38b001';

function event(
  overrides: Record<string, unknown> = {},
): EventEnvelope<Record<string, unknown>> {
  return {
    eventId: 'event-1',
    type: 'scanning.sheet.received',
    version: 1,
    correlationId: 'correlation-1',
    causationId: 'batch-1',
    occurredAt: '2026-12-20T00:00:00.000Z',
    producer: 'scanning-worker',
    payload: {
      sheetId,
      batchId: '6ca7c74d-fc2d-4c0d-83d2-fb5b2e38b001',
      candidateId,
      contentHash: 'a'.repeat(64),
      objectKey: 'answer-sheets/hash',
      hubId: 'operator-one',
      batchKey: 'exam|district|shift-one|run',
      shiftId: 'shift-one',
      answers: { '1': 'A' },
      ...overrides,
    },
  };
}

class MemoryPrisma {
  readonly inbox = new Map<string, { eventId: string; type: string }>();
  readonly links = new Map<string, {
    id: string;
    sheetId: string;
    candidateId: string;
    contentHash: string;
    objectKey: string;
  }>();
  jobCounter = 0;
  status = 'QUEUED';

  readonly tx = {
    inboxMessage: {
      findUnique: async ({ where }: { where: { eventId: string } }) =>
        this.inbox.get(where.eventId) ?? null,
      create: async ({ data }: { data: { eventId: string; type: string } }) => {
        const row = { ...data };
        this.inbox.set(data.eventId, row);
        return row;
      },
    },
    $queryRaw: async (strings: TemplateStringsArray): Promise<unknown[]> => {
      const sql = strings.join('?');
      if (sql.includes('FROM "scoring"."SheetCandidateLink"') &&
          sql.includes('FOR UPDATE')) {
        return [...this.links.values()];
      }
      if (sql.includes('INSERT INTO "scoring"."SheetCandidateLink"')) {
        const id = '7ca7c74d-fc2d-4c0d-83d2-fb5b2e38b001';
        const link = {
          id,
          sheetId,
          candidateId,
          contentHash: 'a'.repeat(64),
          objectKey: 'answer-sheets/hash',
        };
        this.links.set(sheetId, link);
        return [{ id }];
      }
      if (sql.includes('INSERT INTO "scoring"."SheetScoringJob"')) {
        this.jobCounter += 1;
        return [{ id: `job-${this.jobCounter}`, status: this.status }];
      }
      if (sql.includes('LEFT JOIN "scoring"."SheetScoringJob"')) {
        return [{ status: this.status, jobId: `job-${this.jobCounter}` }];
      }
      return [];
    },
  };

  async $transaction<T>(callback: (tx: MemoryPrisma['tx']) => Promise<T>): Promise<T> {
    return callback(this.tx);
  }
}

describe('scanning.sheet.received intake', () => {
  test('persists a valid answer-bearing event as queued and duplicate restart is a no-op', async () => {
    const prisma = new MemoryPrisma();
    const first = new SheetScoringIntake(
      prisma as unknown as ScoringPrismaClient,
      { now: () => new Date('2026-12-20T00:00:00Z') },
      createLogger('scoring-intake-test', 'silent'),
    );
    const initial = await first.consume(event());
    expect(initial).toMatchObject({ duplicate: false, status: 'QUEUED', sheetId });
    expect(prisma.inbox.size).toBe(1);

    const afterRestart = new SheetScoringIntake(
      prisma as unknown as ScoringPrismaClient,
      { now: () => new Date('2026-12-20T00:01:00Z') },
      createLogger('scoring-intake-test', 'silent'),
    );
    const duplicate = await afterRestart.consume(event());
    expect(duplicate).toMatchObject({ duplicate: true, status: 'QUEUED', sheetId });
    expect(prisma.jobCounter).toBe(1);
  });

  test('missing OCR answers is persisted as recoverable pending work', async () => {
    const prisma = new MemoryPrisma();
    prisma.status = 'PENDING_ANSWERS';
    const intake = new SheetScoringIntake(
      prisma as unknown as ScoringPrismaClient,
      { now: () => new Date('2026-12-20T00:00:00Z') },
      createLogger('scoring-intake-test', 'silent'),
    );
    const result = await intake.consume(event({ answers: undefined }));
    expect(result.status).toBe('PENDING_ANSWERS');
  });

  test('rejects invalid event payloads and conflicting candidate linkage', async () => {
    const prisma = new MemoryPrisma();
    const intake = new SheetScoringIntake(
      prisma as unknown as ScoringPrismaClient,
      { now: () => new Date('2026-12-20T00:00:00Z') },
      createLogger('scoring-intake-test', 'silent'),
    );
    await expect(intake.consume(event({ contentHash: 'not-a-hash' }))).rejects.toThrow();
    await intake.consume(event());
    const conflicting = event({
      candidateId: '8ca7c74d-fc2d-4c0d-83d2-fb5b2e38b001',
    });
    conflicting.eventId = 'event-2';
    await expect(intake.consume(conflicting)).rejects.toThrow();
  });

  test('retries a transient repository failure and scores the sheet only once', async () => {
    const prisma = new RetryableScoringPrisma();
    const intake = new SheetScoringIntake(
      prisma as unknown as ScoringPrismaClient,
      { now: () => new Date('2026-12-20T00:00:00Z') },
      createLogger('scoring-retry-test', 'silent'),
    );

    expect(await intake.processOne('worker-a', 30_000)).toBe(true);
    expect(prisma.status).toBe('QUEUED');
    expect(prisma.attempts).toBe(1);
    expect(await intake.processOne('worker-a', 30_000)).toBe(true);
    expect(prisma.status).toBe('SCORED');
    expect(prisma.attempts).toBe(2);
    expect(prisma.scoreWrites).toBe(1);
    expect(prisma.outboxEvents).toHaveLength(1);
    expect(await intake.processOne('worker-a', 30_000)).toBe(false);
    expect(prisma.scoreWrites).toBe(1);
  });
});

class RetryableScoringPrisma {
  status: 'QUEUED' | 'RUNNING' | 'SCORED' = 'QUEUED';
  attempts = 0;
  scoreWrites = 0;
  readonly outboxEvents: Array<Record<string, unknown>> = [];
  private failKeyRead = true;

  readonly tx = {
    $executeRaw: async (strings: TemplateStringsArray) => {
      if (strings.join('?').includes("SET \"status\" = 'SCORED'")) {
        this.status = 'SCORED';
        this.scoreWrites += 1;
      }
      return 1;
    },
    outboxMessage: {
      createMany: async ({ data }: { data: Record<string, unknown> }) => {
        if (!this.outboxEvents.some((event) => event.eventId === data.eventId)) {
          this.outboxEvents.push({ ...data });
        }
        return { count: 1 };
      },
    },
  };

  async $queryRaw<T>(strings: TemplateStringsArray): Promise<T> {
    const sql = strings.join('?');
    if (sql.includes('WITH candidate AS')) {
      if (this.status !== 'QUEUED') return [] as T;
      this.status = 'RUNNING';
      this.attempts += 1;
      return [{
        id: 'job-1',
        status: 'RUNNING',
        answers: { '1': 'A' },
        attempts: this.attempts,
        correlationId: 'correlation',
        shiftId: 'shift-one',
        sheetId,
        candidateId,
        sourceImageHash: 'a'.repeat(64),
        sourceImageObjectKey: 'answer-sheets/hash',
      }] as T;
    }
    if (sql.includes('FROM "scoring"."AnswerKeyVersion"')) {
      if (this.failKeyRead) {
        this.failKeyRead = false;
        throw new Error('Transient key repository failure');
      }
      return [{
        version: 1,
        answers: [{
          questionNumber: 1,
          status: 'ACTIVE',
          correctOptions: ['A'],
        }],
      }] as T;
    }
    return [] as T;
  }

  async $executeRaw(strings: TemplateStringsArray): Promise<number> {
    const sql = strings.join('?');
    if (sql.includes("SET \"status\" = ")) {
      this.status = sql.includes("'FAILED'") ? 'QUEUED' : 'QUEUED';
    }
    return 1;
  }

  async $transaction<T>(callback: (tx: RetryableScoringPrisma['tx']) => Promise<T>): Promise<T> {
    return callback(this.tx);
  }
}

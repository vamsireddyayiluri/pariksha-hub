import { ConflictError, NotFoundError } from '@parikshahub/shared';
import type { AdmitCardPrismaClient } from '@parikshahub/database/admit-card';
import type {
  AdmitCardJobView,
  AdmitCardJobListInput,
  AdmitCardListInput,
  AdmitCardStatus,
  AdmitCardView,
  AdmitCardVerification,
  AdmitCardQueueIntent,
  CreateAdmitCardJobInput,
} from './types';

interface JobRow {
  id: string;
  candidateId: string;
  version: number;
  queueIntent: string;
  priority: number;
  inputHash: string;
  status: string;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdmitCardRepository {
  listJobs(input: AdmitCardJobListInput): Promise<{ items: AdmitCardJobView[]; total: number }>;
  listCards(input: AdmitCardListInput): Promise<{ items: AdmitCardView[]; total: number }>;
  enqueue(
    input: CreateAdmitCardJobInput,
    inputHash: string,
    priority: number,
    correlationId: string,
    now: Date,
  ): Promise<AdmitCardJobView>;
  findJob(id: string): Promise<AdmitCardJobView>;
  findCard(id: string): Promise<AdmitCardView>;
  findLatestCard(candidateId: string): Promise<AdmitCardView | null>;
  verify(token: string): Promise<AdmitCardVerification>;
}

export class PrismaAdmitCardRepository implements AdmitCardRepository {
  constructor(private readonly prisma: AdmitCardPrismaClient) {}

  async listJobs(
    input: AdmitCardJobListInput,
  ): Promise<{ items: AdmitCardJobView[]; total: number }> {
    const where = { candidateId: input.candidateId, status: input.status };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.admitCardJob.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      }),
      this.prisma.admitCardJob.count({ where }),
    ]);
    return { items: rows.map(toJobView), total };
  }

  async listCards(
    input: AdmitCardListInput,
  ): Promise<{ items: AdmitCardView[]; total: number }> {
    const where = { candidateId: input.candidateId, status: input.status };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.admitCard.findMany({
        where,
        orderBy: [{ candidateId: 'asc' }, { version: 'desc' }],
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      }),
      this.prisma.admitCard.count({ where }),
    ]);
    return { items: rows.map(toCardView), total };
  }

  enqueue(
    input: CreateAdmitCardJobInput,
    inputHash: string,
    priority: number,
    correlationId: string,
    now: Date,
  ): Promise<AdmitCardJobView> {
    return this.prisma.$transaction(
      async (tx) => {
        const inserted = await tx.$queryRaw<JobRow[]>`
          INSERT INTO "admit_card"."AdmitCardJob" (
            "id", "candidateId", "version", "queueIntent", "priority",
            "correlationId", "inputHash", "payload", "status", "attempts",
            "availableAt", "createdAt", "updatedAt"
          ) VALUES (
            gen_random_uuid(), ${input.candidateId}::uuid, ${input.version},
            ${input.queueIntent}::"admit_card"."AdmitCardQueueIntent",
            ${priority}, ${correlationId}, ${inputHash},
            ${JSON.stringify(input.document)}::jsonb, 'QUEUED', 0,
            ${now}, ${now}, ${now}
          )
          ON CONFLICT ("candidateId", "version") DO NOTHING
          RETURNING "id", "candidateId", "version", "queueIntent", "priority", "inputHash",
                    "status", "attempts", "lastError", "createdAt", "updatedAt"
        `;

        const row = inserted[0] ?? (await this.findJobRowByVersion(
          tx,
          input.candidateId,
          input.version,
        ));
        if (!row) {
          throw new ConflictError('Admit-card job could not be created');
        }
        if (row.inputHash !== inputHash) {
          throw new ConflictError('Admit-card version was already used with different input');
        }
        if (inserted[0]) {
          await tx.$executeRaw`
            INSERT INTO "admit_card"."OutboxMessage" (
              "id", "eventId", "type", "version", "correlationId", "causationId",
              "occurredAt", "producer", "payload", "createdAt", "availableAt", "attempts"
            ) VALUES (
              gen_random_uuid(), ${`admit-card-queued:${input.candidateId}:${input.version}`},
              'admit-card.queued', 1, ${correlationId}, ${row.id},
              ${now}, 'admit-card-service',
              ${JSON.stringify({
                jobId: row.id,
                candidateId: input.candidateId,
                version: input.version,
                queueIntent: input.queueIntent,
                priority,
              })}::jsonb,
              ${now}, ${now}, 0
            )
            ON CONFLICT ("eventId") DO NOTHING
          `;
        }
        return toJobView(row);
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  async findJob(id: string): Promise<AdmitCardJobView> {
    const rows = await this.prisma.$queryRaw<JobRow[]>`
      SELECT "id", "candidateId", "version", "queueIntent", "priority", "inputHash",
             "status", "attempts", "lastError", "createdAt", "updatedAt"
      FROM "admit_card"."AdmitCardJob"
      WHERE "id" = ${id}::uuid
    `;
    const row = rows[0];
    if (!row) {
      throw new NotFoundError('Admit-card job not found');
    }
    return toJobView(row);
  }

  async findCard(id: string): Promise<AdmitCardView> {
    const card = await this.prisma.admitCard.findUnique({ where: { id } });
    if (!card) throw new NotFoundError('Admit card not found');
    return toCardView(card);
  }

  async findLatestCard(candidateId: string): Promise<AdmitCardView | null> {
    const card = await this.prisma.admitCard.findFirst({
      where: { candidateId },
      orderBy: { version: 'desc' },
    });
    return card ? toCardView(card) : null;
  }

  async verify(token: string): Promise<AdmitCardVerification> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        candidateId: string;
        version: number;
        status: string;
        objectKey: string;
        generatedAt: Date;
      }>
    >`
      SELECT "candidateId", "version", "status", "objectKey", "generatedAt"
      FROM "admit_card"."AdmitCard" card
      WHERE card."verificationToken" = ${token}
        AND card."version" = (
          SELECT MAX("version")
          FROM "admit_card"."AdmitCard" newer
          WHERE newer."candidateId" = card."candidateId"
        )
    `;
    const row = rows[0];
    if (!row) throw new NotFoundError('Admit card not found or invalid');
    if (
      row.status !== 'READY' &&
      row.status !== 'REPLACED' &&
      row.status !== 'WITHDRAWN' &&
      row.status !== 'FAILED'
    ) {
      throw new ConflictError('Admit card contains an unsupported status');
    }
    return {
      candidateId: row.candidateId,
      version: row.version,
      status: row.status,
      valid: row.status === 'READY',
      objectKey: row.status === 'READY' ? row.objectKey : null,
      generatedAt: row.generatedAt,
    };
  }

  private async findJobRowByVersion(
    tx: Parameters<Parameters<AdmitCardPrismaClient['$transaction']>[0]>[0],
    candidateId: string,
    version: number,
  ): Promise<JobRow | undefined> {
    const rows = await tx.$queryRaw<JobRow[]>`
      SELECT "id", "candidateId", "version", "queueIntent", "priority", "inputHash",
             "status", "attempts", "lastError", "createdAt", "updatedAt"
      FROM "admit_card"."AdmitCardJob"
      WHERE "candidateId" = ${candidateId}::uuid AND "version" = ${version}
    `;
    return rows[0];
  }
}

function toCardView(row: {
  id: string;
  candidateId: string;
  version: number;
  status: string;
  objectKey: string;
  checksum: string;
  verificationToken: string;
  generatedAt: Date;
}): AdmitCardView {
  if (!['QUEUED', 'GENERATING', 'READY', 'FAILED', 'REPLACED', 'WITHDRAWN'].includes(row.status)) {
    throw new ConflictError('Admit card contains an unsupported status');
  }
  return { ...row, status: row.status as AdmitCardStatus };
}

function toJobView(row: JobRow): AdmitCardJobView {
  const queueIntent = parseQueueIntent(row.queueIntent);
  if (
    row.status !== 'QUEUED' &&
    row.status !== 'GENERATING' &&
    row.status !== 'READY' &&
    row.status !== 'FAILED'
  ) {
    throw new ConflictError('Admit-card job contains an unsupported status');
  }
  return {
    id: row.id,
    candidateId: row.candidateId,
    version: row.version,
    queueIntent,
    priority: row.priority,
    status: row.status,
    attempts: row.attempts,
    lastError: row.lastError,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function parseQueueIntent(value: string): AdmitCardQueueIntent {
  if (value !== 'URGENT' && value !== 'BULK') {
    throw new ConflictError('Admit-card job contains an unsupported queue intent');
  }
  return value;
}

import { createHash } from 'node:crypto';
import { ForbiddenError, ConflictError, type Clock } from '@parikshahub/shared';
import type { AdmitCardRepository } from './repository';
import type { AdmitCardObjectStore } from './objectStore';
import type { DemoRole } from '@parikshahub/shared';
import type {
  AdmitCardDownload,
  AdmitCardJobListInput,
  AdmitCardListInput,
  AdmitCardJobView,
  AdmitCardVerification,
  CreateAdmitCardJobInput,
} from './types';

const PRIORITY_BY_INTENT = {
  URGENT: 100,
  BULK: 10,
} as const;

export class AdmitCardService {
  constructor(
    private readonly repository: AdmitCardRepository,
    private readonly objectStore: AdmitCardObjectStore,
    private readonly clock: Clock,
  ) {}

  enqueue(
    input: CreateAdmitCardJobInput,
    correlationId: string,
  ): Promise<AdmitCardJobView> {
    const inputHash = createHash('sha256')
      .update(JSON.stringify(input))
      .digest('hex');
    return this.repository.enqueue(
      input,
      inputHash,
      PRIORITY_BY_INTENT[input.queueIntent],
      correlationId,
      this.clock.now(),
    );
  }

  getJob(jobId: string): Promise<AdmitCardJobView> {
    return this.repository.findJob(jobId);
  }

  async getJobFor(jobId: string, candidateId: string): Promise<AdmitCardJobView> {
    const job = await this.repository.findJob(jobId);
    if (job.candidateId !== candidateId) {
      throw new ForbiddenError('Candidates can only access their own admit-card jobs');
    }
    return job;
  }

  listJobs(input: AdmitCardJobListInput) {
    return this.repository.listJobs(input);
  }

  listCards(input: AdmitCardListInput) {
    return this.repository.listCards(input);
  }

  async ownStatus(candidateId: string) {
    const [jobs, cards, latestCard] = await Promise.all([
      this.repository.listJobs({ page: 1, pageSize: 100, candidateId }),
      this.repository.listCards({ page: 1, pageSize: 100, candidateId }),
      this.repository.findLatestCard(candidateId),
    ]);
    return { jobs: jobs.items, cards: cards.items, latestCard };
  }

  async download(
    cardId: string,
    actor: { role: DemoRole; userId: string },
  ): Promise<AdmitCardDownload> {
    const card = await this.repository.findCard(cardId);
    if (actor.role === 'Candidate' && card.candidateId !== actor.userId) {
      throw new ForbiddenError('Candidates can only download their own admit card');
    }
    const latest = await this.repository.findLatestCard(card.candidateId);
    if (!latest || latest.id !== card.id || latest.version !== card.version || card.status !== 'READY') {
      throw new ConflictError('Admit card is not currently available for download');
    }
    return {
      card,
      stream: await this.objectStore.get(card.objectKey),
      fileName: `admit-card-${card.candidateId}-v${card.version}.pdf`,
    };
  }

  verify(token: string): Promise<AdmitCardVerification> {
    return this.repository.verify(token);
  }
}

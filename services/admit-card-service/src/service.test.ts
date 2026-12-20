import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import type { Clock } from '@parikshahub/shared';
import type { AdmitCardRepository } from './repository';
import { AdmitCardService } from './service';
import type { AdmitCardView } from './types';

const cardV1: AdmitCardView = {
  id: '8c0f1f5f-3a2d-4d5a-9c2c-6b6f2f3f3f01',
  candidateId: 'b2e9c9b7-a8ed-4e77-a5e2-8e2d14f6c001',
  version: 1,
  status: 'REPLACED',
  objectKey: 'candidate/v1/admit-card.pdf',
  checksum: 'a'.repeat(64),
  verificationToken: 'b'.repeat(64),
  generatedAt: new Date('2026-12-20T00:00:00.000Z'),
};
const cardV2: AdmitCardView = {
  ...cardV1,
  id: '8c0f1f5f-3a2d-4d5a-9c2c-6b6f2f3f3f02',
  version: 2,
  status: 'READY',
  objectKey: 'candidate/v2/admit-card.pdf',
};
const clock: Clock = { now: () => cardV2.generatedAt };

function repository(cards: readonly AdmitCardView[]): AdmitCardRepository {
  return {
    listJobs: async () => ({ items: [], total: 0 }),
    listCards: async (input) => ({
      items: cards.filter((card) => !input.candidateId || card.candidateId === input.candidateId),
      total: cards.length,
    }),
    enqueue: async () => {
      throw new Error('Unexpected call');
    },
    findJob: async () => {
      throw new Error('Unexpected call');
    },
    findCard: async (id) => {
      const card = cards.find((item) => item.id === id);
      if (!card) throw new Error('Unexpected card ID');
      return card;
    },
    findLatestCard: async (candidateId) =>
      cards
        .filter((card) => card.candidateId === candidateId)
        .sort((left, right) => right.version - left.version)[0] ?? null,
    verify: async () => {
      throw new Error('Unexpected call');
    },
  };
}

describe('AdmitCardService version resolution', () => {
  it('rejects download of an older replaced card even if the old row is READY', async () => {
    const staleButReady = { ...cardV1, status: 'READY' as const };
    const service = new AdmitCardService(
      repository([staleButReady, cardV2]),
      { get: async () => Readable.from(Buffer.from('pdf')) },
      clock,
    );

    await expect(service.download(staleButReady.id, {
      role: 'Candidate',
      userId: staleButReady.candidateId,
    })).rejects.toThrow('not currently available');
  });

  it('resolves and downloads only the latest READY candidate card', async () => {
    const service = new AdmitCardService(
      repository([cardV1, cardV2]),
      { get: async () => Readable.from(Buffer.from('pdf')) },
      clock,
    );

    expect(await service.ownStatus(cardV2.candidateId)).toMatchObject({ latestCard: cardV2 });
    await expect(service.download(cardV2.id, {
      role: 'Candidate',
      userId: cardV2.candidateId,
    })).resolves.toMatchObject({ card: cardV2 });
  });
});

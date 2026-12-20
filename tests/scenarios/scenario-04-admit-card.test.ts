import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  generateAdmitCardPdf,
  objectKeyFor,
} from '../../workers/admit-card-worker/src';

describe('Scenario 4: admit-card worker recovery', () => {
  it('generates deterministic versioned output so a redelivery overwrites the same object', () => {
    const input = {
      candidateName: 'Candidate',
      rollNumber: 'PH-0042',
      examName: 'Recruitment Examination',
      examDate: '2026-12-20',
      centreName: 'Saptagiri Test Centre',
      centreAddress: 'Main Road',
      shiftLabel: 'Morning',
    };
    const first = generateAdmitCardPdf({
      candidateId: 'b2e9c9b7-a8ed-4e77-a5e2-8e2d14f6c001',
      version: 1,
      ...input,
    });
    const redelivery = generateAdmitCardPdf({
      candidateId: 'b2e9c9b7-a8ed-4e77-a5e2-8e2d14f6c001',
      version: 1,
      ...input,
    });
    const changedVersion = generateAdmitCardPdf({
      candidateId: 'b2e9c9b7-a8ed-4e77-a5e2-8e2d14f6c001',
      version: 2,
      ...input,
    });

    expect(first.bytes.toString('ascii')).toMatch(/^%PDF-1\.4/);
    expect(first.checksum).toBe(createHash('sha256').update(first.bytes).digest('hex'));
    expect(redelivery).toEqual(first);
    expect(changedVersion.checksum).not.toBe(first.checksum);
    expect(objectKeyFor({
      id: 'job',
      candidateId: 'b2e9c9b7-a8ed-4e77-a5e2-8e2d14f6c001',
      version: 2,
      queueIntent: 'URGENT',
      priority: 100,
      correlationId: 'correlation',
      attempts: 2,
      payload: input,
    })).toBe('b2e9c9b7-a8ed-4e77-a5e2-8e2d14f6c001/v2/admit-card.pdf');
  });
});

import { Prisma } from '@parikshahub/database/scoring';
import { describe, expect, it } from 'vitest';
import {
  calculateNormalizationStats,
  createNormalizedScore,
  explainScoreChanges,
  normalizeScore,
  scoreAnswers,
} from './engine';

const source = {
  sheetId: '4c4a0fdd-a676-4f4b-8c76-4355251176b0',
  sourceImageHash: 'f'.repeat(64),
  sourceImageObjectKey: 'sheets/batch-1/sheet-1.png',
  shiftId: 'shift-1',
};

describe('scoring engine', () => {
  it('awards quarter-mark integers, accepts any multi-correct option, and marks dropped questions for blanks', () => {
    const scored = scoreAnswers({
      ...source,
      answerKeyVersion: 1,
      questions: [
        { questionNumber: 1, status: 'ACTIVE', correctOptions: ['A', 'C'] },
        { questionNumber: 2, status: 'ACTIVE', correctOptions: ['B'] },
        { questionNumber: 3, status: 'ACTIVE', correctOptions: ['D'] },
        { questionNumber: 4, status: 'DROPPED', correctOptions: [] },
      ],
      answers: { 1: 'C', 2: 'X', 3: '', 4: null },
    });

    expect(scored.rawMarkQuarter).toBe(7);
    expect(scored.wrongAnswers).toBe(1);
    expect(scored.explanation.map((question) => question.result)).toEqual([
      'CORRECT',
      'WRONG',
      'BLANK',
      'DROPPED',
    ]);
    expect(scored.explanation[3]?.awardedQuarterMarks).toBe(4);
    expect(scored.sourceImageHash).toBe(source.sourceImageHash);
    expect(scored.sourceImageObjectKey).toBe(source.sourceImageObjectKey);
  });

  it('uses population statistics and rounds only the normalized final mark half-up', () => {
    const shift = calculateNormalizationStats([0, 4]);
    const overall = calculateNormalizationStats([0, 4, 8]);

    expect(shift.mean.toString()).toBe('0.5');
    expect(shift.standardDeviation.toString()).toBe('0.5');
    expect(normalizeScore(0, shift, overall).toString()).toBe('0.18');
    expect(normalizeScore(4, shift, overall).toString()).toBe('1.82');
    expect(
      normalizeScore(
        0,
        { count: 1, mean: new Prisma.Decimal('0'), standardDeviation: new Prisma.Decimal('0') },
        { count: 1, mean: new Prisma.Decimal('1.005'), standardDeviation: new Prisma.Decimal('0') },
      ).toString(),
    ).toBe('1.01');
  });

  it('explains changed answers and the dropped-question bonus for one candidate', () => {
    const original = scoreAnswers({
      ...source,
      answerKeyVersion: 1,
      questions: [
        { questionNumber: 1, status: 'ACTIVE', correctOptions: ['A'] },
        { questionNumber: 2, status: 'ACTIVE', correctOptions: ['B'] },
        { questionNumber: 3, status: 'ACTIVE', correctOptions: ['C'] },
        { questionNumber: 4, status: 'ACTIVE', correctOptions: ['D'] },
        { questionNumber: 5, status: 'ACTIVE', correctOptions: ['A'] },
      ],
      answers: { 1: 'B', 2: 'C', 3: 'D', 4: null, 5: 'C' },
    });
    const revised = scoreAnswers({
      ...source,
      answerKeyVersion: 2,
      questions: [
        { questionNumber: 1, status: 'ACTIVE', correctOptions: ['B'] },
        { questionNumber: 2, status: 'ACTIVE', correctOptions: ['C'] },
        { questionNumber: 3, status: 'ACTIVE', correctOptions: ['D'] },
        { questionNumber: 4, status: 'DROPPED', correctOptions: [] },
        { questionNumber: 5, status: 'ACTIVE', correctOptions: ['B'] },
      ],
      answers: { 1: 'B', 2: 'C', 3: 'D', 4: null, 5: 'C' },
    });

    const changes = explainScoreChanges(original, revised);

    expect(changes).toHaveLength(5);
    expect(changes.map((change) => change.nextQuarterMarks)).toEqual([4, 4, 4, 4, -1]);
    expect(changes[3]?.reason).toContain('every candidate receives +1');
    expect(changes[4]?.reason).toContain('award remains -0.25');
  });

  it('preserves normalization provenance and rejects invalid statistics or image hashes', () => {
    const scored = scoreAnswers({
      ...source,
      answerKeyVersion: 1,
      questions: [{ questionNumber: 1, status: 'ACTIVE', correctOptions: ['A'] }],
      answers: { 1: 'A' },
    });
    const stats = calculateNormalizationStats([4]);
    const normalized = createNormalizedScore(
      scored,
      { id: 'normalization-run-1', version: 1 },
      stats,
      stats,
    );

    expect(normalized.normalizationRunId).toBe('normalization-run-1');
    expect(normalized.normalizationVersion).toBe(1);
    expect(normalized.normalizedMark.toString()).toBe('1');
    expect(() =>
      scoreAnswers({
        ...source,
        sourceImageHash: 'invalid',
        answerKeyVersion: 1,
        questions: [],
        answers: {},
      }),
    ).toThrow('Score provenance is incomplete');
    expect(() =>
      normalizeScore(
        0,
        {
          count: 1,
          mean: new Prisma.Decimal(0),
          standardDeviation: new Prisma.Decimal(-1),
        },
        stats,
      ),
    ).toThrow('Normalization statistics are invalid');
  });

  it('rejects invalid keys and empty normalization populations', () => {
    expect(() =>
      scoreAnswers({
        ...source,
        answerKeyVersion: 1,
        questions: [{ questionNumber: 1, status: 'ACTIVE', correctOptions: [] }],
        answers: {},
      }),
    ).toThrow('Answer key contains an invalid question');
    expect(() => calculateNormalizationStats([])).toThrow(
      'Normalization requires non-empty integer quarter-marks',
    );
  });
});

import { describe, expect, it } from 'vitest';
import {
  calculateNormalizationStats,
  createNormalizedScore,
  explainScoreChanges,
  scoreAnswers,
} from '../../services/scoring-service/src/engine';

const seed = Number(process.env.SCENARIO_SEED ?? '1');
if (!Number.isSafeInteger(seed) || seed < 0) {
  throw new Error('SCENARIO_SEED must be a non-negative safe integer');
}

describe('Scenario 10 — revised key and rescoring domain core', () => {
  it(`rescoring reflects three key changes and one dropped question (seed ${seed})`, () => {
    process.stdout.write(`Scenario 10 seed: ${seed}\n`);
    const sheetId = `scenario-10-sheet-${seed}`;
    const common = {
      sheetId,
      sourceImageHash: 'a'.repeat(64),
      sourceImageObjectKey: `sheets/scenario-10/${seed}.png`,
      shiftId: 'shift-1',
      answers: { 1: 'B', 2: 'C', 3: 'D', 4: null },
    };
    const previous = scoreAnswers({
      ...common,
      answerKeyVersion: 1,
      questions: [
        { questionNumber: 1, status: 'ACTIVE', correctOptions: ['A'] },
        { questionNumber: 2, status: 'ACTIVE', correctOptions: ['B'] },
        { questionNumber: 3, status: 'ACTIVE', correctOptions: ['C'] },
        { questionNumber: 4, status: 'ACTIVE', correctOptions: ['A'] },
      ],
    });
    const revised = scoreAnswers({
      ...common,
      answerKeyVersion: 2,
      questions: [
        { questionNumber: 1, status: 'ACTIVE', correctOptions: ['B'] },
        { questionNumber: 2, status: 'ACTIVE', correctOptions: ['C'] },
        { questionNumber: 3, status: 'ACTIVE', correctOptions: ['D'] },
        { questionNumber: 4, status: 'DROPPED', correctOptions: [] },
      ],
    });
    const changes = explainScoreChanges(previous, revised);
    const populationStats = calculateNormalizationStats([
      previous.rawMarkQuarter,
      revised.rawMarkQuarter,
    ]);
    const normalized = createNormalizedScore(
      revised,
      { id: `normalization-${seed}`, version: 1 },
      populationStats,
      populationStats,
    );

    expect(previous.rawMarkQuarter).toBe(-3);
    expect(revised.rawMarkQuarter).toBe(16);
    expect(changes).toHaveLength(4);
    expect(changes.slice(0, 3).map((change) => change.nextResult)).toEqual([
      'CORRECT',
      'CORRECT',
      'CORRECT',
    ]);
    expect(changes[3]?.reason).toContain('every candidate receives +1');
    expect(normalized.answerKeyVersion).toBe(2);
    expect(normalized.normalizationVersion).toBe(1);
    expect(normalized.normalizedMark.toString()).toBe('4');
  });
});

import { Prisma } from '@parikshahub/database/scoring';
import { ValidationError } from '@parikshahub/shared';

export type QuestionStatus = 'ACTIVE' | 'DROPPED';
export type AnswerResult = 'CORRECT' | 'WRONG' | 'BLANK' | 'DROPPED';

export interface AnswerKeyQuestion {
  questionNumber: number;
  status: QuestionStatus;
  correctOptions: readonly string[];
}

export interface AnswerExplanation {
  questionNumber: number;
  answer: string | null;
  correctOptions: readonly string[];
  result: AnswerResult;
  awardedQuarterMarks: 4 | 0 | -1;
}

export interface ScoredAnswers {
  sheetId: string;
  sourceImageHash: string;
  sourceImageObjectKey: string;
  shiftId: string;
  answerKeyVersion: number;
  rawMarkQuarter: number;
  wrongAnswers: number;
  explanation: AnswerExplanation[];
}

export interface NormalizationStats {
  count: number;
  mean: Prisma.Decimal;
  standardDeviation: Prisma.Decimal;
}

export interface NormalizedScore extends ScoredAnswers {
  normalizationRunId: string;
  normalizationVersion: number;
  normalizedMark: Prisma.Decimal;
}

export interface ScoreChange {
  questionNumber: number;
  answer: string | null;
  previousResult: AnswerResult;
  nextResult: AnswerResult;
  previousQuarterMarks: 4 | 0 | -1;
  nextQuarterMarks: 4 | 0 | -1;
  reason: string;
}

function validateAnswerKey(questions: readonly AnswerKeyQuestion[]): void {
  const seen = new Set<number>();
  for (const question of questions) {
    if (
      !Number.isSafeInteger(question.questionNumber) ||
      question.questionNumber < 1 ||
      seen.has(question.questionNumber) ||
      question.correctOptions.some((option) => option.trim().length === 0) ||
      new Set(question.correctOptions).size !== question.correctOptions.length ||
      (question.status === 'ACTIVE' && question.correctOptions.length === 0)
    ) {
      throw new ValidationError('Answer key contains an invalid question');
    }
    seen.add(question.questionNumber);
  }
}

export function scoreAnswers(input: {
  sheetId: string;
  sourceImageHash: string;
  sourceImageObjectKey: string;
  shiftId: string;
  answerKeyVersion: number;
  questions: readonly AnswerKeyQuestion[];
  answers: Readonly<Record<number, string | null | undefined>>;
}): ScoredAnswers {
  validateAnswerKey(input.questions);
  if (
    !input.sheetId.trim() ||
    !/^[a-f\d]{64}$/i.test(input.sourceImageHash) ||
    !input.sourceImageObjectKey.trim() ||
    !input.shiftId.trim() ||
    !Number.isSafeInteger(input.answerKeyVersion) ||
    input.answerKeyVersion < 1
  ) {
    throw new ValidationError('Score provenance is incomplete');
  }

  let rawMarkQuarter = 0;
  let wrongAnswers = 0;
  const explanation = input.questions
    .slice()
    .sort((left, right) => left.questionNumber - right.questionNumber)
    .map((question): AnswerExplanation => {
      const submitted = input.answers[question.questionNumber];
      const answer = submitted?.trim() || null;
      if (question.status === 'DROPPED') {
        rawMarkQuarter += 4;
        return {
          questionNumber: question.questionNumber,
          answer,
          correctOptions: question.correctOptions.slice(),
          result: 'DROPPED',
          awardedQuarterMarks: 4,
        };
      }
      if (answer === null) {
        return {
          questionNumber: question.questionNumber,
          answer: null,
          correctOptions: question.correctOptions.slice(),
          result: 'BLANK',
          awardedQuarterMarks: 0,
        };
      }
      if (question.correctOptions.includes(answer)) {
        rawMarkQuarter += 4;
        return {
          questionNumber: question.questionNumber,
          answer,
          correctOptions: question.correctOptions.slice(),
          result: 'CORRECT',
          awardedQuarterMarks: 4,
        };
      }
      rawMarkQuarter -= 1;
      wrongAnswers += 1;
      return {
        questionNumber: question.questionNumber,
        answer,
        correctOptions: question.correctOptions.slice(),
        result: 'WRONG',
        awardedQuarterMarks: -1,
      };
    });

  return {
    sheetId: input.sheetId,
    sourceImageHash: input.sourceImageHash,
    sourceImageObjectKey: input.sourceImageObjectKey,
    shiftId: input.shiftId,
    answerKeyVersion: input.answerKeyVersion,
    rawMarkQuarter,
    wrongAnswers,
    explanation,
  };
}

export function calculateNormalizationStats(
  rawMarksQuarter: readonly number[],
): NormalizationStats {
  if (rawMarksQuarter.length === 0 || rawMarksQuarter.some((mark) => !Number.isSafeInteger(mark))) {
    throw new ValidationError('Normalization requires non-empty integer quarter-marks');
  }

  const marks = rawMarksQuarter.map((mark) => new Prisma.Decimal(mark).div(4));
  const sum = marks.reduce((total, mark) => total.plus(mark), new Prisma.Decimal(0));
  const mean = sum.div(marks.length);
  const squaredDifferenceSum = marks.reduce(
    (total, mark) => total.plus(mark.minus(mean).pow(2)),
    new Prisma.Decimal(0),
  );
  const variance = squaredDifferenceSum.div(marks.length);

  return {
    count: marks.length,
    mean,
    standardDeviation: variance.sqrt(),
  };
}

export function normalizeScore(
  rawMarkQuarter: number,
  shift: NormalizationStats,
  overall: NormalizationStats,
): Prisma.Decimal {
  if (!Number.isSafeInteger(rawMarkQuarter)) {
    throw new ValidationError('Raw mark must be an integer number of quarter-marks');
  }
  for (const stats of [shift, overall]) {
    if (
      !Number.isSafeInteger(stats.count) ||
      stats.count < 1 ||
      !stats.mean.isFinite() ||
      !stats.standardDeviation.isFinite() ||
      stats.standardDeviation.isNegative()
    ) {
      throw new ValidationError('Normalization statistics are invalid');
    }
  }

  const roundingMode = Prisma.Decimal.ROUND_HALF_UP;
  if (shift.standardDeviation.isZero()) {
    return overall.mean.toDecimalPlaces(2, roundingMode);
  }

  return new Prisma.Decimal(rawMarkQuarter)
    .div(4)
    .minus(shift.mean)
    .div(shift.standardDeviation)
    .mul(overall.standardDeviation)
    .plus(overall.mean)
    .toDecimalPlaces(2, roundingMode);
}

export function createNormalizedScore(
  scored: ScoredAnswers,
  normalizationRun: { id: string; version: number },
  overallStats: NormalizationStats,
  shiftStats: NormalizationStats,
): NormalizedScore {
  if (
    !normalizationRun.id.trim() ||
    !Number.isSafeInteger(normalizationRun.version) ||
    normalizationRun.version < 1
  ) {
    throw new ValidationError('Normalization run provenance is incomplete');
  }
  return {
    ...scored,
    normalizationRunId: normalizationRun.id,
    normalizationVersion: normalizationRun.version,
    normalizedMark: normalizeScore(scored.rawMarkQuarter, shiftStats, overallStats),
  };
}

export function explainScoreChanges(
  previous: ScoredAnswers,
  revised: ScoredAnswers,
): ScoreChange[] {
  if (previous.sheetId !== revised.sheetId) {
    throw new ValidationError('Cannot compare scores from different sheets');
  }
  const previousByQuestion = new Map(
    previous.explanation.map((question) => [question.questionNumber, question]),
  );
  const revisedByQuestion = new Map(
    revised.explanation.map((question) => [question.questionNumber, question]),
  );
  const questionNumbers = [
    ...new Set([...previousByQuestion.keys(), ...revisedByQuestion.keys()]),
  ].sort((left, right) => left - right);

  return questionNumbers.flatMap((questionNumber) => {
    const before = previousByQuestion.get(questionNumber);
    const after = revisedByQuestion.get(questionNumber);
    if (!before || !after) {
      const result = after ?? before;
      if (!result) {
        return [];
      }
      return [
        {
          questionNumber,
          answer: result.answer,
          previousResult: before?.result ?? 'BLANK',
          nextResult: after?.result ?? 'BLANK',
          previousQuarterMarks: before?.awardedQuarterMarks ?? 0,
          nextQuarterMarks: after?.awardedQuarterMarks ?? 0,
          reason: 'Question was added or removed from the key version.',
        },
      ];
    }

    const keyChanged =
      (before.result === 'DROPPED') !== (after.result === 'DROPPED') ||
      before.correctOptions.join('\u0000') !== after.correctOptions.join('\u0000');
    if (
      !keyChanged &&
      before.result === after.result &&
      before.awardedQuarterMarks === after.awardedQuarterMarks
    ) {
      return [];
    }

    return [
      {
        questionNumber,
        answer: after.answer,
        previousResult: before.result,
        nextResult: after.result,
        previousQuarterMarks: before.awardedQuarterMarks,
        nextQuarterMarks: after.awardedQuarterMarks,
        reason:
          after.result === 'DROPPED'
            ? 'The question was dropped; every candidate receives +1 mark.'
            : before.result === 'DROPPED'
              ? `The question was restored; this candidate's award changed from ${formatQuarterMarks(before.awardedQuarterMarks)} to ${formatQuarterMarks(after.awardedQuarterMarks)}.`
              : before.awardedQuarterMarks === after.awardedQuarterMarks
                ? `The revised key changed, but this candidate's award remains ${formatQuarterMarks(after.awardedQuarterMarks)}.`
                : `The revised key changed this answer's award from ${formatQuarterMarks(before.awardedQuarterMarks)} to ${formatQuarterMarks(after.awardedQuarterMarks)}.`,
      },
    ];
  });
}

function formatQuarterMarks(quarterMarks: 4 | 0 | -1): string {
  if (quarterMarks === 4) {
    return '1';
  }
  if (quarterMarks === -1) {
    return '-0.25';
  }
  return '0';
}

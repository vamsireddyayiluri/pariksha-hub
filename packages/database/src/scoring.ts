export {
  Prisma,
  PrismaClient as ScoringPrismaClient,
} from '../generated/scoring';
export type {
  AnswerKeyVersion,
  NormalizationRun,
} from '../generated/scoring';
import type { Score as GeneratedScore } from '../generated/scoring';

export type Score = GeneratedScore & {
  candidateId: string | null;
};

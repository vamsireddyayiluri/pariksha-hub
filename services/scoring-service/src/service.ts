import { Prisma } from '@parikshahub/database/scoring';
import { ConflictError, ValidationError, type Clock } from '@parikshahub/shared';
import { z } from 'zod';
import {
  createNormalizedScore,
  explainScoreChanges,
  scoreAnswers,
  type AnswerExplanation,
  type AnswerKeyQuestion,
} from './engine';
import type {
  CandidateAssociation,
  CandidateScoreChangeView,
  CandidateScoreView,
  RescoreJobListInput,
  RescoreJobView,
  ScoreListInput,
  RevisionCreation,
  ScoringRepository,
  SourceScoreView,
} from './repository';

const questionSchema = z.object({
  questionNumber: z.number().int().positive(),
  status: z.enum(['ACTIVE', 'DROPPED']),
  correctOptions: z.array(z.string().trim().min(1)).default([]),
});

const answerExplanationSchema = z.object({
  questionNumber: z.number().int().positive(),
  answer: z.string().nullable(),
  correctOptions: z.array(z.string()),
  result: z.enum(['CORRECT', 'WRONG', 'BLANK', 'DROPPED']),
  awardedQuarterMarks: z.union([z.literal(4), z.literal(0), z.literal(-1)]),
});

const scoreExplanationSchema = z.union([
  z.array(answerExplanationSchema),
  z.object({ questions: z.array(answerExplanationSchema) }),
]);

export interface RevisedKeyInput {
  shiftId: string;
  questions: AnswerKeyQuestion[];
  reason: string;
}

export interface RescoreWorkerOptions {
  workerId: string;
  leaseMs?: number;
  normalizationBatchSize?: number;
  maxLeaseAttempts?: number;
}

export class ScoringService {
  constructor(
    private readonly repository: ScoringRepository,
    private readonly clock: Clock,
  ) {}

  publishRevisedKey(input: RevisedKeyInput, correlationId: string): Promise<RevisionCreation> {
    this.validateQuestions(input.questions);
    return this.repository.createRevision(
      { ...input, correlationId },
      this.clock.now(),
    );
  }

  getRescoreJob(jobId: string): Promise<RescoreJobView> {
    return this.repository.findJob(jobId);
  }

  listFinalKeys() {
    return this.repository.listFinalKeys();
  }

  listRescoreJobs(input: RescoreJobListInput) {
    return this.repository.listJobs(input);
  }

  listScores(input: ScoreListInput) {
    return this.repository.listScores(input);
  }

  listScoreRevisions(sheetId: string) {
    return this.repository.findScoreRevisions(sheetId);
  }

  listCandidateChanges(sheetId: string) {
    return this.repository.findCandidateChanges(sheetId);
  }

  associateCandidate(sheetId: string, candidateId: string): Promise<CandidateAssociation> {
    return this.repository.associateCandidate(sheetId, candidateId);
  }

  listCandidateScores(candidateId: string): Promise<CandidateScoreView[]> {
    return this.repository.findScoresForCandidate(candidateId);
  }

  listCandidateScoreChanges(candidateId: string): Promise<CandidateScoreChangeView[]> {
    return this.repository.findChangesForCandidate(candidateId);
  }

  async claimAndProcessOne(options: RescoreWorkerOptions): Promise<boolean> {
    const leaseMs = options.leaseMs ?? 60_000;
    const job = await this.repository.claimJob(options.workerId, this.clock.now(), leaseMs);
    if (!job) return false;

    const maxLeaseAttempts = options.maxLeaseAttempts ?? 8;
    if (job.attempts > maxLeaseAttempts) {
      await this.repository.failJob(
        job.id,
        options.workerId,
        `Rescore job exceeded ${maxLeaseAttempts} lease attempts without completion`,
        this.clock.now(),
      );
      return true;
    }

    try {
      await this.processClaimedJob(job, options, leaseMs);
      return true;
    } catch (error) {
      const reason = this.failureMessage(error);
      try {
        await this.repository.failJob(job.id, options.workerId, reason, this.clock.now());
      } catch (compensationError) {
        throw new ConflictError(
          `Rescore job ${job.id} failed and could not be compensated: ${this.failureMessage(compensationError)}`,
        );
      }
      throw new ConflictError(`Rescore job ${job.id} failed: ${reason}`);
    }
  }

  private async processClaimedJob(
    initialJob: RescoreJobView,
    options: RescoreWorkerOptions,
    leaseMs: number,
  ): Promise<void> {
    let job = initialJob;
    const key = await this.repository.getKey(job.shiftId, job.targetAnswerKeyVersion);
    const questions = this.parseQuestions(key.answers);

    if (job.status === 'RUNNING' || job.status === 'PENDING') {
      for (;;) {
        const source = await this.repository.getNextSourceScore(job);
        if (!source) break;
        const previous = this.previousScore(source);
        const answers = Object.fromEntries(
          previous.explanation.map((entry) => [entry.questionNumber, entry.answer]),
        );
        const revised = scoreAnswers({
          sheetId: source.sheetId,
          sourceImageHash: source.sourceImageHash,
          sourceImageObjectKey: source.sourceImageObjectKey,
          shiftId: job.shiftId,
          answerKeyVersion: job.targetAnswerKeyVersion,
          questions,
          answers,
        });
        await this.repository.saveRescoreItem(
          job,
          {
            source,
            revisedRawQuarter: revised.rawMarkQuarter,
            wrongAnswers: revised.wrongAnswers,
            questions: revised.explanation,
            changes: explainScoreChanges(previous, revised),
          },
          this.clock.now(),
        );
        await this.repository.renewLease(job.id, options.workerId, this.clock.now(), leaseMs);
      }
      job = await this.repository.findJob(job.id);
      if (job.processedItemCount !== job.targetItemCount) {
        throw new ConflictError(
          `Rescore population mismatch: ${job.processedItemCount}/${job.targetItemCount}`,
        );
      }
    }

    const shiftStats = await this.repository.getJobStatistics(job.id);
    const overallStats = await this.repository.getOverallStatistics(job);
    const normalizationRun = await this.repository.getOrCreateNormalizationRun(
      job,
      shiftStats,
      overallStats,
      this.clock.now(),
    );
    const batchSize = options.normalizationBatchSize ?? 250;
    for (;;) {
      const items = await this.repository.getNormalizationBatch(job.id, batchSize);
      if (items.length === 0) break;
      const writes = items.map((item) => {
        const scored = {
          sheetId: item.sheetId,
          sourceImageHash: item.sourceImageHash,
          sourceImageObjectKey: item.sourceImageObjectKey,
          shiftId: job.shiftId,
          answerKeyVersion: job.targetAnswerKeyVersion,
          rawMarkQuarter: item.revisedRawQuarter,
          wrongAnswers: item.wrongAnswers,
          explanation: this.parseExplanation(item.explanation).questions,
        };
        const normalized = createNormalizedScore(
          scored,
          normalizationRun,
          overallStats,
          shiftStats,
        );
        return {
          item,
          score: {
            ...normalized,
            explanation: item.explanation as Prisma.InputJsonValue,
            scoredAt: this.clock.now(),
          },
        };
      });
      await this.repository.saveNormalizedScores(
        job,
        options.workerId,
        writes.map((write) => ({
          item: write.item,
          score: {
            sourceImageHash: write.score.sourceImageHash,
            sourceImageObjectKey: write.score.sourceImageObjectKey,
            shiftId: write.score.shiftId,
            answerKeyVersion: write.score.answerKeyVersion,
            normalizationRunId: write.score.normalizationRunId,
            normalizationVersion: write.score.normalizationVersion,
            rawMarkQuarter: write.score.rawMarkQuarter,
            normalizedMark: write.score.normalizedMark,
            wrongAnswers: write.score.wrongAnswers,
            explanation: write.score.explanation,
            scoredAt: write.score.scoredAt,
          },
        })),
        this.clock.now(),
        leaseMs,
      );
    }
    await this.repository.completeJob(job, options.workerId, this.clock.now());
  }

  private parseQuestions(value: Prisma.JsonValue): AnswerKeyQuestion[] {
    const parsed = z.array(questionSchema).safeParse(value);
    if (!parsed.success) {
      throw new ValidationError('Stored revised key is invalid', parsed.error.flatten());
    }
    this.validateQuestions(parsed.data);
    return parsed.data;
  }

  private parseExplanation(value: Prisma.JsonValue): {
    questions: AnswerExplanation[];
  } {
    const parsed = scoreExplanationSchema.safeParse(value);
    if (!parsed.success) {
      throw new ValidationError('Stored score explanation is invalid', parsed.error.flatten());
    }
    return { questions: Array.isArray(parsed.data) ? parsed.data : parsed.data.questions };
  }

  private previousScore(source: SourceScoreView) {
    const parsed = this.parseExplanation(source.explanation);
    return {
      sheetId: source.sheetId,
      sourceImageHash: source.sourceImageHash,
      sourceImageObjectKey: source.sourceImageObjectKey,
      shiftId: source.shiftId,
      answerKeyVersion: source.answerKeyVersion,
      rawMarkQuarter: source.rawMarkQuarter,
      wrongAnswers: source.wrongAnswers,
      explanation: parsed.questions,
    };
  }

  private validateQuestions(questions: readonly AnswerKeyQuestion[]): void {
    if (questions.length === 0) throw new ValidationError('An answer key cannot be empty');
    const seen = new Set<number>();
    for (const question of questions) {
      const parsed = questionSchema.safeParse(question);
      if (
        !parsed.success ||
        seen.has(question.questionNumber) ||
        new Set(question.correctOptions).size !== question.correctOptions.length ||
        (question.status === 'ACTIVE' && question.correctOptions.length === 0)
      ) {
        throw new ValidationError('An answer key contains an invalid question');
      }
      seen.add(question.questionNumber);
    }
  }

  private failureMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : 'Unknown rescore failure';
    return message.slice(0, 4000);
  }
}

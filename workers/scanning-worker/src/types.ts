export interface BatchLease {
  id: string;
  hubId: string;
  batchKey: string;
  manifestHash: string;
  totalChunks: number;
  correlationId: string;
  attempt: number;
}

export interface UploadChunk {
  chunkIndex: number;
  checksum: string;
  sizeBytes: number;
  objectKey: string;
}

export interface AnswerSheetInput {
  candidateId: string;
  contentHash: string;
  sequenceIndex: number;
  objectKey: string;
  content: Buffer;
  shiftId: string | null;
  answers: Record<string, string | null> | null;
}

export interface AssemblyResult {
  batchId: string;
  sheetCount: number;
  uniqueSheetCount: number;
  duplicateSheetCount: number;
}

export interface ObjectStore {
  readIfPresent(objectKey: string): Promise<Buffer | null>;
  put(objectKey: string, data: Buffer): Promise<void>;
}

export interface ScanningWorkerRepository {
  claimBatch(
    workerId: string,
    now: Date,
    leaseUntil: Date,
  ): Promise<BatchLease | null>;
  getChunks(batchId: string): Promise<UploadChunk[]>;
  completeAssembly(
    lease: BatchLease,
    sheets: AnswerSheetInput[],
    workerId: string,
    now: Date,
  ): Promise<AssemblyResult>;
  failAssembly(
    lease: BatchLease,
    workerId: string,
    error: string,
    now: Date,
    maxAttempts: number,
  ): Promise<void>;
}

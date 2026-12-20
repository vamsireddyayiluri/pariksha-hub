export type UploadBatchStatus = 'RECEIVING' | 'ASSEMBLING' | 'COMPLETE' | 'FAILED';

export interface ManifestChunk {
  chunkIndex: number;
  checksum: string;
  sizeBytes: number;
}

export interface CreateBatchInput {
  hubId: string;
  batchKey: string;
  manifestHash: string;
  chunks: ManifestChunk[];
}

export interface UploadChunkInput {
  chunkIndex: number;
  checksum: string;
  sizeBytes: number;
  dataBase64: string;
}

export interface BatchRecord {
  id: string;
  hubId: string;
  batchKey: string;
  manifestHash: string | null;
  totalChunks: number;
  status: UploadBatchStatus;
  correlationId: string;
  manifest: ManifestChunk[];
  createdAt: Date;
  completedAt: Date | null;
}

export interface ChunkRecord {
  id: string;
  batchId: string;
  chunkIndex: number;
  checksum: string;
  sizeBytes: number;
  objectKey: string;
  uploadedAt: Date;
}

export interface BatchProgress {
  batch: BatchRecord;
  uploadedChunks: number[];
  missingChunks: number[];
  objectChecked: boolean;
}

export interface BatchListInput {
  page: number;
  pageSize: number;
  hubId?: string;
  batchKey?: string;
  status?: UploadBatchStatus;
}

export interface BatchListItem extends BatchRecord {
  uploadedChunkCount: number;
}

export interface ObjectStore {
  readIfPresent(objectKey: string): Promise<Buffer | null>;
  put(objectKey: string, data: Buffer): Promise<void>;
}

export interface OperationContext {
  correlationId: string;
}

export interface ScanningActor {
  role: 'ScanOperator' | 'ExamAdmin';
  userId: string;
}

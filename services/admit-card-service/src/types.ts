export type AdmitCardQueueIntent = 'URGENT' | 'BULK';
export type AdmitCardJobStatus = 'QUEUED' | 'GENERATING' | 'READY' | 'FAILED';

export interface AdmitCardDocumentInput {
  candidateName: string;
  rollNumber: string;
  examName: string;
  examDate: string;
  centreName: string;
  centreAddress: string;
  shiftLabel: string;
}

export interface CreateAdmitCardJobInput {
  candidateId: string;
  version: number;
  queueIntent: AdmitCardQueueIntent;
  document: AdmitCardDocumentInput;
}

export interface AdmitCardJobView {
  id: string;
  candidateId: string;
  version: number;
  queueIntent: AdmitCardQueueIntent;
  priority: number;
  status: AdmitCardJobStatus;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdmitCardVerification {
  candidateId: string;
  version: number;
  status: 'READY' | 'REPLACED' | 'WITHDRAWN' | 'FAILED';
  valid: boolean;
  objectKey: string | null;
  generatedAt: Date;
}

export type AdmitCardStatus = 'QUEUED' | 'GENERATING' | 'READY' | 'FAILED' | 'REPLACED' | 'WITHDRAWN';

export interface AdmitCardView {
  id: string;
  candidateId: string;
  version: number;
  status: AdmitCardStatus;
  objectKey: string;
  checksum: string;
  verificationToken: string;
  generatedAt: Date;
}

export interface AdmitCardJobListInput {
  page: number;
  pageSize: number;
  candidateId?: string;
  status?: AdmitCardJobStatus;
}

export interface AdmitCardListInput {
  page: number;
  pageSize: number;
  candidateId?: string;
  status?: AdmitCardStatus;
}

export interface AdmitCardDownload {
  card: AdmitCardView;
  stream: Readable;
  fileName: string;
}

import type { Readable } from 'node:stream';


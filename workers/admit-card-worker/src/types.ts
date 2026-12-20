export type AdmitCardQueue = 'ALL' | 'URGENT' | 'BULK';

export interface AdmitCardPayload {
  candidateName: string;
  rollNumber: string;
  examName: string;
  examDate: string;
  centreName: string;
  centreAddress: string;
  shiftLabel: string;
}

export interface ClaimedAdmitCardJob {
  id: string;
  candidateId: string;
  version: number;
  queueIntent: Exclude<AdmitCardQueue, 'ALL'>;
  priority: number;
  correlationId: string;
  attempts: number;
  payload: AdmitCardPayload;
}

export interface GeneratedAdmitCard {
  objectKey: string;
  checksum: string;
  verificationToken: string;
}

export interface AdmitCardObjectWriter {
  upload(
    bucket: string,
    objectKey: string,
    bytes: Buffer,
    correlationId: string,
  ): Promise<void>;
}

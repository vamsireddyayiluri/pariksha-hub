import type { Applicant, ApplicationStatus, WaiverStatus } from '@parikshahub/database/candidate';

export interface ApplicationInput {
  fullName: string;
  examCode: string;
  category: string;
  dateOfBirth: Date;
  email: string;
  phone: string;
  address: string;
  homeDistrict: string;
  districtPreferences: readonly [string, string, string];
  hasAccessibilityNeeds: boolean;
  requiresGroundFloorSeat: boolean;
  requiresScribe: boolean;
}

export type UpdateApplicationInput = Partial<ApplicationInput>;

export interface ApplicantView {
  id: string;
  applicantNumber: string;
  fullName: string | null;
  examCode: string | null;
  category: string | null;
  dateOfBirth: Date | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  homeDistrict: string | null;
  applicationStatus: ApplicationStatus;
  applicationAt: Date;
  submittedAt: Date | null;
  districtPreferences: readonly [string, string, string];
  hasAccessibilityNeeds: boolean;
  requiresGroundFloorSeat: boolean;
  requiresScribe: boolean;
  waiverStatus: WaiverStatus;
  waiverReason: string | null;
  waiverRequestedAt: Date | null;
  waiverReviewedBy: string | null;
  waiverReviewedAt: Date | null;
  waiverReviewNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ApplicantListFilter {
  page: number;
  pageSize: number;
  applicationStatus?: ApplicationStatus;
  waiverStatus?: WaiverStatus;
  district?: string;
}

export interface ApplicantListItem {
  id: string;
  applicantNumber: string;
  fullName: string | null;
  examCode: string | null;
  applicationStatus: ApplicationStatus;
  homeDistrict: string | null;
  districtPreferences: readonly [string, string, string];
  hasAccessibilityNeeds: boolean;
  requiresGroundFloorSeat: boolean;
  requiresScribe: boolean;
  waiverStatus: WaiverStatus;
  waiverReason: string | null;
}

export interface ApplicantList {
  items: ApplicantListItem[];
  total: number;
}

export interface AllocationPopulationApplicant {
  id: string;
  applicationAt: Date;
  districtPreferences: readonly [string, string, string];
  requiresGroundFloorSeat: boolean;
}

export interface PaymentSummary {
  applicantId: string;
  source: 'candidate-service';
  waiverStatus: WaiverStatus;
  paymentRequired: boolean;
}

export interface WaiverReviewInput {
  decision: 'approve' | 'reject';
  reason?: string;
}

export function applicantNumberFor(userId: string): string {
  return `APP-${userId.replaceAll('-', '').slice(0, 16).toUpperCase()}`;
}

export type ApplicantRecord = Applicant;

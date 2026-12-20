import express from 'express';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  createLogger,
  demoAuthMiddleware,
  registerErrorHandler,
} from '@parikshahub/shared';
import { createCandidateAdminRouter } from './routes';
import type { CandidateService } from './service';
import type { ApplicantListItem, ApplicantView } from './types';

const applicantId = '11111111-1111-4111-8111-111111111111';
const listItem: ApplicantListItem = {
  id: applicantId,
  applicantNumber: 'APP-1111111111111111',
  fullName: 'Test Applicant',
  examCode: 'EXAM-1',
  applicationStatus: 'SUBMITTED',
  homeDistrict: 'Test District',
  districtPreferences: ['Test District', 'Second District', 'Third District'],
  hasAccessibilityNeeds: true,
  requiresGroundFloorSeat: true,
  requiresScribe: false,
  waiverStatus: 'PENDING',
  waiverReason: 'Testing the review workflow',
};
const detail: ApplicantView = {
  ...listItem,
  category: 'GENERAL',
  dateOfBirth: new Date('2000-01-01T00:00:00Z'),
  email: 'test@example.invalid',
  phone: '1234567890',
  address: 'Test address',
  applicationAt: new Date('2026-01-01T00:00:00Z'),
  submittedAt: new Date('2026-01-02T00:00:00Z'),
  waiverRequestedAt: new Date('2026-01-03T00:00:00Z'),
  waiverReviewedBy: null,
  waiverReviewedAt: null,
  waiverReviewNote: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-03T00:00:00Z'),
};
const service = {
  listApplicants: async () => ({ items: [listItem], total: 1 }),
  listWaiverRequests: async () => ({ items: [listItem], total: 1 }),
  listAllocationPopulation: async () => ({
    items: [{
      id: applicantId,
      applicationAt: detail.applicationAt,
      districtPreferences: listItem.districtPreferences,
      requiresGroundFloorSeat: true,
    }],
    total: 1,
  }),
  getApplicantForAdmin: async () => detail,
} as unknown as CandidateService;

describe('candidate admin response authorization and shape', () => {
  const app = express();
  app.use(express.json());
  app.use(demoAuthMiddleware({ enabled: true }));
  app.use('/admin', createCandidateAdminRouter(service));
  registerErrorHandler(app, createLogger('candidate-routes-test', 'silent'));
  let baseUrl = '';
  let close: () => Promise<void>;

  beforeAll(async () => {
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => new Promise<void>((resolve, reject) =>
      server.close((error: Error | undefined) => error ? reject(error) : resolve()));
  });
  afterAll(async () => close());

  test.each([
    '/admin/applicants',
    '/admin/waivers',
    '/admin/allocation-population',
    `/admin/applicants/${applicantId}`,
  ])(
    '%s requires authentication and ExamAdmin',
    async (path) => {
      const anonymous = await fetch(`${baseUrl}${path}`);
      expect(anonymous.status).toBe(401);
      const candidate = await fetch(`${baseUrl}${path}`, {
        headers: { 'x-demo-role': 'Candidate', 'x-demo-user-id': applicantId },
      });
      expect(candidate.status).toBe(403);
    },
  );

  test.each(['/admin/applicants', '/admin/waivers'])(
    '%s returns only the authorized list DTO',
    async (path) => {
      const response = await adminGet(path);
      expect(response.status).toBe(200);
      const body = await response.json() as { data: unknown[] };
      expect(body.data).toEqual([listItem]);
      expect(Object.keys(body.data[0] as object).sort()).toEqual([
        'applicantNumber',
        'applicationStatus',
        'districtPreferences',
        'examCode',
        'fullName',
        'hasAccessibilityNeeds',
        'homeDistrict',
        'id',
        'requiresGroundFloorSeat',
        'requiresScribe',
        'waiverReason',
        'waiverStatus',
      ]);
      expect(body.data[0]).not.toHaveProperty('email');
      expect(body.data[0]).not.toHaveProperty('dateOfBirth');
      expect(body.data[0]).not.toHaveProperty('waiverReviewedBy');
      expect(body.data[0]).not.toHaveProperty('waiverReviewNote');
    },
  );

  test('detail endpoint exposes personal data only through ExamAdmin', async () => {
    const response = await adminGet(`/admin/applicants/${applicantId}`);
    expect(response.status).toBe(200);
    const body = await response.json() as { data: ApplicantView };
    expect(body.data.email).toBe(detail.email);
    expect(body.data.address).toBe(detail.address);
  });

  test('allocation population remains a capacity-only DTO', async () => {
    const response = await adminGet('/admin/allocation-population');
    expect(response.status).toBe(200);
    const body = await response.json() as { data: unknown[] };
    expect(Object.keys(body.data[0] as object).sort()).toEqual([
      'applicationAt',
      'districtPreferences',
      'id',
      'requiresGroundFloorSeat',
    ]);
  });

  function adminGet(path: string): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
      headers: { 'x-demo-role': 'ExamAdmin', 'x-demo-user-id': 'exam-admin' },
    });
  }
});

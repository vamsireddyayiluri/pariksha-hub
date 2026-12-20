import { useEffect, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import {
  addCandidateId, apiErrorMessage, download, getCandidateIds, getDemoRole, getDemoUserId,
  isApiErrorStatus, request, requestPage, setDemoIdentity,
  type DemoRole, type ServiceName,
} from './api';
import {
  AppShell, ConfirmDialog, DataTable, EmptyState, ErrorState, PageHeader, Pager,
  ProgressPanel, Skeleton, StatusBadge, Toast,
} from './components';

type Page = 'dashboard' | 'application' | 'payment' | 'allocation' | 'admit-cards' | 'scores'
  | 'payments' | 'waivers' | 'applicants' | 'scanning' | 'admit-admin' | 'evaluation'
  | 'access-denied' | 'not-found' | 'session-expired';
type LoadState<T> = {
  data: T | null;
  loading: boolean;
  error: string | null;
  errorObject: Error | null;
};
type Applicant = {
  id: string; applicantNumber: string; fullName: string | null; examCode: string | null;
  category: string | null; dateOfBirth: string | null; email: string | null; phone: string | null;
  address: string | null; homeDistrict: string | null; districtPreferences: string[];
  applicationStatus: string; applicationAt: string; waiverStatus: string; waiverReason: string | null;
  hasAccessibilityNeeds: boolean; requiresGroundFloorSeat: boolean; requiresScribe: boolean;
};
type ApplicantListItem = Pick<
  Applicant,
  | 'id'
  | 'applicantNumber'
  | 'fullName'
  | 'examCode'
  | 'applicationStatus'
  | 'homeDistrict'
  | 'districtPreferences'
  | 'hasAccessibilityNeeds'
  | 'requiresGroundFloorSeat'
  | 'requiresScribe'
  | 'waiverStatus'
  | 'waiverReason'
>;
type PaymentView = { payment: { id: string; applicantId?: string; feeType: string; amountPaise: number; status: string; gatewayTransactionId: string | null; createdAt: string; updatedAt: string }; checkoutUrl: string | null };
type ListResponse<T> = { items: T[]; total: number };
type AllocationRun = { id: string; runKey: string; status: string; assignedCount: number; requestedAt: string; unassignedApplicantIds: string[]; lastError: string | null };
type AllocationOwn = { allocationRunId: string; applicantId: string; centreId: string; shiftId: string; seatNumber: number; preferenceRank: number; groundFloorSeat: boolean } | null;
type AdmitJob = { id: string; candidateId: string; version: number; queueIntent: string; status: string; attempts: number; lastError: string | null; createdAt: string };
type AdmitCard = { id: string; candidateId: string; version: number; status: string; generatedAt: string };
type FinalKey = { shiftId: string; version: number; questionCount: number; questions: Question[] };
type Question = { questionNumber: number; status: 'ACTIVE' | 'DROPPED'; correctOptions: string[] };
type RescoreJob = { id: string; shiftId: string; status: string; targetItemCount: number; processedItemCount: number; normalizedItemCount: number; reason: string; sourceAnswerKeyVersion: number; targetAnswerKeyVersion: number; failureReason: string | null };
type Score = { id: string; sheetId: string; candidateId: string | null; shiftId: string; answerKeyVersion: number; normalizationVersion: number; rawMarkQuarter: number; normalizedMark: string; wrongAnswers: number };
type CandidateScore = {
  id: string; shiftId: string; answerKeyVersion: number; normalizationVersion: number;
  normalizationRunId: string; rawMarkQuarter: number; normalizedMark: string;
  wrongAnswers: number; explanation: unknown; scoredAt: string;
};
type CandidateScoreChange = {
  jobId: string; shiftId: string; reason: string; sourceAnswerKeyVersion: number;
  targetAnswerKeyVersion: number; previousRawQuarter: number; revisedRawQuarter: number;
  wrongAnswers: number; explanation: unknown; rescoredAt: string; normalized: boolean;
};
type Batch = { id: string; hubId: string; batchKey: string; status: string; totalChunks: number; uploadedChunkCount: number; createdAt: string; completedAt: string | null };
type BatchProgress = { batch: Batch; uploadedChunks: number[]; missingChunks: number[]; objectChecked: boolean };

const roleLabels: Record<DemoRole, string> = {
  Candidate: 'Candidate', ExamAdmin: 'Exam Administrator', ScanOperator: 'Scanning Operator', EvalAdmin: 'Evaluation Administrator',
};
const navigation: Record<DemoRole, Array<{ key: Page; label: string }>> = {
  Candidate: [
    { key: 'dashboard', label: 'Dashboard' }, { key: 'application', label: 'Application' },
    { key: 'payment', label: 'Payment & waiver' }, { key: 'allocation', label: 'Seat allocation' },
    { key: 'admit-cards', label: 'Admit cards' }, { key: 'scores', label: 'Score & revisions' },
  ],
  ExamAdmin: [
    { key: 'dashboard', label: 'Dashboard' }, { key: 'payments', label: 'Payments' },
    { key: 'waivers', label: 'Waiver review' }, { key: 'applicants', label: 'Applicants' },
    { key: 'allocation', label: 'Allocation' }, { key: 'admit-admin', label: 'Admit cards' },
    { key: 'scanning', label: 'Scanning summary' },
  ],
  ScanOperator: [{ key: 'dashboard', label: 'Dashboard' }, { key: 'scanning', label: 'Upload workflow' }],
  EvalAdmin: [
    { key: 'dashboard', label: 'Dashboard' }, { key: 'evaluation', label: 'Key revisions & scoring' },
  ],
};

function useLoad<T>(
  loader: () => Promise<T>,
  key: string,
  polling?: { intervalMs: number; while: (data: T | null) => boolean },
): LoadState<T> & { reload: () => void } {
  const [state, setState] = useState<LoadState<T>>({
    data: null, loading: true, error: null, errorObject: null,
  });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState((old) => ({ ...old, loading: true, error: null, errorObject: null }));
    loader().then(
      (data) => {
        if (live) setState({ data, loading: false, error: null, errorObject: null });
      },
      (error: unknown) => {
        if (live) {
          const errorObject = error instanceof Error ? error : new Error(errorMessage(error));
          setState({ data: null, loading: false, error: errorMessage(error), errorObject });
        }
      },
    );
    return () => { live = false; };
  }, [key, tick]);
  const shouldPoll = polling?.while(state.data) ?? false;
  useEffect(() => {
    if (!polling || !shouldPoll || state.loading) return;
    const timer = window.setInterval(() => setTick((value) => value + 1), polling.intervalMs);
    return () => window.clearInterval(timer);
  }, [key, polling?.intervalMs, shouldPoll, state.loading]);
  return { ...state, reload: () => setTick((value) => value + 1) };
}

async function list<T>(service: ServiceName, path: string, query = ''): Promise<ListResponse<T>> {
  const result = await requestPage<T[]>(service, `${path}${query}`);
  const total = typeof result.meta.total === 'number' ? result.meta.total : result.data.length;
  return { items: result.data, total };
}

function errorMessage(error: unknown): string {
  return apiErrorMessage(error);
}
function query(values: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => { if (value !== undefined && value !== '') params.set(key, String(value)); });
  const text = params.toString();
  return text ? `?${text}` : '';
}
function short(value: string, size = 8): string { return value.length > size ? `${value.slice(0, size)}…` : value; }
function batchContext(batch: Batch): { exam: string; district: string; shift: string } {
  const [exam, district, shift] = batch.batchKey.split('|');
  return {
    exam: exam || 'Examination',
    district: district || '—',
    shift: shift || '—',
  };
}
function hubLabel(hubId: string): string {
  return hubId.startsWith('demo-') ? 'Demo scanning hub' : `Hub ${short(hubId, 10)}`;
}
function namedRecord(name: string, reference: string): ReactNode {
  return <><strong>{name}</strong><small><code>{reference}</code></small></>;
}

async function loadApplicantDirectory(
  ids: readonly string[],
): Promise<Record<string, ApplicantListItem | null>> {
  const uniqueIds = [...new Set(ids.filter(Boolean))];
  const entries = await Promise.all(uniqueIds.map(async (id) => {
    try {
      return [id, await request<Applicant>('candidate', `/admin/applicants/${id}`)] as const;
    } catch (error) {
      if (isApiErrorStatus(error, 404)) return [id, null] as const;
      throw error;
    }
  }));
  return Object.fromEntries(entries);
}
function pageFromHash(): Page {
  const value = window.location.hash.slice(1);
  if (!value) return 'dashboard';
  if (value === '401') return 'session-expired';
  if (value === '403') return 'access-denied';
  if (value === '404') return 'not-found';
  if (value === 'access-denied' || value === 'session-expired') return value;
  return navigationAll().includes(value as Page) ? value as Page : 'not-found';
}
function navigationAll(): Page[] {
  return [...new Set(Object.values(navigation).flatMap((items) => items.map((item) => item.key)))];
}

export function App(): ReactNode {
  const [role, setRole] = useState<DemoRole>(getDemoRole());
  const [userId, setUserId] = useState(getDemoUserId());
  const [page, setPage] = useState<Page>(pageFromHash());
  const [candidateIds, setCandidateIds] = useState(getCandidateIds());
  const [toast, setToast] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const items = navigation[role];
  const errorPage = page === 'not-found' || page === 'access-denied' || page === 'session-expired';
  const allowedPage: Page = errorPage || items.some((item) => item.key === page)
    ? page
    : 'access-denied';

  useEffect(() => {
    const change = () => setPage(pageFromHash());
    const connectivity = () => setOnline(navigator.onLine);
    window.addEventListener('hashchange', change);
    window.addEventListener('online', connectivity);
    window.addEventListener('offline', connectivity);
    return () => {
      window.removeEventListener('hashchange', change);
      window.removeEventListener('online', connectivity);
      window.removeEventListener('offline', connectivity);
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const navigate = (next: string) => {
    window.location.hash = next;
    setPage(next as Page);
  };
  const changeRole = (next: DemoRole) => {
    const nextUser = getDemoUserId(next);
    setDemoIdentity(next, nextUser);
    setRole(next); setUserId(nextUser); navigate('dashboard');
  };
  const roleControl = (
    <div className="demo-auth">
      <span className="demo-label">Local demo auth</span>
      <label>Role
        <select value={role} onChange={(event) => changeRole(event.target.value as DemoRole)}>
          {Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {role === 'Candidate' ? (
        <label>Demo candidate
          <select value={userId} onChange={(event) => {
            setDemoIdentity(role, event.target.value); setUserId(event.target.value); navigate('dashboard');
          }}>
            {candidateIds.map((id) => <option key={id} value={id}>{short(id, 13)}</option>)}
          </select>
          <button className="text-button compact" onClick={() => {
            const id = addCandidateId(); setCandidateIds(getCandidateIds());
            setDemoIdentity(role, id); setUserId(id); navigate('dashboard');
          }}>Generate ID</button>
        </label>
      ) : <span className="user-id">x-demo-user-id: <code>{userId}</code></span>}
      <span className="sr-only">Every request sends x-demo-role and x-demo-user-id.</span>
    </div>
  );

  let content: ReactNode;
  if (allowedPage === 'access-denied') {
    content = <RouteErrorScreen status={403} onDashboard={() => navigate('dashboard')} />;
  } else if (allowedPage === 'not-found') {
    content = <RouteErrorScreen status={404} onDashboard={() => navigate('dashboard')} />;
  } else if (allowedPage === 'session-expired') {
    content = <RouteErrorScreen status={401} onDashboard={() => navigate('dashboard')} />;
  } else if (role === 'Candidate') {
    content = allowedPage === 'application' ? <CandidateApplication onToast={setToast} />
      : allowedPage === 'payment' ? <CandidatePayment onToast={setToast} />
        : allowedPage === 'allocation' ? <CandidateAllocation />
          : allowedPage === 'admit-cards' ? <CandidateAdmitCards onToast={setToast} />
            : allowedPage === 'scores' ? <CandidateScores />
              : <CandidateDashboard onNavigate={navigate} />;
  } else if (role === 'ExamAdmin') {
    content = allowedPage === 'payments' ? <AdminPayments onToast={setToast} />
      : allowedPage === 'waivers' ? <AdminWaivers onToast={setToast} />
        : allowedPage === 'applicants' ? <AdminApplicants />
          : allowedPage === 'allocation' ? <AdminAllocation onToast={setToast} />
            : allowedPage === 'admit-admin' ? <AdminAdmitCards onToast={setToast} />
              : allowedPage === 'scanning' ? <ScanningPage admin onNavigate={navigate} />
                : <AdminDashboard onNavigate={navigate} />;
  } else if (role === 'ScanOperator') {
    content = allowedPage === 'scanning' ? <ScanningPage onNavigate={navigate} /> : <ScanningDashboard onNavigate={navigate} />;
  } else {
    content = <EvaluationWorkspace onToast={setToast} dashboard={allowedPage === 'dashboard'} onNavigate={navigate} />;
  }
  return (
    <AppShell active={allowedPage} items={items} onNavigate={navigate} roleControl={roleControl}>
      {!online && <div className="offline-banner" role="alert">Connectivity is offline. Data and actions remain unavailable until the connection returns.</div>}
      <div className="demo-disclaimer">Demo UI only — role headers are trusted locally and are not production authentication.</div>
      {content}
      {toast && <Toast message={toast} />}
    </AppShell>
  );
}

function RouteErrorScreen({ status, onDashboard }: {
  status: 401 | 403 | 404;
  onDashboard: () => void;
}): ReactNode {
  const title = status === 401 ? 'Session expired' : status === 403 ? 'Access denied' : 'Not found';
  const description = status === 401
    ? 'Choose a demo identity again to continue.'
    : status === 403
      ? 'The selected role is not allowed to open this workflow.'
      : 'The requested page or resource does not exist.';
  return <>
    <PageHeader eyebrow={`HTTP ${status}`} title={title} description={description} />
    <section className="unavailable-panel" role="alert">
      <p>{description}</p>
      <button className="button-primary" onClick={onDashboard}>Return to dashboard</button>
    </section>
  </>;
}

function Onboarding({ role, cards }: { role: string; cards: ReactNode }): ReactNode {
  const text = role === 'ExamAdmin'
    ? 'Review applicants and payments, decide waivers, run deterministic allocation, and issue versioned admit cards. All figures below come from live list endpoints.'
    : role === 'ScanOperator'
      ? 'Create a real manifest, upload actual file chunks, resume missing chunks, complete the batch, and monitor durable assembly. Progress is fetched from the service.'
      : role === 'EvalAdmin'
        ? 'Review the latest final keys, drop or multi-mark questions with a reason, submit a revised key, and monitor rescore jobs and score revisions.'
        : 'Complete one application, review the local payment/waiver state, inspect your seat, download issued admit cards, and see the truthful scoring availability state.';
  return <section className="onboarding-panel"><div><p className="eyebrow">Workspace guide</p><h2>{roleLabels[role as DemoRole]} workflow</h2><p>{text}</p></div><div className="dashboard-grid">{cards}</div></section>;
}

function StatCard({ label, value, help, onClick }: { label: string; value: string | number; help: string; onClick?: () => void }): ReactNode {
  return <button className={`stat-card ${onClick ? 'clickable' : ''}`} onClick={onClick} disabled={!onClick}><span>{label}</span><strong>{value}</strong><p>{help}</p></button>;
}

function CandidateDashboard({ onNavigate }: { onNavigate: (page: string) => void }): ReactNode {
  const user = getDemoUserId('Candidate');
  const data = useLoad(async () => Promise.all([
    request<Applicant>('candidate', '/applications/me').catch((error: unknown) => {
      if (isApiErrorStatus(error, 404)) return null;
      throw error;
    }),
    request<PaymentView[]>('payment', '/payments/me'),
    request<AllocationOwn>('allocation', '/allocations/me').catch((error: unknown) => {
      if (isApiErrorStatus(error, 404)) return null;
      throw error;
    }),
    request<AdmitCard[]>('admitCards', '/admit-cards/me/cards?page=1&pageSize=100'),
  ]), `candidate-dashboard-${user}`);
  return <>
    <PageHeader eyebrow="Candidate workspace" title="Your examination dashboard" description="Use this local demo identity to move through the complete candidate journey." />
    <Onboarding role="Candidate" cards={<>
      <StatCard label="Application" value={data.data?.[0]?.applicationStatus ?? 'Not found'} help="Open or update your application" onClick={() => onNavigate('application')} />
      <StatCard label="Payments" value={data.data?.[1].length ?? '—'} help="Real payment records" onClick={() => onNavigate('payment')} />
      <StatCard label="Seat" value={data.data?.[2] ? `Seat ${data.data[2].seatNumber}` : 'Unallocated'} help="Your current allocation" onClick={() => onNavigate('allocation')} />
      <StatCard label="Admit cards" value={data.data?.[3].length ?? '—'} help="Available card versions" onClick={() => onNavigate('admit-cards')} />
    </>} />
    {data.loading && <Skeleton label="Loading candidate overview" />}
    {data.error && <ErrorState message={data.error} onRetry={data.reload} />}
  </>;
}

const emptyApplication = {
  fullName: '', examCode: '', category: 'GENERAL', dateOfBirth: '', email: '', phone: '', address: '',
  homeDistrict: '', district1: '', district2: '', district3: '', hasAccessibilityNeeds: false,
  requiresGroundFloorSeat: false, requiresScribe: false,
};
function CandidateApplication({ onToast }: { onToast: (message: string) => void }): ReactNode {
  const user = getDemoUserId('Candidate');
  const loaded = useLoad(async () => request<Applicant>('candidate', '/applications/me').catch((error: unknown) => {
    if (isApiErrorStatus(error, 404)) return null;
    throw error;
  }), `application-${user}`);
  const [form, setForm] = useState({ ...emptyApplication });
  const [pending, setPending] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!loaded.data) return;
    setForm({
      fullName: loaded.data.fullName ?? '', examCode: loaded.data.examCode ?? '',
      category: loaded.data.category ?? 'GENERAL', dateOfBirth: loaded.data.dateOfBirth?.slice(0, 10) ?? '',
      email: loaded.data.email ?? '', phone: loaded.data.phone ?? '', address: loaded.data.address ?? '',
      homeDistrict: loaded.data.homeDistrict ?? '', district1: loaded.data.districtPreferences[0] ?? '',
      district2: loaded.data.districtPreferences[1] ?? '', district3: loaded.data.districtPreferences[2] ?? '',
      hasAccessibilityNeeds: loaded.data.hasAccessibilityNeeds,
      requiresGroundFloorSeat: loaded.data.requiresGroundFloorSeat, requiresScribe: loaded.data.requiresScribe,
    });
  }, [loaded.data]);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors = validateApplication(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setPending(true);
    try {
      const body = {
        fullName: form.fullName, examCode: form.examCode, category: form.category,
        dateOfBirth: form.dateOfBirth, email: form.email, phone: form.phone, address: form.address,
        homeDistrict: form.homeDistrict, districtPreferences: [form.district1, form.district2, form.district3],
        hasAccessibilityNeeds: form.hasAccessibilityNeeds,
        requiresGroundFloorSeat: form.requiresGroundFloorSeat, requiresScribe: form.requiresScribe,
      };
      await request('candidate', loaded.data ? '/applications/me' : '/applications', {
        method: loaded.data ? 'PATCH' : 'POST', body: JSON.stringify(body),
      });
      onToast(loaded.data ? 'Application updated.' : 'Application created as a draft.');
      loaded.reload();
    } catch (error) { setErrors({ form: errorMessage(error) }); } finally { setPending(false); }
  };
  const submit = async () => {
    setPending(true);
    try { await request('candidate', '/applications/me/submit', { method: 'POST', body: '{}' }); onToast('Application submitted.'); loaded.reload(); }
    catch (error) { setErrors({ form: errorMessage(error) }); }
    finally { setPending(false); setConfirmSubmit(false); }
  };
  if (loaded.loading) return <><PageHeader eyebrow="Candidate" title="Application" description="Create or update your application." /><Skeleton /></>;
  return <>
    <PageHeader eyebrow="Candidate" title="Application" description="Personal details, three ordered district preferences, and accessibility needs." actions={<StatusBadge>{loaded.data?.applicationStatus ?? 'NEW'}</StatusBadge>} />
    {loaded.error && <ErrorState message={loaded.error} onRetry={loaded.reload} />}
    {!loaded.data && !loaded.error && <div className="info-banner">No application exists for this local candidate UUID. Complete the form to create one.</div>}
    <form className="form-panel" onSubmit={save} noValidate>
      <div className="form-grid">
        <Field label="Full name" name="fullName" value={form.fullName} error={errors.fullName} onChange={(value) => setForm({ ...form, fullName: value })} />
        <Field label="Exam code" name="examCode" value={form.examCode} error={errors.examCode} onChange={(value) => setForm({ ...form, examCode: value })} />
        <Field label="Category" name="category" value={form.category} error={errors.category} onChange={(value) => setForm({ ...form, category: value })} />
        <Field label="Date of birth" name="dateOfBirth" type="date" value={form.dateOfBirth} error={errors.dateOfBirth} onChange={(value) => setForm({ ...form, dateOfBirth: value })} />
        <Field label="Email" name="email" type="email" value={form.email} error={errors.email} onChange={(value) => setForm({ ...form, email: value })} />
        <Field label="Phone" name="phone" value={form.phone} error={errors.phone} onChange={(value) => setForm({ ...form, phone: value })} />
        <Field label="Address" name="address" wide value={form.address} error={errors.address} onChange={(value) => setForm({ ...form, address: value })} />
        <Field label="Home district" name="homeDistrict" value={form.homeDistrict} error={errors.homeDistrict} onChange={(value) => setForm({ ...form, homeDistrict: value })} />
        {[1, 2, 3].map((number) => {
          const key = `district${number}` as 'district1' | 'district2' | 'district3';
          return <Field key={key} label={`District preference ${number}`} name={key} value={form[key]} error={errors[key]} onChange={(value) => setForm({ ...form, [key]: value })} />;
        })}
      </div>
      <fieldset className="checkbox-group"><legend>Accessibility</legend>
        <label><input type="checkbox" checked={form.hasAccessibilityNeeds} onChange={(e) => setForm({ ...form, hasAccessibilityNeeds: e.target.checked, ...(!e.target.checked ? { requiresGroundFloorSeat: false, requiresScribe: false } : {}) })} /> I have accessibility needs</label>
        <label><input type="checkbox" checked={form.requiresGroundFloorSeat} disabled={!form.hasAccessibilityNeeds} onChange={(e) => setForm({ ...form, requiresGroundFloorSeat: e.target.checked })} /> Ground-floor seat required</label>
        <label><input type="checkbox" checked={form.requiresScribe} disabled={!form.hasAccessibilityNeeds} onChange={(e) => setForm({ ...form, requiresScribe: e.target.checked })} /> Scribe required</label>
      </fieldset>
      {errors.form && <ErrorState message={errors.form} />}
      <div className="form-actions"><button className="button-primary" disabled={pending}>{pending ? 'Saving…' : loaded.data ? 'Save application' : 'Create draft'}</button>
        {loaded.data?.applicationStatus === 'DRAFT' && <button className="button-secondary" type="button" disabled={pending} onClick={() => setConfirmSubmit(true)}>Submit application</button>}
      </div>
    </form>
    <ConfirmDialog open={confirmSubmit} title="Submit application?" confirmLabel="Submit" pending={pending} onConfirm={() => void submit()} onClose={() => setConfirmSubmit(false)}>
      <p>After submission, application values may be protected by backend validation. Review the personal details and district preferences before continuing.</p>
    </ConfirmDialog>
  </>;
}

function validateApplication(form: typeof emptyApplication): Record<string, string> {
  const errors: Record<string, string> = {};
  if (form.fullName.trim().length < 2) errors.fullName = 'Enter at least 2 characters.';
  if (!form.examCode.trim()) errors.examCode = 'Exam code is required.';
  if (!form.category.trim()) errors.category = 'Category is required.';
  if (!form.dateOfBirth || Date.parse(form.dateOfBirth) >= Date.now()) errors.dateOfBirth = 'Enter a valid past date.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) errors.email = 'Enter a valid email.';
  if (form.phone.trim().length < 7) errors.phone = 'Enter a valid phone number.';
  if (form.address.trim().length < 5) errors.address = 'Enter a complete address.';
  if (!form.homeDistrict.trim()) errors.homeDistrict = 'Home district is required.';
  [form.district1, form.district2, form.district3].forEach((value, index) => { if (!value.trim()) errors[`district${index + 1}`] = 'Preference is required.'; });
  if (new Set([form.district1, form.district2, form.district3]).size !== 3) errors.district1 = 'Use three distinct districts.';
  return errors;
}

function Field({ label, name, value, onChange, error, type = 'text', wide = false, readOnly = false }: {
  label: string; name: string; value: string; onChange: (value: string) => void; error?: string; type?: string; wide?: boolean; readOnly?: boolean;
}): ReactNode {
  return <label className={`field ${wide ? 'wide' : ''}`} htmlFor={name}><span>{label}</span><input id={name} name={name} type={type} value={value} readOnly={readOnly} onChange={(e) => onChange(e.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? `${name}-error` : undefined} />{error && <small id={`${name}-error`} className="field-error">{error}</small>}</label>;
}

function CandidatePayment({ onToast }: { onToast: (message: string) => void }): ReactNode {
  const user = getDemoUserId('Candidate');
  const data = useLoad(async () => {
    const [payments, application] = await Promise.all([
      request<PaymentView[]>('payment', '/payments/me'),
      request<Applicant>('candidate', '/applications/me').catch((error: unknown) => {
        if (isApiErrorStatus(error, 404)) return null;
        throw error;
      }),
    ]);
    return { payments, application };
  }, `candidate-payments-${user}`);
  const [pending, setPending] = useState(false);
  const [payConfirm, setPayConfirm] = useState(false);
  const [waiverReason, setWaiverReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    setPending(true); setError(null);
    try {
      const result = await request<PaymentView>('payment', '/payments/exam-fee', { method: 'POST', body: JSON.stringify({ applicantId: user }) });
      onToast(result.payment.status === 'SUCCEEDED' ? 'Payment is already succeeded; no duplicate was created.' : 'Payment request created or safely reused.');
      data.reload();
    } catch (cause) { setError(errorMessage(cause)); } finally { setPending(false); setPayConfirm(false); }
  };
  const waiver = async () => {
    if (waiverReason.trim().length < 10) { setError('Waiver reason must be at least 10 characters.'); return; }
    setPending(true); setError(null);
    try { await request('candidate', '/applications/me/waiver', { method: 'POST', body: JSON.stringify({ reason: waiverReason }) }); onToast('Waiver request submitted.'); data.reload(); }
    catch (cause) { setError(errorMessage(cause)); } finally { setPending(false); }
  };
  return <>
    <PageHeader eyebrow="Candidate" title="Payment & fee waiver" description="Payment creation is idempotent; retry reuses the real backend payment record." actions={<StatusBadge>{data.data?.application?.waiverStatus ?? 'UNKNOWN'}</StatusBadge>} />
    {data.loading ? <Skeleton /> : data.error ? <ErrorState message={data.error} onRetry={data.reload} /> : !data.data?.application ? <EmptyState message="Create an application before requesting payment or waiver." /> : <>
      <section className="panel">
        <div className="section-heading"><div><h2>Exam fee</h2><p>Fee from the current backend payment record. New demo fee requests use ₹500.</p></div>
          <button className="button-primary" disabled={pending || data.data.application.applicationStatus !== 'SUBMITTED'} onClick={() => setPayConfirm(true)}>Create / safely retry ₹500 payment</button>
        </div>
        {data.data.payments.length ? <DataTable headers={['Payment', 'Amount', 'Gateway reference', 'Status', 'Updated']} rows={data.data.payments} render={(item) => [<>{item.payment.feeType} payment<small><code>{short(item.payment.id, 12)}</code></small></>, formatPaise(item.payment.amountPaise), item.payment.gatewayTransactionId ? <code>{short(item.payment.gatewayTransactionId, 10)}</code> : '—', <StatusBadge>{item.payment.status}</StatusBadge>, new Date(item.payment.updatedAt).toLocaleString()]} /> : <EmptyState message="No payment has been created for this candidate." />}
      </section>
      <section className="panel">
        <h2>Fee waiver</h2><p className="muted">Status is read from the application service. Approval is performed by an exam administrator.</p>
        <label className="field wide"><span>Reason</span><textarea value={waiverReason} onChange={(e) => setWaiverReason(e.target.value)} minLength={10} maxLength={2000} disabled={pending} /></label>
        <button className="button-secondary" disabled={pending || ['PENDING', 'APPROVED'].includes(data.data.application.waiverStatus)} onClick={() => void waiver()}>{pending ? 'Submitting…' : 'Request waiver'}</button>
      </section>
    </>}
    {error && <ErrorState message={error} />}
    <ConfirmDialog open={payConfirm} title="Create or retry ₹500 payment?" confirmLabel="Confirm ₹500 payment" pending={pending} onConfirm={() => void create()} onClose={() => setPayConfirm(false)}>
      <p>The backend is idempotent for the selected candidate. Confirming asks the service to create the exam-fee record or safely reuse an existing payment. A successful or waived fee is not charged again.</p>
    </ConfirmDialog>
  </>;
}
function formatPaise(value: number): string { return `₹${(value / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`; }

function CandidateAllocation(): ReactNode {
  const user = getDemoUserId('Candidate');
  const data = useLoad(async () => ({
    allocation: await request<AllocationOwn>('allocation', '/allocations/me'),
    application: await request<Applicant>('candidate', '/applications/me').catch((error: unknown) => {
      if (isApiErrorStatus(error, 404)) return null;
      throw error;
    }),
  }), `allocation-${user}`);
  return <>
    <PageHeader eyebrow="Candidate" title="Seat allocation" description="The allocation service only returns the selected candidate's assigned seat." />
    {data.loading ? <Skeleton /> : data.error ? <ErrorState message={data.error} onRetry={data.reload} /> : data.data?.allocation ? <section className="detail-card">
      <StatusBadge tone="success">Allocated</StatusBadge>
      <h2>{data.data.application?.fullName ?? 'Candidate'} — Seat {data.data.allocation.seatNumber}</h2>
      <dl>
        <div><dt>Candidate</dt><dd>{data.data.application?.fullName ?? 'Current candidate'}<small><code>{short(data.data.allocation.applicantId, 12)}</code></small></dd></div>
        <div><dt>Centre</dt><dd>Centre {short(data.data.allocation.centreId, 8)}<small><code>{data.data.allocation.centreId}</code></small></dd></div>
        <div><dt>Shift</dt><dd>{data.data.allocation.shiftId}</dd></div>
        <div><dt>Preference rank</dt><dd>{data.data.allocation.preferenceRank}</dd></div>
        <div><dt>Ground floor</dt><dd>{data.data.allocation.groundFloorSeat ? 'Yes' : 'No'}</dd></div>
      </dl>
    </section> : <EmptyState message="No seat allocation is available for this candidate." />}
  </>;
}

function CandidateAdmitCards({ onToast }: { onToast: (message: string) => void }): ReactNode {
  const user = getDemoUserId('Candidate');
  const data = useLoad(() => requestPage<AdmitCard[]>('admitCards', '/admit-cards/me/cards?page=1&pageSize=100').then((x) => x.data), `my-cards-${user}`);
  const [downloading, setDownloading] = useState<string | null>(null);
  const getCard = async (card: AdmitCard) => {
    setDownloading(card.id);
    try { await download('admitCards', `/admit-cards/cards/${card.id}/download`, `admit-card-v${card.version}.pdf`); onToast('Admit card PDF download started.'); }
    catch (error) { onToast(errorMessage(error)); } finally { setDownloading(null); }
  };
  return <>
    <PageHeader eyebrow="Candidate" title="Admit cards" description="Only your candidate-scoped records are listed. Downloads are real authenticated PDFs." />
    {data.loading ? <Skeleton /> : data.error ? <ErrorState message={data.error} onRetry={data.reload} /> :
      <DataTable headers={['Version', 'Status', 'Generated', 'Download']} rows={data.data ?? []} empty="No admit card has been generated for this candidate yet." render={(card) => [
        `v${card.version}`, <StatusBadge>{card.status}</StatusBadge>, new Date(card.generatedAt).toLocaleString(),
        <button className="button-secondary" disabled={card.status !== 'READY' || downloading === card.id} onClick={() => void getCard(card)}>{downloading === card.id ? 'Downloading…' : 'PDF'}</button>,
      ]} />}
  </>;
}

function CandidateScores(): ReactNode {
  const user = getDemoUserId('Candidate');
  const data = useLoad(async () => ({
    scores: await request<CandidateScore[]>('scoring', '/scoring/me/scores'),
    changes: await request<CandidateScoreChange[]>('scoring', '/scoring/me/changes'),
  }), `candidate-scores-${user}`);
  return <>
    <PageHeader eyebrow="Candidate" title="Score & revisions" description="Only persisted scores owned by this candidate identity are returned; source images and object keys are omitted." />
    {data.loading ? <Skeleton /> : data.error ? <ErrorState message={data.error} onRetry={data.reload} /> : <>
      <section className="panel">
        <h2>Published score versions</h2>
        <DataTable
          headers={['Shift', 'Key / normalization', 'Raw marks', 'Normalized', 'Wrong', 'Scored']}
          rows={data.data?.scores ?? []}
          empty="No score is currently linked to this candidate. An evaluation administrator can link a verified scanned sheet after scoring."
          render={(score) => [
            score.shiftId,
            `v${score.answerKeyVersion} / v${score.normalizationVersion}`,
            score.rawMarkQuarter / 4,
            score.normalizedMark,
            score.wrongAnswers,
            new Date(score.scoredAt).toLocaleString(),
          ]}
        />
      </section>
      <section className="panel">
        <h2>Why marks changed</h2>
        <DataTable
          headers={['Shift', 'Versions', 'Previous', 'Revised', 'Reason', 'State']}
          rows={data.data?.changes ?? []}
          empty="No revised-key change has been recorded for this candidate."
          render={(change) => [
            change.shiftId,
            `${change.sourceAnswerKeyVersion} → ${change.targetAnswerKeyVersion}`,
            change.previousRawQuarter / 4,
            change.revisedRawQuarter / 4,
            change.reason,
            <StatusBadge tone={change.normalized ? 'success' : 'warning'}>
              {change.normalized ? 'Completed' : 'Processing'}
            </StatusBadge>,
          ]}
        />
      </section>
      {(data.data?.changes.length ?? 0) > 0 && (
        <details className="panel">
          <summary>Question-by-question explanations</summary>
          <pre className="json-view">{JSON.stringify(data.data?.changes.map((change) => change.explanation), null, 2)}</pre>
        </details>
      )}
    </>}
  </>;
}

function AdminDashboard({ onNavigate }: { onNavigate: (page: string) => void }): ReactNode {
  const data = useLoad(async () => Promise.all([
    list<ApplicantListItem>('candidate', '/admin/applicants', '?page=1&pageSize=1'),
    list<PaymentView>('payment', '/payments', '?page=1&pageSize=1'),
    list<ApplicantListItem>('candidate', '/admin/waivers', '?page=1&pageSize=1&waiverStatus=PENDING'),
    list<AllocationRun>('allocation', '/allocations', '?page=1&pageSize=1'),
    list<AdmitJob>('admitCards', '/admit-cards/jobs', '?page=1&pageSize=1'),
    list<Batch>('scanning', '/scanning/batches', '?page=1&pageSize=1'),
  ]), 'admin-dashboard');
  return <>
    <PageHeader eyebrow="Exam administration" title="Examination operations dashboard" description="Live endpoint totals, role workflows, and links into the work queues." />
    <Onboarding role="ExamAdmin" cards={<>
      <StatCard label="Applicants" value={data.data?.[0].total ?? '—'} help="Candidate-service list total" onClick={() => onNavigate('applicants')} />
      <StatCard label="Payments" value={data.data?.[1].total ?? '—'} help="Payment-service list total" onClick={() => onNavigate('payments')} />
      <StatCard label="Pending waivers" value={data.data?.[2].total ?? '—'} help="Candidate-service pending filter" onClick={() => onNavigate('waivers')} />
      <StatCard label="Allocation runs" value={data.data?.[3].total ?? '—'} help="Allocation-service list total" onClick={() => onNavigate('allocation')} />
      <StatCard label="Admit jobs" value={data.data?.[4].total ?? '—'} help="Admit-card job list total" onClick={() => onNavigate('admit-admin')} />
      <StatCard label="Scan batches" value={data.data?.[5].total ?? '—'} help="Scanning batch list total" onClick={() => onNavigate('scanning')} />
    </>} />
    {data.loading && <Skeleton label="Loading administrator dashboard" />}{data.error && <ErrorState message={data.error} onRetry={data.reload} />}
  </>;
}

function AdminPayments({ onToast }: { onToast: (message: string) => void }): ReactNode {
  const [page, setPage] = useState(1); const [search, setSearch] = useState(''); const [status, setStatus] = useState('');
  const data = useLoad(async () => {
    const payments = await list<PaymentView>(
      'payment',
      '/payments',
      query({ page, pageSize: 20, search, status: status || undefined }),
    );
    return {
      ...payments,
      applicantById: await loadApplicantDirectory(
        payments.items.flatMap((item) =>
          item.payment.applicantId ? [item.payment.applicantId] : [],
        ),
      ),
    };
  }, `payments-${page}-${search}-${status}`);
  return <>
    <PageHeader eyebrow="Exam administration" title="Payments" description="Search and filter real payment records from the payment service." actions={<button className="button-secondary" onClick={() => { data.reload(); onToast('Payments refreshed.'); }}>Refresh</button>} />
    <FilterBar search={search} onSearch={(value) => { setSearch(value); setPage(1); }} placeholder="Search ID or gateway reference">
      <select aria-label="Payment status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{['PENDING', 'SUCCEEDED', 'FAILED', 'WAIVED', 'REFUNDED'].map((value) => <option key={value}>{value}</option>)}</select>
    </FilterBar>
    {data.loading ? <Skeleton /> : data.error ? <ErrorState message={data.error} onRetry={data.reload} /> : <>
      <DataTable headers={['Candidate', 'Payment', 'Fee', 'Gateway reference', 'Status', 'Created']} rows={data.data?.items ?? []} render={(item) => {
        const applicantId = item.payment.applicantId;
        const applicant = applicantId
          ? data.data?.applicantById[applicantId]
          : null;
        return [
          namedRecord(
            applicant?.fullName ?? 'Candidate',
            applicant?.applicantNumber ??
              (applicantId ? short(applicantId, 12) : 'Reference unavailable'),
          ),
          <>{item.payment.feeType} payment<small><code>{short(item.payment.id, 12)}</code></small></>,
          formatPaise(item.payment.amountPaise),
          item.payment.gatewayTransactionId ? <code>{short(item.payment.gatewayTransactionId, 12)}</code> : '—',
          <StatusBadge>{item.payment.status}</StatusBadge>,
          new Date(item.payment.createdAt).toLocaleString(),
        ];
      }} />
      <Pager page={page} pageSize={20} total={data.data?.total ?? 0} onPage={setPage} />
    </>}
  </>;
}
function FilterBar({ search, onSearch, placeholder, children }: { search: string; onSearch: (value: string) => void; placeholder: string; children?: ReactNode }): ReactNode {
  return <div className="filter-bar"><label className="search-label"><span className="sr-only">Search</span><input type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder={placeholder} /></label>{children}</div>;
}

function AdminWaivers({ onToast }: { onToast: (message: string) => void }): ReactNode {
  const [page, setPage] = useState(1); const [status, setStatus] = useState('PENDING');
  const data = useLoad(() => list<ApplicantListItem>('candidate', '/admin/waivers', query({ page, pageSize: 20, waiverStatus: status || undefined })), `waivers-${page}-${status}`);
  const [decision, setDecision] = useState<{ applicant: ApplicantListItem; action: 'approve' | 'reject' } | null>(null);
  const [reason, setReason] = useState(''); const [pending, setPending] = useState(false); const [error, setError] = useState<string | null>(null);
  const review = async () => {
    if (!decision) return;
    if (decision.action === 'reject' && reason.trim().length < 5) { setError('Rejection reason must be at least 5 characters.'); return; }
    setPending(true); setError(null);
    try {
      await request('candidate', `/admin/waivers/${decision.applicant.id}/${decision.action}`, { method: 'POST', body: JSON.stringify(decision.action === 'approve' ? { note: reason || undefined } : { reason }) });
      onToast(`Waiver ${decision.action === 'approve' ? 'approved' : 'rejected'}.`); setDecision(null); data.reload();
    } catch (cause) { setError(errorMessage(cause)); } finally { setPending(false); }
  };
  return <>
    <PageHeader eyebrow="Exam administration" title="Waiver review" description="Approve or reject actual candidate fee-waiver requests." />
    <FilterBar search="" onSearch={() => undefined} placeholder="Waiver list has no free-text backend filter">
      <select aria-label="Waiver status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All</option>{['PENDING', 'APPROVED', 'REJECTED'].map((value) => <option key={value}>{value}</option>)}</select>
    </FilterBar>
    {data.loading ? <Skeleton /> : data.error ? <ErrorState message={data.error} onRetry={data.reload} /> : <>
      <DataTable headers={['Applicant', 'Exam', 'Reason', 'Status', 'Review']} rows={data.data?.items ?? []} render={(item) => [<><strong>{item.fullName ?? 'Unnamed'}</strong><small>{item.applicantNumber}</small></>, item.examCode ?? '—', item.waiverReason ?? '—', <StatusBadge>{item.waiverStatus}</StatusBadge>, item.waiverStatus === 'PENDING' ? <div className="inline-actions"><button className="button-primary" onClick={() => { setDecision({ applicant: item, action: 'approve' }); setReason(''); }}>Approve</button><button className="button-danger" onClick={() => { setDecision({ applicant: item, action: 'reject' }); setReason(''); }}>Reject</button></div> : '—']} />
      <Pager page={page} pageSize={20} total={data.data?.total ?? 0} onPage={setPage} />
    </>}
    {error && <ErrorState message={error} />}
    <ConfirmDialog open={Boolean(decision)} title={`${decision?.action === 'approve' ? 'Approve' : 'Reject'} waiver?`} confirmLabel={decision?.action === 'approve' ? 'Approve waiver' : 'Reject waiver'} pending={pending} error={error} onConfirm={() => void review()} onClose={() => { setDecision(null); setError(null); }}>
      <p>{decision?.applicant.fullName ?? 'This applicant'} — {decision?.applicant.applicantNumber}</p>
      <label className="field"><span>{decision?.action === 'approve' ? 'Optional review note' : 'Rejection reason (required)'}</span><textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} aria-invalid={decision?.action === 'reject' && reason.trim().length > 0 && reason.trim().length < 5} />{decision?.action === 'reject' && reason.trim().length > 0 && reason.trim().length < 5 && <small className="field-error">Use at least 5 characters.</small>}</label>
    </ConfirmDialog>
  </>;
}

function AdminApplicants(): ReactNode {
  const [page, setPage] = useState(1); const [status, setStatus] = useState(''); const [district, setDistrict] = useState(''); const [waiver, setWaiver] = useState('');
  const data = useLoad(() => list<ApplicantListItem>('candidate', '/admin/applicants', query({ page, pageSize: 20, applicationStatus: status || undefined, district: district || undefined, waiverStatus: waiver || undefined })), `applicants-${page}-${status}-${district}-${waiver}`);
  return <>
    <PageHeader eyebrow="Exam administration" title="Applicants" description="Server-filtered applicant list. Personal values shown only to an authorized exam administrator." />
    <FilterBar search={district} onSearch={(value) => { setDistrict(value); setPage(1); }} placeholder="Home district">
      <select aria-label="Application status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All application states</option><option>DRAFT</option><option>SUBMITTED</option></select>
      <select aria-label="Waiver status" value={waiver} onChange={(e) => { setWaiver(e.target.value); setPage(1); }}><option value="">All waiver states</option>{['NOT_REQUESTED', 'PENDING', 'APPROVED', 'REJECTED'].map((x) => <option key={x}>{x}</option>)}</select>
    </FilterBar>
    {data.loading ? <Skeleton /> : data.error ? <ErrorState message={data.error} onRetry={data.reload} /> : <>
      <DataTable headers={['Applicant', 'Exam', 'District', 'Preferences', 'Accessibility', 'Application', 'Waiver']} rows={data.data?.items ?? []} render={(item) => [<><strong>{item.fullName ?? 'Unnamed'}</strong><small>{item.applicantNumber}</small></>, item.examCode ?? '—', item.homeDistrict ?? '—', item.districtPreferences.join(' → '), item.hasAccessibilityNeeds ? `${item.requiresGroundFloorSeat ? 'Ground floor; ' : ''}${item.requiresScribe ? 'Scribe' : 'Yes'}` : 'None', <StatusBadge>{item.applicationStatus}</StatusBadge>, <StatusBadge>{item.waiverStatus}</StatusBadge>]} />
      <Pager page={page} pageSize={20} total={data.data?.total ?? 0} onPage={setPage} />
    </>}
  </>;
}

function AdminAllocation({ onToast }: { onToast: (message: string) => void }): ReactNode {
  const [page, setPage] = useState(1); const [status, setStatus] = useState('');
  const runs = useLoad(
    () => list<AllocationRun>('allocation', '/allocations', query({ page, pageSize: 20, status: status || undefined })),
    `runs-${page}-${status}`,
    {
      intervalMs: 5000,
      while: (data) => data?.items.some((run) => ['PENDING', 'RUNNING'].includes(run.status)) ?? false,
    },
  );
  const [form, setForm] = useState({ centreId: '', districtId: '', shiftId: '', capacity: 100, accessibilityCapacity: 10 });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false); const [confirm, setConfirm] = useState(false); const [error, setError] = useState<string | null>(null); const [selectedRun, setSelectedRun] = useState<AllocationRun | null>(null);
  const start = async () => {
    const nextErrors: Record<string, string> = {};
    if (!isUuid(form.centreId)) nextErrors.centreId = 'Enter a valid UUID.';
    if (!form.districtId.trim()) nextErrors.districtId = 'District is required.';
    if (!form.shiftId.trim()) nextErrors.shiftId = 'Shift is required.';
    if (form.capacity < 1) nextErrors.capacity = 'Capacity must be positive.';
    if (form.accessibilityCapacity < 0 || form.accessibilityCapacity > form.capacity) nextErrors.accessibilityCapacity = 'Must be between zero and total seats.';
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) { setError('Correct the highlighted allocation fields.'); return; }
    setPending(true); setError(null);
    try {
      const created = await request<AllocationRun>('allocation', '/allocations/from-applications', { method: 'POST', body: JSON.stringify({
        runKey: `admin-${crypto.randomUUID()}`,
        capacities: [form],
      }) });
      onToast(`Allocation run ${short(created.id)} queued.`); runs.reload(); setConfirm(false);
    } catch (cause) { setError(errorMessage(cause)); } finally { setPending(false); }
  };
  return <>
    <PageHeader eyebrow="Exam administration" title="Allocation runs" description="Start allocation with real submitted applicants and explicit centre capacity. Monitor or inspect completed results." />
    <section className="panel"><div className="section-heading"><div><h2>Start a run</h2><p>The allocation service will load the complete submitted population.</p></div><button className="button-primary" disabled={pending} onClick={() => setConfirm(true)}>Start allocation</button></div>
      <div className="form-grid compact-grid">
        <Field label="Centre UUID" name="centreId" value={form.centreId} error={fieldErrors.centreId} onChange={(v) => setForm({ ...form, centreId: v })} />
        <Field label="District ID" name="districtId" value={form.districtId} error={fieldErrors.districtId} onChange={(v) => setForm({ ...form, districtId: v })} />
        <Field label="Shift ID" name="shiftId" value={form.shiftId} error={fieldErrors.shiftId} onChange={(v) => setForm({ ...form, shiftId: v })} />
        <NumberField label="Total seats" value={form.capacity} error={fieldErrors.capacity} onChange={(v) => setForm({ ...form, capacity: v })} />
        <NumberField label="Accessibility seats" value={form.accessibilityCapacity} error={fieldErrors.accessibilityCapacity} onChange={(v) => setForm({ ...form, accessibilityCapacity: v })} />
      </div>
    </section>
    <FilterBar search="" onSearch={() => undefined} placeholder="No run-key search entered"><select aria-label="Allocation status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{['PENDING', 'RUNNING', 'COMPLETED', 'FAILED'].map((x) => <option key={x}>{x}</option>)}</select></FilterBar>
    {runs.loading ? <Skeleton /> : runs.error ? <ErrorState message={runs.error} onRetry={runs.reload} /> : <DataTable headers={['Run', 'Status', 'Assigned', 'Unassigned', 'Requested', 'Results']} rows={runs.data?.items ?? []} render={(run) => [
      <><strong>Allocation run</strong><small>{new Date(run.requestedAt).toLocaleString()} · <code>{short(run.id, 8)}</code></small></>,
      <StatusBadge>{run.status}</StatusBadge>, run.assignedCount, run.unassignedApplicantIds.length,
      new Date(run.requestedAt).toLocaleString(),
      <button className="button-secondary" onClick={() => setSelectedRun(run)}>Inspect</button>,
    ]} />}
    <Pager page={page} pageSize={20} total={runs.data?.total ?? 0} onPage={setPage} />
    {selectedRun && <AllocationResult run={selectedRun} onClose={() => setSelectedRun(null)} />}
    {error && <ErrorState message={error} />}
    <ConfirmDialog open={confirm} title="Start allocation run?" confirmLabel="Queue deterministic allocation" pending={pending} error={error} onConfirm={() => void start()} onClose={() => setConfirm(false)}><p>The allocation service will fetch every submitted applicant and queue them against {form.capacity} seats at the entered centre and shift. The browser does not transmit applicant data.</p></ConfirmDialog>
  </>;
}
function NumberField({ label, value, onChange, error }: { label: string; value: number; onChange: (v: number) => void; error?: string }): ReactNode {
  return <label className="field"><span>{label}</span><input type="number" min="0" value={value} onChange={(e) => onChange(Number(e.target.value))} aria-invalid={Boolean(error)} />{error && <small className="field-error">{error}</small>}</label>;
}
function AllocationResult({ run, onClose }: { run: AllocationRun; onClose: () => void }): ReactNode {
  type Assignment = {
    applicantId: string; centreId: string; shiftId: string; seatNumber: number;
    preferenceRank: number; groundFloorSeat: boolean;
  };
  const data = useLoad(async () => {
    const result = await request<{ runId: string; assignments: Assignment[] }>(
      'allocation',
      `/allocations/${run.id}/result`,
    ).catch((error: unknown) => {
      if (isApiErrorStatus(error, 404)) return null;
      throw error;
    });
    if (!result) return null;
    const applicants = await Promise.all(result.assignments.map(async (assignment) => {
      try {
        const applicant = await request<Applicant>(
          'candidate',
          `/admin/applicants/${assignment.applicantId}`,
        );
        return [assignment.applicantId, applicant] as const;
      } catch (error) {
        if (isApiErrorStatus(error, 404)) return [assignment.applicantId, null] as const;
        throw error;
      }
    }));
    return {
      ...result,
      applicantById: Object.fromEntries(applicants),
    };
  }, `result-${run.id}`);
  return <section className="panel detail-modal"><div className="section-heading"><div><h2>Allocation result</h2><p>{run.runKey}</p></div><button className="button-secondary" onClick={onClose}>Close</button></div>
    {run.lastError && <ErrorState message={run.lastError} />}
    {data.loading ? <Skeleton /> : data.error ? <ErrorState message={data.error} onRetry={data.reload} /> : data.data ? (
      <DataTable
        headers={['Applicant', 'Seat', 'Centre', 'Shift', 'Preference', 'Accessible']}
        rows={data.data.assignments}
        render={(assignment) => {
          const applicant = data.data?.applicantById[assignment.applicantId];
          return [
            <><strong>{applicant?.fullName ?? 'Applicant'}</strong><small>{applicant?.applicantNumber ?? short(assignment.applicantId, 12)}</small></>,
            assignment.seatNumber,
            <>Centre {short(assignment.centreId, 8)}<small><code>{assignment.centreId}</code></small></>,
            assignment.shiftId,
            assignment.preferenceRank,
            assignment.groundFloorSeat ? 'Yes' : 'No',
          ];
        }}
      />
    ) : <EmptyState message="A completed result is not available yet." />}
  </section>;
}

function AdminAdmitCards({ onToast }: { onToast: (message: string) => void }): ReactNode {
  const [page, setPage] = useState(1); const [status, setStatus] = useState('');
  const jobs = useLoad(
    async () => {
      const result = await list<AdmitJob>(
        'admitCards',
        '/admit-cards/jobs',
        query({ page, pageSize: 15, status: status || undefined }),
      );
      return {
        ...result,
        applicantById: await loadApplicantDirectory(result.items.map((job) => job.candidateId)),
      };
    },
    `admin-jobs-${page}-${status}`,
    {
      intervalMs: 5000,
      while: (data) => data?.items.some((job) => ['QUEUED', 'GENERATING'].includes(job.status)) ?? false,
    },
  );
  const cards = useLoad(async () => {
    const result = await list<AdmitCard>(
      'admitCards',
      '/admit-cards/cards',
      '?page=1&pageSize=50',
    );
    return {
      ...result,
      applicantById: await loadApplicantDirectory(result.items.map((card) => card.candidateId)),
    };
  }, 'admin-cards');
  const [form, setForm] = useState({ candidateId: '', version: 1, queueIntent: 'BULK', candidateName: '', rollNumber: '', examName: '', examDate: '', centreName: '', centreAddress: '', shiftLabel: '' });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false); const [confirm, setConfirm] = useState(false); const [error, setError] = useState<string | null>(null);
  const generate = async () => {
    const required = ['candidateId', 'candidateName', 'rollNumber', 'examName', 'examDate', 'centreName', 'centreAddress', 'shiftLabel'] as const;
    const nextErrors: Record<string, string> = {};
    required.forEach((key) => { if (!form[key].trim()) nextErrors[key] = 'This field is required.'; });
    if (!isUuid(form.candidateId)) nextErrors.candidateId = 'Enter a valid candidate UUID.';
    if (form.version < 1) nextErrors.version = 'Version must be positive.';
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) { setError('Correct the highlighted admit-card fields.'); return; }
    setPending(true); setError(null);
    try {
      const { queueIntent, candidateId, version, ...document } = form;
      await request('admitCards', '/admit-cards/jobs', { method: 'POST', body: JSON.stringify({ candidateId, version, queueIntent, document }) });
      onToast('Admit-card generation job queued.'); jobs.reload(); cards.reload(); setConfirm(false);
    } catch (cause) { setError(errorMessage(cause)); } finally { setPending(false); }
  };
  const pdf = async (card: AdmitCard) => {
    try { await download('admitCards', `/admit-cards/cards/${card.id}/download`, `admit-card-${short(card.candidateId)}-v${card.version}.pdf`); onToast('PDF download started.'); }
    catch (cause) { onToast(errorMessage(cause)); }
  };
  return <>
    <PageHeader eyebrow="Exam administration" title="Admit-card generation" description="Create durable jobs, monitor status, and download actual PDFs for ready cards." />
    <section className="panel"><div className="section-heading"><div><h2>Generate card</h2><p>All values below are sent to the admit-card endpoint; none are fabricated from an unknown source.</p></div><button className="button-primary" onClick={() => setConfirm(true)} disabled={pending}>Queue generation</button></div>
      <div className="form-grid compact-grid">
        <Field label="Candidate UUID" name="candidateId" value={form.candidateId} error={fieldErrors.candidateId} onChange={(v) => setForm({ ...form, candidateId: v })} />
        <NumberField label="Version" value={form.version} error={fieldErrors.version} onChange={(v) => setForm({ ...form, version: v })} />
        <label className="field"><span>Queue intent</span><select value={form.queueIntent} onChange={(e) => setForm({ ...form, queueIntent: e.target.value })}><option>BULK</option><option>URGENT</option></select></label>
        <Field label="Candidate name" name="cardCandidateName" value={form.candidateName} error={fieldErrors.candidateName} onChange={(v) => setForm({ ...form, candidateName: v })} />
        <Field label="Roll number" name="rollNumber" value={form.rollNumber} error={fieldErrors.rollNumber} onChange={(v) => setForm({ ...form, rollNumber: v })} />
        <Field label="Exam name" name="examName" value={form.examName} error={fieldErrors.examName} onChange={(v) => setForm({ ...form, examName: v })} />
        <Field label="Exam date" name="examDate" type="date" value={form.examDate} error={fieldErrors.examDate} onChange={(v) => setForm({ ...form, examDate: v })} />
        <Field label="Centre name" name="centreName" value={form.centreName} error={fieldErrors.centreName} onChange={(v) => setForm({ ...form, centreName: v })} />
        <Field label="Centre address" name="centreAddress" wide value={form.centreAddress} error={fieldErrors.centreAddress} onChange={(v) => setForm({ ...form, centreAddress: v })} />
        <Field label="Shift label" name="shiftLabel" value={form.shiftLabel} error={fieldErrors.shiftLabel} onChange={(v) => setForm({ ...form, shiftLabel: v })} />
      </div>
    </section>
    <section className="panel"><h2>Generation jobs</h2><FilterBar search="" onSearch={() => undefined} placeholder=""><select aria-label="Job status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{['QUEUED', 'GENERATING', 'READY', 'FAILED'].map((s) => <option key={s}>{s}</option>)}</select></FilterBar>
      {jobs.loading ? <Skeleton /> : jobs.error ? <ErrorState message={jobs.error} onRetry={jobs.reload} /> : <DataTable headers={['Job', 'Candidate', 'Version', 'Intent', 'Status', 'Error']} rows={jobs.data?.items ?? []} render={(job) => {
        const applicant = jobs.data?.applicantById[job.candidateId];
        return [
          <>Admit-card job<small><code>{short(job.id)}</code></small></>,
          namedRecord(applicant?.fullName ?? 'Candidate', applicant?.applicantNumber ?? short(job.candidateId, 12)),
          `v${job.version}`,
          job.queueIntent,
          <StatusBadge>{job.status}</StatusBadge>,
          job.lastError ?? '—',
        ];
      }} />}
      <Pager page={page} pageSize={15} total={jobs.data?.total ?? 0} onPage={setPage} />
    </section>
    <section className="panel"><h2>Cards</h2>{cards.loading ? <Skeleton /> : cards.error ? <ErrorState message={cards.error} onRetry={cards.reload} /> : <DataTable headers={['Card', 'Candidate', 'Version', 'Status', 'Generated', 'Download']} rows={cards.data?.items ?? []} render={(card) => {
      const applicant = cards.data?.applicantById[card.candidateId];
      return [
        <>Admit card v{card.version}<small><code>{short(card.id)}</code></small></>,
        namedRecord(applicant?.fullName ?? 'Candidate', applicant?.applicantNumber ?? short(card.candidateId, 12)),
        `v${card.version}`,
        <StatusBadge>{card.status}</StatusBadge>,
        new Date(card.generatedAt).toLocaleString(),
        <button className="button-secondary" disabled={card.status !== 'READY'} onClick={() => void pdf(card)}>PDF</button>,
      ];
    }} />}</section>
    {error && <ErrorState message={error} />}
    <ConfirmDialog open={confirm} title="Queue admit-card generation?" confirmLabel="Queue card job" pending={pending} error={error} onConfirm={() => void generate()} onClose={() => setConfirm(false)}><p>This creates a {form.queueIntent.toLowerCase()} job for <strong>{form.candidateName || 'the selected candidate'}</strong>, document version {form.version}. Candidate reference: <code>{form.candidateId || '—'}</code>. Existing backend idempotency and version rules apply.</p></ConfirmDialog>
  </>;
}

function ScanningDashboard({ onNavigate }: { onNavigate: (page: string) => void }): ReactNode {
  const data = useLoad(() => list<Batch>('scanning', '/scanning/batches', '?page=1&pageSize=20'), 'scan-dashboard');
  return <>
    <PageHeader eyebrow="Scanning hub" title="Upload operations dashboard" description="Create durable chunked uploads and resume only the chunks the backend reports missing." />
    <Onboarding role="ScanOperator" cards={<>
      <StatCard label="Listed batches" value={data.data?.total ?? '—'} help="Real scanning-service list total" onClick={() => onNavigate('scanning')} />
      <StatCard label="In receive/assembly" value={data.data?.items.filter((b) => ['RECEIVING', 'ASSEMBLING'].includes(b.status)).length ?? '—'} help="Statuses on the loaded list page" onClick={() => onNavigate('scanning')} />
      <StatCard label="Completed" value={data.data?.items.filter((b) => b.status === 'COMPLETE').length ?? '—'} help="Statuses on the loaded list page" onClick={() => onNavigate('scanning')} />
    </>} />
    {data.loading && <Skeleton />}{data.error && <ErrorState message={data.error} onRetry={data.reload} />}
  </>;
}

type UploadManifestChunk = { chunkIndex: number; checksum: string; sizeBytes: number; dataBase64: string };
function ScanningPage({ admin = false, onNavigate }: { admin?: boolean; onNavigate: (page: string) => void }): ReactNode {
  const [page, setPage] = useState(1); const [statusFilter, setStatusFilter] = useState('');
  const batches = useLoad(() => list<Batch>('scanning', '/scanning/batches', query({ page, pageSize: 20, status: statusFilter || undefined })), `scan-batches-${page}-${statusFilter}`);
  const operatorHubId = getDemoUserId('ScanOperator');
  const [form, setForm] = useState({ hubId: operatorHubId, exam: '', district: '', shift: '', candidateIds: '' });
  const [files, setFiles] = useState<File[]>([]); const [chunks, setChunks] = useState<UploadManifestChunk[]>([]);
  const [active, setActive] = useState<BatchProgress | null>(null); const [pending, setPending] = useState(false); const [error, setError] = useState<string | null>(null); const [resumeId, setResumeId] = useState('');
  const prepareManifest = async (): Promise<UploadManifestChunk[]> => {
    const ids = form.candidateIds.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (!form.exam || !form.district || !form.shift || !form.hubId || files.length === 0 || ids.length !== files.length) throw new Error('Enter exam, district, shift, hub, and one candidate UUID per selected file.');
    const lines: Uint8Array[] = [];
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index]!;
      const candidateId = ids[index]!;
      if (!isUuid(candidateId)) throw new Error(`Candidate UUID on line ${index + 1} is invalid.`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const contentHash = await sha256(bytes);
      lines.push(new TextEncoder().encode(`${JSON.stringify({ candidateId, contentHash, dataBase64: bytesToBase64(bytes) })}\n`));
    }
    const manifestBytes = concatBytes(lines);
    const chunkSize = 512 * 1024;
    const prepared: UploadManifestChunk[] = [];
    for (let offset = 0, index = 0; offset < manifestBytes.length; offset += chunkSize, index += 1) {
      const bytes = manifestBytes.slice(offset, Math.min(offset + chunkSize, manifestBytes.length));
      prepared.push({ chunkIndex: index, checksum: await sha256(bytes), sizeBytes: bytes.length, dataBase64: bytesToBase64(bytes) });
    }
    setChunks(prepared);
    return prepared;
  };
  const start = async () => {
    setPending(true); setError(null);
    try {
      const prepared = await prepareManifest();
      const manifest = prepared.map(({ chunkIndex, checksum, sizeBytes }) => ({ chunkIndex, checksum, sizeBytes }));
      const manifestHash = await sha256(new TextEncoder().encode(manifest.map((c) => `${c.chunkIndex}:${c.checksum}:${c.sizeBytes}`).join('\n')));
      const result = await request<{ batch: Batch }>('scanning', '/scanning/batches', { method: 'POST', body: JSON.stringify({
        hubId: admin ? form.hubId : operatorHubId, batchKey: `${form.exam}|${form.district}|${form.shift}|${crypto.randomUUID()}`,
        manifestHash, chunks: manifest,
      }) });
      await uploadMissing(result.batch.id, prepared, manifest.map((c) => c.chunkIndex), true);
    } catch (cause) { setError(errorMessage(cause)); } finally { setPending(false); }
  };
  const uploadMissing = async (batchId: string, prepared: UploadManifestChunk[], missing: number[], complete = false) => {
    for (const index of missing) {
      const chunk = prepared[index];
      if (!chunk) throw new Error(`Selected files do not contain chunk ${index}; choose the original files to resume.`);
      const result = await request<{ chunk: unknown; progress: BatchProgress }>('scanning', `/scanning/batches/${batchId}/chunks`, { method: 'PUT', body: JSON.stringify(chunk) });
      setActive(result.progress);
    }
    if (complete || missing.length === 0) {
      const result = await request<BatchProgress>('scanning', `/scanning/batches/${batchId}/complete`, { method: 'POST', body: '{}' });
      setActive(result);
    } else {
      const result = await request<BatchProgress>('scanning', `/scanning/batches/${batchId}`);
      setActive(result);
    }
    batches.reload();
  };
  const inspectResume = async () => {
    if (!resumeId.trim()) { setError('Enter a batch UUID to resume.'); return; }
    setPending(true); setError(null);
    try {
      const progress = await request<BatchProgress>('scanning', `/scanning/batches/${resumeId.trim()}`);
      setActive(progress);
      if (progress.missingChunks.length > 0 && chunks.length > 0) {
        await uploadMissing(progress.batch.id, chunks, progress.missingChunks, true);
      } else if (progress.missingChunks.length === 0 && progress.batch.status === 'RECEIVING') {
        setActive(await request<BatchProgress>('scanning', `/scanning/batches/${progress.batch.id}/complete`, { method: 'POST', body: '{}' }));
      }
    } catch (cause) { setError(errorMessage(cause)); } finally { setPending(false); }
  };
  const poll = async () => {
    if (!active) return;
    try { setActive(await request<BatchProgress>('scanning', `/scanning/batches/${active.batch.id}`)); } catch (cause) { setError(errorMessage(cause)); }
  };
  useEffect(() => {
    if (!active || ['COMPLETE', 'FAILED'].includes(active.batch.status)) return;
    const timer = window.setInterval(() => {
      void request<BatchProgress>('scanning', `/scanning/batches/${active.batch.id}`)
        .then(setActive)
        .catch((cause: unknown) => setError(errorMessage(cause)));
    }, 5000);
    return () => window.clearInterval(timer);
  }, [active?.batch.id, active?.batch.status]);
  return <>
    <PageHeader eyebrow={admin ? 'Exam administration · scanning' : 'Scanning operator'} title={admin ? 'Scanning summary' : 'Resumable upload workflow'} description="The UI chunks the selected files, hashes each chunk, and relies on real batch progress. No progress is simulated." breadcrumb={admin ? <button className="text-button" onClick={() => onNavigate('dashboard')}>← Dashboard</button> : undefined} />
    {!admin && <section className="panel"><h2>Create upload manifest</h2>
      <div className="form-grid compact-grid">
        <Field label="Hub ID" name="hubId" value={operatorHubId} readOnly onChange={() => undefined} />
        <Field label="Exam code" name="scanExam" value={form.exam} onChange={(v) => setForm({ ...form, exam: v })} />
        <Field label="District" name="scanDistrict" value={form.district} onChange={(v) => setForm({ ...form, district: v })} />
        <Field label="Shift" name="scanShift" value={form.shift} onChange={(v) => setForm({ ...form, shift: v })} />
        <label className="field wide"><span>Selected sheet files</span><input type="file" multiple onChange={(e: ChangeEvent<HTMLInputElement>) => setFiles(Array.from(e.target.files ?? []))} /><small>{files.length} file(s), {files.reduce((sum, file) => sum + file.size, 0).toLocaleString()} bytes</small></label>
        <label className="field wide"><span>Candidate UUIDs (one per line, in file order)</span><textarea value={form.candidateIds} onChange={(e) => setForm({ ...form, candidateIds: e.target.value })} rows={Math.max(3, files.length)} /></label>
      </div>
      <button className="button-primary" disabled={pending || files.length === 0} onClick={() => void start()}>{pending ? 'Hashing and uploading…' : 'Create manifest, upload chunks, and complete'}</button>
    </section>}
    {!admin && <section className="panel"><h2>Resume / retry an existing batch</h2><p className="muted">Select the original files and candidate UUIDs above, then enter its batch ID. The API-reported missing chunk indexes are uploaded.</p><div className="input-row"><input aria-label="Batch UUID" value={resumeId} onChange={(e) => setResumeId(e.target.value)} placeholder="Batch UUID" /><button className="button-secondary" onClick={() => void inspectResume()} disabled={pending}>{pending ? 'Working…' : 'Inspect and resume'}</button></div></section>}
    {active && <section className="panel"><div className="section-heading"><div><h2>{batchContext(active.batch).exam} upload</h2><p>{batchContext(active.batch).district} · {batchContext(active.batch).shift} · <code>{short(active.batch.id, 10)}</code></p></div><button className="button-secondary" onClick={() => void poll()}>Poll real status</button></div>
      <StatusBadge>{active.batch.status}</StatusBadge><ProgressPanel label="Uploaded chunks" value={active.uploadedChunks.length} total={active.batch.totalChunks} status={`${active.missingChunks.length} missing · object checked: ${active.objectChecked ? 'yes' : 'not yet'}`} />
      {active.batch.status === 'RECEIVING' && active.missingChunks.length === 0 && <button className="button-primary" onClick={() => void request('scanning', `/scanning/batches/${active.batch.id}/complete`, { method: 'POST', body: '{}' }).then((p) => { setActive(p as BatchProgress); batches.reload(); }).catch((e: unknown) => setError(errorMessage(e)))}>Request completion</button>}
    </section>}
    <section className="panel"><h2>Batch list</h2><FilterBar search="" onSearch={() => undefined} placeholder=""><select aria-label="Batch status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}><option value="">All statuses</option>{['RECEIVING', 'ASSEMBLING', 'COMPLETE', 'FAILED'].map((x) => <option key={x}>{x}</option>)}</select></FilterBar>
      {batches.loading ? <Skeleton /> : batches.error ? <ErrorState message={batches.error} onRetry={batches.reload} /> : <DataTable headers={['Upload', 'Hub', 'Context', 'Uploaded', 'Status', 'Created', 'Action']} rows={batches.data?.items ?? []} render={(batch) => {
        const context = batchContext(batch);
        return [
          <><strong>{context.exam} upload</strong><small><code>{short(batch.id)}</code></small></>,
          <>{hubLabel(batch.hubId)}<small><code>{short(batch.hubId, 12)}</code></small></>,
          <>{context.district} · {context.shift}<small>{context.exam}</small></>,
          `${batch.uploadedChunkCount}/${batch.totalChunks}`,
          <StatusBadge>{batch.status}</StatusBadge>,
          new Date(batch.createdAt).toLocaleString(),
          <button className="button-secondary" onClick={() => { setResumeId(batch.id); void request<BatchProgress>('scanning', `/scanning/batches/${batch.id}`).then(setActive).catch((e: unknown) => setError(errorMessage(e))); }}>Inspect</button>,
        ];
      }} />}
      <Pager page={page} pageSize={20} total={batches.data?.total ?? 0} onPage={setPage} />
    </section>
    {error && <ErrorState message={error} />}
  </>;
}
function isUuid(value: string): boolean { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value); }
function concatBytes(parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0; for (const part of parts) { result.set(part, offset); offset += part.length; } return result;
}
async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''; const block = 8192;
  for (let offset = 0; offset < bytes.length; offset += block) binary += String.fromCharCode(...bytes.slice(offset, offset + block));
  return btoa(binary);
}

function EvaluationWorkspace({ onToast, dashboard, onNavigate }: { onToast: (s: string) => void; dashboard: boolean; onNavigate: (s: string) => void }): ReactNode {
  const keys = useLoad(() => request<FinalKey[]>('scoring', '/scoring/final-keys'), 'final-keys');
  const jobs = useLoad(() => list<RescoreJob>('scoring', '/scoring/rescore-jobs', '?page=1&pageSize=50'), 'rescore-dashboard');
  if (dashboard) return <>
    <PageHeader eyebrow="Evaluation administration" title="Answer-key & re-scoring dashboard" description="Backend final keys and jobs drive every count on this page." />
    <Onboarding role="EvalAdmin" cards={<>
      <StatCard label="Final keys" value={keys.data?.length ?? '—'} help="Candidate-safe final key list" onClick={() => onNavigate('evaluation')} />
      <StatCard label="Rescore jobs" value={jobs.data?.total ?? '—'} help="EvalAdmin-accessible job total" onClick={() => onNavigate('evaluation')} />
      <StatCard label="Successful jobs" value={jobs.data?.items.filter((j) => j.status === 'SUCCEEDED').length ?? '—'} help="Within loaded 50-job page" onClick={() => onNavigate('evaluation')} />
    </>} />{(keys.loading || jobs.loading) && <Skeleton />}{(keys.error || jobs.error) && <ErrorState message={keys.error ?? jobs.error ?? ''} onRetry={() => { keys.reload(); jobs.reload(); }} />}
  </>;
  return <EvaluationEditor onToast={onToast} onKeysChanged={keys.reload} />;
}

function EvaluationEditor({ onToast, onKeysChanged }: { onToast: (s: string) => void; onKeysChanged: () => void }): ReactNode {
  const keys = useLoad(() => request<FinalKey[]>('scoring', '/scoring/final-keys'), 'evaluation-keys');
  const [page, setPage] = useState(1); const [status, setStatus] = useState('');
  const jobs = useLoad(
    () => list<RescoreJob>('scoring', '/scoring/rescore-jobs', query({ page, pageSize: 20, status: status || undefined })),
    `evaluation-jobs-${page}-${status}`,
    {
      intervalMs: 5000,
      while: (data) => data?.items.some((job) => ['PENDING', 'RUNNING', 'NORMALIZING'].includes(job.status)) ?? false,
    },
  );
  const scores = useLoad(async () => {
    const result = await list<Score>(
      'scoring',
      '/scoring/scores',
      '?page=1&pageSize=50',
    );
    return {
      ...result,
      applicantById: await loadApplicantDirectory(
        result.items.flatMap((score) => score.candidateId ? [score.candidateId] : []),
      ),
    };
  }, 'evaluation-scores');
  const [selected, setSelected] = useState<FinalKey | null>(null); const [questions, setQuestions] = useState<Question[]>([]); const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false); const [error, setError] = useState<string | null>(null); const [confirm, setConfirm] = useState(false);
  const [changesSheet, setChangesSheet] = useState<string | null>(null); const [revision, setRevision] = useState<unknown[] | null>(null);
  const [linkCandidateId, setLinkCandidateId] = useState('');
  const [linkSheetId, setLinkSheetId] = useState('');
  const choose = (key: FinalKey) => { setSelected(key); setQuestions(key.questions.map((q) => ({ ...q, correctOptions: [...q.correctOptions] }))); setReason(''); setError(null); };
  const publish = async () => {
    if (!selected) return;
    if (reason.trim().length === 0 || questions.some((q) => q.status === 'ACTIVE' && q.correctOptions.length === 0)) { setError('Enter a reason and at least one correct option for every active question.'); return; }
    setPending(true); setError(null);
    try {
      await request('scoring', '/scoring/revised-keys', { method: 'POST', body: JSON.stringify({ shiftId: selected.shiftId, questions, reason }) });
      onToast('Revised key accepted and rescore job queued.'); setConfirm(false); keys.reload(); jobs.reload(); onKeysChanged();
    } catch (cause) { setError(errorMessage(cause)); } finally { setPending(false); }
  };
  const inspect = async (sheetId: string) => {
    setPending(true); setError(null);
    try { setRevision(await request<unknown[]>('scoring', `/scoring/scores/${sheetId}/changes`)); setChangesSheet(sheetId); }
    catch (cause) { setError(errorMessage(cause)); } finally { setPending(false); }
  };
  const linkCandidate = async () => {
    if (!linkCandidateId.trim() || !linkSheetId.trim()) {
      setError('Enter both the scored sheet UUID and candidate UUID.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      await request('scoring', `/scoring/scores/${encodeURIComponent(linkSheetId.trim())}/candidate`, {
        method: 'PATCH',
        body: JSON.stringify({ candidateId: linkCandidateId.trim() }),
      });
      onToast('Candidate ownership linked to every persisted score version for this sheet.');
      scores.reload();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  };
  return <>
    <PageHeader eyebrow="Evaluation administration" title="Final-key revision & rescore monitoring" description="Edit a real final-key question table. Dropped and multi-correct questions are validated by the scoring service." />
    <section className="panel"><h2>Final keys</h2>{keys.loading ? <Skeleton /> : keys.error ? <ErrorState message={keys.error} onRetry={keys.reload} /> : <DataTable headers={['Shift', 'Version', 'Questions', 'Use']} rows={keys.data ?? []} render={(key) => [key.shiftId, `v${key.version}`, key.questionCount, <button className="button-secondary" onClick={() => choose(key)}>Create revision</button>]} />}</section>
    {selected && <section className="panel editor-panel"><div className="section-heading"><div><h2>Edit shift {selected.shiftId}</h2><p>Source key version {selected.version}. Submission creates a new numbered revision.</p></div><button className="button-primary" disabled={pending} onClick={() => setConfirm(true)}>Submit revised key</button></div>
      <label className="field wide"><span>Revision reason</span><textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={4000} /></label>
      <div className="table-wrap"><table><thead><tr><th>Question</th><th>Status</th><th>Correct options (comma separated)</th></tr></thead><tbody>{questions.map((question, index) => <tr key={question.questionNumber}>
        <td>{question.questionNumber}</td><td><select aria-label={`Question ${question.questionNumber} status`} value={question.status} onChange={(e) => setQuestions(questions.map((q, i) => i === index ? { ...q, status: e.target.value as Question['status'] } : q))}><option>ACTIVE</option><option>DROPPED</option></select></td>
        <td><input aria-label={`Question ${question.questionNumber} correct options`} value={question.correctOptions.join(', ')} disabled={question.status === 'DROPPED'} onChange={(e) => setQuestions(questions.map((q, i) => i === index ? { ...q, correctOptions: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) } : q))} /></td>
      </tr>)}</tbody></table></div>
    </section>}
    <section className="panel"><div className="section-heading"><div><h2>Rescore jobs</h2><p>Active jobs refresh every five seconds using real API status.</p></div><button className="button-secondary" onClick={jobs.reload}>Refresh</button></div>
      <FilterBar search="" onSearch={() => undefined} placeholder=""><select aria-label="Rescore job status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{['PENDING', 'RUNNING', 'NORMALIZING', 'SUCCEEDED', 'FAILED'].map((x) => <option key={x}>{x}</option>)}</select></FilterBar>
      {jobs.loading ? <Skeleton /> : jobs.error ? <ErrorState message={jobs.error} onRetry={jobs.reload} /> : <DataTable headers={['Job', 'Shift', 'Versions', 'Status', 'Progress', 'Reason', 'Failure']} rows={jobs.data?.items ?? []} render={(job) => [
        <>Re-score · {job.shiftId}<small><code>{short(job.id)}</code></small></>,
        job.shiftId,
        `${job.sourceAnswerKeyVersion} → ${job.targetAnswerKeyVersion}`,
        <StatusBadge>{job.status}</StatusBadge>,
        <ProgressPanel label="Processed" value={job.processedItemCount} total={Math.max(job.targetItemCount, 1)} status={`${job.normalizedItemCount} normalized`} />,
        job.reason,
        job.failureReason ?? '—',
      ]} />}
      <Pager page={page} pageSize={20} total={jobs.data?.total ?? 0} onPage={setPage} />
    </section>
    <section className="panel"><h2>Scores and available change explanations</h2>
      <div className="link-score-form">
        <Field label="Scored sheet UUID" name="linkSheetId" value={linkSheetId} onChange={setLinkSheetId} />
        <Field label="Candidate UUID" name="linkCandidateId" value={linkCandidateId} onChange={setLinkCandidateId} />
        <button className="button-secondary" disabled={pending} onClick={() => void linkCandidate()}>
          Link candidate
        </button>
      </div>
      <p className="muted">Use this only after verifying the sheet belongs to the candidate. The candidate portal then receives score versions and explanations through a candidate-scoped endpoint.</p>
      {scores.loading ? <Skeleton /> : scores.error ? <ErrorState message={scores.error} onRetry={scores.reload} /> : <DataTable headers={['Candidate', 'Sheet', 'Shift', 'Key / normalization', 'Raw marks', 'Normalized', 'Wrong', 'Changes']} rows={scores.data?.items ?? []} render={(score) => {
        const applicant = score.candidateId
          ? scores.data?.applicantById[score.candidateId]
          : null;
        return [
          applicant
            ? namedRecord(applicant.fullName ?? 'Candidate', applicant.applicantNumber)
            : namedRecord('Unlinked candidate', score.candidateId ? short(score.candidateId, 12) : 'Needs verification'),
          <>Scored sheet<small><code>{short(score.sheetId)}</code></small></>,
          score.shiftId,
          `${score.answerKeyVersion} / ${score.normalizationVersion}`,
          score.rawMarkQuarter / 4,
          score.normalizedMark,
          score.wrongAnswers,
          <button className="button-secondary" disabled={pending} onClick={() => void inspect(score.sheetId)}>View changes</button>,
        ];
      }} />}
    </section>
    {changesSheet && <section className="panel"><div className="section-heading"><div><h2>Score changes</h2><p>Scored sheet <code>{short(changesSheet, 12)}</code></p></div><button className="button-secondary" onClick={() => setChangesSheet(null)}>Close</button></div>{revision?.length ? <pre className="json-view">{JSON.stringify(revision, null, 2)}</pre> : <EmptyState message="No backend-provided change explanation exists for this sheet." />}</section>}
    {error && <ErrorState message={error} />}
    <ConfirmDialog open={confirm} title="Publish revised answer key?" confirmLabel="Publish and queue re-score" pending={pending} error={error} onConfirm={() => void publish()} onClose={() => setConfirm(false)}><p>This creates a new answer-key revision for shift {selected?.shiftId}, with {questions.filter((q) => q.status === 'DROPPED').length} dropped question(s), and queues backend re-scoring. Existing published scores will retain their traceable versions.</p></ConfirmDialog>
  </>;
}

import {
  useEffect, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type PropsWithChildren, type ReactNode,
} from 'react';

export interface NavigationItem { key: string; label: string }

export function AppShell({
  children, active, items, onNavigate, roleControl,
}: PropsWithChildren<{
  active: string;
  items: NavigationItem[];
  onNavigate: (page: string) => void;
  roleControl: ReactNode;
}>): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <div className="app-shell">
      <header className="mobile-header">
        <button className="brand brand-button" onClick={() => onNavigate('dashboard')}>
          <span className="brand-mark">P</span><span>ParikshaHub</span>
        </button>
        <button className="menu-button" aria-label="Toggle navigation" aria-expanded={open} onClick={() => setOpen(!open)}>
          Menu
        </button>
      </header>
      <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
        <button className="brand brand-button" onClick={() => onNavigate('dashboard')}>
          <span className="brand-mark">P</span><span>ParikshaHub</span>
        </button>
        <nav aria-label="Role workspace">
          {items.map((item) => (
            <button
              key={item.key}
              className={`nav-item ${active === item.key ? 'active' : ''}`}
              aria-current={active === item.key ? 'page' : undefined}
              onClick={() => { onNavigate(item.key); setOpen(false); }}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-note">
          <strong>Local demo authentication</strong>
          <span>Headers identify only the selected demo role. No production identity or security.</span>
        </div>
      </aside>
      <div className="workspace">
        <div className="role-toolbar">{roleControl}</div>
        {children}
      </div>
    </div>
  );
}

export function PageHeader({
  eyebrow, title, description, actions, breadcrumb,
}: {
  eyebrow: string; title: string; description: string; actions?: ReactNode; breadcrumb?: ReactNode;
}): ReactNode {
  return (
    <header className="page-header">
      <div>
        {breadcrumb && <div className="breadcrumb">{breadcrumb}</div>}
        <p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="lede">{description}</p>
      </div>
      {actions && <div className="header-actions">{actions}</div>}
    </header>
  );
}

export function StatusBadge({ children, tone = 'neutral' }: PropsWithChildren<{
  tone?: 'success' | 'warning' | 'danger' | 'neutral';
}>): ReactNode {
  const normalized = toneForStatus(String(children));
  return <span className={`badge badge-${tone === 'neutral' ? normalized : tone}`}>{children}</span>;
}

function toneForStatus(value: string): 'success' | 'warning' | 'danger' | 'neutral' {
  const upper = value.toUpperCase();
  if (/READY|SUCCEEDED|COMPLETED|SUBMITTED|APPROVED|ACTIVE/.test(upper)) return 'success';
  if (/FAILED|REJECTED|WITHDRAWN|INVALID/.test(upper)) return 'danger';
  if (/PENDING|QUEUED|RUNNING|GENERATING|ASSEMBLING|RECEIVING/.test(upper)) return 'warning';
  return 'neutral';
}

export function Skeleton({ label = 'Loading content' }: { label?: string }): ReactNode {
  return <div className="skeleton" role="status" aria-label={label} />;
}

export function EmptyState({ message, action }: { message: string; action?: ReactNode }): ReactNode {
  return <div className="empty-state"><p>{message}</p>{action}</div>;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }): ReactNode {
  return <div className="error-state" role="alert"><span>{message}</span>{onRetry && <button className="text-button" onClick={onRetry}>Retry</button>}</div>;
}

export function Toast({ message }: { message: string }): ReactNode {
  return <div className="toast" role="status" aria-live="polite">{message}</div>;
}

export function ProgressPanel({ label, value, total, status }: {
  label: string; value: number; total: number; status: string;
}): ReactNode {
  const safeTotal = Math.max(total, 1);
  return (
    <div className="progress-panel" aria-live="polite" aria-atomic="true">
      <div className="progress-copy"><strong>{label}</strong><span>{value} of {total} · {status}</span></div>
      <div className="progress-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={safeTotal} aria-valuenow={Math.min(value, safeTotal)}>
        <span style={{ width: `${Math.min(100, Math.round(value / safeTotal * 100))}%` }} />
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title, children, confirmLabel, pending, error, onConfirm, onClose }: PropsWithChildren<{
  open: boolean; title: string; confirmLabel: string; pending: boolean; error?: string | null;
  onConfirm: () => void; onClose: () => void;
}>): ReactNode {
  const ref = useRef<HTMLElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    previous.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => ref.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus());
    return () => { cancelAnimationFrame(frame); previous.current?.focus(); };
  }, [open]);
  if (!open) return null;
  const keyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && !pending) { onClose(); return; }
    if (event.key !== 'Tab') return;
    const nodes = ref.current?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),a[href]');
    if (!nodes?.length) return;
    const first = nodes[0]!;
    const last = nodes[nodes.length - 1]!;
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  return (
    <div className="dialog-backdrop">
      <section ref={ref} className="dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title" onKeyDown={keyDown}>
        <h2 id="confirm-title">{title}</h2><div>{children}{error && <ErrorState message={error} />}</div>
        <div className="dialog-actions">
          <button className="button-secondary" onClick={onClose} disabled={pending}>Cancel</button>
          <button className="button-primary" onClick={onConfirm} disabled={pending}>{pending ? 'Working…' : confirmLabel}</button>
        </div>
      </section>
    </div>
  );
}

export function DataTable<T>({ headers, rows, render, empty }: {
  headers: string[]; rows?: T[] | null; render: (row: T) => ReactNode[]; empty?: string;
}): ReactNode {
  const records = rows ?? [];
  if (records.length === 0) return <EmptyState message={empty ?? 'No records found.'} />;
  return (
    <div className="table-wrap">
      <table><thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
      <tbody>{records.map((row, index) => <tr key={index}>{render(row).map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table>
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }: {
  page: number; pageSize: number; total: number; onPage: (page: number) => void;
}): ReactNode {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return <div className="pager"><button className="button-secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button><span>Page {page} of {pages}</span><button className="button-secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button></div>;
}

---
name: ui-ux-standards
description: Use when building or reviewing any apps/web screen or component for ParikshaHub — layout, loading/empty/error states, forms, tables, or role-specific screens.
---

# UI/UX Standards

Core rule: **the UI must never block core work; plain and working is
enough.** Judging is on the core system, not visual polish.

## Shared component kit (use these names; don't invent parallel ones)
`AppShell`, `PageHeader`, `DataTable`, `Skeleton`, `EmptyState`, `ErrorState`,
`ConfirmDialog`, `Toast`, `StatusBadge`, `ProgressPanel`.

## Rules
1. `AppShell`: fixed header + role-based sidebar, collapsing to a drawer on
   small screens. Every screen renders inside it.
2. Detail/nested pages get **breadcrumbs** and a **back button**; every page
   has a `PageHeader` (title, optional actions, optional breadcrumb slot).
3. Always provide 404, 403, and session-expired pages — never a blank screen
   or an unhandled crash on a bad route or expired auth.
4. Loading: use `Skeleton` for initial page/section loads, and a
   button-level spinner (disable the button, show inline spinner) for
   actions — never a full-page spinner for an in-page action.
5. Long background jobs (admit card generation, scoring) show a
   `ProgressPanel` with real position/status (e.g. "your card: queued,
   position 1,204") — never a fake/looping progress bar.
6. Every data-fetching view has three real states: loading (`Skeleton`),
   empty (`EmptyState`, with a next action if any), and error (`ErrorState`,
   with a retry action). Never silently render nothing on error.
7. Use `Toast` for transient confirmations/errors; use an **offline banner**
   when connectivity is lost, persistent until it returns.
8. All forms validate inline (per-field, on blur or submit) before hitting
   the network.
9. Buttons that trigger a paid or irreversible action are **disabled while
   pending** (prevents double submit/double payment) and go through
   `ConfirmDialog` showing the exact amount and consequence first (e.g. "Pay
   ₹500 for objection review — non-refundable unless upheld").
10. Lists of records use `DataTable` with sort, filter, and pagination — never
    an unpaginated dump of thousands of rows.
11. Use `StatusBadge` for valid/replaced/withdrawn states (admit cards,
    selections) and show a **revision history with reasons** wherever
    invariant 7 applies (results, admit cards, selections).
12. Keyboard and focus management: dialogs trap focus and return it on
    close; all interactive elements are reachable by keyboard; use
    `aria-live` regions for async status changes (toasts, progress, errors).
    Labels on every form field; maintain readable contrast.

## Screens per role
- **Candidate**: application form, payment, admit card, objection filing,
  result lookup.
- **Controller**: allocation run/review, centre capacity, cancellations.
- **Finance**: payment reconciliation, objection refunds.
- **Scan reviewer**: unreadable-sheet review queue.
- **Department**: selected-candidate list, selection-change feed.
- **Helpdesk**: candidate lookup (admit card status, mark-change history).
- **Admin**: key management/revisions, publication control, notification
  status.

## Example — correct: real three-state fetch
```tsx
function ResultLookup({ rollNumber }: { rollNumber: string }) {
  const { data, error, isLoading } = useResult(rollNumber);
  if (isLoading) return <Skeleton variant="result" />;
  if (error) return <ErrorState message="Couldn't load your result." onRetry={refetch} />;
  if (!data) return <EmptyState message="No result found for this roll number yet." />;
  return <ResultCard result={data} />;
}
```

## Example — don't: fake progress, no disabled state
```tsx
<button onClick={() => payFee()}>Pay ₹500</button>
{/* no disabled-while-pending, no ConfirmDialog — a double click double-charges */}
<div className="progress-bar animate-pulse" /> {/* animates regardless of real job status */}
```

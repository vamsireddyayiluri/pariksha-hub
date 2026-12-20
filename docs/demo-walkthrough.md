# Three-Minute Local Demonstration

No public URL is required. Start with `npm run start:local`, wait for health
endpoints to be ready, and open `http://localhost:5173`.

## 0:00–0:25 — Architecture and roles

- Show the Candidate, Examination Administrator, Scanning Operator, and
  Evaluation Administrator role selector.
- State that roles are local demo headers, authorized again by each backend.
- Point to PostgreSQL schemas, RabbitMQ, MinIO, outboxes/inboxes and workers in
  the architecture section of [solution.md](./solution.md).

## 0:25–1:15 — Candidate to payment

1. Select Candidate and generate a candidate identity.
2. Complete and submit an application.
3. Open Payment & waiver and create the ₹500 payment.
4. Show the real `PENDING`/`SUCCEEDED` payment record and gateway reference.
5. Submit a waiver, switch to Exam Administrator, and approve it.

## 1:15–2:00 — Allocation and admit card

1. Open Allocation and start a run from the complete server-side submitted
   population.
2. Refresh/inspect the completed assignment.
3. Open Admit-card generation, queue an urgent card, and show it transition to
   `READY`.
4. Switch to Candidate and download the actual PDF.

## 2:00–2:30 — Resumable scanning

1. Switch to Scanning Operator.
2. Upload a real local file and candidate UUID.
3. Show manifest, chunk checksum, actual uploaded chunk count and
   `ASSEMBLING` → `COMPLETE` status.
4. Explain that an interrupted batch can be resumed from API-reported missing
   chunk indexes; duplicate content is safe.

## 2:30–3:00 — Revised key and evidence

1. Switch to Evaluation Administrator.
2. Select the final key, edit a question or mark one dropped, enter a reason,
   and queue re-scoring.
3. Show `PENDING`/`NORMALIZING`/`SUCCEEDED` progress and versioned marks.
4. Switch to Candidate and show candidate-scoped score history and change
   explanations.
5. Close with the verified result counts from [solution.md](./solution.md).

## Fallback if demo data is unavailable

- Use the UI actions to create it; no response is hardcoded.
- For evaluation, the shift must already have a final key and scored sheets.
- Image-only scanning remains `PENDING_ANSWERS`; do not claim OCR.

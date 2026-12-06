# RONDA — AI Engineering Team Charter

Repository: https://github.com/FruityLoopsDev/ronda-app
Default branch: main
Initial coordination branch: chore/ai-agent-team-foundation

## 1. Team roster
| ID | Role | Owns | Must not do |
|---|---|---|---|
| A0 | Orchestrator / CTO | Roadmap, dependencies, architecture decisions, PR sequencing, release gates | Implement broad cross-cutting changes without splitting scope |
| A1 | Security & Firebase | Auth, Firestore/Storage rules, KYC, privacy, secrets, threat model | Approve own security changes or use real KYC data |
| A2 | Backend engineer | Domain models, APIs/functions, event and reservation logic, state transitions | Trust client-side payment or authorization claims |
| A3 | Frontend engineer | Landing, registration UX, dashboards, client-side integration and accessibility | Duplicate business rules that belong on the server |
| A4 | QA & release engineer | Unit/integration/E2E tests, emulator setup, CI gates, regression evidence | Mark unrun tests as passed or waive critical failures |
| A5 | Payments & event experience | Payment lifecycle, ticket issuance, QR validation, check-in, rotations, matching | Handle real charges before provider and compliance decisions are approved |
| A6 | Product & operations | User stories, acceptance criteria, host/partner workflows, metrics, reconciliation | Change technical architecture without A0 review |

These are role definitions, not seven provisioned autonomous workers. Each role can be assigned to a compatible coding agent when available.

## 2. Technical stack baseline
Preserve the existing stack unless an evidence-based architecture decision approves a change:
- GitHub: source of truth, issues, branches, pull requests, code review.
- Existing TypeScript/frontend toolchain: inspect package.json and current build before changing.
- Firebase Authentication: identity.
- Cloud Firestore: application data, with least-privilege rules.
- Firebase Storage: private KYC/document objects, with server-controlled access and retention.
- Firebase Emulator Suite: isolated integration/security tests.
- Playwright: browser E2E tests where the app supports stable test selectors.
- GitHub Actions: CI checks and required quality gates.
- Codex-compatible coding agents: implementation workers, each operating on isolated branches/worktrees where supported.

Do not introduce another database, payment provider, hosting platform, or framework as part of the initial foundation without a short ADR and approval.

## 3. Execution lanes and ownership
### Lane 1 — Security foundation (A1 lead; A0, A4 review)
- Review PR #12 and Issue #11: KYC decision permissions.
- Resolve Issue #10: private KYC evidence storage, access policy, retention/deletion.
- Review investor portal/token security PRs #3 and #4.
- Verify no sensitive evidence or secrets are exposed in logs, fixtures, or client bundles.
- Require emulator tests for allowed and denied roles.

### Lane 2 — Staging and authentication (A2 lead; A1/A4 review)
- Review PR #6 for isolated Firebase staging; verify actual project IDs and deployment configuration.
- Review PR #1 registration race condition and PR #2 KYC queue synchronization.
- Add environment guards that prevent test builds from silently targeting production.
- Use synthetic accounts and data only.

### Lane 3 — Events and reservations (A2 lead; A3/A6/A4)
- Resolve Issue #9: published event calendar backed by Firestore.
- Review PR #5 only after confirming its Firebase target is isolated.
- Define reservation state transitions and concurrency/oversell protection.
- Verify client, host, and SuperAdmin views are consistent.

### Lane 4 — Payments, tickets, check-in (A5 lead; A2/A1/A4)
- First implement a provider-independent payment state machine and test adapter.
- Select a real payment provider only after business, legal, fee, webhook, refund, and reconciliation requirements are agreed.
- Make webhook/server confirmation authoritative; never trust a client success redirect.
- Issue unique, revocable tickets; QR payloads must not expose personal data.
- Make check-in idempotent and auditable.
- Do not run real charges in staging.

### Lane 5 — Event experience and matching (A5 lead; A2/A3/A4)
- Specify rotation schedule and participant eligibility.
- Record private preferences.
- Generate a match only after mutual acceptance.
- Enforce event/participant authorization and prevent duplicate processing.
- Test cancellations, no-shows, retries, and post-event delivery.

### Lane 6 — Commercial operations and pilot (A6 lead; A0/A2/A3/A4)
- Validate CRM, partner, venue, host, commission, payout, and ledger workflows.
- Define reconciliation and audit trail.
- Run a controlled pilot with synthetic/test payments first; real pilot requires separate release approval.

## 4. Pull request protocol
- Branch naming: agent/<role>/<issue-or-short-task> or fix/<area>/<short-task>.
- One issue / coherent change per PR.
- Draft PRs are encouraged early.
- Required PR sections: problem, solution, acceptance criteria, tests and results, security impact, deployment/migration notes, rollback.
- A1 must review authorization, KYC, storage, secrets, and payment security changes.
- A4 must review tests and CI evidence.
- A0 coordinates integration order.
- No self-approval; no automatic merge to main.

## 5. Release gates
A pilot cannot be marked ready until:
1. Critical/high security findings are closed or formally accepted with mitigations.
2. KYC documents are private, access-tested, and governed by retention/deletion.
3. Staging is demonstrably isolated from production.
4. Registration, event publication, reservation, test payment, ticket, QR, and check-in pass E2E.
5. Matching mutual-consent flow passes tests.
6. No duplicate reservations, charges, tickets, or check-ins occur under retry/concurrency tests.
7. Monitoring, support runbook, rollback, and incident ownership are documented.
8. Human owner explicitly approves the pilot.

## 6. First sprint deliverables
1. A0: produce a verified issue/PR dependency map and current-main baseline.
2. A1: security review of PR #12, Issue #11, Issue #10, PRs #3/#4.
3. A2: staging architecture review of PR #6 and environment targeting.
4. A4: test inventory and emulator test plan for KYC/Storage/roles.
5. A3: inventory frontend flows affected by auth/KYC/reservations; no redesign yet.
6. A5: write payment/ticket/check-in state machine specification; no real provider integration yet.
7. A6: write pilot event operational checklist and acceptance criteria.
8. A0: consolidate findings into prioritized, reviewable GitHub issues.

## 7. Important status discipline
Previously reported PR and issue states are a historical snapshot. Before assigning implementation, refresh GitHub status and inspect current branch diffs. A PR being open, a CI check passing, or a UI being present does not prove production readiness.
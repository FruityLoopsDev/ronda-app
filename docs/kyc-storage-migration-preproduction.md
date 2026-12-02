# KYC evidence storage migration — preproduction design

Status: proposal only. This document does not move or process KYC evidence. Do not use real identity documents or real user traffic until the open gates below are signed off.

## Current verified implementation

- Pending reviews currently store selfie and document JPEG data URLs in Firestore `kycReviews/{reviewId}.imageUrls`.
- Firestore rules allow only the authenticated owner to create a pending case with bounded JPEG Base64 evidence. Only SuperAdmin can read, update, or delete review documents; sales, admin, and network roles are excluded by the Emulator suite.
- The client decision helper deletes Base64/OCR/biometric fields from Firestore when a case is approved or rejected. There is no Storage rules file or configured Storage Emulator in the branch, and no object deletion path.
- These are client Firestore rules. Server/Admin SDK service accounts bypass Firestore and Storage rules; IAM and service-account scope need separate review.

## Proposed target architecture

1. Upload evidence to a private Cloud Storage bucket under `kyc/{uid}/{reviewId}/{evidenceId}.jpg`. Use random evidence IDs, never public URLs or Firebase download-token URLs. Store only object paths and minimal case metadata in Firestore.
2. Require authenticated owner UID to match the path UID, an existing pending review to match both UID and review ID, JPEG content type, and a strict byte limit at Storage upload. Deny client list access. Permit reads and deletes only to an explicitly authorized KYC reviewer role; operational sales, venue admin, network, and ordinary clients get no access. Prefer a trusted server endpoint for review, download, and deletion so authorization and audit are centralized.
3. Introduce storage rules and Storage Emulator tests for owner upload, cross-user denial, unauthenticated denial, content-type/size denial, client read denial, role denial, authorized reviewer access, and post-resolution denial. Add Storage to the CI Emulator command. Keep Firestore references unavailable until upload succeeds, and clean up orphaned uploads on failed Firestore writes.
4. Make decision processing server-side and idempotent: validate reviewer authorization, transactionally transition pending to approved/rejected, write a minimal immutable audit event, delete each referenced Storage object, and record deletion outcome. Retries must safely finish partial deletion. Never rely on deleting Firestore fields to delete Storage objects.
5. Do not use long-lived download tokens. Use short-lived authorized responses only if the reviewed workflow requires them. Confirm Firebase project/bucket IAM, least privilege for service accounts, MFA for privileged accounts, and Cloud Audit Logs / alerting for reads, exports, permission changes, and deletion failures.

## Retention and secure deletion — proposed for counsel/security approval

Proposed default: retain raw selfie/document evidence only while a case is pending, with a maximum pending window of 30 days from capture. On approval or rejection, delete evidence promptly after the decision (target within 24 hours); delete abandoned/expired cases at the same deadline. Retain only a minimal audit record (case ID, decision, reviewer UID, timestamps, policy version, deletion status) for a counsel-approved period. No OCR text, document number, biometric templates, image URLs, or raw evidence in audit logs. Apply a lifecycle policy as a backstop, not as the only deletion mechanism.

This is a design proposal, not a legal retention determination. Colombian counsel and the privacy lead must set the lawful purpose, retention period, deletion exceptions, data-subject request process, and any preservation obligations before implementation.

## Colombia legal/privacy review gates

Obtain counsel review under Ley 1581 de 2012 and Decreto 1377 de 2013, including sensitive biometric-data treatment and explicit, prior, informed authorization; verify the notice explains purpose, optionality/consequences, controller identity/contact, rights, channels for queries/complaints, retention, processors, and international transfers. Validate the current Política de Tratamiento de Datos and consent evidence/versioning. Assess data minimization, necessity/proportionality, alternatives for people who decline sensitive-data processing, data-subject access/correction/deletion requests, incident response and SIC reporting duties, vendor/data-processing terms, and cross-border storage/processing. Counsel must confirm applicability and current obligations; this checklist is not legal advice.

## Preproduction test plan — synthetic accounts only

Use an isolated Firebase demo project and synthetic identities/images. Never point tests at the production project or bucket.

- Create fictional owner, SuperAdmin reviewer, and sales/admin/network accounts.
- Exercise allowed owner upload and pending case creation; deny unauthenticated, cross-user, malformed MIME, oversize, list, and client read attempts.
- Deny operational staff access; allow only explicitly designated reviewer actions.
- Verify approval and rejection each block further access, delete all referenced objects, retain minimal audit data, and handle retries/orphan cleanup.
- Verify expiration cleanup at the configured deadline and prove expired objects are inaccessible before physical deletion.
- Review emulator logs and audit event contents to ensure no image bytes, OCR text, document numbers, tokens, or biometric features leak.
- Run staging IAM, backup/restore and deletion drills; document evidence of each result before any production approval.

## Blocking decisions

- Legal/privacy owner and counsel approve purpose, notice/consent, retention, deletion exceptions, and audit retention.
- Security owner confirms reviewer role model, privileged account protections, service-account IAM, bucket location, transfer/vendor terms, audit logging and alerting.
- Product owner approves the consequence-free alternative/experience when a person declines biometric processing.
- Implement and pass Storage Emulator/CI coverage and deletion/retry tests.
- Keep PR draft; no merge, production deploy, live data migration, real KYC documents, or real traffic as part of this work.

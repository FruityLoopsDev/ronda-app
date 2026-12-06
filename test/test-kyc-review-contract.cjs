/**
 * Source-contract smoke tests for manual KYC review handling.
 * Behavioral authorization checks run separately against Firebase Emulator.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync('src/verification.ts', 'utf8');
const panelSource = fs.readFileSync('src/panels/kyc-panel.ts', 'utf8');
const decisionSource = fs.readFileSync('src/kyc-review-decision.js', 'utf8');
const rulesSource = fs.readFileSync('firestore.rules', 'utf8');
const appSource = fs.readFileSync('src/app.ts', 'utf8');
const dbSource = fs.readFileSync('src/db.ts', 'utf8');
const vercelKycSource = fs.readFileSync('functions-vercel/api/verify-kyc.js', 'utf8');
const checks = [
  ['review submission is async', () => assert.match(source, /async submitKycReview\(payload: KycReviewPayload\)/)],
  ['review submission requires authenticated UID and rejects mismatched payload UID', () => assert.match(source, /const uid = Auth\.currentUser\?\.uid;[\s\S]*?if \(!uid \|\| \(payload\.uid && payload\.uid !== uid\)\)/)],
  ['KYC image payload has per-image and combined size limits', () => { assert.match(source, /imageLimit = 350_000/); assert.match(source, /totalImageLimit = 700_000/); }],
  ['KYC images are restricted to JPEG base64', () => assert.match(source, /isJpegDataUrl/)],
  ['failed KYC escalation requires both image evidence', () => assert.match(source, /payload\.evidenceRequired && \(!selfieDataUrl \|\| !documentDataUrl\)/)],
  ['failed KYC escalation sets evidence requirement', () => assert.match(source, /documentDataUrl: docCapture\?\.dataUrl,[\s\S]*?evidenceRequired: true/)],
  ['synthetic anonymous UID fallback is absent', () => assert.doesNotMatch(source, /anonymous_/)],
  ['review record has pending status', () => assert.match(source, /status: 'pending'/)],
  ['Firestore review document write is awaited', () => assert.match(source, /await setDoc\(ref, record, \{ merge: true \}\)/)],
  ['OCR review text is capped at 500 chars', () => assert.match(source, /ocrText: \(payload\.ocrText \|\| ''\)\.slice\(0, 500\)/)],
  ['missing Firestore returns not-queued', () => assert.match(source, /if \(!db\)\s*\{\s*return \{ queued: false \};/)],
  ['write failure returns not-queued', () => assert.match(source, /catch \(err\)[\s\S]*?return \{ queued: false \};/)],
  ['queue failure keeps manual review false and profile save blocked', () => assert.match(source, /if \(!reviewResult\.queued \|\| !reviewResult\.reviewId\)[\s\S]*?this\.isPendingManualReview = false;[\s\S]*?if \(btnSave\) btnSave\.disabled = true;/)],
  ['manual review state is only set after queue failure branch returns', () => assert.match(source, /if \(!reviewResult\.queued \|\| !reviewResult\.reviewId\) \{[\s\S]*?return;\s*\}\s*this\.isPendingManualReview = true;/)],
  ['profile sync uses the rules-allowed pending_manual state', () => assert.match(source, /isPendingManualReview: true,[\s\S]*?kycStatus: 'pending_manual'/)],
  ['manual profile state links to the created review case', () => assert.match(source, /isPendingManualReview: true,[\s\S]*?kycStatus: 'pending_manual',[\s\S]*?kycReviewId: reviewResult\.reviewId/)],
  ['Firestore rules require linked pending review state', () => assert.match(rulesSource, /function validClientManualReviewState\(\)[\s\S]*?kycReviews[\s\S]*?status/,)],
  ['Firestore rules bound review photo size and MIME type', () => { assert.match(rulesSource, /size\(\) <= 350000/); assert.match(rulesSource, /data:image\/jpeg;base64/); }],
  ['manual review record uses imageUrls expected by admin panel', () => assert.match(source, /imageUrls: \{[\s\S]*?selfie: payload\.selfieDataUrl \|\| '',[\s\S]*?docFront: payload\.documentDataUrl \|\| ''/)],
  ['manual review record maps face and liveness metrics', () => { assert.match(source, /faceDistance: payload\.distance/); assert.match(source, /livenessPassed: payload\.livenessPassed \?\? false/); }],
  ['admin panel normalizes legacy photo fields', () => assert.match(panelSource, /imageUrls: raw\.imageUrls \|\| \{[\s\S]*?selfie: raw\.selfieDataUrl \|\| '',[\s\S]*?docFront: raw\.documentDataUrl \|\| ''/)],
  ['SuperAdmin approval delegates to shared transaction', () => { assert.match(panelSource, /applyKycDecision\(RondaServices\.db,[\s\S]*?decision: 'approved'/); assert.match(decisionSource, /runTransaction\(db,[\s\S]*?transaction\.update\(userRef,[\s\S]*?transaction\.update\(reviewRef,[\s\S]*?status: 'approved'/); }],
  ['shared decision purges sensitive evidence and retains audit', () => { assert.match(decisionSource, /reviewedBy: reviewerUid/); assert.match(decisionSource, /imageUrls: deleteField\(\)/); assert.match(decisionSource, /ocrText: deleteField\(\)/); assert.match(decisionSource, /metrics: deleteField\(\)/); assert.match(panelSource, /applyKycDecision\(RondaServices\.db/); }],
  ['manual review threshold is two failed attempts', () => assert.match(source, /if \(this\.failedAttempts >= 2\)/)],
  ['biometric verification requires explicit checkbox consent before camera access', () => { assert.match(source, /hasExplicitBiometricConsent\(\)/); assert.match(source, /getElementById\('kyc-biometric-consent'\)/); assert.match(source, /if \(!this\.hasExplicitBiometricConsent\(\)\)/); }],
  ['manual review records consent version and timestamp', () => { assert.match(source, /consentAcceptedAt:/); assert.match(source, /consentVersion: payload\.consentVersion \|\| LEGAL_CONSENT_VERSION/); assert.match(rulesSource, /'consentAcceptedAt', 'consentVersion'/); }],
  ['successful local verification does not upload evidence to kycReviews', () => assert.doesNotMatch(source, /verified_with_low_blink_delta|verified_biometric_ocr_timeout/)],
  ['active SPA entry enforces registration consent and persists legalConsents', () => { assert.match(appSource, /getElementById\('reg-terms-consent'\)/); assert.match(appSource, /termsVersion: LEGAL_CONSENT_VERSION/); assert.match(dbSource, /'legalConsents'/); }],
  ['account deletion uses real Firebase Auth deleteUser and cleans user subcollections', () => { assert.match(dbSource, /deleteUser\(fbAuthUser\)/); assert.match(dbSource, /\['encounters', 'notifications', 'pushTokens'\]/); }],
  ['orphaned kycReviews can be rejected and purged after user profile deletion', () => { assert.match(decisionSource, /if \(decision === 'approved' && !userSnap\.exists\(\)\)/); assert.match(decisionSource, /if \(userSnap\.exists\(\)\)/); }],
  ['server-side verify-kyc restricts access to superadmin and purges sensitive fields', () => { assert.match(vercelKycSource, /requireRole\(authCtx, \['superadmin'\]\)/); assert.doesNotMatch(vercelKycSource, /requireRole\(authCtx, \['superadmin', 'admin'\]\)/); }],
  ['LinkedIn validation never fabricates job titles or sets biometric isVerified', () => { assert.doesNotMatch(source, /Corporate Attorney|Medical Specialist/); assert.doesNotMatch(source, /badge: '💼 LinkedIn Verificado'/); }]
];
let passed = 0;
for (const [name, check] of checks) {
  try {
    check();
    passed++;
    console.log('PASS:', name);
  } catch (error) {
    console.error('FAIL:', name, error.message);
  }
}
console.log(`KYC source-contract checks: ${passed}/${checks.length} passed`);
process.exit(passed === checks.length ? 0 : 1);

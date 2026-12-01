/**
 * Source-contract smoke tests for manual KYC review handling.
 * Behavioral authorization checks run separately against Firebase Emulator.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync('src/verification.ts', 'utf8');
const panelSource = fs.readFileSync('src/panels/kyc-panel.ts', 'utf8');
const rulesSource = fs.readFileSync('firestore.rules', 'utf8');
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
  ['approval is transactional across profile and review', () => assert.match(panelSource, /private async approveCase[\s\S]*?await runTransaction\(RondaServices\.db,[\s\S]*?transaction\.update\(userRef,[\s\S]*?transaction\.update\(reviewRef,[\s\S]*?status: 'approved'/)],
  ['review decisions purge photo and biometric fields while retaining audit', () => assert.match(panelSource, /reviewedBy: reviewer,[\s\S]*?imageUrls: deleteField\(\),[\s\S]*?ocrText: deleteField\(\),[\s\S]*?metrics: deleteField\(\)/)],
  ['KYC review read, update, and delete are SuperAdmin-only', () => {
    const block = rulesSource.match(/match \/kycReviews\/\{reviewId\} \{([\s\S]*?)\n    \}/);
    assert.ok(block, 'KYC rules block exists');
    assert.match(block[1], /allow read, update, delete: if isSuperAdmin\(\)/);
    assert.doesNotMatch(block[1], /isStaff\(\)/);
  }],
  ['KYC review creation is restricted to the authenticated owner and pending status', () => {
    assert.match(rulesSource, /function validKycReviewCreate\(\)[\s\S]*?data\.uid == request\.auth\.uid[\s\S]*?data\.userId == request\.auth\.uid[\s\S]*?data\.status == 'pending'/);
  }],
  ['KYC rejection purges OCR, identity details, images, and biometric metrics', () => {
    const reject = panelSource.match(/private async rejectCase[\s\S]*?\n  \}/);
    assert.ok(reject, 'rejectCase exists');
    for (const field of ['reason', 'adminNotes', 'imageUrls', 'selfieDataUrl', 'documentDataUrl', 'ocrText', 'ocrHits', 'reasonsForManual', 'userName', 'userEmail', 'registeredBirthDate', 'metrics', 'distance', 'threshold', 'baselineEar', 'minEarObserved', 'dropRatio']) {
      assert.match(reject[0], new RegExp(field + ': deleteField\\(\\)'));
    }
  }],
  ['KYC rejection is transactional and records reviewer identity', () => {
    const reject = panelSource.match(/private async rejectCase[\s\S]*?\n  \}/);
    assert.match(reject[0], /await runTransaction/);
    assert.match(reject[0], /reviewedBy: reviewer/);
  }],
  ['client cannot self-authorize pending manual review without a linked pending case', () => {
    assert.match(rulesSource, /function validClientManualReviewState\(\)[\s\S]*?exists\(reviewPath\)[\s\S]*?status', ''\) == 'pending'/);
  }],
  ['client cannot clear or self-resolve an existing KYC state', () => {
    const helper = rulesSource.match(/function validClientManualReviewState\(\)[\s\S]*?\n    \}/);
    assert.ok(helper, 'manual review state validator exists');
    assert.doesNotMatch(helper[0], /clearState/);
    assert.match(helper[0], /\|\| pendingState/);
  }],
  ['venue admin cannot mutate KYC verification state on user profiles', () => {
    const users = rulesSource.match(/match \/users\/\{userId\} \{([\s\S]*?)\n    \}/);
    assert.ok(users, 'users rules block exists');
    for (const field of ['isVerified', 'isPendingManualReview', 'kycStatus', 'kycReviewId']) {
      assert.match(users[1], new RegExp("'" + field + "'"));
    }
  }],
  ['manual review threshold is two failed attempts', () => assert.match(source, /if \(this\.failedAttempts >= 2\)/)]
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

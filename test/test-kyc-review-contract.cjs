/**
 * Source-contract smoke tests for manual KYC review handling.
 * Behavioral authorization checks run separately against Firebase Emulator.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync('src/verification.ts', 'utf8');
const checks = [
  ['review submission is async', /async submitKycReview\(payload: KycReviewPayload\)/],
  ['review submission requires an authenticated UID', /const uid = Auth\.currentUser\?\.uid;[\s\S]*?if \(!uid \|\| \(payload\.uid && payload\.uid !== uid\)\)/],
  ['review payload status is pending', /status: 'pending'/],
  ['review payload status is pending', /status: 'pending'/],
  ['Firestore review document write is awaited', /await setDoc\(ref, record, \{ merge: true \}\)/],
  ['OCR review text is capped at 500 chars', /ocrText: \(payload\.ocrText \|\| ''\)\.slice\(0, 500\)/],
  ['no Firestore instance returns not-queued', /if \(!db\)\s*\{\s*return \{ queued: false \};/],
  ['write failure returns not-queued', /catch \(err\)[\s\S]*?return \{ queued: false \};/],
  ['manual review result is checked before local pending state', /if \(!reviewResult\.queued\)[\s\S]*?this\.isPendingManualReview = true;/],
  ['manual review threshold is two failed attempts', /if \(this\.failedAttempts >= 2\)/]
];
let passed = 0;
for (const [name, pattern] of checks) {
  try {
    assert.match(source, pattern);
    passed++;
    console.log('PASS:', name);
  } catch (error) {
    console.error('FAIL:', name, error.message);
  }
}
try {
  assert.doesNotMatch(source, /anonymous_/);
  passed++;
  console.log('PASS:', 'no synthetic anonymous UID is used for reviews');
} catch (error) {
  console.error('FAIL:', 'no synthetic anonymous UID is used for reviews', error.message);
}
console.log(`KYC source-contract checks: ${passed}/${checks.length} passed`);
process.exit(passed === checks.length ? 0 : 1);

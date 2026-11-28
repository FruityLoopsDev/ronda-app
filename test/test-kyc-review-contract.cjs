/**
 * Contract/smoke tests for the KYC manual-review queue.
 * These inspect production source for key release requirements.
 * They are NOT Firebase Emulator integration tests.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync('src/verification.ts', 'utf8');
const checks = [
  ['manual queue write is awaited', /await setDoc\(ref, record, \{ merge: true \}\)/],
  ['queue creation returns confirmed queued state', /return \{ queued: true, reviewId \}/],
  ['queue write errors return queued=false', /return \{ queued: false \}/],
  ['manual review requires two failed attempts', /if \(this\.failedAttempts >= 2\)/],
  ['profile is updated only after queue success', /if \(reviewResult\.queued\)[\s\S]*?updateDoc\(doc\(RondaServices\.db, 'users', uid\),/],
  ['queue failure resets to retryable attempt', /this\.failedAttempts = 1;[\s\S]*?ronda_kyc_failed_attempts', '1'/],
  ['review records are marked pending', /status: 'pending'/]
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
console.log(`KYC review contract checks: ${passed}/${checks.length} passed`);
process.exit(passed === checks.length ? 0 : 1);

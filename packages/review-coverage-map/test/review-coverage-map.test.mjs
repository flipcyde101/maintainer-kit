import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { InputError } from '../src/common.mjs';
import { analyze } from '../tools/review-coverage-map.mjs';

const cliPath = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const examplePath = fileURLToPath(new URL('../examples/review-coverage-map.json', import.meta.url));

test('acceptance: two reviewers on install do not clear missing rollback and contradictions stay visible', () => {
  const fixture = JSON.parse(readFileSync(examplePath, 'utf8'));
  const result = analyze(fixture);

  assert.equal(result.counts.scopedBehaviors, 4);
  assert.equal(result.counts.covered, 1);
  assert.equal(result.counts.uncovered, 1);
  assert.equal(result.counts.missingEvidence, 1);
  assert.equal(result.counts.contradictory, 1);

  assert.deepEqual(result.missingCoverageBehaviors, ['rollback']);
  assert.deepEqual(result.missingEvidenceBehaviors, ['uninstall']);
  assert.deepEqual(result.contradictoryBehaviors, ['upgrade']);

  const install = result.behaviors.find(b => b.behavior === 'install');
  assert.equal(install.status, 'covered');
  assert.equal(install.reviewCount, 2);

  const upgrade = result.behaviors.find(b => b.behavior === 'upgrade');
  assert.equal(upgrade.contradictory, true);
  assert.deepEqual(upgrade.verdicts, ['fail', 'pass']);
  assert.deepEqual(upgrade.contradictions, [
    { verdict: 'fail', polarity: 'negative', evidencedCount: 1, reviewers: ['reviewer-beta'] },
    { verdict: 'pass', polarity: 'positive', evidencedCount: 1, reviewers: ['reviewer-alpha'] },
  ]);
});

test('deduplicates repeated reviews, isolates out-of-scope reviews, and keeps reordered output deterministic', () => {
  const reviews = [
    { reviewer: 'r1', behavior: 'Install', evidence: ['ev-b', 'ev-a'], verdict: 'pass' },
    { reviewer: 'r1', behavior: ' install ', evidence: ['ev-a', 'ev-b'], verdict: 'PASS' },
    { reviewer: 'r2', behavior: 'extra-feature', evidence: 'ev-extra', verdict: 'pass' },
  ];
  const forward = analyze({ behaviors: ['install', 'rollback'], reviews });
  const reversed = analyze({ behaviors: ['install', 'rollback'], reviews: [...reviews].reverse() });

  assert.equal(forward.counts.duplicateReviewsIgnored, 1);
  assert.equal(forward.counts.outOfScopeReviews, 1);
  assert.deepEqual(forward.missingCoverageBehaviors, ['rollback']);
  assert.deepEqual(forward.behaviors, reversed.behaviors);
});

test('rejects malformed inputs with InputError', () => {
  assert.throws(() => analyze(null), InputError);
  assert.throws(() => analyze({ behaviors: 'bad', reviews: [] }), InputError);
  assert.throws(() => analyze({ behaviors: ['   '], reviews: [] }), InputError);
  assert.throws(
    () =>
      analyze({
        behaviors: ['install'],
        reviews: [{ reviewer: 'r1', behavior: 'install', evidence: 123, verdict: 'pass' }],
      }),
    InputError
  );
});

test('cli end-to-end returns versioned JSON for review-coverage-map example', () => {
  const stdout = execFileSync(
    process.execPath,
    [cliPath, 'review-coverage-map', '--input', examplePath, '--json'],
    { encoding: 'utf8' }
  );
  const payload = JSON.parse(stdout);
  assert.equal(payload.schemaVersion, 1);
  assert.equal(payload.tool, 'review-coverage-map');
  assert.deepEqual(payload.result.missingCoverageBehaviors, ['rollback']);
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { InputError } from '../src/common.mjs';
import { analyze } from '../tools/review-finding-merge.mjs';

const cliPath = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const examplePath = fileURLToPath(new URL('../examples/review-finding-merge.json', import.meta.url));

test('acceptance: two reviewers with same behavior merge while two other findings on same file stay distinct', () => {
  const fixture = JSON.parse(readFileSync(examplePath, 'utf8'));
  const result = analyze(fixture);

  assert.equal(result.counts.inputFindings, 4);
  assert.equal(result.counts.groups, 3);
  assert.equal(result.counts.mergedGroups, 1);
  assert.equal(result.counts.dissentGroups, 1);

  const expiredGroup = result.findings.find(f => f.behaviorKey === 'expired session token accepted');
  assert.ok(expiredGroup);
  assert.equal(expiredGroup.merged, true);
  assert.deepEqual(expiredGroup.reviewers, ['reviewer-alpha', 'reviewer-beta']);
  assert.deepEqual(expiredGroup.evidence, ['ev-expired-jwt-401', 'ev-skew-window-note']);
  assert.equal(expiredGroup.hasDissent, true);
  assert.deepEqual(expiredGroup.dissent, [
    { position: 'blocking', reviewers: ['reviewer-alpha'] },
    { position: 'non-blocking', reviewers: ['reviewer-beta'] },
  ]);

  const distinctBehaviors = result.findings.map(f => f.behaviorKey).sort();
  assert.deepEqual(distinctBehaviors, [
    'expired session token accepted',
    'missing httponly cookie attribute',
    'unbounded revocation cache growth',
  ]);
});

test('keeps different revisions separate, deduplicates exact repeated records, and quarantines missing revision or reviewer', () => {
  const sample = [
    {
      reviewer: 'rev-1',
      revision: 'commit-a',
      path: './src/app.mjs',
      behavior: 'Null dereference on empty payload',
      criterion: 'null-safety',
      evidence: ['ev-1', 'ev-2'],
      position: 'blocking',
    },
    {
      reviewer: 'rev-1',
      revision: 'commit-a',
      path: 'src\\app.mjs',
      behavior: 'null dereference on empty payload',
      criterion: 'null-safety',
      evidence: ['ev-2', 'ev-1'],
      position: 'blocking',
    },
    {
      reviewer: 'rev-2',
      revision: 'commit-b',
      path: 'src/app.mjs',
      behavior: 'Null dereference on empty payload',
      criterion: 'null-safety',
      evidence: null,
      position: 'blocking',
    },
    {
      reviewer: '',
      revision: 'commit-a',
      path: 'src/app.mjs',
      behavior: 'Null dereference on empty payload',
      criterion: 'null-safety',
      evidence: 'ev-orphan',
      position: 'blocking',
    },
  ];

  const forward = analyze({ findings: sample });
  const reversed = analyze({ findings: [...sample].reverse() });

  assert.equal(forward.counts.groups, 2);
  assert.equal(forward.counts.duplicateRecordsIgnored, 1);
  assert.equal(forward.counts.unverifiedFindings, 1);
  assert.equal(forward.counts.missingEvidenceGroups, 1);
  assert.deepEqual(forward.findings, reversed.findings);
});

test('rejects malformed findings and invalid paths with InputError', () => {
  assert.throws(() => analyze(null), InputError);
  assert.throws(() => analyze({ findings: 'bad' }), InputError);
  assert.throws(
    () =>
      analyze({
        findings: [
          {
            reviewer: 'r1',
            revision: 'rev1',
            path: '../secret.mjs',
            behavior: 'Leak',
            criterion: 'sec',
            evidence: 'ev-1',
            position: 'blocking',
          },
        ],
      }),
    InputError
  );
  assert.throws(
    () =>
      analyze({
        findings: [
          {
            reviewer: 'r1',
            revision: 'rev1',
            path: 'src/a.mjs',
            behavior: '   ',
            criterion: 'sec',
            evidence: 'ev-1',
            position: 'blocking',
          },
        ],
      }),
    InputError
  );
});

test('cli end-to-end returns versioned JSON for review-finding-merge example', () => {
  const stdout = execFileSync(
    process.execPath,
    [cliPath, 'review-finding-merge', '--input', examplePath, '--json'],
    { encoding: 'utf8' }
  );
  const payload = JSON.parse(stdout);
  assert.equal(payload.schemaVersion, 1);
  assert.equal(payload.tool, 'review-finding-merge');
  assert.equal(payload.result.counts.groups, 3);
});

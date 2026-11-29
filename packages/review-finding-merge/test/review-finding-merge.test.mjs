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

const lifecycleFindings = [
  { reviewer: 'r1', revision: 'rev-1', path: 'src/pay.mjs', behavior: 'Rounds cents down', criterion: 'money', evidence: 'ev-a', position: 'blocking', lines: { start: 10, end: 14 } },
  { reviewer: 'r2', revision: 'rev-1', path: 'src/pay.mjs', behavior: 'Logs card number', criterion: 'privacy', evidence: 'ev-b', position: 'blocking', line: 40 },
  { reviewer: 'r1', revision: 'rev-2', path: 'src/pay.mjs', behavior: 'Rounds cents down', criterion: 'money', evidence: 'ev-c', position: 'blocking', lines: { start: 11, end: 12 } },
];
const goodProof = {
  finding: { revision: 'rev-1', path: 'src/pay.mjs', behavior: 'Rounds cents down' },
  proof: { revision: 'rev-3', path: './src/pay.mjs', behavior: 'rounds  cents down', lines: { start: 9, end: 15 }, evidence: 'ev-fix-1', result: 'fixed' },
};
const statusOf = (res, revision, behaviorKey) => res.findings.find(f => f.revision === revision && f.behaviorKey === behaviorKey).status;

test('legacy input yields no lifecycle or transfer keys', () => {
  const res = analyze({ findings: lifecycleFindings });
  assert.equal(res.lifecycle, undefined);
  assert.equal(res.transfer, undefined);
  assert.equal(res.findings[0].status, undefined);
});

test('independent findings persist across revisions and an unrelated edit resolves nothing', () => {
  const res = analyze({
    findings: lifecycleFindings,
    currentRevision: 'rev-3',
    unrelatedEdits: [{ revision: 'rev-3', path: 'src/pay.mjs', lines: { start: 100, end: 120 } }],
  });
  assert.equal(res.counts.groups, 3);
  assert.equal(res.lifecycle.open, 3);
  assert.equal(res.lifecycle.resolved, 0);
  assert.equal(res.lifecycle.unrelatedEditsIgnored, 1);
});

test('precise current-revision line and behavior proof resolves only the original finding', () => {
  const res = analyze({ findings: lifecycleFindings, currentRevision: 'rev-3', fixClaims: [goodProof] });
  assert.equal(statusOf(res, 'rev-1', 'rounds cents down'), 'resolved');
  assert.equal(statusOf(res, 'rev-2', 'rounds cents down'), 'open');
  assert.equal(statusOf(res, 'rev-1', 'logs card number'), 'open');
  assert.equal(res.lifecycle.resolved, 1);
  assert.deepEqual(res.findings.find(f => f.status === 'resolved').resolution.evidence, ['ev-fix-1']);
});

test('unknown, stale, foreign, narrow, unproven or same-revision claims leave findings open', () => {
  const variant = (patchFinding, patchProof) => ({
    finding: { ...goodProof.finding, ...patchFinding },
    proof: { ...goodProof.proof, ...patchProof },
  });
  const cases = [
    ['unknown-finding', variant({ behavior: 'Never reviewed' }, {})],
    ['stale-revision', variant({}, { revision: 'rev-2' })],
    ['same-revision-as-finding', variant({}, { revision: 'rev-1' })],
    ['foreign-path', variant({}, { path: 'src/other.mjs' })],
    ['foreign-behavior', variant({}, { behavior: 'Logs card number' })],
    ['result-not-fixed', variant({}, { result: 'attempted' })],
    ['missing-evidence', variant({}, { evidence: [] })],
    ['missing-lines', variant({}, { lines: null })],
    ['line-scope-mismatch', variant({}, { lines: { start: 11, end: 12 } })],
  ];
  for (const [reason, claim] of cases) {
    const currentRevision = reason === 'same-revision-as-finding' ? 'rev-1' : 'rev-3';
    const res = analyze({ findings: lifecycleFindings, currentRevision, fixClaims: [claim] });
    assert.equal(res.lifecycle.resolved, 0, reason);
    assert.equal(res.lifecycle.rejectedClaims[0].reason, reason);
  }
  const noRev = analyze({ findings: lifecycleFindings, fixClaims: [goodProof] });
  assert.equal(noRev.lifecycle.rejectedClaims[0].reason, 'no-current-revision');
});

const transferBase = {
  id: 't1',
  gradingRule: 'Counts correct only if the fix names the exact line and behavior',
  feedbackExample: { caseId: 'case-fb', digest: 'sha256:aaaaaaaa11111111', behavior: 'Rounds cents down', path: 'src/pay.mjs', lines: { start: 10, end: 14 }, evidence: ['ev-fb-1'] },
  heldOutCase: { caseId: 'case-ho', digest: 'sha256:bbbbbbbb22222222', behavior: 'Trims trailing zero decimals', path: 'src/fmt.mjs', lines: { start: 5, end: 8 }, evidence: ['ev-ho-1'] },
  nextAttempt: {
    attemptId: 'att-1',
    caseId: 'case-ho',
    caseDigest: 'sha256:bbbbbbbb22222222',
    outcome: 'correct',
    gradingRule: 'counts correct only if the fix names the exact line and behavior',
    afterCaseId: 'case-fb',
    afterDigest: 'sha256:aaaaaaaa11111111',
  },
};
const tItem = patch => analyze({ findings: [], transfers: [{ ...transferBase, ...patch }] }).transfer.items[0];
const att = patch => ({ nextAttempt: { ...transferBase.nextAttempt, ...patch } });
const held = patch => ({ heldOutCase: { ...transferBase.heldOutCase, ...patch } });

test('held-out transfer reports explicit eligible, observed and correct fields', () => {
  const res = analyze({ findings: [], transfers: [transferBase, { ...transferBase, id: 't2', nextAttempt: { ...transferBase.nextAttempt, outcome: 'incorrect' } }, { ...transferBase, id: 't3', nextAttempt: null }] });
  const [a, b, c] = res.transfer.items;
  assert.deepEqual([a.eligible, a.observed, a.correct], [1, 1, 1]);
  assert.deepEqual([b.eligible, b.observed, b.correct], [1, 1, 0]);
  assert.deepEqual([c.eligible, c.observed, c.correct], [1, 0, 0]);
  assert.deepEqual(c.reasons, ['no-next-attempt']);
  assert.deepEqual(res.transfer.totals, { eligible: 3, observed: 2, correct: 1, rate: 0.5 });
});

test('reheated feedback example masquerading as a new held-out case is ineligible', () => {
  const reheated = tItem({ ...held({ caseId: 'case-new-looking', behavior: '  ROUNDS   cents down ', path: 'src/pay2.mjs' }), ...att({ caseId: 'case-new-looking' }) });
  const sameId = tItem(held({ caseId: 'CASE-FB', behavior: 'Something else' }));
  const sameDigest = tItem(held({ digest: 'SHA256:AAAAAAAA11111111' }));
  assert.deepEqual([reheated.eligible, reheated.observed, reheated.correct], [0, 0, 0]);
  assert.ok(reheated.reasons.includes('held-out-restates-feedback-behavior'));
  assert.ok(sameId.reasons.includes('held-out-reuses-feedback-case-id'));
  assert.ok(sameDigest.reasons.includes('held-out-reuses-feedback-digest'));
});

test('regression: renamed feedback id with paraphrased behavior on the same path earns no credit', () => {
  const rename = {
    ...held({ caseId: 'case-fresh', digest: 'sha256:cccccccc33333333', behavior: 'Cents are floored during rounding', path: 'src/pay.mjs', lines: undefined, evidence: ['ev-fb-1'] }),
    nextAttempt: { caseId: 'case-fresh', outcome: 'correct' },
  };
  const item = tItem(rename);
  assert.deepEqual([item.eligible, item.observed, item.correct], [0, 0, 0]);
  assert.ok(item.reasons.includes('held-out-shares-feedback-evidence'));
  assert.ok(item.reasons.includes('same-path-without-line-scope'));
  const overlapping = tItem(held({ path: 'src/pay.mjs', lines: { start: 12, end: 20 } }));
  assert.ok(overlapping.reasons.includes('same-path-overlapping-lines'));
  const disjointSamePath = tItem(held({ path: 'src/pay.mjs', lines: { start: 50, end: 60 } }));
  assert.equal(disjointSamePath.eligible, 1);
});

test('missing digest, path or held-out evidence is unknown and earns no credit', () => {
  for (const [patch, reason] of [
    [held({ digest: undefined }), 'missing-case-digest'],
    [held({ path: undefined }), 'missing-case-path'],
    [held({ evidence: [] }), 'missing-held-out-evidence'],
    [{ gradingRule: undefined }, 'missing-grading-rule'],
  ]) {
    const item = tItem(patch);
    assert.deepEqual([item.eligible, item.observed, item.correct], [0, 0, 0], reason);
    assert.ok(item.reasons.includes(reason), reason);
  }
});

test('changed grading rule, attempt on wrong case, or ungraded attempt are not observed', () => {
  const changed = tItem(att({ gradingRule: 'Lenient' }));
  assert.ok(changed.reasons.includes('grading-rule-changed'));
  assert.equal(changed.eligible, 0);
  assert.deepEqual(tItem(att({ caseId: 'case-fb' })).reasons, ['attempt-not-on-held-out-case']);
  assert.deepEqual(tItem(att({ outcome: undefined })).reasons, ['attempt-ungraded']);
  assert.deepEqual(tItem(att({ caseDigest: 'sha256:dddddddd44444444' })).reasons, ['attempt-not-on-held-out-case']);
});

test('regression: attempt must bind rule, prior feedback identity and fresh actual case', () => {
  const cases = [
    [att({ gradingRule: undefined }), 'attempt-missing-grading-rule'],
    [att({ afterCaseId: undefined }), 'attempt-missing-feedback-identity'],
    [att({ afterDigest: undefined }), 'attempt-missing-feedback-identity'],
    [att({ afterDigest: 'sha256:eeeeeeee55555555' }), 'attempt-not-after-feedback-example'],
    [att({ caseDigest: undefined }), 'attempt-missing-case-identity'],
    [att({ attemptId: undefined }), 'attempt-missing-id'],
  ];
  for (const [patch, reason] of cases) {
    const item = tItem(patch);
    assert.equal(item.eligible, 1, reason);
    assert.deepEqual([item.observed, item.correct], [0, 0], reason);
    assert.ok(item.reasons.includes(reason), reason);
  }
  const bare = tItem({ nextAttempt: { caseId: 'case-ho', outcome: 'correct' } });
  assert.deepEqual([bare.observed, bare.correct], [0, 0]);
});

test('observed row exposes bound next-attempt identity and unverified rows expose none', () => {
  const ok = tItem({});
  assert.deepEqual([ok.eligible, ok.observed, ok.correct], [1, 1, 1]);
  assert.deepEqual(ok.nextAttempt, {
    attemptId: 'att-1',
    caseId: 'case-ho',
    caseDigest: 'sha256:bbbbbbbb22222222',
    afterCaseId: 'case-fb',
    afterDigest: 'sha256:aaaaaaaa11111111',
    gradingRule: 'Counts correct only if the fix names the exact line and behavior',
    outcome: 'correct',
  });
  for (const patch of [
    att({ attemptId: undefined }),
    att({ afterDigest: undefined }),
    att({ caseDigest: 'sha256:dddddddd44444444' }),
    att({ gradingRule: undefined }),
    att({ outcome: undefined }),
    { nextAttempt: null },
    held({ digest: undefined }),
  ]) {
    const item = tItem(patch);
    assert.deepEqual([item.observed, item.correct], [0, 0]);
    assert.equal(item.nextAttempt, null);
  }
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

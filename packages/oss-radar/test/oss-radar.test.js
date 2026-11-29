import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyPr, buildDigest } from '../src/github-readonly.js';
import { parseArgs, runCli } from '../src/cli.js';

test('classifyPr categorizes merge conflicts, CI failures, and review states', () => {
  assert.equal(classifyPr({ state: 'OPEN', mergeable: 'CONFLICTING' }), 'NEEDS_REBASE');
  assert.equal(
    classifyPr({ state: 'OPEN', mergeable: 'MERGEABLE', statusCheckRollup: [{ conclusion: 'FAILURE' }] }),
    'CI_FAILED'
  );
  assert.equal(classifyPr({ state: 'OPEN', reviewDecision: 'APPROVED' }), 'APPROVED_UNVERIFIED');
  assert.equal(classifyPr({ state: 'OPEN', reviewDecision: 'REVIEW_REQUIRED' }), 'AWAITING_REVIEW');
});

test('approval never claims readiness and pending or stale checks remain visible', () => {
  const approval = { state: 'OPEN', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: 'APPROVED' };
  assert.equal(classifyPr({ ...approval, statusCheckRollup: [{ status: 'QUEUED', conclusion: '' }] }), 'CI_PENDING');
  assert.equal(classifyPr({ ...approval, statusCheckRollup: [{ state: 'EXPECTED' }] }), 'CI_PENDING');
  assert.equal(classifyPr({ ...approval, statusCheckRollup: [{ conclusion: 'CANCELLED' }] }), 'CI_FAILED');
  assert.equal(classifyPr({ ...approval, mergeStateStatus: 'BLOCKED', statusCheckRollup: [] }), 'APPROVED_UNVERIFIED');
  assert.equal(classifyPr({ ...approval, statusCheckRollup: [{ conclusion: 'SUCCESS' }] }), 'APPROVED');
});

test('offline fixture options reject missing values before any query', () => {
  assert.throws(() => parseArgs(['--fixture']), /Missing value/);
  assert.throws(() => parseArgs(['--fixture', '--format', 'json']), /Missing value/);
});

test('offline fixture accepts a watchlist of one item type and rejects invalid shapes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oss-radar-fixture-'));
  try {
    const file = join(dir, 'fixture.json');
    const io = { stdout: { write() {} }, stderr: { write() {} } };
    for (const input of [{ prs: [] }, { issues: [] }]) {
      writeFileSync(file, JSON.stringify(input));
      assert.equal(runCli(['--fixture', file], io), 0);
    }
    for (const input of [null, [], true, {}, { prs: {}, issues: [] }, { prs: [], issues: false }, { prs: [null] }]) {
      writeFileSync(file, JSON.stringify(input));
      assert.equal(runCli(['--fixture', file], io), 2);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI renders deterministic Markdown and JSON from offline fixture', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oss-radar-'));
  try {
    const fixturePath = join(dir, 'fixture.json');
    writeFileSync(fixturePath, JSON.stringify({
      prs: [
        {
          repo: 'michael-denyer/pstack-claude',
          number: 484,
          title: 'Synthetic PR',
          state: 'OPEN',
          mergeable: 'MERGEABLE',
          reviewDecision: 'REVIEW_REQUIRED',
          updatedAt: '2026-11-24T17:00:00Z',
          url: 'https://github.com/michael-denyer/pstack-claude/pull/484'
        }
      ],
      issues: [
        {
          repo: 'hashgraph-online/awesome-ai-plugins',
          number: 65,
          title: 'Synthetic issue',
          state: 'OPEN',
          url: 'https://github.com/hashgraph-online/awesome-ai-plugins/issues/65'
        }
      ]
    }), 'utf8');

    let mdOut = '';
    assert.equal(runCli(['--fixture', fixturePath, '--timestamp', '2026-11-24T18:00:00Z'], {
      stdout: { write(s) { mdOut += s; } },
      stderr: { write() {} }
    }), 0);
    assert.match(mdOut, /AWAITING_REVIEW/);
    assert.match(mdOut, /#65/);

    const digest = buildDigest({ prs: [], issues: [] });
    assert.equal(digest.readOnly, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

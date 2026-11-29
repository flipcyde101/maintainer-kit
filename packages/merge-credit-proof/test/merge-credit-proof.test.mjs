import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/merge-credit-proof.mjs';

const ex = () => JSON.parse(readFileSync(new URL('../examples/merge-credit-proof.json', import.meta.url), 'utf8'));

test('acceptance: 2699-style evidence gives superseded plus co-author credit, no merge', () => {
  const r = analyze(ex());
  assert.equal(r.state, 'superseded_with_coauthor_credit');
  assert.equal(r.credit, 'co-author');
  assert.equal(r.replacement, 108);
  assert.equal(r.mergesCounted, 0);
  assert.equal(r.separateMergeCounted, false);
  assert.deepEqual(r.creditCommits, ['bbb2222']);
  assert.ok(r.summary.length > 0);
});

test('negative: replacement commits do not credit the author', () => {
  const i = ex();
  i.commits[1].coAuthors = ['someone-else'];
  assert.equal(analyze(i).state, 'superseded_no_credit');
});

test('negative: original commit alone is not credit on the replacement', () => {
  const i = ex();
  i.commits = [i.commits[0]];
  assert.equal(analyze(i).state, 'superseded_credit_unknown');
});

test('contradictory: unmerged replacement gives no credit', () => {
  const i = ex();
  i.prs[1].disposition = 'open';
  assert.equal(analyze(i).state, 'superseded_replacement_unmerged');
});

test('contradictory: cyclic supersession is invalid', () => {
  const i = ex();
  i.prs[1].supersededBy = 101;
  assert.equal(analyze(i).state, 'invalid');
});

test('contradictory: duplicate PR number and duplicate sha are invalid', () => {
  const a = ex();
  a.prs.push({ number: 101, disposition: 'closed' });
  assert.equal(analyze(a).state, 'invalid');
  const b = ex();
  b.commits[1].sha = 'AAA1111';
  assert.equal(analyze(b).state, 'invalid');
});

test('merged original counts one merge; missing PR is unknown', () => {
  const i = ex();
  i.prs[0] = { number: 101, disposition: 'merged' };
  const r = analyze(i);
  assert.equal(r.state, 'merged_directly');
  assert.equal(r.mergesCounted, 1);
  const j = ex();
  j.original = 999;
  assert.equal(analyze(j).state, 'unknown');
});

test('unknown: replacement absent or not named', () => {
  const i = ex();
  i.prs.pop();
  assert.equal(analyze(i).state, 'unknown');
  const j = ex();
  delete j.prs[0].supersededBy;
  assert.equal(analyze(j).state, 'unknown');
});

test('author credit when author wrote commits on the replacement', () => {
  const i = ex();
  i.commits[1] = { sha: 'ccc3333', pr: 108, author: 'example-contributor' };
  assert.equal(analyze(i).state, 'superseded_with_author_credit');
});

test('malformed input throws TypeError', () => {
  for (const bad of [null, [], 'x', {}, { author: 'a', original: 1, prs: {}, commits: [] },
    { author: 'a', original: 0, prs: [], commits: [] },
    { author: 'a', original: 1, prs: [{ number: 1, disposition: 'weird' }], commits: [] },
    { author: 'a', original: 1, prs: [], commits: [{ sha: '', pr: 1, author: 'a' }] },
    { author: 'a', original: 1, prs: [], commits: [{ sha: 's', pr: 1, author: 'a', coAuthors: 'x' }] }]) {
    assert.throws(() => analyze(bad), TypeError);
  }
});

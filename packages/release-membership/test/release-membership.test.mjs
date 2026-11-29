import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/release-membership.mjs';

const h = (c) => c.repeat(40);
const base = () => ({
  release_tag: { name: 'v1', commit: h('b') },
  fix: { commit: h('c') },
  commits: [
    { id: h('a'), parents: [] },
    { id: h('b'), parents: [h('a')] },
    { id: h('c'), parents: [h('b')] },
  ],
  history: { complete: true },
});

test('acceptance: fix merged after the tag stays unreleased (example)', () => {
  const r = analyze(JSON.parse(readFileSync(new URL('../examples/release-membership.json', import.meta.url), 'utf8')));
  assert.equal(r.state, 'unreleased');
  assert.equal(r.released, false);
  assert.ok(r.summary.length > 0);
});

test('acceptance: ancestor of tag is released', () => {
  const i = base();
  i.release_tag.commit = h('c');
  i.fix.commit = h('a');
  const r = analyze(i);
  assert.equal(r.state, 'released');
  assert.equal(r.via, 'ancestor');
});

test('acceptance: explicit backport mapping releases', () => {
  const i = base();
  i.commits.push({ id: h('e'), parents: [h('a')] });
  i.release_tag.commit = h('e');
  i.backports = [{ source: h('c'), target: h('e'), evidence: 'cherry-pick note in release PR 12' }];
  const r = analyze(i);
  assert.equal(r.state, 'released');
  assert.equal(r.via, 'backport');
});

test('negative: backport target not in tag history stays unreleased', () => {
  const i = base();
  i.commits.push({ id: h('e'), parents: [h('a')] });
  i.backports = [{ source: h('c'), target: h('e'), evidence: 'claimed' }];
  const r = analyze(i);
  assert.equal(r.state, 'unreleased');
  assert.equal(r.notes.length, 1);
});

test('negative: backport for a different source is ignored', () => {
  const i = base();
  i.commits.push({ id: h('e'), parents: [h('a')] }, { id: h('f'), parents: [h('e')] });
  i.release_tag.commit = h('f');
  i.backports = [{ source: h('d'), target: h('e'), evidence: 'other fix' }];
  assert.equal(analyze(i).state, 'unreleased');
});

test('contradictory: same commit with different parents is invalid', () => {
  const i = base();
  i.commits.push({ id: h('b'), parents: [] });
  const r = analyze(i);
  assert.equal(r.state, 'invalid');
  assert.equal(r.released, null);
});

test('unknown: truncated history gives unknown, not unreleased', () => {
  const i = base();
  i.commits = [{ id: h('b'), parents: [h('a')] }];
  assert.equal(analyze(i).state, 'unknown');
});

test('regression: no completeness attestation means absence is unknown', () => {
  for (const history of [undefined, {}, { complete: false }]) {
    const i = base();
    if (history === undefined) delete i.history; else i.history = history;
    const r = analyze(i);
    assert.equal(r.state, 'unknown');
    assert.equal(r.released, null);
  }
});

test('regression: shallow boundary posing as a root is unknown even when complete', () => {
  const i = base();
  i.commits = [{ id: h('b'), parents: [] }, { id: h('c'), parents: [h('b')] }];
  i.history = { complete: true, shallow: [h('b')] };
  const r = analyze(i);
  assert.equal(r.state, 'unknown');
  assert.deepEqual(r.missing_commits, [h('b')]);
});

test('regression: shallow boundary does not block positive proof', () => {
  const i = base();
  i.release_tag.commit = h('c');
  i.fix.commit = h('b');
  i.history = { complete: false, shallow: [h('a')] };
  assert.equal(analyze(i).state, 'released');
});

test('regression: shallow commit outside tag ancestry does not block a negative', () => {
  const i = base();
  i.commits.push({ id: h('d'), parents: [] });
  i.history = { complete: true, shallow: [h('d')] };
  assert.equal(analyze(i).state, 'unreleased');
});

test('regression: backport with incomplete history stays released', () => {
  const i = base();
  i.commits.push({ id: h('e'), parents: [h('a')] });
  i.release_tag.commit = h('e');
  i.history = { complete: false };
  i.backports = [{ source: h('c'), target: h('e'), evidence: 'mapped' }];
  assert.equal(analyze(i).state, 'released');
});

test('malformed: bad history throws TypeError', () => {
  for (const history of ['x', [], { complete: 'yes' }, { shallow: 'x' }, { shallow: ['abc'] }]) {
    assert.throws(() => analyze({ ...base(), history }), TypeError);
  }
});

test('unknown: tag commit missing from graph', () => {
  const i = base();
  i.release_tag.commit = h('9');
  assert.equal(analyze(i).state, 'unknown');
});

test('boundary: fix equals tag commit is released', () => {
  const i = base();
  i.fix.commit = h('b');
  assert.equal(analyze(i).state, 'released');
});

test('boundary: diamond merge history', () => {
  const i = base();
  i.commits = [
    { id: h('a'), parents: [] },
    { id: h('1'), parents: [h('a')] },
    { id: h('2'), parents: [h('a')] },
    { id: h('b'), parents: [h('1'), h('2')] },
  ];
  i.fix.commit = h('2');
  assert.equal(analyze(i).state, 'released');
});

test('malformed: throws TypeError', () => {
  const bad = [
    null, [], {},
    { ...base(), fix: { commit: 'abc123' } },
    { ...base(), fix: { commit: h('C') } },
    { ...base(), commits: 'x' },
    { ...base(), commits: [{ id: h('a'), parents: 'x' }] },
    { ...base(), commits: [{ id: h('a'), parents: [h('b'), h('b')] }] },
    { ...base(), release_tag: { name: '', commit: h('b') } },
    { ...base(), backports: [{ source: h('c'), target: h('e') }] },
    { ...base(), backports: [{ source: h('c'), target: h('c'), evidence: 'x' }] },
    { ...base(), backports: {} },
  ];
  for (const b of bad) assert.throws(() => analyze(b), TypeError);
});

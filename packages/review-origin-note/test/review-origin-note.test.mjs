import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../tools/review-origin-note.mjs';

const ex = () => JSON.parse(readFileSync(new URL('../examples/review-origin-note.json', import.meta.url), 'utf8'));
const byId = (r, id) => r.comments.find((c) => c.id === id);

test('acceptance: owner comment labeled conductor-generated stays on owner and is agent-authored', () => {
  const r = analyze(ex());
  const c = byId(r, 'c1');
  assert.equal(c.attributedAccount, 'example-owner');
  assert.equal(c.accountRole, 'owner');
  assert.equal(c.authorship, 'agent-authored');
  assert.deepEqual(c.authorshipSignals, ['conductor-generated']);
  assert.ok(r.summary.length > 0);
});

test('acceptance: unlabeled owner comment stays uncertain', () => {
  const r = analyze(ex());
  assert.equal(byId(r, 'c2').authorship, 'uncertain');
  assert.equal(byId(r, 'c2').accountRole, 'owner');
  assert.equal(r.state, 'uncertain');
});

test('human signal is reported separately from role', () => {
  assert.equal(byId(analyze(ex()), 'c3').authorship, 'human-authored');
});

test('contradictory: agent and human signals conflict', () => {
  const i = ex();
  i.comments[0].signals = ['agent-authored', 'human-authored'];
  const r = analyze(i);
  assert.equal(byId(r, 'c1').authorship, 'conflict');
  assert.equal(r.state, 'conflict');
});

test('contradictory: duplicate comment ids are invalid', () => {
  const i = ex();
  i.comments[1].id = 'c1';
  assert.equal(analyze(i).state, 'invalid');
});

test('unknown role for unlisted account; conflicting roles surface', () => {
  const i = ex();
  i.comments.push({ id: 'c4', author: 'stranger', signals: ['agent-authored'] });
  i.accounts.push({ login: 'EXAMPLE-MEMBER', role: 'maintainer' });
  const r = analyze(i);
  assert.equal(byId(r, 'c4').accountRole, 'unknown');
  assert.equal(byId(r, 'c3').accountRole, 'conflict');
});

test('all labeled gives attributed; unrecognized signals are ignored not counted', () => {
  const i = ex();
  i.comments = [{ id: 7, author: 'example-owner', signals: ['looks-robotic', 'Agent-Authored'] }];
  const r = analyze(i);
  assert.equal(r.state, 'attributed');
  assert.equal(r.comments[0].id, '7');
  assert.deepEqual(r.comments[0].ignoredSignals, ['looks-robotic']);
});

test('boundary: empty comments is attributed', () => {
  assert.equal(analyze({ accounts: [], comments: [] }).state, 'attributed');
});

test('malformed input throws TypeError', () => {
  for (const bad of [null, [], 'x', {}, { accounts: [], comments: {} },
    { accounts: [{ login: 'a', role: 'king' }], comments: [] },
    { accounts: [{ role: 'owner' }], comments: [] },
    { accounts: [], comments: [{ author: 'a' }] },
    { accounts: [], comments: [{ id: 'x' }] },
    { accounts: [], comments: [{ id: 'x', author: 'a', signals: 'agent' }] }]) {
    assert.throws(() => analyze(bad), TypeError);
  }
});

// review-origin-note: report account role and explicit authorship signals as separate fields.
// Pure and synchronous. Reads only the supplied object.

const AGENT = new Set(['agent-authored', 'conductor-generated', 'agent-generated', 'bot-generated']);
const HUMAN = new Set(['human-authored', 'manually-written']);
const ROLES = new Set(['owner', 'maintainer', 'member', 'contributor', 'none']);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function reqStr(v, name) {
  if (typeof v !== 'string' || v.trim() === '') throw new TypeError(`${name} must be a non-empty string`);
  return v.trim();
}
const norm = (s) => s.trim().toLowerCase();

export function analyze(input) {
  if (!isObj(input)) throw new TypeError('input must be an object');
  if (!Array.isArray(input.accounts)) throw new TypeError('accounts must be an array');
  if (!Array.isArray(input.comments)) throw new TypeError('comments must be an array');

  const roles = new Map();
  for (const [i, a] of input.accounts.entries()) {
    if (!isObj(a)) throw new TypeError(`accounts[${i}] must be an object`);
    const login = norm(reqStr(a.login, `accounts[${i}].login`));
    const role = reqStr(a.role, `accounts[${i}].role`).toLowerCase();
    if (!ROLES.has(role)) throw new TypeError(`accounts[${i}].role must be one of ${[...ROLES].join(', ')}`);
    roles.set(login, roles.has(login) && roles.get(login) !== role ? 'conflict' : role);
  }

  const ids = new Set();
  const dups = [];
  const comments = [];
  for (const [i, c] of input.comments.entries()) {
    if (!isObj(c)) throw new TypeError(`comments[${i}] must be an object`);
    const id = reqStr(String(c.id ?? ''), `comments[${i}].id`);
    const account = reqStr(c.author, `comments[${i}].author`);
    const sig = c.signals === undefined ? [] : c.signals;
    if (!Array.isArray(sig)) throw new TypeError(`comments[${i}].signals must be an array`);
    const signals = sig.map((s, j) => reqStr(s, `comments[${i}].signals[${j}]`).toLowerCase());
    if (ids.has(id)) dups.push(id);
    ids.add(id);

    const agent = signals.filter((s) => AGENT.has(s));
    const human = signals.filter((s) => HUMAN.has(s));
    let authorship = 'uncertain';
    if (agent.length && human.length) authorship = 'conflict';
    else if (agent.length) authorship = 'agent-authored';
    else if (human.length) authorship = 'human-authored';
    comments.push({
      id,
      attributedAccount: account,
      accountRole: roles.get(norm(account)) ?? 'unknown',
      authorship,
      authorshipSignals: [...agent, ...human],
      ignoredSignals: signals.filter((s) => !AGENT.has(s) && !HUMAN.has(s)),
    });
  }

  if (dups.length) {
    return { state: 'invalid', comments: [], problems: [`duplicate comment ids: ${[...new Set(dups)].join(', ')}`], summary: `Invalid evidence: duplicate comment ids ${[...new Set(dups)].join(', ')}.` };
  }
  const count = (k) => comments.filter((c) => c.authorship === k).length;
  const state = count('conflict') ? 'conflict' : count('uncertain') ? 'uncertain' : 'attributed';
  const summary = `${comments.length} comment(s): ${count('agent-authored')} agent-authored, ${count('human-authored')} human-authored, ${count('uncertain')} uncertain, ${count('conflict')} conflicting. Account role is reported separately from authorship.`;
  return { state, comments, problems: [], summary };
}

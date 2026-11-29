// merge-credit-proof: compare supplied PR dispositions, commit authors and co-author records.
// Pure and synchronous. Reads only the supplied object.

const DISPOSITIONS = new Set(['merged', 'closed', 'superseded', 'open']);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function reqStr(v, name) {
  if (typeof v !== 'string' || v.trim() === '') throw new TypeError(`${name} must be a non-empty string`);
  return v.trim();
}
function reqId(v, name) {
  if (!Number.isInteger(v) || v <= 0) throw new TypeError(`${name} must be a positive integer`);
  return v;
}
const norm = (s) => s.trim().toLowerCase();

export function analyze(input) {
  if (!isObj(input)) throw new TypeError('input must be an object');
  const author = reqStr(input.author, 'author');
  const originalNumber = reqId(input.original, 'original');
  if (!Array.isArray(input.prs)) throw new TypeError('prs must be an array');
  if (!Array.isArray(input.commits)) throw new TypeError('commits must be an array');

  const prs = new Map();
  const problems = [];
  for (const [i, p] of input.prs.entries()) {
    if (!isObj(p)) throw new TypeError(`prs[${i}] must be an object`);
    const number = reqId(p.number, `prs[${i}].number`);
    if (typeof p.disposition !== 'string' || !DISPOSITIONS.has(p.disposition)) {
      throw new TypeError(`prs[${i}].disposition must be one of ${[...DISPOSITIONS].join(', ')}`);
    }
    const sb = p.supersededBy === undefined || p.supersededBy === null ? null : reqId(p.supersededBy, `prs[${i}].supersededBy`);
    if (prs.has(number)) problems.push(`duplicate PR number ${number}`);
    prs.set(number, { number, disposition: p.disposition, supersededBy: sb });
  }

  const shas = new Set();
  const commits = [];
  for (const [i, c] of input.commits.entries()) {
    if (!isObj(c)) throw new TypeError(`commits[${i}] must be an object`);
    const sha = reqStr(c.sha, `commits[${i}].sha`).toLowerCase();
    const pr = reqId(c.pr, `commits[${i}].pr`);
    const cAuthor = reqStr(c.author, `commits[${i}].author`);
    const co = c.coAuthors === undefined ? [] : c.coAuthors;
    if (!Array.isArray(co)) throw new TypeError(`commits[${i}].coAuthors must be an array`);
    const coAuthors = co.map((x, j) => reqStr(x, `commits[${i}].coAuthors[${j}]`));
    if (shas.has(sha)) problems.push(`duplicate commit sha ${sha}`);
    shas.add(sha);
    commits.push({ sha, pr, author: cAuthor, coAuthors });
  }

  const base = { author, original: originalNumber, replacement: null, separateMergeCounted: false, mergesCounted: 0, credit: 'unknown', creditCommits: [] };
  const done = (state, summary, extra = {}) => ({ state, ...base, ...extra, problems, summary });

  if (problems.length) return done('invalid', `Invalid evidence: ${problems.join('; ')}.`);

  const orig = prs.get(originalNumber);
  if (!orig) return done('unknown', `PR #${originalNumber} is not in the supplied evidence.`);

  if (orig.disposition === 'merged') {
    return done('merged_directly', `PR #${originalNumber} was merged itself; one merge counted, no supersession.`, { mergesCounted: 1, separateMergeCounted: true, credit: 'not_applicable' });
  }
  if (orig.disposition !== 'superseded') {
    return done('unknown', `PR #${originalNumber} is ${orig.disposition}, not superseded; no credit conclusion possible.`);
  }
  if (orig.supersededBy === null) return done('unknown', `PR #${originalNumber} is superseded but names no replacement.`);
  if (orig.supersededBy === originalNumber) {
    problems.push('PR names itself as its replacement');
    return done('invalid', `Invalid evidence: PR #${originalNumber} names itself as its replacement.`);
  }
  const repl = prs.get(orig.supersededBy);
  if (!repl) return done('unknown', `Replacement PR #${orig.supersededBy} is not in the supplied evidence.`, { replacement: orig.supersededBy });
  if (repl.supersededBy === originalNumber) {
    problems.push('replacement names the original as superseded by it (cycle)');
    return done('invalid', `Invalid evidence: PRs #${originalNumber} and #${repl.number} supersede each other.`, { replacement: repl.number });
  }
  if (repl.disposition !== 'merged') {
    return done('superseded_replacement_unmerged', `PR #${originalNumber} is superseded by #${repl.number}, which is ${repl.disposition}; no merge or credit yet.`, { replacement: repl.number });
  }

  const onRepl = commits.filter((c) => c.pr === repl.number);
  if (onRepl.length === 0) {
    return done('superseded_credit_unknown', `PR #${originalNumber} is superseded by merged #${repl.number}; no commit evidence for the replacement, credit unknown. No separate merge counted.`, { replacement: repl.number });
  }
  const key = norm(author);
  const co = onRepl.filter((c) => c.coAuthors.some((x) => norm(x) === key));
  const authored = onRepl.filter((c) => norm(c.author) === key);
  if (co.length > 0) {
    return done('superseded_with_coauthor_credit', `PR #${originalNumber} superseded by merged #${repl.number}; ${author} has co-author credit on the replacement. No separate merge counted.`, { replacement: repl.number, credit: 'co-author', creditCommits: co.map((c) => c.sha) });
  }
  if (authored.length > 0) {
    return done('superseded_with_author_credit', `PR #${originalNumber} superseded by merged #${repl.number}; ${author} authored commits on the replacement. No separate merge counted.`, { replacement: repl.number, credit: 'author', creditCommits: authored.map((c) => c.sha) });
  }
  return done('superseded_no_credit', `PR #${originalNumber} superseded by merged #${repl.number}; no commit credits ${author}. No separate merge counted.`, { replacement: repl.number, credit: 'none' });
}

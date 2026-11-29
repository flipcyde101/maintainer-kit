// release-membership: is an exact commit an ancestor of a supplied release tag commit?
// Pure analysis of supplied JSON. No git, no network, no subprocess, no file reads.

const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function sha(v, label) {
  if (typeof v !== 'string' || !SHA.test(v)) {
    throw new TypeError(`${label} must be a full lowercase hex commit id`);
  }
  return v;
}

export function analyze(input) {
  if (!isObj(input)) throw new TypeError('input must be an object');
  if (!isObj(input.release_tag)) throw new TypeError('release_tag must be an object');
  if (typeof input.release_tag.name !== 'string' || !input.release_tag.name) {
    throw new TypeError('release_tag.name must be a non-empty string');
  }
  const tagName = input.release_tag.name;
  const tagCommit = sha(input.release_tag.commit, 'release_tag.commit');
  if (!isObj(input.fix)) throw new TypeError('fix must be an object');
  const fix = sha(input.fix.commit, 'fix.commit');
  if (!Array.isArray(input.commits)) throw new TypeError('commits must be an array');
  const backports = input.backports === undefined ? [] : input.backports;
  if (!Array.isArray(backports)) throw new TypeError('backports must be an array');

  // Completeness attestation. Absence is only a definitive negative when
  // history.complete is explicitly true. Shallow boundaries are commits whose
  // parent records are known to be cut off.
  let complete = false;
  const shallow = new Set();
  if (input.history !== undefined) {
    if (!isObj(input.history)) throw new TypeError('history must be an object');
    if (input.history.complete !== undefined && typeof input.history.complete !== 'boolean') {
      throw new TypeError('history.complete must be a boolean');
    }
    complete = input.history.complete === true;
    if (input.history.shallow !== undefined) {
      if (!Array.isArray(input.history.shallow)) throw new TypeError('history.shallow must be an array');
      for (const s of input.history.shallow) shallow.add(sha(s, 'history.shallow entry'));
    }
  }

  const graph = new Map();
  const conflicts = [];
  for (const c of input.commits) {
    if (!isObj(c)) throw new TypeError('each commit must be an object');
    const id = sha(c.id, 'commit id');
    if (!Array.isArray(c.parents)) throw new TypeError('commit parents must be an array');
    const parents = c.parents.map((p) => sha(p, 'parent id'));
    if (new Set(parents).size !== parents.length) throw new TypeError('duplicate parent in commit ' + id);
    if (graph.has(id)) {
      const prev = graph.get(id);
      if (prev.join(',') !== parents.join(',')) conflicts.push(`commit ${id} listed with different parents`);
    } else {
      graph.set(id, parents);
    }
  }

  const maps = [];
  for (const b of backports) {
    if (!isObj(b)) throw new TypeError('each backport must be an object');
    const source = sha(b.source, 'backport.source');
    const target = sha(b.target, 'backport.target');
    if (source === target) throw new TypeError('backport source and target must differ');
    if (typeof b.evidence !== 'string' || !b.evidence.trim()) {
      throw new TypeError('backport.evidence must be a non-empty string');
    }
    maps.push({ source, target, evidence: b.evidence });
  }

  // Walk ancestors of a start commit. Reports whether goal reached and whether
  // the walk hit commits absent from the supplied graph (incomplete evidence).
  function reach(start, goal) {
    if (!graph.has(start)) return { found: start === goal, gaps: start === goal ? [] : [start] };
    const seen = new Set();
    const gaps = new Set();
    const stack = [start];
    while (stack.length) {
      const cur = stack.pop();
      if (seen.has(cur)) continue;
      seen.add(cur);
      if (cur === goal) return { found: true, gaps: [] };
      if (shallow.has(cur)) { gaps.add(cur); continue; }
      const ps = graph.get(cur);
      if (!ps) { gaps.add(cur); continue; }
      for (const p of ps) stack.push(p);
    }
    return { found: false, gaps: [...gaps].sort() };
  }

  const out = { tool: 'release-membership', release_tag: tagName, tag_commit: tagCommit, fix_commit: fix, conflicts, notes: [] };

  if (conflicts.length) {
    out.state = 'invalid';
    out.released = null;
    out.summary = `Invalid evidence: ${conflicts.join('; ')}. No release claim made for ${fix} in ${tagName}.`;
    return out;
  }
  if (!graph.has(tagCommit)) {
    out.state = 'unknown';
    out.released = null;
    out.summary = `Unknown: tag commit ${tagCommit} is not in the supplied graph, so membership of ${fix} in ${tagName} cannot be decided.`;
    return out;
  }

  const direct = reach(tagCommit, fix);
  if (direct.found) {
    out.state = 'released';
    out.released = true;
    out.via = 'ancestor';
    out.summary = `Released: ${fix} is an ancestor of ${tagName} (${tagCommit}).`;
    return out;
  }

  // Backports only via explicit mapped evidence for this exact fix.
  const mapped = maps.filter((m) => m.source === fix);
  const proven = [];
  const gapNotes = [];
  for (const m of mapped) {
    const r = reach(tagCommit, m.target);
    if (r.found) proven.push(m);
    else if (r.gaps.length) gapNotes.push(m.target);
  }
  if (proven.length) {
    out.state = 'released';
    out.released = true;
    out.via = 'backport';
    out.backport = proven[0];
    out.summary = `Released by backport: ${fix} is mapped to ${proven[0].target}, an ancestor of ${tagName} (evidence: ${proven[0].evidence}).`;
    return out;
  }
  if (mapped.length) out.notes.push(`${mapped.length} backport mapping(s) supplied but no target is an ancestor of the tag`);

  if (direct.gaps.length || gapNotes.length) {
    out.state = 'unknown';
    out.released = null;
    out.missing_commits = [...new Set([...direct.gaps, ...gapNotes])].sort();
    out.summary = `Unknown: ${fix} was not found among ancestors of ${tagName}, but history is incomplete (${out.missing_commits.length} shallow or missing commit(s) reachable from the tag).`;
    return out;
  }
  if (!complete) {
    out.state = 'unknown';
    out.released = null;
    out.summary = `Unknown: ${fix} was not found among ancestors of ${tagName}, but the supplied history is not attested complete (history.complete is not true), so absence is not proof.`;
    return out;
  }
  out.state = 'unreleased';
  out.released = false;
  out.in_graph = graph.has(fix);
  out.summary = `Unreleased: ${fix} is not an ancestor of ${tagName} (${tagCommit}) in a complete supplied history${out.in_graph ? '' : ' (fix commit absent from graph)'}.`;
  return out;
}

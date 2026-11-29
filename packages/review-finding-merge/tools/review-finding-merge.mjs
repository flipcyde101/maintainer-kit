import { InputError, requireArray, requireRecord, requireText } from '../src/common.mjs';

function normalizeRepoRelativePath(raw, label) {
  const text = requireText(raw, label, 1024);
  if (text.includes('\0')) {
    throw new InputError(label + ' must not contain null bytes.');
  }
  const trimmed = text.trim();
  if (!trimmed) {
    throw new InputError(label + ' must be a non-empty relative path.');
  }
  if (trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[A-Za-z]:/.test(trimmed)) {
    throw new InputError(label + ' must be relative to the repository root.');
  }
  const parts = trimmed.replace(/\\/g, '/').split('/');
  const stack = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length === 0) {
        throw new InputError(label + ' must stay within the repository root.');
      }
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  const displayPath = stack.length === 0 ? '.' : stack.join('/');
  return { displayPath, pathKey: displayPath.toLowerCase() };
}

function normalizePhrase(raw, label, max = 2048) {
  const text = requireText(raw, label, max).normalize('NFC').trim().replace(/\s+/gu, ' ');
  if (!text) {
    throw new InputError(label + ' must be non-empty text.');
  }
  return { display: text, key: text.toLowerCase() };
}

function normalizeEvidence(raw, label) {
  if (raw === null || raw === undefined) return [];
  if (typeof raw === 'string') {
    const text = requireText(raw, label, 4096).trim();
    return text ? [text] : [];
  }
  if (Array.isArray(raw)) {
    const arr = requireArray(raw, label, 256);
    const set = new Set();
    for (let i = 0; i < arr.length; i += 1) {
      const item = requireText(arr[i], `${label}[${i}]`, 4096).trim();
      if (!item) {
        throw new InputError(`${label}[${i}] must be non-empty text.`);
      }
      set.add(item);
    }
    return [...set].sort();
  }
  throw new InputError(label + ' must be text, an array of text, or null.');
}

function optionalText(raw, label, max = 256) {
  if (raw === null || raw === undefined) return '';
  return requireText(raw, label, max).trim();
}

function normalizeLines(raw, label) {
  if (raw === null || raw === undefined) return null;
  let start;
  let end;
  if (Number.isInteger(raw)) {
    start = raw;
    end = raw;
  } else {
    const rec = requireRecord(raw, label);
    start = rec.start;
    end = rec.end === null || rec.end === undefined ? rec.start : rec.end;
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
    throw new InputError(label + ' must be a 1-based line number or {start,end} with start <= end.');
  }
  return { start, end };
}

function findingId(revision, pathKey, behaviorKey) {
  return JSON.stringify([revision, pathKey, behaviorKey]);
}

// Resolution is granted only by a claim that names the original finding and carries
// current-revision, same-path, same-behavior, line-scoped fixed evidence. Everything
// else is recorded as a rejected claim and leaves the finding open.
function evaluateFixClaim(claim, label, groups, currentRevision) {
  const finding = requireRecord(claim.finding, `${label}.finding`);
  const proof = requireRecord(claim.proof, `${label}.proof`);
  const fRevision = optionalText(finding.revision, `${label}.finding.revision`);
  const fPath = finding.path === null || finding.path === undefined ? null : normalizeRepoRelativePath(finding.path, `${label}.finding.path`);
  const fBehavior = finding.behavior === null || finding.behavior === undefined ? null : normalizePhrase(finding.behavior, `${label}.finding.behavior`);
  const pRevision = optionalText(proof.revision, `${label}.proof.revision`);
  const pPath = proof.path === null || proof.path === undefined ? null : normalizeRepoRelativePath(proof.path, `${label}.proof.path`);
  const pBehavior = proof.behavior === null || proof.behavior === undefined ? null : normalizePhrase(proof.behavior, `${label}.proof.behavior`);
  const pLines = normalizeLines(proof.lines, `${label}.proof.lines`);
  const pEvidence = normalizeEvidence(proof.evidence, `${label}.proof.evidence`);
  const pResult = optionalText(proof.result, `${label}.proof.result`).toLowerCase();

  const group =
    fRevision && fPath && fBehavior
      ? groups.get(findingId(fRevision, fPath.pathKey, fBehavior.key))
      : undefined;
  const base = {
    findingId: group ? findingId(fRevision, fPath.pathKey, fBehavior.key) : null,
    proofRevision: pRevision || null,
  };
  const reject = reason => ({ ok: false, group, reason, ...base });

  if (!group) return reject('unknown-finding');
  if (!currentRevision) return reject('no-current-revision');
  if (!pRevision) return reject('missing-proof-revision');
  if (pRevision !== currentRevision) return reject('stale-revision');
  if (pRevision === group.revision) return reject('same-revision-as-finding');
  if (!pPath || pPath.pathKey !== group.pathKey) return reject('foreign-path');
  if (!pBehavior || pBehavior.key !== group.behaviorKey) return reject('foreign-behavior');
  if (pResult !== 'fixed') return reject('result-not-fixed');
  if (pEvidence.length === 0) return reject('missing-evidence');
  if (group.lines) {
    if (!pLines) return reject('missing-lines');
    if (pLines.start > group.lines.start || pLines.end < group.lines.end) {
      return reject('line-scope-mismatch');
    }
  }
  return { ok: true, group, evidence: pEvidence, lines: pLines, ...base };
}

function transferCase(raw, label) {
  const rec = requireRecord(raw, label);
  const caseId = optionalText(rec.caseId, `${label}.caseId`, 256);
  const behavior = normalizePhrase(rec.behavior, `${label}.behavior`);
  const pathNorm = rec.path === null || rec.path === undefined ? null : normalizeRepoRelativePath(rec.path, `${label}.path`);
  const digest = normalizeDigest(rec.digest, `${label}.digest`);
  const evidence = normalizeEvidence(rec.evidence, `${label}.evidence`);
  const lines = normalizeLines(rec.lines, `${label}.lines`);
  return {
    caseId,
    caseKey: caseId.toLowerCase(),
    behavior: behavior.display,
    behaviorKey: behavior.key,
    path: pathNorm ? pathNorm.displayPath : null,
    pathKey: pathNorm ? pathNorm.pathKey : null,
    digest,
    evidence,
    lines,
  };
}

// A digest or exact identity captured independently of the case id (for example a content
// hash of the case source). Missing or malformed values are unknown and earn no credit.
function normalizeDigest(raw, label) {
  if (raw === null || raw === undefined) return null;
  const text = requireText(raw, label, 256).trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9:_.-]{7,255}$/.test(text)) {
    throw new InputError(label + ' must be an 8 to 256 character identity or digest.');
  }
  return text;
}

function evaluateTransfer(raw, label) {
  const rec = requireRecord(raw, label);
  const id = optionalText(rec.id, `${label}.id`, 256) || null;
  const ruleRaw = rec.gradingRule === null || rec.gradingRule === undefined ? null : normalizePhrase(rec.gradingRule, `${label}.gradingRule`);
  const feedback = transferCase(rec.feedbackExample, `${label}.feedbackExample`);
  const heldOut = transferCase(rec.heldOutCase, `${label}.heldOutCase`);
  let attempt = null;
  if (rec.nextAttempt !== null && rec.nextAttempt !== undefined) {
    const a = requireRecord(rec.nextAttempt, `${label}.nextAttempt`);
    const outcome = optionalText(a.outcome, `${label}.nextAttempt.outcome`).toLowerCase();
    if (outcome && outcome !== 'correct' && outcome !== 'incorrect') {
      throw new InputError(`${label}.nextAttempt.outcome must be "correct", "incorrect" or omitted.`);
    }
    attempt = {
      attemptId: optionalText(a.attemptId, `${label}.nextAttempt.attemptId`, 256),
      caseKey: optionalText(a.caseId, `${label}.nextAttempt.caseId`, 256).toLowerCase(),
      caseDigest: normalizeDigest(a.caseDigest, `${label}.nextAttempt.caseDigest`),
      outcome: outcome || null,
      rule: a.gradingRule === null || a.gradingRule === undefined ? null : normalizePhrase(a.gradingRule, `${label}.nextAttempt.gradingRule`),
      afterKey: optionalText(a.afterCaseId, `${label}.nextAttempt.afterCaseId`, 256).toLowerCase(),
      afterDigest: normalizeDigest(a.afterDigest, `${label}.nextAttempt.afterDigest`),
    };
  }

  const reasons = [];
  if (!ruleRaw) reasons.push('missing-grading-rule');
  if (!heldOut.caseId || !feedback.caseId) reasons.push('missing-case-id');
  if (!heldOut.digest || !feedback.digest) reasons.push('missing-case-digest');
  if (!heldOut.pathKey || !feedback.pathKey) reasons.push('missing-case-path');
  if (heldOut.caseId && heldOut.caseKey === feedback.caseKey) reasons.push('held-out-reuses-feedback-case-id');
  if (heldOut.digest && heldOut.digest === feedback.digest) reasons.push('held-out-reuses-feedback-digest');
  if (heldOut.behaviorKey === feedback.behaviorKey) reasons.push('held-out-restates-feedback-behavior');
  if (heldOut.evidence.length === 0) reasons.push('missing-held-out-evidence');
  else if (heldOut.evidence.some(e => feedback.evidence.includes(e))) reasons.push('held-out-shares-feedback-evidence');
  if (heldOut.pathKey && heldOut.pathKey === feedback.pathKey) {
    const l = heldOut.lines;
    const f = feedback.lines;
    if (!l || !f) reasons.push('same-path-without-line-scope');
    else if (l.start <= f.end && f.start <= l.end) reasons.push('same-path-overlapping-lines');
  }
  if (attempt && attempt.rule && ruleRaw && attempt.rule.key !== ruleRaw.key) reasons.push('grading-rule-changed');
  const eligible = reasons.length === 0 ? 1 : 0;

  // Observed credit needs an attempt that itself carries the grading rule, the prior
  // feedback identity (id and digest) and the fresh actual case (id and digest).
  let observed = 0;
  let correct = 0;
  const attemptReasons = [];
  if (eligible) {
    if (!attempt) attemptReasons.push('no-next-attempt');
    else {
      if (!attempt.attemptId) attemptReasons.push('attempt-missing-id');
      if (!attempt.rule) attemptReasons.push('attempt-missing-grading-rule');
      if (!attempt.afterKey || !attempt.afterDigest) attemptReasons.push('attempt-missing-feedback-identity');
      else if (attempt.afterKey !== feedback.caseKey || attempt.afterDigest !== feedback.digest) attemptReasons.push('attempt-not-after-feedback-example');
      if (!attempt.caseKey || !attempt.caseDigest) attemptReasons.push('attempt-missing-case-identity');
      else if (attempt.caseKey !== heldOut.caseKey || attempt.caseDigest !== heldOut.digest) attemptReasons.push('attempt-not-on-held-out-case');
      if (!attempt.outcome) attemptReasons.push('attempt-ungraded');
      if (attemptReasons.length === 0) {
        observed = 1;
        correct = attempt.outcome === 'correct' ? 1 : 0;
      }
    }
  }
  return {
    id,
    gradingRule: ruleRaw ? ruleRaw.display : null,
    feedbackExample: { caseId: feedback.caseId, digest: feedback.digest, behavior: feedback.behavior },
    heldOutCase: { caseId: heldOut.caseId, digest: heldOut.digest, behavior: heldOut.behavior },
    eligible,
    observed,
    correct,
    // Present only when the attempt was actually bound and observed; null otherwise.
    nextAttempt: observed
      ? {
          attemptId: attempt.attemptId,
          caseId: heldOut.caseId,
          caseDigest: heldOut.digest,
          afterCaseId: feedback.caseId,
          afterDigest: feedback.digest,
          gradingRule: ruleRaw.display,
          outcome: attempt.outcome,
        }
      : null,
    reasons: [...reasons, ...attemptReasons],
  };
}

export function analyze(input) {
  const root = requireRecord(input, 'input');
  const rawFindings = requireArray(root.findings, 'findings');

  const groups = new Map();
  const unverifiedFindings = [];
  let duplicateRecordsIgnored = 0;

  for (let i = 0; i < rawFindings.length; i += 1) {
    const item = requireRecord(rawFindings[i], `findings[${i}]`);

    const reviewer =
      item.reviewer === null || item.reviewer === undefined
        ? ''
        : requireText(item.reviewer, `findings[${i}].reviewer`, 256).trim();
    const revision =
      item.revision === null || item.revision === undefined
        ? ''
        : requireText(item.revision, `findings[${i}].revision`, 256).trim();

    const pathNorm = normalizeRepoRelativePath(item.path, `findings[${i}].path`);
    const behaviorNorm = normalizePhrase(item.behavior, `findings[${i}].behavior`, 2048);
    const positionNorm = normalizePhrase(item.position, `findings[${i}].position`, 256);

    let criterion = null;
    if (item.criterion !== null && item.criterion !== undefined) {
      const critText = requireText(item.criterion, `findings[${i}].criterion`, 1024)
        .normalize('NFC')
        .trim()
        .replace(/\s+/gu, ' ');
      criterion = critText || null;
    }

    const evidence = normalizeEvidence(item.evidence, `findings[${i}].evidence`);
    const lines = normalizeLines(item.lines ?? item.line, `findings[${i}].lines`);

    if (!reviewer || !revision) {
      const missing = [];
      if (!reviewer) missing.push('reviewer');
      if (!revision) missing.push('revision');
      unverifiedFindings.push({
        index: i,
        missingFields: missing,
        reviewer: reviewer || null,
        revision: revision || null,
        path: pathNorm.displayPath,
        behavior: behaviorNorm.display,
        criterion,
        evidence,
        position: positionNorm.display,
      });
      continue;
    }

    const groupKey = JSON.stringify([revision, pathNorm.pathKey, behaviorNorm.key]);
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        groupKey,
        revision,
        pathKey: pathNorm.pathKey,
        pathCandidates: new Set(),
        behaviorKey: behaviorNorm.key,
        behaviorCandidates: new Set(),
        seenRecords: new Set(),
        observations: [],
        lines: null,
      };
      groups.set(groupKey, group);
    }

    if (lines) {
      group.lines = group.lines
        ? { start: Math.min(group.lines.start, lines.start), end: Math.max(group.lines.end, lines.end) }
        : lines;
    }
    group.pathCandidates.add(pathNorm.displayPath);
    group.behaviorCandidates.add(behaviorNorm.display);

    const recordKey = JSON.stringify([
      reviewer,
      criterion ?? '',
      evidence,
      positionNorm.key,
    ]);
    if (group.seenRecords.has(recordKey)) {
      duplicateRecordsIgnored += 1;
      continue;
    }
    group.seenRecords.add(recordKey);

    group.observations.push({
      reviewer,
      criterion,
      evidence,
      position: positionNorm.display,
      positionKey: positionNorm.key,
    });
  }

  const sortedGroupKeys = [...groups.keys()].sort();
  const mergedFindings = [];
  let mergedGroupCount = 0;
  let dissentGroupCount = 0;
  let missingEvidenceGroupCount = 0;

  for (const key of sortedGroupKeys) {
    const group = groups.get(key);
    group.observations.sort((a, b) => {
      if (a.reviewer !== b.reviewer) return a.reviewer < b.reviewer ? -1 : 1;
      if (a.positionKey !== b.positionKey) return a.positionKey < b.positionKey ? -1 : 1;
      const aCrit = a.criterion ?? '';
      const bCrit = b.criterion ?? '';
      if (aCrit !== bCrit) return aCrit < bCrit ? -1 : 1;
      const aEv = a.evidence.join('\0');
      const bEv = b.evidence.join('\0');
      return aEv < bEv ? -1 : aEv > bEv ? 1 : 0;
    });

    const reviewers = [...new Set(group.observations.map(o => o.reviewer))].sort();
    const criteria = [...new Set(group.observations.map(o => o.criterion).filter(Boolean))].sort();
    const evidence = [...new Set(group.observations.flatMap(o => o.evidence))].sort();
    const positionMap = new Map();
    for (const obs of group.observations) {
      let set = positionMap.get(obs.positionKey);
      if (!set) {
        set = new Set();
        positionMap.set(obs.positionKey, set);
      }
      set.add(obs.reviewer);
    }
    const positions = [...positionMap.keys()].sort();
    const hasDissent = positions.length > 1;
    const merged = group.observations.length > 1;

    if (merged) mergedGroupCount += 1;
    if (hasDissent) dissentGroupCount += 1;
    if (evidence.length === 0) missingEvidenceGroupCount += 1;

    const dissent = hasDissent
      ? positions.map(posKey => ({
          position: posKey,
          reviewers: [...positionMap.get(posKey)].sort(),
        }))
      : [];

    mergedFindings.push({
      revision: group.revision,
      path: [...group.pathCandidates].sort()[0],
      behavior: [...group.behaviorCandidates].sort()[0],
      behaviorKey: group.behaviorKey,
      merged,
      reviewerCount: reviewers.length,
      observationCount: group.observations.length,
      reviewers,
      criteria,
      evidence,
      hasEvidence: evidence.length > 0,
      positions,
      hasDissent,
      dissent,
      attributed: group.observations,
    });
  }

  const hasLifecycle =
    root.currentRevision !== undefined || root.fixClaims !== undefined || root.unrelatedEdits !== undefined;
  const hasTransfer = root.transfers !== undefined;
  let lifecycle;
  if (hasLifecycle) {
    const currentRevision = optionalText(root.currentRevision, 'currentRevision');
    const claims = root.fixClaims === undefined || root.fixClaims === null ? [] : requireArray(root.fixClaims, 'fixClaims', 1024);
    const edits = root.unrelatedEdits === undefined || root.unrelatedEdits === null ? [] : requireArray(root.unrelatedEdits, 'unrelatedEdits', 1024);
    for (let e = 0; e < edits.length; e += 1) requireRecord(edits[e], `unrelatedEdits[${e}]`);
    const resolutions = new Map();
    const rejectedClaims = [];
    for (let c = 0; c < claims.length; c += 1) {
      const outcome = evaluateFixClaim(requireRecord(claims[c], `fixClaims[${c}]`), `fixClaims[${c}]`, groups, currentRevision);
      if (outcome.ok) {
        if (!resolutions.has(outcome.findingId)) {
          resolutions.set(outcome.findingId, { revision: currentRevision, evidence: outcome.evidence, lines: outcome.lines });
        }
      } else {
        rejectedClaims.push({ index: c, findingId: outcome.findingId, proofRevision: outcome.proofRevision, reason: outcome.reason });
      }
    }
    for (const f of mergedFindings) {
      const id = findingId(f.revision, f.path.toLowerCase(), f.behaviorKey);
      const res = resolutions.get(id);
      f.findingId = id;
      f.status = res ? 'resolved' : 'open';
      f.resolution = res ?? null;
    }
    const resolvedCount = mergedFindings.filter(f => f.status === 'resolved').length;
    lifecycle = {
      currentRevision: currentRevision || null,
      resolved: resolvedCount,
      open: mergedFindings.length - resolvedCount,
      rejectedClaims,
      unrelatedEditsIgnored: edits.length,
    };
  }

  let transfer;
  if (hasTransfer) {
    const raw = root.transfers === null ? [] : requireArray(root.transfers, 'transfers', 256);
    const items = raw.map((t, n) => evaluateTransfer(t, `transfers[${n}]`));
    const totals = items.reduce(
      (acc, t) => ({ eligible: acc.eligible + t.eligible, observed: acc.observed + t.observed, correct: acc.correct + t.correct }),
      { eligible: 0, observed: 0, correct: 0 }
    );
    transfer = { items, totals: { ...totals, rate: totals.observed > 0 ? totals.correct / totals.observed : null } };
  }

  const summary =
    `Merged ${rawFindings.length} finding(s) into ${mergedFindings.length} behavior group(s) ` +
    `(${mergedGroupCount} multi-observation, ${dissentGroupCount} with dissent, ${unverifiedFindings.length} unverified).`;

  return {
    summary,
    counts: {
      inputFindings: rawFindings.length,
      groups: mergedFindings.length,
      mergedGroups: mergedGroupCount,
      dissentGroups: dissentGroupCount,
      missingEvidenceGroups: missingEvidenceGroupCount,
      unverifiedFindings: unverifiedFindings.length,
      duplicateRecordsIgnored,
    },
    findings: mergedFindings,
    unverifiedFindings,
    ...(lifecycle ? { lifecycle } : {}),
    ...(transfer ? { transfer } : {}),
  };
}

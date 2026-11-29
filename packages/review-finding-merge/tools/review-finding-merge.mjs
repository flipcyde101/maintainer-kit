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
      };
      groups.set(groupKey, group);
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
  };
}

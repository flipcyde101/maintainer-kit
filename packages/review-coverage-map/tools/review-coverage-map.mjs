import { InputError, requireArray, requireRecord, requireText } from '../src/common.mjs';

const POSITIVE_VERDICTS = new Set([
  'pass',
  'passed',
  'approve',
  'approved',
  'ok',
  'verified',
  'yes',
  'lgtm',
]);

const NEGATIVE_VERDICTS = new Set([
  'fail',
  'failed',
  'reject',
  'rejected',
  'block',
  'blocking',
  'broken',
  'no',
]);

const UNCERTAIN_VERDICTS = new Set([
  'unknown',
  'inconclusive',
  'unclear',
  'unverified',
  'pending',
  'skip',
  'skipped',
]);

function normalizeBehavior(raw, label) {
  const display = requireText(raw, label, 1024).normalize('NFC').trim().replace(/\s+/gu, ' ');
  if (!display) {
    throw new InputError(label + ' must be non-empty text.');
  }
  return { display, key: display.toLowerCase() };
}

function optionalText(raw, label, max = 512) {
  if (raw === null || raw === undefined) return null;
  const text = requireText(raw, label, max).normalize('NFC').trim().replace(/\s+/gu, ' ');
  return text || null;
}

function normalizeEvidence(raw, label) {
  if (raw === null || raw === undefined) return [];
  if (typeof raw === 'string') {
    const trimmed = requireText(raw, label, 4096).trim();
    return trimmed ? [trimmed] : [];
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

function classifyVerdict(verdictKey) {
  if (!verdictKey || verdictKey === 'missing') return 'missing';
  if (POSITIVE_VERDICTS.has(verdictKey)) return 'positive';
  if (NEGATIVE_VERDICTS.has(verdictKey)) return 'negative';
  if (UNCERTAIN_VERDICTS.has(verdictKey)) return 'uncertain';
  return 'other';
}

export function analyze(input) {
  const root = requireRecord(input, 'input');
  const rawBehaviors = requireArray(root.behaviors, 'behaviors');
  const rawReviews = requireArray(root.reviews, 'reviews');

  const behaviorOrder = [];
  const scopedMap = new Map();
  let duplicateBehaviorsIgnored = 0;

  for (let i = 0; i < rawBehaviors.length; i += 1) {
    const norm = normalizeBehavior(rawBehaviors[i], `behaviors[${i}]`);
    if (scopedMap.has(norm.key)) {
      duplicateBehaviorsIgnored += 1;
      continue;
    }
    const entry = {
      behavior: norm.display,
      behaviorKey: norm.key,
      seenRecords: new Set(),
      reviews: [],
    };
    scopedMap.set(norm.key, entry);
    behaviorOrder.push(entry);
  }

  const outOfScopeReviews = [];
  const seenOutOfScope = new Set();
  let duplicateReviewsIgnored = 0;

  for (let i = 0; i < rawReviews.length; i += 1) {
    const item = requireRecord(rawReviews[i], `reviews[${i}]`);
    const reviewer = optionalText(item.reviewer, `reviews[${i}].reviewer`, 256);
    const behaviorNorm = normalizeBehavior(item.behavior, `reviews[${i}].behavior`);
    const evidence = normalizeEvidence(item.evidence, `reviews[${i}].evidence`);
    const verdict = optionalText(item.verdict, `reviews[${i}].verdict`, 256);
    const verdictKey = verdict ? verdict.toLowerCase() : 'missing';

    const recordKey = JSON.stringify([
      reviewer ?? '',
      behaviorNorm.key,
      verdictKey,
      evidence,
    ]);

    const scopedEntry = scopedMap.get(behaviorNorm.key);
    if (!scopedEntry) {
      if (seenOutOfScope.has(recordKey)) {
        duplicateReviewsIgnored += 1;
        continue;
      }
      seenOutOfScope.add(recordKey);
      outOfScopeReviews.push({
        reviewer,
        behavior: behaviorNorm.display,
        behaviorKey: behaviorNorm.key,
        verdict,
        verdictKey,
        evidence,
        hasEvidence: evidence.length > 0,
      });
      continue;
    }

    if (scopedEntry.seenRecords.has(recordKey)) {
      duplicateReviewsIgnored += 1;
      continue;
    }
    scopedEntry.seenRecords.add(recordKey);

    const missingFields = [];
    if (!reviewer) missingFields.push('reviewer');
    if (evidence.length === 0) missingFields.push('evidence');
    if (!verdict) missingFields.push('verdict');

    scopedEntry.reviews.push({
      reviewer,
      verdict: verdictKey === 'missing' ? null : verdictKey,
      verdictKey,
      polarity: classifyVerdict(verdictKey),
      evidence,
      hasEvidence: evidence.length > 0,
      evidenced: missingFields.length === 0,
      missingFields,
    });
  }

  outOfScopeReviews.sort((a, b) => {
    if (a.behaviorKey !== b.behaviorKey) return a.behaviorKey < b.behaviorKey ? -1 : 1;
    const ar = a.reviewer ?? '';
    const br = b.reviewer ?? '';
    if (ar !== br) return ar < br ? -1 : 1;
    return a.verdictKey < b.verdictKey ? -1 : a.verdictKey > b.verdictKey ? 1 : 0;
  });

  const behaviors = [];
  const missingCoverageBehaviors = [];
  const missingEvidenceBehaviors = [];
  const contradictoryBehaviors = [];
  const failedBehaviors = [];

  for (const entry of behaviorOrder) {
    entry.reviews.sort((a, b) => {
      const ar = a.reviewer ?? '';
      const br = b.reviewer ?? '';
      if (ar !== br) return ar < br ? -1 : 1;
      if (a.verdictKey !== b.verdictKey) return a.verdictKey < b.verdictKey ? -1 : 1;
      const ae = a.evidence.join('\0');
      const be = b.evidence.join('\0');
      return ae < be ? -1 : ae > be ? 1 : 0;
    });

    const evidencedReviews = entry.reviews.filter(r => r.evidenced);
    const incompleteReviews = entry.reviews.filter(r => !r.evidenced);
    const reviewers = [...new Set(entry.reviews.map(r => r.reviewer).filter(Boolean))].sort();
    const evidence = [...new Set(entry.reviews.flatMap(r => r.evidence))].sort();

    const verdictMap = new Map();
    for (const r of entry.reviews) {
      if (r.verdictKey === 'missing') continue;
      let group = verdictMap.get(r.verdictKey);
      if (!group) {
        group = { verdict: r.verdictKey, polarity: r.polarity, reviewers: new Set(), evidencedCount: 0 };
        verdictMap.set(r.verdictKey, group);
      }
      if (r.reviewer) group.reviewers.add(r.reviewer);
      if (r.evidenced) group.evidencedCount += 1;
    }

    const verdicts = [...verdictMap.keys()].sort();
    const contradictory = verdicts.length > 1;
    const contradictions = contradictory
      ? verdicts.map(v => {
          const info = verdictMap.get(v);
          return {
            verdict: info.verdict,
            polarity: info.polarity,
            evidencedCount: info.evidencedCount,
            reviewers: [...info.reviewers].sort(),
          };
        })
      : [];

    let status;
    let covered = false;
    if (entry.reviews.length === 0) {
      status = 'uncovered';
      missingCoverageBehaviors.push(entry.behavior);
    } else if (evidencedReviews.length === 0) {
      status = 'missing-evidence';
      missingEvidenceBehaviors.push(entry.behavior);
    } else if (contradictory) {
      status = 'contradictory';
      contradictoryBehaviors.push(entry.behavior);
    } else {
      const onlyVerdict = verdicts[0];
      const polarity = classifyVerdict(onlyVerdict);
      if (polarity === 'negative') {
        status = 'failed';
        covered = true;
        failedBehaviors.push(entry.behavior);
      } else if (polarity === 'uncertain') {
        status = 'inconclusive';
      } else {
        status = 'covered';
        covered = true;
      }
    }

    behaviors.push({
      behavior: entry.behavior,
      behaviorKey: entry.behaviorKey,
      status,
      covered,
      hasEvidence: evidence.length > 0,
      contradictory,
      reviewCount: entry.reviews.length,
      evidencedReviewCount: evidencedReviews.length,
      incompleteReviewCount: incompleteReviews.length,
      reviewers,
      verdicts,
      contradictions,
      evidence,
      reviews: entry.reviews,
    });
  }

  const coveredCount = behaviors.filter(b => b.status === 'covered').length;
  const summary =
    `Mapped ${behaviors.length} scoped behavior(s): ${coveredCount} covered, ` +
    `${missingCoverageBehaviors.length} uncovered, ` +
    `${missingEvidenceBehaviors.length} missing evidence, ` +
    `${contradictoryBehaviors.length} contradictory, ` +
    `${failedBehaviors.length} failed.`;

  return {
    summary,
    counts: {
      scopedBehaviors: behaviors.length,
      covered: coveredCount,
      uncovered: missingCoverageBehaviors.length,
      missingEvidence: missingEvidenceBehaviors.length,
      contradictory: contradictoryBehaviors.length,
      failed: failedBehaviors.length,
      inconclusive: behaviors.filter(b => b.status === 'inconclusive').length,
      outOfScopeReviews: outOfScopeReviews.length,
      duplicateBehaviorsIgnored,
      duplicateReviewsIgnored,
    },
    behaviors,
    missingCoverageBehaviors,
    missingEvidenceBehaviors,
    contradictoryBehaviors,
    failedBehaviors,
    outOfScopeReviews,
  };
}

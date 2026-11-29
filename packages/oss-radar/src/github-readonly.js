import { execFileSync } from 'node:child_process';

const PR_FIELDS = 'number,title,state,mergeable,mergeStateStatus,reviewDecision,url,updatedAt,statusCheckRollup,isDraft';
const ISSUE_FIELDS = 'number,title,state,url,updatedAt,labels';

export function fetchPrReadOnly(repo, number) {
  const stdout = execFileSync(
    'gh',
    ['pr', 'view', String(number), '--repo', repo, '--json', PR_FIELDS],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const data = JSON.parse(stdout);
  return { repo, ...data };
}

export function fetchIssueReadOnly(repo, number) {
  const stdout = execFileSync(
    'gh',
    ['issue', 'view', String(number), '--repo', repo, '--json', ISSUE_FIELDS],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const data = JSON.parse(stdout);
  return { repo, ...data };
}

const FAILED_CHECKS = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE']);
const IN_FLIGHT_CHECKS = new Set(['QUEUED', 'IN_PROGRESS', 'REQUESTED', 'WAITING', 'PENDING', 'EXPECTED']);
const PASSING_CHECKS = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);

function checkState(check) {
  return String(check?.conclusion || check?.state || check?.status || '').toUpperCase();
}

export function classifyPr(pr) {
  if (pr.state === 'MERGED') return 'MERGED';
  if (pr.state === 'CLOSED') return 'CLOSED';
  if (pr.isDraft) return 'DRAFT';
  if (pr.mergeable === 'CONFLICTING' || pr.mergeStateStatus === 'DIRTY') return 'NEEDS_REBASE';

  const checks = Array.isArray(pr.statusCheckRollup) ? pr.statusCheckRollup.map(checkState) : null;
  if (checks?.some((state) => FAILED_CHECKS.has(state))) return 'CI_FAILED';
  if (pr.reviewDecision === 'CHANGES_REQUESTED') return 'CHANGES_REQUESTED';
  if (pr.mergeStateStatus === 'BEHIND') return 'BRANCH_BEHIND';
  if (checks?.some((state) => IN_FLIGHT_CHECKS.has(state))) return 'CI_PENDING';
  if (pr.reviewDecision === 'APPROVED') {
    return pr.state === 'OPEN' && pr.mergeable === 'MERGEABLE' && pr.mergeStateStatus === 'CLEAN'
      && checks?.every((state) => PASSING_CHECKS.has(state))
      ? 'APPROVED'
      : 'APPROVED_UNVERIFIED';
  }
  return 'AWAITING_REVIEW';
}

export function buildDigest({ prs = [], issues = [], timestamp = null }) {
  const sortedPrs = [...prs]
    .map((pr) => ({
      repo: pr.repo,
      number: pr.number,
      title: pr.title || '',
      state: pr.state || 'OPEN',
      triage: classifyPr(pr),
      mergeable: pr.mergeable || 'UNKNOWN',
      mergeStateStatus: pr.mergeStateStatus || 'UNKNOWN',
      reviewDecision: pr.reviewDecision || 'REVIEW_REQUIRED',
      updatedAt: pr.updatedAt || null,
      url: pr.url || ''
    }))
    .sort((a, b) => (a.repo < b.repo ? -1 : a.repo > b.repo ? 1 : a.number - b.number));

  const sortedIssues = [...issues]
    .map((iss) => ({
      repo: iss.repo,
      number: iss.number,
      title: iss.title || '',
      state: iss.state || 'OPEN',
      updatedAt: iss.updatedAt || null,
      url: iss.url || ''
    }))
    .sort((a, b) => (a.repo < b.repo ? -1 : a.repo > b.repo ? 1 : a.number - b.number));

  const actionNeededCount = sortedPrs.filter((p) => (
    ['NEEDS_REBASE', 'CI_FAILED', 'CHANGES_REQUESTED', 'BRANCH_BEHIND'].includes(p.triage)
  )).length;

  return {
    schemaVersion: 1,
    readOnly: true,
    ...(timestamp ? { timestamp } : {}),
    summary: {
      prCount: sortedPrs.length,
      issueCount: sortedIssues.length,
      actionNeededCount
    },
    prs: sortedPrs,
    issues: sortedIssues
  };
}

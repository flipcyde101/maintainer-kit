export function formatMarkdownDigest(digest) {
  const lines = [];
  lines.push('# OSS Radar Triage Digest');
  if (digest.timestamp) lines.push(`Timestamp: ${digest.timestamp}`);
  lines.push(`Watched PRs: ${digest.summary.prCount} | Action Needed: ${digest.summary.actionNeededCount} | Watched Issues: ${digest.summary.issueCount}`);
  lines.push('');

  lines.push('## Watched Pull Requests');
  lines.push('| Repo | PR | Triage | Mergeable | Review | Updated |');
  lines.push('| :--- | :--- | :--- | :--- | :--- | :--- |');
  for (const pr of digest.prs) {
    const label = pr.url ? `[#${pr.number}](${pr.url})` : `#${pr.number}`;
    lines.push(`| ${pr.repo} | ${label} | ${pr.triage} | ${pr.mergeable} | ${pr.reviewDecision} | ${pr.updatedAt || 'n/a'} |`);
  }
  lines.push('');

  if (digest.issues.length > 0) {
    lines.push('## Watched Issues');
    lines.push('| Repo | Issue | State | Title |');
    lines.push('| :--- | :--- | :--- | :--- |');
    for (const iss of digest.issues) {
      const label = iss.url ? `[#${iss.number}](${iss.url})` : `#${iss.number}`;
      lines.push(`| ${iss.repo} | ${label} | ${iss.state} | ${iss.title.replace(/\|/g, '/')} |`);
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

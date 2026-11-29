# Review Finding Merge

Entry: `tools/review-finding-merge.mjs`. Run with `node cli.mjs review-finding-merge --input FILE [--json]`.

Legacy input `{findings:[{reviewer,revision,path,behavior,criterion,evidence,position}]}` is unchanged. Output keys are unchanged unless the optional inputs below are supplied. Everything is analysis of supplied synthetic data; nothing classifies live code.

## Findings across revisions (B13)

Findings are grouped by exact revision, normalized path and normalized behavior, so the same behavior on a later revision stays an independent finding. A finding may carry optional `lines` (`{start,end}`) or `line`.

Optional input: `currentRevision`, `fixClaims`, `unrelatedEdits`. When any is present, each finding gains `findingId`, `status` (`open` or `resolved`) and `resolution`, and the result gains `lifecycle`.

A fix claim is `{finding:{revision,path,behavior}, proof:{revision,path,behavior,lines,evidence,result}}`. It resolves the original finding only if all hold:

- it names an existing finding (else `unknown-finding`)
- `proof.revision` equals `currentRevision` exactly and differs from the finding revision (`stale-revision`, `same-revision-as-finding`, `no-current-revision`)
- `proof.path` and `proof.behavior` match the original (`foreign-path`, `foreign-behavior`)
- `proof.result` is `fixed` and `proof.evidence` is non-empty (`result-not-fixed`, `missing-evidence`)
- when the finding has lines, `proof.lines` covers them (`missing-lines`, `line-scope-mismatch`)

Rejected claims are listed in `lifecycle.rejectedClaims` with their reason and the finding stays open. `unrelatedEdits` are counted in `lifecycle.unrelatedEditsIgnored` and never resolve anything.

## Held-out transfer

Optional `transfers` array. Each item:

```
{id, gradingRule,
 feedbackExample:{caseId, digest, behavior, path, lines?, evidence},
 heldOutCase:{caseId, digest, behavior, path, lines?, evidence},
 nextAttempt:{attemptId, caseId, caseDigest, gradingRule, afterCaseId, afterDigest, outcome}}
```

`digest` is a stable identity captured independently of the case id (for example a content hash of the case source). `outcome` is `correct`, `incorrect` or omitted. Anything missing or unknown earns no credit.

Per item the result gives integer `eligible`, `observed`, `correct` plus `reasons`:

- `eligible` is 1 only when all hold: a grading rule is given; both cases have id, digest and path; the held-out case differs in id, digest and normalized behavior; it has non-empty evidence that shares nothing with the feedback evidence; if it is on the same path as the feedback example, both carry `lines` that do not overlap; and any attempt rule matches. A renamed or paraphrased reheat fails one of these.
- `observed` is 1 only when eligible and the next attempt carries an id, the same grading rule, the prior feedback identity (`afterCaseId` and `afterDigest` matching the feedback example), the fresh actual case (`caseId` and `caseDigest` matching the held-out case) and a graded outcome.
- `correct` is 1 only when observed and the outcome is `correct`.

When `observed` is 1 the item also carries `nextAttempt` with the bound identity: `{attemptId, caseId, caseDigest, afterCaseId, afterDigest, gradingRule, outcome}`. It is `null` whenever the attempt was not bound and observed, so a missing or mismatched binding never yields an identity or credit.

### Composing with AgentLog

No new scorer is involved: the tool only reports the observed row. A caller records it in AgentLog as an explicitly scoped `transfer_result`, using the same worker's attempt ledger so `attemptId` refers to an attempt that worker already logged. Example conversion of one observed row (the AgentLog field names below are illustrative; map them to the ledger's actual schema):

```
row = transfer.items[0]            // observed === 1, nextAttempt !== null
{
  "type": "transfer_result",
  "scope": { "transferId": row.id, "gradingRule": row.gradingRule },
  "attemptId": row.nextAttempt.attemptId,
  "heldOut": { "caseId": row.nextAttempt.caseId, "digest": row.nextAttempt.caseDigest },
  "after": { "caseId": row.nextAttempt.afterCaseId, "digest": row.nextAttempt.afterDigest },
  "eligible": row.eligible,
  "observed": row.observed,
  "correct": row.correct
}
```

Rows with `nextAttempt === null` should be logged with their zero counts or skipped, never with an invented attempt id. Reject the row if the worker ledger has no matching `attemptId`.

`transfer.totals` sums the three fields and gives `rate` (`correct / observed`, `null` when nothing was observed) so AgentLog can aggregate them.

## Tests

`node --test test/review-finding-merge.test.mjs`

# merge-credit-proof

Compares supplied PR dispositions, commit authors and co-author records to show that a superseded PR earned credit on its replacement without counting a separate merge.

## Input (saved JSON)
- `author`: login to credit. `original`: PR number to examine.
- `prs`: `[{number, disposition: merged|closed|superseded|open, supersededBy?}]`
- `commits`: `[{sha, pr, author, coAuthors?: [login]}]`

## Output
`{state, author, original, replacement, credit, creditCommits, mergesCounted, separateMergeCounted, problems, summary}`

States: `superseded_with_coauthor_credit`, `superseded_with_author_credit`, `superseded_no_credit`, `superseded_credit_unknown` (no commit evidence for the replacement), `superseded_replacement_unmerged`, `merged_directly`, `unknown` (missing PR or replacement), `invalid` (duplicate PR numbers or SHAs, self or cyclic supersession).

## Limitations
- Logins match case-insensitively; name or email forms are not resolved.
- Only commits tagged with the replacement PR number count. Nothing is fetched.
- Malformed input throws TypeError.

## Command
`node -e "import('./tools/merge-credit-proof.mjs').then(m=>console.log(JSON.stringify(m.analyze(JSON.parse(require('fs').readFileSync('examples/merge-credit-proof.json','utf8'))),null,2)))"`

# review-origin-note

Reports account role and explicit authorship signals as separate fields on supplied comments, so reply priority is not set by role alone.

## Input (saved JSON)
- `accounts`: `[{login, role: owner|maintainer|member|contributor|none}]`
- `comments`: `[{id, author, signals?: [string]}]`
- Agent signals: `agent-authored`, `conductor-generated`, `agent-generated`, `bot-generated`. Human signals: `human-authored`, `manually-written`. Others are listed as ignored.

## Output
`{state, comments, problems, summary}`. Each comment has `attributedAccount` (always the posting account), `accountRole` (`unknown` if the account is not supplied, `conflict` if roles disagree), `authorship` (`agent-authored`, `human-authored`, `uncertain`, `conflict`), `authorshipSignals`, `ignoredSignals`.

States: `attributed`, `uncertain` (any unlabeled comment), `conflict` (agent and human signals together), `invalid` (duplicate comment ids).

## Limitations
- No inference from body text or role; only supplied signals count.
- Logins match case-insensitively. Malformed input throws TypeError.

## Command
`node -e "import('./tools/review-origin-note.mjs').then(m=>console.log(JSON.stringify(m.analyze(JSON.parse(require('fs').readFileSync('examples/review-origin-note.json','utf8'))),null,2)))"`

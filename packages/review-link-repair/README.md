# Review Link Repair

Find exact bounded excerpt locations and preserve source anchor; report duplicates as ambiguous.

Use Node 24. Run `node cli.mjs review-link-repair --input examples/review-link-repair.json --json`.

Input contract `{anchors:[{path,oldLine,excerpt}],files:[{path,text}]}`

Run `node --test` for the package checks.

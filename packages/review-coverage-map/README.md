# Review Coverage Map

List scoped behavioral coverage and missing evidence without inferring coverage from extra reviewers.

Use Node 24. Run `node cli.mjs review-coverage-map --input examples/review-coverage-map.json --json`.

Input contract `{behaviors:[string],reviews:[{reviewer,behavior,evidence,verdict}]}`

Run `node --test` for the package checks.

# review-origin-note

Report account role and explicit authorship signals separately for supplied review comments.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs review-origin-note --input examples/review-origin-note.json --json
npm test
```

See [input and output](docs/review-origin-note.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.

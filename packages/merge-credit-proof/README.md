# merge-credit-proof

Check recorded merge disposition and author or co-author credit on a replacement PR.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs merge-credit-proof --input examples/merge-credit-proof.json --json
npm test
```

See [input and output](docs/merge-credit-proof.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.

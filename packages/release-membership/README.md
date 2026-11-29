# release-membership

Check exact commit ancestry or explicit backport evidence against a release tag.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs release-membership --input examples/release-membership.json --json
npm test
```

See [input and output](docs/release-membership.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.

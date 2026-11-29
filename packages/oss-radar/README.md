# oss-radar

Strictly read-only GitHub PR and issue triage CLI using `gh` CLI (zero remote mutations, zero pushes, zero comments).

Use this for a fixed watchlist of PRs and issues, including items you do not own. `APPROVED` summarizes the returned review and check state. It is not merge authorization. `APPROVED_UNVERIFIED` signals incomplete or blocked merge evidence and `CI_PENDING` signals visible work in progress. For your authored PR queue and detailed readiness checks, use `prpulse`.

Use `--fixture <path>` for offline runs. A missing fixture argument is an error.

## Quick Start (`<projects>\oss-radar`)

```powershell
cd <projects>\oss-radar
npm test

# Run live read-only check against your watched PRs and issues
node .\bin\oss-radar.js --config .\oss-radar.config.example.json --format markdown

# Save a preview digest to compare against github-work-register.md
node .\bin\oss-radar.js --config .\oss-radar.config.example.json --out .\register-preview.md
```

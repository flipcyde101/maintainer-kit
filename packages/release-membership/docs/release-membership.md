# release-membership

Checks whether an exact fix commit is an ancestor of a supplied release tag commit, using only a supplied commit graph. A merge alone never counts as shipped.

Input JSON:
- `release_tag`: `{name, commit}`
- `fix`: `{commit}`
- `commits`: `[{id, parents:[...]}]` (the saved history)
- `backports` (optional): `[{source, target, evidence}]`, explicit mapping of the fix to another commit
- `history` (optional): `{complete: boolean, shallow: [ids]}`; `complete: true` attests the graph is the full history, `shallow` lists boundary commits whose parents are cut off

IDs must be full lowercase hex (40 or 64). Short or mixed-case IDs throw `TypeError`, as does any malformed field.

Output `state`:
- `released`: fix is an ancestor of the tag (`via: ancestor`), or a mapped backport target is (`via: backport`).
- `unreleased`: `history.complete` is true, no reachable shallow or missing commits, and neither is reachable. A fix merged after the tag lands here.
- `unknown`: not found, but `history.complete` is not true, or the walk from the tag hit a listed shallow boundary or a missing parent record, or the tag commit is absent. Positive proof still wins over incomplete history.
- `invalid`: the same commit is listed with different parents.

Output also has `summary`, `released` (true/false/null), `conflicts`, `notes`.

Limitations: no git is run and no file is read; correctness depends on the supplied graph. Backports are never inferred from messages or patch similarity, only from supplied mappings with evidence, and only for the exact fix commit. Supply the peeled tag commit, not the tag object.

Command: the integration CLI passes parsed JSON to `analyze` in `tools/release-membership.mjs`; sample input is `examples/release-membership.json`.

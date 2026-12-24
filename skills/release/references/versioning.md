# Versioning reference

## Version format

```
<upstream-version>-0.0.<N>
```

- `<upstream-version>`: the upstream release this fork release is based on, read from `git show upstream/main:package.json`.
- `<N>`: fork release counter, monotonic **per upstream version**. Resets to `1` when `<upstream-version>` changes.
- Tag: `v` + full version, e.g. `v7.0.0-0.0.1`. Annotated (not lightweight) with a message describing the sync.

Why `-0.0.N`: the fork publishes to a different npm scope (`@njuptlzf/mcp-adapter`) and must never collide with upstream's `pi-mcp-adapter` versions. The suffix keeps fork releases sortable and visually tied to their upstream base.

## Determining the next version

1. Read upstream version: `git show upstream/main:package.json | node -e "...version"`.
2. Read current fork version: `node -p "require('./package.json').version"`.
3. If current version starts with `<upstream-version>-`, take trailing `N` and add 1.
4. Else (upstream version changed, or no fork suffix), use `<upstream-version>-0.0.1`.

Example transitions:
- `5.2.0-0.0.6` + sync to upstream `7.0.0` → `7.0.0-0.0.1` (upstream changed → reset).
- `7.0.0-0.0.1` + another fork fix on upstream `7.0.0` → `7.0.0-0.0.2`.

## Historical fork releases

| Fork tag | Based on upstream | Notes |
|---|---|---|
| `v2.29.0-0.0.1` … `v2.29.0-0.0.5` | 2.29.0 | early fork releases |
| `v5.2.0-0.0.6` | 5.2.0 | last release before v7 cutover |
| `v7.0.0-0.0.1` | 7.0.0 | codemode cutover #870, semantic search #909 |
| `v7.0.1-0.0.1`, `v7.0.1-0.0.2` | 7.0.1 | last npm-channel releases (`NPM_TOKEN`; 0.0.2 = `latest` on npm) |
| `v7.0.1-0.0.3` | 7.0.1 | first GitHub-Release-only release (npm dropped 2026-12-24) |

Annotated tag example (from `v7.0.0-0.0.1`):
```
v7.0.0-0.0.1: fork sync with upstream v7.0.0 (69 commits, codemode cutover #870, semantic search #909)
```

## Tag / release mechanics

- The release workflow (`.github/workflows/release.yml`) triggers on **any** `v*` tag push (including annotated tags) and on `workflow_dispatch` (republish an existing tag without re-pushing it, optional `dry-run: true` to stop after the checks).
- It runs on `ubuntu-latest`, Node 24, and authenticates only with the workflow's own `GITHUB_TOKEN` (`contents: write`) — no secrets, no environments, nothing to expire.
- Two jobs. `verify`: resolve the ref, refuse a `v*` tag that disagrees with the `package.json` version, then `npm ci` → visualizer build → `typecheck` → `lint` → `npm test` → `npm pack --dry-run`, and warn when `CHANGELOG.md` has no `## [<version>]` section. `release`: checks the approved ref out again, `npm ci`, runs `build:mcp-server` + `npm pack` (`prepack`/`prepublishOnly` run the tsc + esbuild builds), and creates a GitHub Release titled `v<version>` with **two assets**: the npm tarball `njuptlzf-mcp-adapter-<version>.tgz` and the self-contained `mcp-server.mjs`. If the release already exists, assets are re-uploaded with `--clobber` so re-runs repair partial uploads. npm is NOT a channel — the package is never published to the registry; users install the tarball asset (`npm install -g <tarball-url>`) or run the bundle directly.
- Upstream tags (`v7.0.0`, `v7.0.1`) live in the same repo because `git fetch upstream --tags` fetches them. Do not mistake them for fork releases — fork tags always carry the `-0.0.N` suffix.

## Why npm publishing was dropped (2026-12-24)

Fork releases through `7.0.1-0.0.2` were published to npm (`@njuptlzf/mcp-adapter`) with an `NPM_TOKEN` secret. That token expired (~2026-12-01, 90-day granular token created 2026-09-02), and every later publish attempt failed with npm's misleading `E404 ... 404 Not Found - PUT https://registry.npmjs.org/@njuptlzf%2fmcp-adapter` (npm answers 404, not 403, for unauthorized publishes). The fix attempt — npm trusted publishing (OIDC) as configured in the sibling `pi-hermes-memory.scoped` repo (PR #56, `environment: publish`, `id-token: write`) — could not be completed because binding the package to this repo/workflow requires the account owner to enable 2FA, which they declined; the deployment environment additionally cannot reach registry.npmjs.org at all. On 2026-12-24 npm was dropped as a channel and the tarball is now distributed as a GitHub Release asset. `7.0.1-0.0.3` was therefore never on npm; its dist-tags remain at `latest: 7.0.1-0.0.2`. Do not re-add npm publishing without the owner explicitly resolving the identity question.

## Version consistency (why it matters)

`bin/mcp-server.ts` previously hardcoded `SERVER_VERSION` while `package.json` was bumped, so `node mcp-server.mjs --version` reported a stale version. The fix injects the version from `package.json` at build time via esbuild `define` (`__SERVER_VERSION__`), with a dev fallback that reads `package.json`. Never reintroduce a second hardcoded literal. Always run the §5 consistency gate before tagging.

---
name: release
description: >
  Fork-maintainer workflow for publishing a release of njuptlzf/mcp-adapter after an
  upstream merge. Bumps the fork version to `<upstream-version>-0.0.N`, updates the
  release docs it owns (CHANGELOG.md release section + README.md fork-version line,
  install tarball URLs and prebuilt-bundle URL), verifies version consistency
  (package.json == CLI == tag), creates an annotated
  `v<version>` tag and pushes it to trigger `.github/workflows/release.yml`
  (GitHub Release with the npm tarball + mcp-server.mjs assets — npm registry
  publishing was dropped on 2026-12-24: the deployment environment cannot reach
  registry.npmjs.org). Invoked as the final optional step of the `upstream-merge`
  skill, and directly when the user says "release", "publish", "bump version",
  "tag a release", or "cut a release" for this fork. Decides first whether a
  release is warranted — not every merge ships one.
---

# Release (fork release after upstream merge)

Publishes `njuptlzf/mcp-adapter` as a **GitHub Release** carrying two assets: the
npm tarball (`njuptlzf-mcp-adapter-<version>.tgz`) and the self-contained
`mcp-server.mjs` bundle. The release is triggered **only by pushing a `v*` tag**
(`.github/workflows/release.yml`) — there is no manual publish step in this flow.
npm is NOT a distribution channel for this fork (registry unreachable in the
deployment environment; npm publishing dropped 2026-12-24 — see
[references/versioning.md](references/versioning.md) for the history). This skill
is the last, optional step of the `upstream-merge` workflow; it is also usable on
its own.

## When to invoke

- Called by `upstream-merge` §5.6 after the merge PR is on `main` and local `main` is synced.
- Directly when the user asks to release / publish / bump the version / tag this fork.

## Decision: does this merge warrant a release?

Do **not** release on every upstream merge. Release when the fork's published surface
actually changed. Check `git log <last-fork-tag>..main --oneline` and release if any apply:

- a fork-only change shipped (adapter, skill, config, version-dependent fix), or
- an upstream sync that changes published behavior and should be made installable, or
- a bug fix users need (e.g. the `ext-apps` devDependency fix in `f39a7a0`).

Skip the release if the merge is docs/meta-only with no runtime or packaging change.
If unsure, ask the user — a release is user-facing.

## Version scheme

Fork version = `<upstream-version>-0.0.<N>`:

- `<upstream-version>` = the version just synced from upstream (from `upstream/main:package.json`).
- `<N>` = fork release counter, increments per fork release against the **same** upstream version; resets to `1` when the upstream version changes.
- Examples: `5.2.0-0.0.6` (6th fork release on upstream 5.2.0), `7.0.0-0.0.1` (1st on 7.0.0).
- Tag = `v` + full version, e.g. `v7.0.0-0.0.1` (annotated tag with a descriptive message).
- Upstream's own tags (`v7.0.0`, `v7.0.1`) and fork tags coexist — do not confuse them.

Full conventions and historical examples: [references/versioning.md](references/versioning.md).

## Release workflow

Copy this checklist and track progress:

```
Release <version>:
- [ ] Step 1: Decide release-worthy (log since last fork tag)
- [ ] Step 2: Determine next version from upstream version + fork counter
- [ ] Step 3: On a release feature branch, bump package.json version (and sync package-lock.json)
- [ ] Step 4: Update docs — CHANGELOG.md fork release section + README version line + install/prebuilt download URLs
- [ ] Step 5: Verify version consistency (package.json == CLI == intended tag)
- [ ] Step 6: Commit + PR (HARD RULE: never commit to main directly), merge with --admin --squash
- [ ] Step 7: Create annotated tag on main's merge commit, push tag to trigger release.yml
- [ ] Step 8: Verify CI release run + GitHub Release assets downloadable
```

### Step 1–2: Decide and version

```bash
git fetch upstream --tags && git fetch origin --tags   # proxy per upstream-merge §2 if needed
LAST_FORK_TAG=$(git tag --list 'v*-0.0.*' --sort=-v:refname | head -1)
git log "$LAST_FORK_TAG"..main --oneline
UPSTREAM_VER=$(git show upstream/main:package.json | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0,'utf8')).version)")
node -p "require('./package.json').version"   # current fork version
```

Derive `<N>`: if the current fork version already starts with `<upstream-version>-`, increment its trailing `N`; otherwise start at `1`.

### Step 3: Bump version

Edit `package.json` `version` to the new full version. Sync `package-lock.json` so its two `version` fields match:

```bash
npm install --package-lock-only --ignore-scripts
node -e "const p=require('./package.json'),l=require('./package-lock.json'); console.log(p.version, l.version, l.packages[''].version)"
```

Create a feature branch first (`chore/release-<version>`) — never bump on `main` directly.

### Step 4: Update docs (CHANGELOG + README)

The release skill owns these two docs — update both before tagging.

**CHANGELOG.md**: add a `## [<version>] - YYYY-MM-DD` section at the top listing the fork changes since `LAST_FORK_TAG`. Follow the Keep a Changelog format already used in the file; link to the upstream version being synced. Group under `Added` / `Changed` / `Fixed`.

**README.md** has **three** fork-owned version spot groups to update (a missed one installs an old build or 404s):

1. The "What this fork changes" fork-version line:

```markdown
- **Repackaged as `@njuptlzf/mcp-adapter`** — currently `7.0.1-0.0.3` (tracks upstream `v7.0.1`), distributed as **GitHub Release assets** ...
```

2. The two release-tarball install blocks under `## Install` (Pi + any other agent), each hardcoding a versioned download URL:

```bash
curl -fL -o njuptlzf-mcp-adapter-7.0.1-0.0.3.tgz \
  https://github.com/njuptlzf/mcp-adapter/releases/download/v7.0.1-0.0.3/njuptlzf-mcp-adapter-7.0.1-0.0.3.tgz
```

3. The `### Prebuilt bundle — no npm, run with node` section under Install (added in PR #42) hardcodes the download link and its comment:

```bash
# Current release (7.0.1-0.0.3)
curl -fL -o /home/lib/mcp-server/mcp-server.mjs \
  https://github.com/njuptlzf/mcp-adapter/releases/download/v7.0.1-0.0.3/mcp-server.mjs
```

Refresh all values in one pass, derived from the files you just bumped — never hardcode the new version by hand:

```bash
NEW="$(node -p "require('./package.json').version")"
UP="$(git show upstream/main:package.json | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(0,'utf8')).version)")"
node -e '
const fs = require("fs");
const [v, up] = process.argv.slice(1);
let s = fs.readFileSync("README.md", "utf8");
s = s.replace(/(currently `)[^`]+(` \(tracks upstream `v)[^`]+(`\))/, `$1${v}$2${up}$3`);
s = s.replace(/# Current release \([^)]*\)/, `# Current release (${v})`);
s = s.replace(/releases\/download\/v[^/\s)]+\/njuptlzf-mcp-adapter-[^/\s)]+\.tgz/g, `releases/download/v${v}/njuptlzf-mcp-adapter-${v}.tgz`);
s = s.replace(/releases\/download\/v[^/\s)]+\/mcp-server\.mjs/g, `releases/download/v${v}/mcp-server.mjs`);
fs.writeFileSync("README.md", s);
' "$NEW" "$UP"
```

Verify every spot now carries the new version:

```bash
grep -nE 'currently `|Current release|releases/download/v[0-9]' README.md
# the fork line, both tarball URLs and the bundle URL must all show <version> (and v<upstream-version> on the fork line)
grep -nE '[0-9]+\.[0-9]+\.[0-9]+(-0\.0\.[0-9]+)?' README.md | head -20
```

The pinned `releases/download/v<version>/...` URLs will 404 until Step 7's release job finishes — that is expected; the assets only exist once the GitHub Release is created. Do not flag them as broken links during the PR.

Do not blindly touch upstream-owned sections (comparison tables, docs links, npx examples for *other* MCP servers) — only the fork-owned spots above. If the merge left duplicate headings (e.g. repeated `## What's new in 7.0`), flag them to the user as a cleanup item rather than silently rewriting upstream framing.

### Step 5: Version consistency gate (mandatory)

The fork had a real bug where `bin/mcp-server.ts` hardcoding drifted from `package.json` (see upstream-merge §5(f)). Verify all three agree:

```bash
npm run build:mcp-server
echo "pkg: $(node -p "require('./package.json').version")"
echo "cli: $(node mcp-server.mjs --version | head -1)"
# pkg and cli MUST be identical and equal the intended <version>
```

If they differ, stop — fix the injection (esbuild `define`), never add a second hardcoded literal.

### Step 6: PR (HARD RULE)

```bash
git add package.json package-lock.json CHANGELOG.md README.md
git commit -m "chore(release): <version>"
git push -u origin chore/release-<version>
gh pr create --repo njuptlzf/mcp-adapter --base main --head chore/release-<version> \
  --title "chore(release): <version>" --body "<changelog excerpt>"
gh pr checks <PR#> --repo njuptlzf/mcp-adapter --watch
gh pr merge <PR#> --repo njuptlzf/mcp-adapter --admin --squash --delete-branch
```

Then sync local `main` (retry the fetch once on a transient 502 — upstream-merge §2):

```bash
git checkout main
git -c http.proxy="$https_proxy" -c https.proxy="$https_proxy" fetch origin
git merge --ff-only origin/main
git branch -d chore/release-<version>
```

### Step 7: Tag and push (triggers release)

Tag the **squash commit on main**, not the feature branch. Always use an annotated tag with a descriptive message:

```bash
git tag -a "v<version>" -m "v<version>: fork release on upstream <upstream-version> (<summary>)"
git tag -n1 -l "v<version>"                 # verify annotated message
git push origin "v<version>"                # pushes tag -> triggers release.yml
```

This push is the publish action. `release.yml` verifies (`npm ci` → visualizer build → typecheck → lint → `npm test` → `npm pack --dry-run`, warns on a missing `CHANGELOG.md` section, and hard-fails when a `v*` tag does not match `package.json`) and then creates the GitHub Release with the tarball and `mcp-server.mjs` as assets. Authentication is the workflow's own `GITHUB_TOKEN` with `contents: write` — no secrets, no environments, nothing to expire between releases.

If the tag is already pushed but the release failed, do **not** re-push the tag — dispatch against it instead:

```bash
gh workflow run release.yml --repo njuptlzf/mcp-adapter --ref main -f ref=v<version>
```

Add `-f dry-run=true` to rehearse the whole pipeline (every check, including
`npm pack --dry-run`) without creating anything. Re-runs are safe: if the release
already exists, the workflow re-uploads its assets with `--clobber` instead of
failing, so a retry after a partial upload just fixes the missing files.

### Step 8: Verify publication

```bash
gh run list --repo njuptlzf/mcp-adapter --workflow=release.yml --limit 3
gh run view <run-id> --repo njuptlzf/mcp-adapter     # wait for success
gh release view "v<version>" --repo njuptlzf/mcp-adapter   # assets: tarball + mcp-server.mjs
curl -fsSI "https://github.com/njuptlzf/mcp-adapter/releases/download/v<version>/njuptlzf-mcp-adapter-<version>.tgz" | head -1
curl -fsSI "https://github.com/njuptlzf/mcp-adapter/releases/download/v<version>/mcp-server.mjs" | head -1
```

The `curl -I` checks answer `302` (GitHub redirects release downloads to S3) — a 302 is success, a 404 means the asset is missing.

## Troubleshooting a failed release run

Read the failure before touching anything: `gh run view <run-id> --repo njuptlzf/mcp-adapter --log-failed`.
The tag stays pushed either way — never delete and re-push it (tags are immutable once shared downstream).

- **`verify` job failure** — a normal CI failure (typecheck, lint, tests, pack) or the tag/version mismatch error `Tag v<version> does not match package.json version <other>`. Fix on a new branch + PR (never push to `main`), then dispatch the existing tag again with the snippet in Step 7.
- **`--verify-tag` / "tag not found" during release creation** — the tag is not on the remote yet (dispatch raced the push). Push it or wait, then re-dispatch.
- **Asset upload failure (422/HTTP errors)** — re-run the workflow; the existing-release path re-uploads assets with `--clobber`, so a retry repairs missing or stale assets.
- **The release exists but README URLs 404** — an asset name changed or the upload failed. Compare `gh release view` asset names with the README URLs (Step 4 patterns), fix the workflow or README on a branch + PR, re-dispatch.

History of the abandoned npm channel (E404 / expired `NPM_TOKEN` / OIDC trusted-publishing attempts, 2026-11 → 2026-12-24): [references/versioning.md](references/versioning.md).

If the run fails and cannot be fixed promptly, fix on a new branch + PR — never push to `main`.

## Cross-references

- `skills/upstream-merge/SKILL.md` §5(f) version consistency, §5.5 PR flow, §2 proxy workaround.
- `.github/workflows/release.yml` — the tag-triggered GitHub Release pipeline.
- `references/versioning.md` — version scheme details, historical release table, npm-channel history.
- `README.md` — fork-owned version spots: "What this fork changes" line + both install tarball URLs + `### Prebuilt bundle` download comment/URL (all refreshed in Step 4).

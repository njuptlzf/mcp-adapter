# Untagged-upstream release gate

Referenced from `SKILL.md` §1.1. Read this when the proposed merge target is not
an upstream release tag (which, between upstream releases, is most of the time).

## Why the gate exists

Upstream `nicobailon/pi-mcp-adapter` keeps committing to `main` between tags, so
`upstream/main` is usually **ahead of the newest release**. Absorbing those
commits is legitimate — the fork's own version is
`<latest upstream release>-<fork-rev>` and an untagged range never moves that
base — but the decision to ship code upstream has not released belongs to the
fork owner, not to the merge drill. On 2026-12-22 the fork silently absorbed five
untagged follow-ups (#962–#966) under `7.0.1-0.0.2`; the merge was correct, the
decision was never put to the user. That is the failure this gate prevents.

## Inspect the target

```bash
git fetch upstream --tags                      # GnuTLS/proxy workarounds: SKILL.md §2
# 1. What base does the fork claim today?
node -e "console.log(require('./skills/upstream-merge/references/upstream-baselines.json').upstreamBaseline)"
#    → e.g. "v7.0.1+#f7a63f3 (untagged f7a63f3; absorbed by PR #48, squash 50a9703)"
# 2. Is the merge target exactly a release tag? (exit 128 + "No names found" → untagged)
git describe --tags --exact-match upstream/main
# 3. Newest upstream release tags, newest last
git ls-remote --refs --tags upstream | sed 's#.*refs/tags/##' | sort -V | tail -3
# 4. What the target range would add
git log --oneline --no-merges <current-baseline-commit>..upstream/main
```

## Decide

| Situation | Action |
|---|---|
| Target **is** the newest upstream release tag | Normal merge. The base moves to that tag; `release` bumps `<tag>-0.0.<n>`. |
| Target is untagged **and** the newest tag equals the fork's base (upstream released nothing since) | **Ask the user before merging.** Report the untagged commits with their PR titles and state plainly that the version base does not move. Merge only on explicit confirmation. Label the baseline `v<base>+#<sha>` and keep the package version at the last release. |
| Target is untagged but a **newer tag exists** beyond the fork's base | Prefer stopping at that tag. Trailing untagged commits, if wanted, are a second range under this same gate. |
| Fork is already at `upstream/main` | Nothing to merge. Report the tip and the baseline label; do not re-run the drill. |

## Rules

- Never invent a version bump for untagged commits (`vX+1` is a fabrication —
  §5.7 item 5).
- "There are commits to merge" is not authorization. The answer is per range, and
  a "yes" covers only the SHA range that was shown; a later fetch that extends the
  range needs a new ask.
- Put the answer where it survives: the merge commit body (or the PR body when the
  drill is skipped) records the user's decision and the range it covered.
- When the user declines, stop before `git merge` and leave the tree clean. Do not
  half-absorb a range, and do not re-pin the baseline for a range that was not
  absorbed.

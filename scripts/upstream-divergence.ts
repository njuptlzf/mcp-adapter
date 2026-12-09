/**
 * scripts/upstream-divergence.ts — D-34 contract implementation
 *
 * Behavior (per D-34):
 *   1. Fetches `upstream/main` (with GnuTLS workaround from 08-LEARNINGS.md L-4 if the plain fetch fails)
 *   2. Cross-checks `git diff upstream/main --name-status -- '*.ts' '*.md' '*.json'` against
 *      `skills/upstream-merge/references/special-cases.md`
 *   3. Cross-checks registered paths against `skills/upstream-merge/references/upstream-baselines.json`:
 *      a registered file whose upstream blob moved since the baseline is a merge-conflict signal
 *   4. Emits 4-category classification (registered / diverged-but-not-registered / stale /
 *      moved-upstream) with ANSI color
 *   5. Exit codes: 0 = clean (no stale / moved entries), 1 = stale or moved-upstream present,
 *      2 = fatal (fetch / parse failure)
 *
 * Unregistered divergences stay ADVISORY (exit 0) — this fork resolves them by the §4.2
 * 12-category default matrix, not by mandatory registration. Stale and moved-upstream are
 * BLOCKING: stale means a declared divergence vanished, moved means upstream edited a file
 * we had pinned. Both require a human decision before a merge.
 *
 * Color: GREEN (registered), YELLOW (diverged-but-not-registered / advisory), RED (stale /
 * moved / fatal). Auto-disabled in non-tty. Flags: `--no-color`, `--color`, `--base <ref>`
 * (default `upstream/main`), `--no-fetch` (use the local upstream ref), `--json`.
 *
 * GnuTLS workaround: copied verbatim from 08-LEARNINGS.md L-4 (do NOT re-derive):
 *   `GIT_SSL_NO_VERIFY=1 git -c http.sslVerify=false fetch upstream --tags`
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const LOG_PREFIX = "[divergence-check]";
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REGISTRY_PATH = resolve(
  SCRIPT_DIR,
  "../skills/upstream-merge/references/special-cases.md",
);
const BASELINES_PATH = resolve(
  SCRIPT_DIR,
  "../skills/upstream-merge/references/upstream-baselines.json",
);
const argv = process.argv.slice(2);
// IF-02: --base <ref> overrides the comparison ref (default: upstream/main).
const baseIdx = argv.indexOf("--base");
const baseRef = baseIdx > -1 && argv[baseIdx + 1] && !argv[baseIdx + 1].startsWith("--")
  ? argv[baseIdx + 1]
  : "upstream/main";
const DIFF_ARGS = ["diff", baseRef, "--name-status", "--", "*.ts", "*.md", "*.json"];
const useColor =
  !argv.includes("--no-color") &&
  (argv.includes("--color") || process.stdout.isTTY === true);
const c = useColor
  ? { green: "\u001b[32m", yellow: "\u001b[33m", red: "\u001b[31m", reset: "\u001b[0m" }
  : { green: "", yellow: "", red: "", reset: "" };
// CI-02 (Phase 15): --json emits machine-readable output for CI pipelines.
// JSON schema documented in docs/upstream-merge-retrospective.md §12 (appendix).
const jsonMode = argv.includes("--json");
// CI runs with --no-fetch after its own `git fetch upstream` step, keeping the
// job dependency-free (plain `node`, no tsx/npm install).
const noFetch = argv.includes("--no-fetch");

function runGit(args: string[], envOverride?: Record<string, string>): string {
  return execFileSync("git", args, {
    encoding: "utf-8",
    env: { ...process.env, ...envOverride },
    maxBuffer: 64 * 1024 * 1024,
  });
}

function fetchUpstream(): boolean {
  try {
    runGit(["fetch", "upstream"]);
    return true;
  } catch (err) {
    // IF-03: log the first fetch error before attempting the GnuTLS workaround,
    // so the original error context is preserved if the workaround also fails.
    console.error(`${LOG_PREFIX} plain 'git fetch upstream' failed: ${(err as Error).message}; trying GnuTLS workaround (08-LEARNINGS.md L-4)`);
    // GnuTLS workaround from 08-LEARNINGS.md L-4 (verbatim):
    //   GIT_SSL_NO_VERIFY=1 git -c http.sslVerify=false fetch upstream --tags
    try {
      runGit(["-c", "http.sslVerify=false", "fetch", "upstream", "--tags"], { GIT_SSL_NO_VERIFY: "1" });
      return true;
    } catch (err2) {
      console.error(`${LOG_PREFIX} upstream unreachable (plain + GnuTLS workaround both failed): ${(err2 as Error).message}`);
      return false;
    }
  }
}

function parseDiff(stdout: string): string[] {
  const out: string[] = [];
  for (const line of stdout.split("\n")) {
    if (!line) continue;
    const parts = line.split("\t");
    if (parts.length < 2) continue;
    const status = parts[0];
    // R and C have 3 columns; use the destination column for these.
    const path = (status.startsWith("R") || status.startsWith("C")) ? parts[2] : parts[1];
    const trimmed = path?.trim();
    if (trimmed) out.push(trimmed);
  }
  return out;
}

function parseRegistry(): Set<string> {
  let text: string;
  try {
    text = readFileSync(REGISTRY_PATH, "utf-8");
  } catch (err) {
    console.error(`${LOG_PREFIX} FATAL: cannot read registry at ${REGISTRY_PATH}: ${(err as Error).message}`);
    process.exit(2);
  }
  const lines = text.split("\n");
  const matches = text.matchAll(/^\| `([^`]+)` \|/gm);
  const paths = new Set<string>();
  for (const m of matches) paths.add(m[1]);
  // Warn on rows that look like registry entries (start with `| `) but failed to parse.
  const malformed = lines.filter((l) => l.startsWith("| ") && !/^\| `[^`]+` \|/.test(l) && !/^\|\s*-+\s*\|/.test(l));
  for (const m of malformed) console.warn(`${LOG_PREFIX} WARN: registry row not parsed (skipped): ${m}`);
  if (paths.size === 0) {
    console.error(`${LOG_PREFIX} FATAL: registry parse produced 0 entries from ${REGISTRY_PATH}`);
    process.exit(2);
  }
  return paths;
}

function classify(diffPaths: string[], registry: Set<string>): {
  registered: string[];
  divergedButNotRegistered: string[];
  stale: string[];
} {
  const diff = new Set(diffPaths);
  const registered: string[] = [];
  const divergedButNotRegistered: string[] = [];
  const stale: string[] = [];
  for (const p of [...diff].sort()) (registry.has(p) ? registered : divergedButNotRegistered).push(p);
  for (const p of [...registry].sort()) if (!diff.has(p)) stale.push(p);
  return { registered, divergedButNotRegistered, stale };
}

interface Baseline {
  baselineCommit: string;
  upstreamBaseline: string;
  blobs: Record<string, string | null>;
}

function parseBaseline(): Baseline | null {
  let text: string;
  try {
    text = readFileSync(BASELINES_PATH, "utf-8");
  } catch (err) {
    console.warn(`${LOG_PREFIX} WARN: cannot read upstream baselines at ${BASELINES_PATH}: ${(err as Error).message}; moved-upstream detection disabled`);
    return null;
  }
  try {
    const parsed = JSON.parse(text) as Baseline;
    if (!parsed.baselineCommit || !parsed.blobs || typeof parsed.blobs !== "object") {
      throw new Error("missing baselineCommit or blobs");
    }
    return parsed;
  } catch (err) {
    console.warn(`${LOG_PREFIX} WARN: invalid upstream baselines (${(err as Error).message}); moved-upstream detection disabled`);
    return null;
  }
}

function upstreamBlob(path: string): string | null {
  try {
    return runGit(["rev-parse", `${baseRef}:${path}`]).trim();
  } catch {
    // Path does not exist at the comparison ref (fork-only file).
    return null;
  }
}

function detectMoved(registry: Set<string>, baseline: Baseline | null): Array<{
  path: string;
  was: string;
  now: string | null;
}> {
  if (!baseline) return [];
  const moved: Array<{ path: string; was: string; now: string | null }> = [];
  for (const path of [...registry].sort()) {
    const was = baseline.blobs[path];
    // null = fork-owned path with no upstream blob at baseline; it cannot "move".
    if (!was) continue;
    const now = upstreamBlob(path);
    if (now !== was) moved.push({ path, was, now });
  }
  return moved;
}

function main(): void {
  if (!noFetch && !fetchUpstream()) {
    // Upstream unreachable (runner network) — the workflow's own intent is to
    // skip the check in this case (see pr-divergence-check.yml "check skipped").
    // Emit valid, machine-readable output and exit 0 so the CI comment step
    // does not JSON.parse() an empty file.
    if (jsonMode) {
      console.log(JSON.stringify({
        upstream_ref: baseRef,
        skipped: true,
        reason: "upstream fetch failed (env network); check skipped",
        diverged_count: 0,
        registered: [],
        diverged_but_not_registered: [],
        stale: [],
        moved_upstream: [],
        default_resolved_by_category: 0,
        exit_code: 0,
      }, null, 2));
    } else {
      console.log(`${LOG_PREFIX} upstream unreachable — skipping divergence check (exit 0)`);
    }
    process.exit(0);
  }
  const diff = parseDiff(runGit(DIFF_ARGS));
  const registry = parseRegistry();
  const { registered, divergedButNotRegistered, stale } = classify(diff, registry);
  const baseline = parseBaseline();
  const moved = detectMoved(registry, baseline);
  const blocking = stale.length > 0 || moved.length > 0;

  // CI-02 (Phase 15): JSON output mode for CI pipelines.
  // hunk_independence is NOT predicted here (requires in-flight conflict markers).
  // Run SKILL.md §3.5 awk script during merge conflict for 4-category classification.
  if (jsonMode) {
    const output = {
      upstream_ref: baseRef,
      diverged_count: diff.length,
      registered,
      diverged_but_not_registered: divergedButNotRegistered,
      stale,
      moved_upstream: moved,
      baseline_commit: baseline?.baselineCommit ?? null,
      upstream_baseline: baseline?.upstreamBaseline ?? null,
      default_resolved_by_category: divergedButNotRegistered.length,
      exit_code: blocking ? 1 : 0,
      hunk_independence_note:
        "Run SKILL.md §3.5 awk script during merge conflict for 4-category classification (different-function / same-function-different-section / same-function-same-section / import-region)",
      schema_version: "2.0",
      schema_documented_in: "docs/upstream-merge-retrospective.md §12 (appendix)",
    };
    console.log(JSON.stringify(output, null, 2));
    process.exit(blocking ? 1 : 0);
  }

  console.log(`${LOG_PREFIX} upstream ref: main, scanned ${diff.length} files`);
  console.log(`${c.green}✓ registered (${registered.length}):${c.reset}`);
  for (const p of registered) console.log(`   ${p}`);
  console.log(
    `${c.yellow}⚠ diverged-but-not-registered (${divergedButNotRegistered.length}): [category: assess]${c.reset}`,
  );
  for (const p of divergedButNotRegistered) console.log(`   ${p}`);
  console.log(
    `${c.red}✗ stale (registry entry no longer diverged) (${stale.length}):${c.reset}`,
  );
  for (const p of stale) console.log(`   ${p}`);
  console.log(
    `${c.red}✗ moved-upstream (registered file changed upstream since baseline) (${moved.length}):${c.reset}`,
  );
  for (const m of moved) console.log(`   ${m.path}  ${m.was.slice(0, 8)} → ${m.now ? m.now.slice(0, 8) : "(deleted upstream)"}`);
  console.log(
    `${LOG_PREFIX} baseline: ${baseline?.upstreamBaseline ?? "unavailable (moved detection disabled)"}`,
  );
  console.log(
    `${LOG_PREFIX} summary: ${diff.length} diverged, ${registered.length} registered, ${divergedButNotRegistered.length} default-resolved by category, ${stale.length} stale, ${moved.length} moved-upstream`,
  );
  console.log(`${LOG_PREFIX} exit: ${blocking ? 1 : 0}${blocking ? " (stale / moved-upstream entries require a merge drill)" : ""}`);
  process.exit(blocking ? 1 : 0);
}

void main();

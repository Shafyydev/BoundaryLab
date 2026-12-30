#!/usr/bin/env node
/**
 * BoundaryLab benchmark runner.
 * Node.js built-ins only — no external dependencies.
 *
 * Runs all three built-in demo scenarios (account-switch, delayed-response,
 * permission-downgrade) in both clean and leaky variants, 10 times each,
 * sequentially with fresh browser sessions per run.
 *
 * Outputs:
 *   benchmark-results.json   machine-readable results
 *   docs/benchmarks.md       human-readable report
 */

import { execFile } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { platform, release, cpus, totalmem } from "node:os";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const CLI = resolve(ROOT, "dist", "cli", "index.js");
const REPS = 10;
const RUN_TIMEOUT_MS = 90_000; // generous per-run ceiling

const SCENARIOS = [
  { scenario: "account-switch",      clean: { verdict: "PASS", exit: 0 }, leaky: { verdict: "FAIL", exit: 1 } },
  { scenario: "delayed-response",    clean: { verdict: "PASS", exit: 0 }, leaky: { verdict: "FAIL", exit: 1 } },
  { scenario: "permission-downgrade",clean: { verdict: "PASS", exit: 0 }, leaky: { verdict: "FAIL", exit: 1 } },
];

// ---------------------------------------------------------------------------
// Environment snapshot
// ---------------------------------------------------------------------------
function getEnvironment() {
  const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
  let playwrightVersion = "unknown";
  try {
    const pwPkg = JSON.parse(readFileSync(
      resolve(ROOT, "node_modules", "playwright", "package.json"), "utf8"
    ));
    playwrightVersion = pwPkg.version ?? "unknown";
  } catch { /* ok */ }

  let gitCommit = "unknown";
  try {
    gitCommit = execFileSync("git", ["rev-parse", "--short", "HEAD"],
      { cwd: ROOT, encoding: "utf8", timeout: 5000 }).trim();
  } catch { /* ok */ }

  const cpu = cpus();
  return {
    os: `${platform()} ${release()}`,
    cpuModel: cpu[0]?.model ?? "unknown",
    cpuCount: cpu.length,
    memoryGb: (totalmem() / 1024 ** 3).toFixed(1),
    nodeVersion: process.version,
    playwrightVersion,
    boundaryLabVersion: pkg.version,
    gitCommit,
    benchmarkDate: new Date().toISOString(),
    repetitionsPerVariant: REPS,
  };
}

// execFile in sync variant — only used for git above
import { execFileSync } from "node:child_process";

// ---------------------------------------------------------------------------
// Single run
// ---------------------------------------------------------------------------
function runOnce(scenario, variant, expectedVerdict, expectedExit) {
  return new Promise((resolve) => {
    const wallStart = Date.now();

    const child = execFile(
      "node",
      [CLI, "demo", "--scenario", scenario, "--variant", variant, "--format", "json"],
      { timeout: RUN_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, cwd: ROOT },
      (err, stdout, _stderr) => {
        const wallMs = Date.now() - wallStart;
        const actualExit = err?.code != null ? err.code : 0;
        // execFile sets err for non-zero exit too; stdout may still be valid
        let report = null;
        let parseError = null;
        try {
          if (stdout.trim()) report = JSON.parse(stdout);
        } catch (e) {
          parseError = String(e);
        }

        const timedOut = err?.killed === true;
        const engineDurationMs = report?.durationMs ?? null;
        const observedVerdict = report?.verdict ?? null;
        const violationCount = report?.violations?.length ?? null;

        // Evidence linkage validity: every evidenceId referenced by a
        // violation must appear in the evidence array.
        let evidenceLinkageValid = null;
        if (report) {
          const evidenceIds = new Set((report.evidence ?? []).map(e => e.id));
          const violationRefs = (report.violations ?? []).map(v => v.evidenceId);
          evidenceLinkageValid = violationRefs.every(id => evidenceIds.has(id));
        }

        const verdictMatch = observedVerdict === expectedVerdict;
        const exitMatch = actualExit === expectedExit;

        resolve({
          scenario,
          variant,
          expectedVerdict,
          observedVerdict,
          verdictMatch,
          expectedExit,
          actualExit,
          exitMatch,
          engineDurationMs,
          wallMs,
          violationCount,
          evidenceLinkageValid,
          timedOut,
          parseError,
          unexpectedError: timedOut || parseError != null || (!verdictMatch) || (!exitMatch),
        });
      }
    );

    // Ensure the child is killed if something goes wrong (belt-and-suspenders)
    setTimeout(() => {
      try { child.kill(); } catch { /* already exited */ }
    }, RUN_TIMEOUT_MS + 1000);
  });
}

// ---------------------------------------------------------------------------
// Statistics helpers
// ---------------------------------------------------------------------------
function stats(values) {
  if (values.length === 0) return { min: null, median: null, mean: null, max: null };
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  return {
    min: sorted[0],
    median: n % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid],
    mean: Math.round(values.reduce((s, v) => s + v, 0) / n),
    max: sorted[n - 1],
  };
}

function summarise(runs) {
  const total = runs.length;
  const verdictMatches = runs.filter(r => r.verdictMatch).length;
  const exitMatches = runs.filter(r => r.exitMatch).length;
  const unexpectedErrors = runs.filter(r => r.unexpectedError).length;
  const wallTimes = runs.map(r => r.wallMs).filter(v => v != null);
  const engineTimes = runs.map(r => r.engineDurationMs).filter(v => v != null);
  return {
    total,
    verdictAgreementRate: verdictMatches / total,
    exitCodeAgreementRate: exitMatches / total,
    unexpectedErrorCount: unexpectedErrors,
    wallMs: stats(wallTimes),
    engineMs: stats(engineTimes),
  };
}

// ---------------------------------------------------------------------------
// Markdown generation
// ---------------------------------------------------------------------------
function ms(v) { return v == null ? "—" : `${v} ms`; }
function pct(v) { return v == null ? "—" : `${(v * 100).toFixed(0)}%`; }

function buildMarkdown(env, results, perScenario) {
  const lines = [];
  lines.push("# BoundaryLab Benchmark Results");
  lines.push("");
  lines.push("## Benchmark Environment");
  lines.push("");
  lines.push(`| Field | Value |`);
  lines.push(`|---|---|`);
  lines.push(`| OS | ${env.os} |`);
  lines.push(`| CPU | ${env.cpuModel} (${env.cpuCount} logical cores) |`);
  lines.push(`| Memory | ${env.memoryGb} GB |`);
  lines.push(`| Node.js | ${env.nodeVersion} |`);
  lines.push(`| Playwright | ${env.playwrightVersion} |`);
  lines.push(`| BoundaryLab version | ${env.boundaryLabVersion} |`);
  lines.push(`| Git commit | \`${env.gitCommit}\` |`);
  lines.push(`| Date | ${env.benchmarkDate} |`);
  lines.push(`| Repetitions per variant | ${env.repetitionsPerVariant} |`);
  lines.push(`| Total runs | ${results.length} |`);
  lines.push("");

  lines.push("## Results Summary");
  lines.push("");
  lines.push("### Per-scenario, per-variant");
  lines.push("");
  lines.push("| Scenario | Variant | Verdict agree | Exit agree | Unexpected errors | Wall min | Wall median | Wall mean | Wall max |");
  lines.push("|---|---|---|---|---|---|---|---|---|");

  for (const [key, s] of Object.entries(perScenario)) {
    const [scenario, variant] = key.split("/");
    lines.push(
      `| ${scenario} | ${variant} | ${pct(s.verdictAgreementRate)} | ${pct(s.exitCodeAgreementRate)} | ${s.unexpectedErrorCount} | ${ms(s.wallMs.min)} | ${ms(s.wallMs.median)} | ${ms(s.wallMs.mean)} | ${ms(s.wallMs.max)} |`
    );
  }
  lines.push("");

  lines.push("### Engine-reported duration (ms)");
  lines.push("");
  lines.push("| Scenario | Variant | Min | Median | Mean | Max |");
  lines.push("|---|---|---|---|---|---|");
  for (const [key, s] of Object.entries(perScenario)) {
    const [scenario, variant] = key.split("/");
    lines.push(
      `| ${scenario} | ${variant} | ${ms(s.engineMs.min)} | ${ms(s.engineMs.median)} | ${ms(s.engineMs.mean)} | ${ms(s.engineMs.max)} |`
    );
  }
  lines.push("");

  lines.push("## Per-Run Detail");
  lines.push("");
  lines.push("| # | Scenario | Variant | Expected | Observed | Exit exp | Exit obs | Wall ms | Engine ms | Violations | Evidence OK | Error |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|");
  results.forEach((r, i) => {
    const errFlag = r.timedOut ? "TIMEOUT" : r.parseError ? "PARSE_ERR" : (!r.verdictMatch || !r.exitMatch) ? "MISMATCH" : "";
    lines.push(
      `| ${i + 1} | ${r.scenario} | ${r.variant} | ${r.expectedVerdict} | ${r.observedVerdict ?? "—"} | ${r.expectedExit} | ${r.actualExit} | ${r.wallMs} | ${r.engineDurationMs ?? "—"} | ${r.violationCount ?? "—"} | ${r.evidenceLinkageValid == null ? "—" : r.evidenceLinkageValid ? "✓" : "✗"} | ${errFlag} |`
    );
  });
  lines.push("");

  lines.push("## Reproduction Instructions");
  lines.push("");
  lines.push("```");
  lines.push("# Install dependencies and build");
  lines.push("npm ci");
  lines.push("npx playwright install --with-deps chromium");
  lines.push("npm run build");
  lines.push("");
  lines.push("# Run the benchmark");
  lines.push("npm run benchmark");
  lines.push("```");
  lines.push("");
  lines.push("Results are written to `benchmark-results.json` and `docs/benchmarks.md`.");
  lines.push("");

  lines.push("## Limitations and Scope");
  lines.push("");
  lines.push("These benchmarks measure BoundaryLab's behaviour against its **built-in");
  lines.push("controlled fixtures** — synthetic Node.js HTTP servers whose regression");
  lines.push("behaviour is deterministic and fully known in advance. They measure:");
  lines.push("");
  lines.push("- **Engine correctness**: does the scenario consistently report PASS for");
  lines.push("  the clean fixture and FAIL for the leaky fixture?");
  lines.push("- **Execution reliability**: are there unexpected errors or timeouts?");
  lines.push("- **Performance**: wall-clock and engine-reported durations on this hardware.");
  lines.push("");
  lines.push("They do **not** measure or imply:");
  lines.push("");
  lines.push("- Detection accuracy against arbitrary real-world applications.");
  lines.push("- False-positive or false-negative rates on production systems.");
  lines.push("- Performance on systems with different hardware, OS, or network conditions.");
  lines.push("- Behaviour under concurrent load (runs are sequential).");
  lines.push("");
  lines.push("The Microblog independent validation (see `examples/microblog/README.md`)");
  lines.push("is a separate case study against a real application running locally. Its");
  lines.push("results are intentionally kept separate from these controlled-fixture results.");

  return lines.join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  const env = getEnvironment();
  const totalRuns = SCENARIOS.length * 2 * REPS;
  console.log(`BoundaryLab Benchmark — ${env.boundaryLabVersion} @ ${env.gitCommit}`);
  console.log(`${env.os} | Node ${env.nodeVersion} | Playwright ${env.playwrightVersion}`);
  console.log(`Running ${totalRuns} sequential runs (${SCENARIOS.length} scenarios × 2 variants × ${REPS} reps)\n`);

  const results = [];
  let runNumber = 0;

  for (const { scenario, clean, leaky } of SCENARIOS) {
    for (const [variant, expected] of [["clean", clean], ["leaky", leaky]]) {
      for (let rep = 1; rep <= REPS; rep++) {
        runNumber++;
        process.stdout.write(
          `[${String(runNumber).padStart(2)}/${totalRuns}] ${scenario}/${variant} rep=${rep} ... `
        );
        const run = await runOnce(scenario, variant, expected.verdict, expected.exit);
        const status = run.verdictMatch && run.exitMatch && !run.timedOut && !run.parseError
          ? "ok"
          : "FAIL";
        console.log(
          `${status}  wall=${run.wallMs}ms  engine=${run.engineDurationMs ?? "?"}ms  ` +
          `verdict=${run.observedVerdict ?? "?"}  exit=${run.actualExit}` +
          (run.timedOut ? "  [TIMEOUT]" : "") +
          (run.parseError ? `  [PARSE_ERR: ${run.parseError}]` : "")
        );
        results.push(run);
      }
    }
  }

  // Build per-scenario stats
  const perScenario = {};
  for (const { scenario } of SCENARIOS) {
    for (const variant of ["clean", "leaky"]) {
      const key = `${scenario}/${variant}`;
      perScenario[key] = summarise(results.filter(r => r.scenario === scenario && r.variant === variant));
    }
  }

  // Overall
  const overall = summarise(results);

  console.log("\n--- Summary ---");
  for (const [key, s] of Object.entries(perScenario)) {
    console.log(
      `${key.padEnd(36)}  verdict=${pct(s.verdictAgreementRate)}  exit=${pct(s.exitCodeAgreementRate)}  ` +
      `errors=${s.unexpectedErrorCount}  wall_med=${ms(s.wallMs.median)}`
    );
  }
  console.log(`\nOverall: verdict_agree=${pct(overall.verdictAgreementRate)}  ` +
    `exit_agree=${pct(overall.exitCodeAgreementRate)}  ` +
    `unexpected_errors=${overall.unexpectedErrorCount}/${totalRuns}`);

  // Write JSON
  const jsonPath = resolve(ROOT, "benchmark-results.json");
  writeFileSync(jsonPath, JSON.stringify({ environment: env, perScenario, overall, runs: results }, null, 2));
  console.log(`\nJSON  → ${jsonPath}`);

  // Write markdown
  mkdirSync(resolve(ROOT, "docs"), { recursive: true });
  const mdPath = resolve(ROOT, "docs", "benchmarks.md");
  writeFileSync(mdPath, buildMarkdown(env, results, perScenario));
  console.log(`MD    → ${mdPath}`);
}

main().catch(err => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});

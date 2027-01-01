import type { BoundaryLabReport, ReportStep, ReportViolation, ReportEvidence, ReportDiagnostic } from "./types.js";

/** Escape every dynamic value before inserting into HTML. */
function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Sanitise a string to a safe HTML id fragment (no prefix). */
function sanitizeFragment(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "item";
}

/**
 * Build a collision-free, deterministic map from evidenceId → HTML anchor id.
 * When two distinct IDs sanitize to the same fragment, the second gets a numeric
 * suffix (-2, -3, …) so anchors never collide.
 * Also returns the set of IDs that appear more than once in the evidence array
 * (for ambiguous-reference detection).
 */
function buildAnchorContext(evidence: readonly ReportEvidence[]): {
  anchorMap: Map<string, string>;
  duplicateIds: Set<string>;
} {
  // Count raw ID occurrences to detect ambiguous IDs.
  const idCount = new Map<string, number>();
  for (const e of evidence) {
    idCount.set(e.id, (idCount.get(e.id) ?? 0) + 1);
  }
  const duplicateIds = new Set<string>([...idCount.entries()].filter(([, c]) => c > 1).map(([id]) => id));

  // Assign unique anchors in order, disambiguating sanitized collisions.
  const anchorMap = new Map<string, string>();
  const usedFragments = new Map<string, number>();
  for (const e of evidence) {
    if (anchorMap.has(e.id)) continue; // skip subsequent occurrences of duplicate IDs
    const base = "ev-" + sanitizeFragment(e.id);
    const count = usedFragments.get(base) ?? 0;
    usedFragments.set(base, count + 1);
    anchorMap.set(e.id, count === 0 ? base : `${base}-${count + 1}`);
  }

  return { anchorMap, duplicateIds };
}

function verdictClass(verdict: string): string {
  if (verdict === "PASS") return "pass";
  if (verdict === "FAIL") return "fail";
  return "error";
}

function stepIcon(status: "ok" | "fail" | "error" | "skip"): string {
  if (status === "ok") return "✓";
  if (status === "fail") return "✗";
  if (status === "skip") return "−";
  return "!";
}

function stepClass(status: "ok" | "fail" | "error" | "skip"): string {
  if (status === "ok") return "step-ok";
  if (status === "fail") return "step-fail";
  if (status === "skip") return "step-skip";
  return "step-error";
}

function renderStep(s: ReportStep): string {
  const cls = stepClass(s.status);
  const icon = stepIcon(s.status);
  const detail = s.detail !== undefined
    ? `<span class="step-detail">${esc(s.detail)}</span>`
    : "";
  return `
      <div class="step ${cls}">
        <span class="step-icon">${icon}</span>
        <span class="step-name">${esc(s.name)}</span>
        ${detail}
      </div>`;
}

function renderViolation(
  v: ReportViolation,
  index: number,
  anchorMap: Map<string, string>,
  duplicateIds: Set<string>
): string {
  let evidenceLinkHtml: string;
  if (!anchorMap.has(v.evidenceId)) {
    evidenceLinkHtml = `<span class="ev-missing">&#9888; Evidence not found: ${esc(v.evidenceId)}</span>`;
  } else if (duplicateIds.has(v.evidenceId)) {
    evidenceLinkHtml = `<span class="ev-ambiguous">&#9888; Ambiguous evidence (multiple items): ${esc(v.evidenceId)}</span>`;
  } else {
    const anchor = anchorMap.get(v.evidenceId) as string;
    evidenceLinkHtml = `<a href="#${esc(anchor)}" class="ev-link">${esc(v.evidenceId)}</a>`;
  }

  return `
      <div class="violation-card">
        <div class="violation-header">
          <span class="violation-index">#${index + 1}</span>
          <span class="violation-kind">${esc(v.kind)}</span>
          <span class="severity severity-${esc(v.severity.toLowerCase())}">${esc(v.severity.toUpperCase())}</span>
        </div>
        <p class="violation-message">${esc(v.message)}</p>
        <div class="violation-link">Evidence: ${evidenceLinkHtml}</div>
      </div>`;
}

function renderEvidence(e: ReportEvidence, anchorMap: Map<string, string>): string {
  const anchor = anchorMap.get(e.id) ?? ("ev-" + sanitizeFragment(e.id));
  return `
      <div class="evidence-item" id="${esc(anchor)}">
        <div class="evidence-header">
          <span class="evidence-id">${esc(e.id)}</span>
          <span class="evidence-kind">${esc(e.kind)}</span>
        </div>
        <div class="evidence-label">${esc(e.label)}</div>
        <pre class="evidence-value">${esc(e.value)}</pre>
      </div>`;
}

function renderDiagnostic(d: ReportDiagnostic, index: number): string {
  const detail = d.detail !== undefined
    ? `<pre class="diag-detail">${esc(d.detail)}</pre>`
    : "";
  return `
      <div class="diag-item">
        <span class="diag-index">${index + 1}</span>
        <div class="diag-body">
          <span class="diag-name">${esc(d.name)}</span>
          ${detail}
        </div>
      </div>`;
}

const CSS = `
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  :root {
    --bg:          #0f1117;
    --surface:     #1a1d27;
    --surface2:    #242836;
    --border:      #2d3348;
    --text:        #e8eaf0;
    --text-sec:    #8b92a8;
    --pass:        #22c55e;
    --pass-bg:     #052e16;
    --fail:        #ef4444;
    --fail-bg:     #2d0a0a;
    --error:       #f97316;
    --error-bg:    #2a1500;
    --warn:        #f59e0b;
    --accent:      #60a5fa;
    --mono:        "SF Mono", "Cascadia Code", Consolas, "Courier New", monospace;
    --sans:        -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, Roboto, sans-serif;
    --radius:      6px;
    --radius-lg:   10px;
  }

  html { font-size: 16px; }
  body {
    background: var(--bg);
    color: var(--text);
    font-family: var(--sans);
    line-height: 1.6;
    min-height: 100vh;
  }

  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }

  .container { max-width: 900px; margin: 0 auto; padding: 0 1.25rem; }

  /* ── Header ───────────────────────────────────────── */
  .header {
    padding: 2rem 0 1.5rem;
    border-bottom: 3px solid var(--border);
    margin-bottom: 2rem;
  }
  .header.pass  { border-bottom-color: var(--pass); }
  .header.fail  { border-bottom-color: var(--fail); }
  .header.error { border-bottom-color: var(--error); }

  .header-top {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 0.75rem;
  }
  .tool-name { font-size: 0.8rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-sec); }
  .tool-version { font-size: 0.75rem; color: var(--text-sec); background: var(--surface2); padding: 0.1rem 0.4rem; border-radius: var(--radius); }

  .scenario-name { font-size: 1.75rem; font-weight: 700; margin-bottom: 0.6rem; }

  .verdict-badge {
    display: inline-block;
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    padding: 0.3rem 1rem;
    border-radius: var(--radius);
    margin-bottom: 1rem;
  }
  .verdict-badge.pass  { background: var(--pass-bg);  color: var(--pass);  border: 1px solid var(--pass); }
  .verdict-badge.fail  { background: var(--fail-bg);  color: var(--fail);  border: 1px solid var(--fail); }
  .verdict-badge.error { background: var(--error-bg); color: var(--error); border: 1px solid var(--error); }

  .meta-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 0.4rem 1.5rem;
  }
  .meta-item { font-size: 0.82rem; color: var(--text-sec); }
  .meta-item strong { color: var(--text); }

  /* ── Section ──────────────────────────────────────── */
  .section { margin-bottom: 2.5rem; }
  .section-title {
    font-size: 1rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--text-sec);
    border-bottom: 1px solid var(--border);
    padding-bottom: 0.4rem;
    margin-bottom: 1rem;
  }

  /* ── Violations ───────────────────────────────────── */
  .violation-card {
    background: var(--fail-bg);
    border: 1px solid #5a1515;
    border-radius: var(--radius-lg);
    padding: 1rem 1.25rem;
    margin-bottom: 0.75rem;
  }
  .violation-header { display: flex; align-items: center; gap: 0.6rem; margin-bottom: 0.5rem; flex-wrap: wrap; }
  .violation-index { font-size: 0.75rem; color: var(--text-sec); }
  .violation-kind {
    font-size: 0.75rem; font-weight: 600; font-family: var(--mono);
    background: var(--surface2); padding: 0.1rem 0.4rem; border-radius: var(--radius); color: var(--warn);
  }
  .severity {
    font-size: 0.7rem; font-weight: 800; letter-spacing: 0.06em;
    padding: 0.1rem 0.4rem; border-radius: var(--radius);
  }
  .severity-critical { background: #7f1d1d; color: #fca5a5; }
  .severity-high     { background: #7c2d12; color: #fdba74; }
  .severity-medium   { background: #78350f; color: #fcd34d; }
  .severity-low      { background: #1e3a5f; color: #93c5fd; }

  .violation-message { font-size: 0.95rem; margin-bottom: 0.5rem; }
  .violation-link { font-size: 0.82rem; color: var(--text-sec); }
  .ev-link { font-family: var(--mono); font-size: 0.82rem; }
  .ev-missing   { font-family: var(--mono); font-size: 0.82rem; color: var(--error); }
  .ev-ambiguous { font-family: var(--mono); font-size: 0.82rem; color: var(--warn); }

  /* ── Steps ────────────────────────────────────────── */
  .steps-list { display: flex; flex-direction: column; gap: 0.3rem; }
  .step {
    display: flex; align-items: baseline; gap: 0.6rem;
    padding: 0.45rem 0.75rem;
    border-radius: var(--radius);
    font-size: 0.9rem;
    background: var(--surface);
  }
  .step-ok    { border-left: 3px solid var(--pass); }
  .step-fail  { border-left: 3px solid var(--fail); background: #1a0a0a; }
  .step-error { border-left: 3px solid var(--error); background: #1a0d00; }
  .step-skip  { border-left: 3px solid #555; opacity: 0.75; }

  .step-icon { font-size: 0.85rem; min-width: 1rem; text-align: center; }
  .step-ok    .step-icon { color: var(--pass); }
  .step-fail  .step-icon { color: var(--fail); }
  .step-error .step-icon { color: var(--error); }
  .step-skip  .step-icon { color: #888; }

  .step-name { font-family: var(--mono); font-size: 0.82rem; color: var(--text); flex-shrink: 0; }
  .step-detail { font-size: 0.82rem; color: var(--text-sec); margin-left: auto; text-align: right; word-break: break-word; }

  /* ── Evidence ─────────────────────────────────────── */
  .evidence-item {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1rem 1.25rem;
    margin-bottom: 0.75rem;
    scroll-margin-top: 1rem;
  }
  .evidence-header { display: flex; align-items: center; gap: 0.6rem; margin-bottom: 0.4rem; flex-wrap: wrap; }
  .evidence-id { font-family: var(--mono); font-size: 0.82rem; color: var(--accent); font-weight: 600; }
  .evidence-kind {
    font-size: 0.7rem; font-weight: 600;
    background: var(--surface2); padding: 0.1rem 0.4rem;
    border-radius: var(--radius); color: var(--text-sec);
  }
  .evidence-label { font-size: 0.85rem; color: var(--text-sec); margin-bottom: 0.5rem; }
  .evidence-value {
    font-family: var(--mono); font-size: 0.82rem; color: var(--text);
    background: var(--surface2); border: 1px solid var(--border);
    border-radius: var(--radius); padding: 0.5rem 0.75rem;
    white-space: pre-wrap; word-break: break-all; overflow-wrap: anywhere;
    max-height: 10rem; overflow-y: auto;
  }

  /* ── Diagnostics ──────────────────────────────────── */
  .diag-item {
    display: flex; gap: 0.75rem; align-items: flex-start;
    background: var(--error-bg); border: 1px solid #5a2500;
    border-radius: var(--radius); padding: 0.75rem 1rem;
    margin-bottom: 0.5rem;
  }
  .diag-index { font-size: 0.75rem; color: var(--text-sec); padding-top: 0.1rem; }
  .diag-body { flex: 1; }
  .diag-name { font-family: var(--mono); font-size: 0.82rem; color: var(--error); font-weight: 600; }
  .diag-detail {
    font-family: var(--mono); font-size: 0.8rem; color: var(--text-sec);
    margin-top: 0.3rem; white-space: pre-wrap; word-break: break-all;
  }

  /* ── Summary box ──────────────────────────────────── */
  .summary-box {
    display: flex; gap: 1.5rem; flex-wrap: wrap;
    background: var(--surface); border: 1px solid var(--border);
    border-radius: var(--radius-lg); padding: 1rem 1.25rem;
    margin-bottom: 1.5rem;
  }
  .summary-stat { text-align: center; }
  .summary-stat-num { font-size: 1.75rem; font-weight: 800; line-height: 1; }
  .summary-stat-label { font-size: 0.75rem; color: var(--text-sec); margin-top: 0.2rem; text-transform: uppercase; letter-spacing: 0.05em; }
  .num-violations { color: var(--fail); }
  .num-steps-pass { color: var(--pass); }
  .num-steps-fail { color: var(--fail); }
  .num-evidence   { color: var(--accent); }

  /* ── Empty state ──────────────────────────────────── */
  .empty { color: var(--text-sec); font-size: 0.9rem; font-style: italic; padding: 0.5rem 0; }

  /* ── Footer ───────────────────────────────────────── */
  footer {
    border-top: 1px solid var(--border); padding: 1.25rem 0;
    margin-top: 3rem; color: var(--text-sec); font-size: 0.8rem;
  }
  .footer-inner { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem; }

  @media (max-width: 600px) {
    .scenario-name { font-size: 1.3rem; }
    .step-detail { text-align: left; margin-left: 0; }
    .summary-box { gap: 1rem; }
  }
`;

/**
 * Render a BoundaryLabReport as a standalone HTML string.
 * All dynamic values are HTML-escaped. No external resources.
 * Safe for saving to disk and opening in any browser.
 */
export function renderHtml(report: BoundaryLabReport): string {
  const vc = verdictClass(report.verdict);
  const stepsOk = report.steps.filter((s) => s.status === "ok").length;
  const stepsFail = report.steps.filter((s) => s.status !== "ok").length;

  const { anchorMap, duplicateIds } = buildAnchorContext(report.evidence);

  const violationsHtml = report.violations.length > 0
    ? report.violations.map((v, i) => renderViolation(v, i, anchorMap, duplicateIds)).join("")
    : `<p class="empty">No violations detected.</p>`;

  const stepsHtml = report.steps.length > 0
    ? `<div class="steps-list">${report.steps.map(renderStep).join("")}</div>`
    : `<p class="empty">No execution steps recorded.</p>`;

  const evidenceHtml = report.evidence.length > 0
    ? report.evidence.map((e) => renderEvidence(e, anchorMap)).join("")
    : `<p class="empty">No evidence collected.</p>`;

  const diagnosticsSection = report.diagnostics.length > 0
    ? `
    <section class="section">
      <h2 class="section-title">Engine Diagnostics</h2>
      ${report.diagnostics.map(renderDiagnostic).join("")}
    </section>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>BoundaryLab — ${esc(report.scenarioName)} — ${esc(report.verdict)}</title>
  <style>${CSS}</style>
</head>
<body>

<header class="header ${vc}">
  <div class="container">
    <div class="header-top">
      <span class="tool-name">BoundaryLab</span>
      <span class="tool-version">v${esc(report.boundaryLabVersion)}</span>
    </div>
    <h1 class="scenario-name">${esc(report.scenarioName)}</h1>
    <div class="verdict-badge ${vc}">${esc(report.verdict)}</div>
    <div class="meta-grid">
      <div class="meta-item"><strong>Scenario</strong> ${esc(report.scenarioId)}</div>
      <div class="meta-item"><strong>Variant</strong> ${esc(report.variant)}</div>
      <div class="meta-item"><strong>Duration</strong> ${esc(String(report.durationMs))}ms</div>
      <div class="meta-item"><strong>Generated</strong> ${esc(report.generatedAt)}</div>
      <div class="meta-item"><strong>Run ID</strong> ${esc(report.runId)}</div>
      <div class="meta-item"><strong>Schema</strong> v${esc(report.schemaVersion)}</div>
    </div>
  </div>
</header>

<main class="container">

  <div class="summary-box">
    <div class="summary-stat">
      <div class="summary-stat-num num-violations">${esc(String(report.violations.length))}</div>
      <div class="summary-stat-label">Violations</div>
    </div>
    <div class="summary-stat">
      <div class="summary-stat-num num-steps-pass">${esc(String(stepsOk))}</div>
      <div class="summary-stat-label">Steps Passed</div>
    </div>
    <div class="summary-stat">
      <div class="summary-stat-num num-steps-fail">${esc(String(stepsFail))}</div>
      <div class="summary-stat-label">Steps Failed</div>
    </div>
    <div class="summary-stat">
      <div class="summary-stat-num num-evidence">${esc(String(report.evidence.length))}</div>
      <div class="summary-stat-label">Evidence Items</div>
    </div>
  </div>

  <section class="section">
    <h2 class="section-title">Violations</h2>
    ${violationsHtml}
  </section>

  <section class="section">
    <h2 class="section-title">Execution Timeline</h2>
    ${stepsHtml}
  </section>

  <section class="section">
    <h2 class="section-title">Evidence</h2>
    ${evidenceHtml}
  </section>
  ${diagnosticsSection}
</main>

<footer>
  <div class="container">
    <div class="footer-inner">
      <span>BoundaryLab v${esc(report.boundaryLabVersion)} — schema v${esc(report.schemaVersion)}</span>
      <span>Run ${esc(report.runId)}</span>
    </div>
  </div>
</footer>

</body>
</html>`;
}

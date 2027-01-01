# BoundaryLab

![CI](https://github.com/Shafyydev/BoundaryLab/actions/workflows/ci.yml/badge.svg)

**Verification engine for data isolation, authorization, and synchronization failures during application lifecycle transitions.**

BoundaryLab instruments a real browser session through Playwright, drives your application through a defined lifecycle transition (account switch, permission change, delayed response), then checks whether private data crossed an isolation boundary it should not have crossed. Each run produces a structured JSON report with evidence-linked violations and an optional HTML summary.

![FAIL report — 2 critical data_isolation violations detected](docs/images/report-fail.png)

*FAIL report: Account A's private marker found in Account B's DOM and localStorage after account switch. [PASS report →](docs/images/report-pass.png)*

---

## The Problem

Standard test suites verify that *your* user sees *their* data. They rarely verify that *your* user does **not** see *someone else's* data after a session boundary. These failures are subtle:

- After Account B logs in, Account A's private data is still present in the DOM from a cached component render.
- After an administrator's permissions are downgraded server-side, their active browser session still sees restricted resources.
- A slow API response from Account A's session arrives after Account B has logged in and renders in Account B's view.

BoundaryLab makes these scenarios reproducible, scriptable, and CI-friendly.

---

## Core Capabilities

| Capability | Description |
|---|---|
| Account Switch Isolation | Logs in as Account A, records private markers, switches to Account B, checks DOM and storage for A's markers |
| Delayed Response Isolation | Injects a stale network response from A's session into B's active session, checks whether it surfaces |
| Permission Downgrade | Downgrades a session's server-side permissions mid-flight, checks whether the browser still has access |
| External App Validation | Runs any of the above against a real application via a JSON config file |
| Origin Enforcement | Aborts outbound requests to undeclared origins; whitelists known CDN/external origins |
| Evidence Collection | Every violation links to a named evidence record (screenshot, DOM text, network log) |
| JSON + HTML Reports | Machine-readable output for CI pipelines; human-readable HTML for review |

---

## Architecture

```
src/
├── cli/           Command dispatch (list, demo, run, report, version)
├── core/          Domain types shared across all subsystems
├── scenarios/     Scenario definitions — what lifecycle to exercise
├── adapters/      Browser/application adapters (Playwright integration)
│   └── external-app.ts   Login, logout, identity confirmation for real apps
├── faults/        Fault injection (latency, network partition, permission change)
├── observers/     State observation (DOM text, localStorage, network interception)
├── verifiers/     Invariant verification (data isolation, authorization, sync)
├── evidence/      Evidence collection (screenshots, network logs)
├── reports/       JSON schema v1 and HTML report generation
└── fixtures/      Self-contained local HTTP servers used by demo scenarios
```

Each subsystem communicates through interfaces defined in `src/core/types.ts`. No cross-subsystem imports bypass those interfaces.

**Three-state result model:** `PASS` (exit 0) · `FAIL` (exit 1) · `ERROR` (exit 2)

**Violation kinds:** `data_isolation` · `authorization` · `sync`

**Block kinds:** `request` (prevented) · `redirect` · `navigation`

---

## Installation

**Requirements:** Node.js ≥ 20, npm

```sh
git clone https://github.com/Shafyydev/BoundaryLab
cd BoundaryLab
npm ci
npx playwright install --with-deps chromium
npm run build
```

Verify the installation:

```sh
node dist/cli/index.js --version
# BoundaryLab v0.1.0
```

---

## Quick Start — Built-in Demo Scenarios

No external application required. The demo command runs against self-contained local fixtures.

```sh
# Account switch — no regression (PASS, exit 0)
node dist/cli/index.js demo --scenario account-switch --variant clean

# Account switch — with injected DOM + storage leak (FAIL, exit 1)
node dist/cli/index.js demo --scenario account-switch --variant leaky

# Delayed network response — clean (PASS, exit 0)
node dist/cli/index.js demo --scenario delayed-response --variant clean

# Permission downgrade — clean (PASS, exit 0)
node dist/cli/index.js demo --scenario permission-downgrade --variant clean

# List all registered scenarios and variants
node dist/cli/index.js list
```

**Available scenarios:**

| ID | Name | Variants |
|---|---|---|
| `account-switch-isolation-v1` | Account Switch Isolation | `clean`, `leaky`, `storage-only`, `missing-marker` |
| `delayed-response-isolation-v1` | Delayed Response Isolation | `clean`, `leaky` |
| `permission-downgrade-v1` | Permission Downgrade | `clean`, `leaky`, `silent` |

---

## CLI Reference

```
USAGE
  boundarylab <command> [options]

COMMANDS
  list      List registered scenarios
  demo      Run an isolation scenario demo against a local fixture
  run       Run an isolation scenario against an external application via config
  report    Convert a JSON report to HTML
  version   Print version information

OPTIONS
  --help, -h      Show help
  --version, -v   Print version and exit

DEMO OPTIONS
  --scenario <id>       Scenario ID (default: account-switch-isolation-v1)
  --variant <name>      Variant name (default: clean)
  --output <file>       Write JSON report to file
  --format json         Print JSON report to stdout

RUN OPTIONS
  --config <file>       Path to boundarylab.config.json (required)
  --output <file>       Write JSON report to file
  --format json         Print JSON report to stdout

REPORT OPTIONS
  --input <file>        Input JSON report
  --output <file>       Output HTML file (default: stdout)
```

---

## JSON Report Format

```json
{
  "schemaVersion": "1",
  "boundaryLabVersion": "0.1.0",
  "runId": "d898b818-353b-48cc-ac49-bb31d83cc5b6",
  "generatedAt": "2026-12-30T17:53:09.168Z",
  "scenarioId": "account-switch-isolation-v1",
  "scenarioName": "Account Switch Isolation",
  "variant": "leaky",
  "verdict": "FAIL",
  "durationMs": 504,
  "steps": [
    { "name": "navigate-to-fixture",  "status": "ok" },
    { "name": "login-account-a",      "status": "ok" },
    { "name": "confirm-identity-a",   "status": "ok" },
    { "name": "baseline-marker-a",    "status": "ok", "detail": "PRIVATE-ALPHA-7F3E" },
    { "name": "logout-account-a",     "status": "ok" },
    { "name": "login-account-b",      "status": "ok" },
    { "name": "confirm-identity-b",   "status": "ok" },
    { "name": "baseline-marker-b",    "status": "ok", "detail": "PRIVATE-BETA-9C1D" },
    { "name": "observe-dom-channel",  "status": "fail", "detail": "Account A marker visible in DOM" },
    { "name": "observe-storage-channel", "status": "fail", "detail": "Account A marker residue in localStorage" }
  ],
  "violations": [
    {
      "kind": "data_isolation",
      "message": "Forbidden marker \"PRIVATE-ALPHA-7F3E\" found in visible DOM",
      "severity": "critical",
      "evidenceId": "observe-dom-leaked-marker"
    },
    {
      "kind": "data_isolation",
      "message": "Forbidden marker \"PRIVATE-ALPHA-7F3E\" found in localStorage[\"bl.session.prev.marker\"]",
      "severity": "critical",
      "evidenceId": "observe-storage-prev-marker"
    }
  ],
  "evidence": [
    { "id": "observe-dom-leaked-marker",   "kind": "dom_text", "value": "PRIVATE-ALPHA-7F3E", "selector": "#private-data" },
    { "id": "observe-storage-prev-marker", "kind": "storage",  "key": "bl.session.prev.marker", "value": "PRIVATE-ALPHA-7F3E" }
  ]
}
```

Sample reports (JSON and HTML) for all three demo scenarios are in [`reports-sample/`](reports-sample/). Screenshots of rendered HTML reports: [PASS](docs/images/report-pass.png) · [FAIL](docs/images/report-fail.png).

Convert a JSON report to HTML:

```sh
node dist/cli/index.js report --input report.json --output report.html
```

---

## Running Against an External Application

BoundaryLab can run the account-switch isolation scenario against any application that exposes a login/logout flow, an identity display element, and a private data display element.

**1. Create `boundarylab.config.json`:**

```json
{
  "targetBaseUrl": "http://127.0.0.1:5050",
  "accounts": {
    "accountA": {
      "identity": "alice",
      "credentialEnvVar": "BL_ALICE_PW",
      "expectedPrivateMarker": "MARKER-ALICE"
    },
    "accountB": {
      "identity": "bob",
      "credentialEnvVar": "BL_BOB_PW",
      "expectedPrivateMarker": "MARKER-BOB"
    }
  },
  "selectors": {
    "loginUsernameInput": "#username",
    "loginPasswordInput": "#password",
    "loginSubmitButton": "#submit",
    "logoutButton": "a[href='/logout']",
    "accountIdentityDisplay": "#current-user",
    "privateDataDisplay": ".private-content",
    "domObservationScope": "body"
  },
  "urls": {
    "loginPath": "/login",
    "loggedInPath": "/dashboard"
  },
  "storage": { "observedKeys": [] },
  "knownExternalOrigins": [],
  "timeouts": { "navigationMs": 15000, "interactionMs": 5000 }
}
```

**2. Set credentials as environment variables:**

```sh
export BL_ALICE_PW=alice_password
export BL_BOB_PW=bob_password
```

**3. Run:**

```sh
node dist/cli/index.js run --config boundarylab.config.json --output report.json
node dist/cli/index.js report --input report.json --output report.html
```

The `knownExternalOrigins` field lists third-party origins (CDN, analytics, avatars) that BoundaryLab should silently ignore rather than block. Requests to any other external origin are aborted and logged.

---

## Independent Application Validation — Microblog Case Study

BoundaryLab was validated against [miguelgrinberg/microblog](https://github.com/miguelgrinberg/microblog), a real Flask application.

| Field | Value |
|---|---|
| Application | Microblog (Flask Mega-Tutorial companion) |
| License | MIT (Copyright © 2017 Miguel Grinberg) |
| Exact commit | `a975ef64864354867c88e0ed3a17ba7d17dca752` |
| Stack | Python 3.12 / Flask 3.0 / Flask-Login 0.6.3 / SQLite |
| Feature tested | Private direct messaging (`/messages` inbox) |

**Setup:** Three synthetic accounts (alice, bob, charlie) with no real personal data. Charlie sends alice a message containing `MARKER-MSG-ALICE-7P2Q` and bob a message containing `MARKER-MSG-BOB-3R6N`. The `/messages` route is scoped to `current_user.messages_received` — bob cannot read alice's messages through any application URL. The violation is genuine.

**Clean application result:**

```
verdict: PASS   exit: 0   durationMs: ~520
```

No violations. Alice's marker does not appear in Bob's session.

**Regressed application result** (cookie-based message leak introduced into an isolated local copy):

```
verdict: FAIL   exit: 1   durationMs: ~520
violations:
  - kind: data_isolation
    message: Forbidden marker "MARKER-MSG-ALICE-7P2Q" found in visible DOM
    severity: critical
    evidenceId: observe-dom-leaked-marker
```

**Compatibility instrumentation:** The `/messages` page has no DOM element that displays the authenticated user's username as text. A minimal hidden element was added to `base.html` in both local copies:

```html
<span id="current-username" class="d-none">{{ current_user.username }}</span>
```

This is a compatibility shim with no effect on authorization or messaging logic. It is not present in the upstream source.

Full case study: [`examples/microblog/README.md`](examples/microblog/README.md)

---

## Benchmark Results

Measured on controlled fixture scenarios (not real-world application detection). Results reflect execution consistency and timing, not detection accuracy against arbitrary applications.

**Environment:** Intel Core Ultra 5 115U · 15.7 GB RAM · Windows 11 · Node.js v24.22.3 · Playwright 1.66.1

**Method:** 60 sequential runs (3 scenarios × 2 variants × 10 reps), fresh browser session per run, wall-clock and engine-reported duration collected, verdict and exit code agreement checked against expected values.

| Scenario | Variant | Verdict agree | Errors | Wall median | Engine median |
|---|---|---|---|---|---|
| account-switch | clean | 100% | 0 | 813 ms | 515 ms |
| account-switch | leaky | 100% | 0 | 817 ms | 519 ms |
| delayed-response | clean | 100% | 0 | 614 ms | 315 ms |
| delayed-response | leaky | 100% | 0 | 611 ms | 309 ms |
| permission-downgrade | clean | 100% | 0 | 615 ms | 310 ms |
| permission-downgrade | leaky | 100% | 0 | 626 ms | 317 ms |

**Overall:** 60/60 runs matched expected verdict and exit code. 0 unexpected errors.

`account-switch` is ~200 ms slower than the other scenarios because it performs real browser login/logout cycles; the other two use lighter network-intercept fixtures.

Full per-run data: [`docs/benchmarks.md`](docs/benchmarks.md)

> These numbers describe controlled-fixture execution on one machine. They are not a claim about detection accuracy against arbitrary applications or performance under different network conditions.

---

## CI/CD Integration

`.github/workflows/ci.yml` is included. It runs on push to `main`, pull requests, and manual dispatch.

**Stages:** checkout → Node.js 20 → `npm ci` → Playwright Chromium → typecheck → lint → build → test → smoke verification (clean/leaky/error exit codes) → artifact upload.

**Exit code contract:**

| Code | Meaning | CI action |
|---|---|---|
| `0` | PASS — no violations | Treat as success |
| `1` | FAIL — violation detected | Treat as failure |
| `2` | ERROR — execution or config error | Treat as failure |

When a deliberately regressed scenario is part of your test suite, assert the specific exit code rather than using `|| true`:

```yaml
- name: Smoke — leaky scenario (must exit 1)
  run: |
    node dist/cli/index.js demo --variant leaky --output reports/leaky.json
    leaky_exit=$?
    if [ "$leaky_exit" -ne 1 ]; then
      echo "Expected exit 1 (violation detected), got $leaky_exit"
      exit 1
    fi
```

**CI status:** All 15 stages pass on GitHub Actions (ubuntu-latest): typecheck, lint, build, 135 tests, and three smoke exit-code assertions (clean→0, leaky→1, error→2). Smoke reports are uploaded as build artifacts on every run.

Full CI documentation: [`docs/ci-integration.md`](docs/ci-integration.md)

---

## Safety Boundaries

BoundaryLab is designed for authorized, isolated test environments. These are the declared constraints:

- **Authorized test applications only.** Do not run against production systems or any application you do not control and have permission to test.
- **Loopback-only by design.** The `targetBaseUrl` in configs is expected to be `http://127.0.0.1:...`. Origin enforcement blocks outbound requests to undeclared external hosts.
- **Declared observation scope.** The `domObservationScope` selector limits which part of the DOM BoundaryLab reads. It does not read clipboard, file system, or other browser state outside the declared scope.
- **Synthetic credentials and data for demonstrations.** All demo fixtures and the Microblog case study use synthetic usernames, passwords, and marker strings with no real personal data.
- **No claims of comprehensive vulnerability detection.** BoundaryLab detects the specific isolation failures it is configured to look for. It does not scan for SQL injection, XSS, CSRF, or other vulnerability classes.
- **No production security guarantees.** A PASS result means BoundaryLab did not detect a violation given its current configuration. It does not certify that the application is secure.

---

## Current Limitations

- External application support is limited to the account-switch scenario (`run` command). The delayed-response and permission-downgrade scenarios run against fixtures only.
- Chromium only. Firefox and WebKit support is deferred.
- Single-machine execution only. No distributed or parallel browser sessions.
- The `accountIdentityDisplay` selector must resolve to an element whose `textContent` matches the account's `identity` string exactly. Applications that do not expose the authenticated username in the DOM require a compatibility shim (see Microblog case study above).
- No support for applications that require MFA, OAuth flows, or non-form login.

---

## Development

```sh
npm run typecheck   # TypeScript strict-mode check
npm run lint        # ESLint
npm run build       # Compile to dist/
npm test            # 135 tests via Vitest
npm run benchmark   # 60 sequential fixture runs, writes docs/benchmarks.md
```

---

## License

[MIT](LICENSE) — Copyright (c) 2026 Shafyy

The repository is currently private. No package has been published to npm.

**Third-party attribution:** The Microblog case study (`examples/microblog/`) references [miguelgrinberg/microblog](https://github.com/miguelgrinberg/microblog), which is MIT licensed (Copyright © 2017 Miguel Grinberg). No Microblog source code is included in this repository.

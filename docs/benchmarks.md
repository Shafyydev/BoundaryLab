# BoundaryLab Benchmark Results

## Benchmark Environment

| Field | Value |
|---|---|
| OS | win32 10.0.26300 |
| CPU | Intel(R) Core(TM) Ultra 5 115U (10 logical cores) |
| Memory | 15.7 GB |
| Node.js | v24.22.3 |
| Playwright | 1.66.1 |
| BoundaryLab version | 0.1.0 |
| Git commit | `e355779` |
| Date | 2026-12-30T19:24:43.348Z |
| Repetitions per variant | 10 |
| Total runs | 60 |

## Results Summary

### Per-scenario, per-variant

| Scenario | Variant | Verdict agree | Exit agree | Unexpected errors | Wall min | Wall median | Wall mean | Wall max |
|---|---|---|---|---|---|---|---|---|
| account-switch | clean | 100% | 100% | 0 | 801 ms | 813 ms | 817 ms | 846 ms |
| account-switch | leaky | 100% | 100% | 0 | 799 ms | 817 ms | 814 ms | 830 ms |
| delayed-response | clean | 100% | 100% | 0 | 593 ms | 613.5 ms | 617 ms | 650 ms |
| delayed-response | leaky | 100% | 100% | 0 | 599 ms | 611 ms | 614 ms | 633 ms |
| permission-downgrade | clean | 100% | 100% | 0 | 601 ms | 615 ms | 615 ms | 630 ms |
| permission-downgrade | leaky | 100% | 100% | 0 | 585 ms | 625.5 ms | 619 ms | 640 ms |

### Engine-reported duration (ms)

| Scenario | Variant | Min | Median | Mean | Max |
|---|---|---|---|---|---|
| account-switch | clean | 505 ms | 515 ms | 517 ms | 548 ms |
| account-switch | leaky | 496 ms | 518.5 ms | 516 ms | 533 ms |
| delayed-response | clean | 301 ms | 315 ms | 315 ms | 346 ms |
| delayed-response | leaky | 300 ms | 309 ms | 314 ms | 335 ms |
| permission-downgrade | clean | 290 ms | 310 ms | 310 ms | 329 ms |
| permission-downgrade | leaky | 288 ms | 317 ms | 315 ms | 341 ms |

## Per-Run Detail

| # | Scenario | Variant | Expected | Observed | Exit exp | Exit obs | Wall ms | Engine ms | Violations | Evidence OK | Error |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | account-switch | clean | PASS | PASS | 0 | 0 | 801 | 513 | 0 | ✓ |  |
| 2 | account-switch | clean | PASS | PASS | 0 | 0 | 806 | 505 | 0 | ✓ |  |
| 3 | account-switch | clean | PASS | PASS | 0 | 0 | 816 | 510 | 0 | ✓ |  |
| 4 | account-switch | clean | PASS | PASS | 0 | 0 | 809 | 506 | 0 | ✓ |  |
| 5 | account-switch | clean | PASS | PASS | 0 | 0 | 810 | 507 | 0 | ✓ |  |
| 6 | account-switch | clean | PASS | PASS | 0 | 0 | 822 | 519 | 0 | ✓ |  |
| 7 | account-switch | clean | PASS | PASS | 0 | 0 | 816 | 520 | 0 | ✓ |  |
| 8 | account-switch | clean | PASS | PASS | 0 | 0 | 808 | 517 | 0 | ✓ |  |
| 9 | account-switch | clean | PASS | PASS | 0 | 0 | 838 | 548 | 0 | ✓ |  |
| 10 | account-switch | clean | PASS | PASS | 0 | 0 | 846 | 523 | 0 | ✓ |  |
| 11 | account-switch | leaky | FAIL | FAIL | 1 | 1 | 799 | 496 | 2 | ✓ |  |
| 12 | account-switch | leaky | FAIL | FAIL | 1 | 1 | 830 | 533 | 2 | ✓ |  |
| 13 | account-switch | leaky | FAIL | FAIL | 1 | 1 | 819 | 523 | 2 | ✓ |  |
| 14 | account-switch | leaky | FAIL | FAIL | 1 | 1 | 817 | 521 | 2 | ✓ |  |
| 15 | account-switch | leaky | FAIL | FAIL | 1 | 1 | 819 | 516 | 2 | ✓ |  |
| 16 | account-switch | leaky | FAIL | FAIL | 1 | 1 | 809 | 503 | 2 | ✓ |  |
| 17 | account-switch | leaky | FAIL | FAIL | 1 | 1 | 817 | 524 | 2 | ✓ |  |
| 18 | account-switch | leaky | FAIL | FAIL | 1 | 1 | 818 | 523 | 2 | ✓ |  |
| 19 | account-switch | leaky | FAIL | FAIL | 1 | 1 | 799 | 512 | 2 | ✓ |  |
| 20 | account-switch | leaky | FAIL | FAIL | 1 | 1 | 812 | 509 | 2 | ✓ |  |
| 21 | delayed-response | clean | PASS | PASS | 0 | 0 | 614 | 304 | 0 | ✓ |  |
| 22 | delayed-response | clean | PASS | PASS | 0 | 0 | 650 | 346 | 0 | ✓ |  |
| 23 | delayed-response | clean | PASS | PASS | 0 | 0 | 593 | 301 | 0 | ✓ |  |
| 24 | delayed-response | clean | PASS | PASS | 0 | 0 | 627 | 323 | 0 | ✓ |  |
| 25 | delayed-response | clean | PASS | PASS | 0 | 0 | 606 | 306 | 0 | ✓ |  |
| 26 | delayed-response | clean | PASS | PASS | 0 | 0 | 628 | 315 | 0 | ✓ |  |
| 27 | delayed-response | clean | PASS | PASS | 0 | 0 | 610 | 316 | 0 | ✓ |  |
| 28 | delayed-response | clean | PASS | PASS | 0 | 0 | 604 | 308 | 0 | ✓ |  |
| 29 | delayed-response | clean | PASS | PASS | 0 | 0 | 623 | 315 | 0 | ✓ |  |
| 30 | delayed-response | clean | PASS | PASS | 0 | 0 | 613 | 316 | 0 | ✓ |  |
| 31 | delayed-response | leaky | FAIL | FAIL | 1 | 1 | 615 | 307 | 1 | ✓ |  |
| 32 | delayed-response | leaky | FAIL | FAIL | 1 | 1 | 623 | 332 | 1 | ✓ |  |
| 33 | delayed-response | leaky | FAIL | FAIL | 1 | 1 | 606 | 307 | 1 | ✓ |  |
| 34 | delayed-response | leaky | FAIL | FAIL | 1 | 1 | 606 | 307 | 1 | ✓ |  |
| 35 | delayed-response | leaky | FAIL | FAIL | 1 | 1 | 625 | 325 | 1 | ✓ |  |
| 36 | delayed-response | leaky | FAIL | FAIL | 1 | 1 | 599 | 300 | 1 | ✓ |  |
| 37 | delayed-response | leaky | FAIL | FAIL | 1 | 1 | 633 | 335 | 1 | ✓ |  |
| 38 | delayed-response | leaky | FAIL | FAIL | 1 | 1 | 604 | 304 | 1 | ✓ |  |
| 39 | delayed-response | leaky | FAIL | FAIL | 1 | 1 | 622 | 311 | 1 | ✓ |  |
| 40 | delayed-response | leaky | FAIL | FAIL | 1 | 1 | 607 | 314 | 1 | ✓ |  |
| 41 | permission-downgrade | clean | PASS | PASS | 0 | 0 | 618 | 309 | 0 | ✓ |  |
| 42 | permission-downgrade | clean | PASS | PASS | 0 | 0 | 613 | 302 | 0 | ✓ |  |
| 43 | permission-downgrade | clean | PASS | PASS | 0 | 0 | 607 | 311 | 0 | ✓ |  |
| 44 | permission-downgrade | clean | PASS | PASS | 0 | 0 | 621 | 301 | 0 | ✓ |  |
| 45 | permission-downgrade | clean | PASS | PASS | 0 | 0 | 614 | 318 | 0 | ✓ |  |
| 46 | permission-downgrade | clean | PASS | PASS | 0 | 0 | 616 | 314 | 0 | ✓ |  |
| 47 | permission-downgrade | clean | PASS | PASS | 0 | 0 | 609 | 293 | 0 | ✓ |  |
| 48 | permission-downgrade | clean | PASS | PASS | 0 | 0 | 630 | 329 | 0 | ✓ |  |
| 49 | permission-downgrade | clean | PASS | PASS | 0 | 0 | 601 | 290 | 0 | ✓ |  |
| 50 | permission-downgrade | clean | PASS | PASS | 0 | 0 | 624 | 328 | 0 | ✓ |  |
| 51 | permission-downgrade | leaky | FAIL | FAIL | 1 | 1 | 585 | 288 | 1 | ✓ |  |
| 52 | permission-downgrade | leaky | FAIL | FAIL | 1 | 1 | 638 | 332 | 1 | ✓ |  |
| 53 | permission-downgrade | leaky | FAIL | FAIL | 1 | 1 | 635 | 330 | 1 | ✓ |  |
| 54 | permission-downgrade | leaky | FAIL | FAIL | 1 | 1 | 594 | 293 | 1 | ✓ |  |
| 55 | permission-downgrade | leaky | FAIL | FAIL | 1 | 1 | 635 | 341 | 1 | ✓ |  |
| 56 | permission-downgrade | leaky | FAIL | FAIL | 1 | 1 | 608 | 316 | 1 | ✓ |  |
| 57 | permission-downgrade | leaky | FAIL | FAIL | 1 | 1 | 640 | 316 | 1 | ✓ |  |
| 58 | permission-downgrade | leaky | FAIL | FAIL | 1 | 1 | 624 | 318 | 1 | ✓ |  |
| 59 | permission-downgrade | leaky | FAIL | FAIL | 1 | 1 | 599 | 298 | 1 | ✓ |  |
| 60 | permission-downgrade | leaky | FAIL | FAIL | 1 | 1 | 627 | 319 | 1 | ✓ |  |

## Reproduction Instructions

```
# Install dependencies and build
npm ci
npx playwright install --with-deps chromium
npm run build

# Run the benchmark
npm run benchmark
```

Results are written to `benchmark-results.json` and `docs/benchmarks.md`.

## Limitations and Scope

These benchmarks measure BoundaryLab's behaviour against its **built-in
controlled fixtures** — synthetic Node.js HTTP servers whose regression
behaviour is deterministic and fully known in advance. They measure:

- **Engine correctness**: does the scenario consistently report PASS for
  the clean fixture and FAIL for the leaky fixture?
- **Execution reliability**: are there unexpected errors or timeouts?
- **Performance**: wall-clock and engine-reported durations on this hardware.

They do **not** measure or imply:

- Detection accuracy against arbitrary real-world applications.
- False-positive or false-negative rates on production systems.
- Performance on systems with different hardware, OS, or network conditions.
- Behaviour under concurrent load (runs are sequential).

The Microblog independent validation (see `examples/microblog/README.md`)
is a separate case study against a real application running locally. Its
results are intentionally kept separate from these controlled-fixture results.

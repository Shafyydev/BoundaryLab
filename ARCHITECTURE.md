# BoundaryLab Architecture

## Project Overview

BoundaryLab is an open-source verification engine that detects data isolation,
authorization, and synchronization failures during application lifecycle transitions.

Target failure classes:
- Data leaks during account switching
- Authorization retained after permission downgrade
- Stale state surfacing after offline → online transitions
- Race conditions in delayed network responses

**Scope**: Authorized, isolated test environments only. Not intended for production use.

## Subsystem Boundaries (Phase 0 declarations)

```
src/
├── cli/           Minimal CLI — help, version, command dispatch
├── core/          Domain types shared across all subsystems
├── scenarios/     Scenario definitions (what to test)
├── adapters/      Browser/application adapters (Playwright integration)
├── faults/        Fault injection (latency, partition, permission change)
├── observers/     State observation (DOM, network, console)
├── verifiers/     Invariant verification (data isolation, auth, sync)
├── evidence/      Evidence collection (screenshots, network logs)
├── reports/       Report generation (JSON, HTML)
└── smoke/         Browser smoke tests (not shipped to dist)
```

Each subsystem communicates through interfaces defined in `src/core/types.ts`.
No cross-subsystem imports except through those interfaces.

## Architectural Decisions

### ADR-001: NodeNext module resolution
ES module output with NodeNext resolution. Required for `.js` extension imports
in TypeScript source pointing to compiled output. Avoids CommonJS interop complexity.

### ADR-002: Playwright as the browser adapter
Playwright supports Chromium, Firefox, and WebKit under a single API.
Phase 0 installs Chromium only. Adapter abstraction in `src/adapters/` will wrap
Playwright so the core is not coupled to it.

### ADR-003: Vitest for unit and smoke tests
Vitest has native ESM support and uses the same module graph as the source.
`@playwright/test` runner was rejected: it conflicts with Vitest for unit tests.
Raw `playwright` package used in smoke tests instead.

### ADR-004: Subsystems declared, not implemented in Phase 0
Phase 0 goal is a working foundation: type system, build, tests, CLI.
Subsystem interfaces are declared in `src/core/types.ts` to establish contracts
without premature implementation.

### ADR-005: No Docker requirement
All tooling (Node.js, Playwright Chromium) runs natively on Windows.
Chromium is downloaded to the user's local Playwright cache.

## Dependency Rationale

| Package | Purpose | Why |
|---------|---------|-----|
| playwright | Browser automation | Headless Chromium control |
| fast-check | Property-based testing | Generate adversarial inputs |
| vitest | Test runner | Native ESM, fast, Vite-based |
| typescript | Type safety | Strict mode prevents class of bugs |
| eslint + @typescript-eslint | Linting | Enforce code quality rules |
| rimraf | Cross-platform clean | Windows-compatible dist cleanup |

## Limitations (Phase 0)

- No scenario implementations (Phase 1+)
- No fault injection (Phase 2+)
- No multi-user session management
- No report output format
- CLI only dispatches commands; no actual execution
- Chromium only (Firefox, WebKit deferred)

## Upcoming Phases

- **Phase 1**: Scenario execution engine + first account-switch scenario
- **Phase 2**: Fault injection (network latency, permission change)
- **Phase 3**: State observers + invariant verifiers
- **Phase 4**: Evidence collection + reporting

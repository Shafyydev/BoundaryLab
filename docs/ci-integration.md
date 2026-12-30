# BoundaryLab CI Integration

## Exit code contract

| Code | Meaning | CI action |
|------|---------|-----------|
| `0` | **PASS** — no isolation violations detected | Treat as success |
| `1` | **FAIL** — isolation violation detected | Treat as failure |
| `2` | **ERROR** — execution or configuration error | Treat as failure |

BoundaryLab emits these codes from both `run` and `demo` commands so they
compose naturally with standard CI tooling.

## Handling the leaky (FAIL) case in CI

When a deliberately introduced regression is part of your test suite, an exit
code of `1` is the **expected** signal. Do not suppress it with `|| true` —
that also hides real regressions. Instead, capture the code and assert the
specific expected value:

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

For a real application scan where any violation should break the build, use
the exit code directly:

```yaml
- name: Run isolation scan
  run: |
    node dist/cli/index.js run \
      --config boundarylab.config.json \
      --output reports/scan.json
    # exits 0 (PASS), 1 (FAIL = violation), or 2 (ERROR)
```

## Generating and uploading reports

```yaml
- name: Run isolation scan
  run: |
    node dist/cli/index.js run \
      --config boundarylab.config.json \
      --output reports/scan.json

- name: Convert to HTML
  if: always()
  run: |
    node dist/cli/index.js report \
      --input reports/scan.json \
      --output reports/scan.html

- name: Upload reports
  uses: actions/upload-artifact@v4
  if: always()
  with:
    name: boundarylab-reports
    path: reports/
    retention-days: 7
```

Using `if: always()` on the report and upload steps ensures reports are
available even when the scan step fails.

## Required permissions

BoundaryLab needs no external credentials or elevated permissions.
Set `permissions: contents: read` at the job level.

## Playwright on Linux CI

Install Chromium and its system dependencies before running any test or
scenario that launches a browser:

```yaml
- name: Install Playwright Chromium
  run: npx playwright install --with-deps chromium
```

## Third-party application scans

BoundaryLab can scan an application running as a sidecar service in the same
CI job. Start the application before the scan step and stop it after. Supply
credentials via environment variables — never hard-code them:

```yaml
- name: Start application
  run: ./start-app.sh &

- name: Wait for application to be ready
  run: npx wait-on http://127.0.0.1:3000

- name: Run isolation scan
  env:
    BL_ACCOUNT_A_PW: ${{ secrets.ACCOUNT_A_PASSWORD }}
    BL_ACCOUNT_B_PW: ${{ secrets.ACCOUNT_B_PASSWORD }}
  run: |
    node dist/cli/index.js run \
      --config boundarylab.config.json \
      --output reports/scan.json
```

The `credentialEnvVar` fields in `boundarylab.config.json` name the
environment variables that hold the account passwords. BoundaryLab reads
them at runtime; the values never appear in reports or logs.

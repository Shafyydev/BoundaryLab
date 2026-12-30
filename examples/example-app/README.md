# BoundaryLab Example App

A minimal Node.js HTTP server used to demonstrate BoundaryLab's external application
integration. It has two variants — `clean` (no isolation bug) and `leaky` (intentional
account data leak) — to illustrate what BoundaryLab detects.

## Accounts

| Username | Password env var    | Private marker    |
|----------|---------------------|-------------------|
| alice    | `BL_ALICE_PASSWORD` | `MARKER-ALICE-9A2F` |
| bob      | `BL_BOB_PASSWORD`   | `MARKER-BOB-5B8E` |

Passwords used by the demo app: `alice-pass` and `bob-pass`.

## Running the example app

Build the project first:

```bash
npm run build
```

Start the **clean** variant on port 3456:

```bash
node dist/examples/example-app.js --variant clean --port 3456
```

Start the **leaky** variant on port 3457 (in a separate terminal):

```bash
node dist/examples/example-app.js --variant leaky --port 3457
```

## Running BoundaryLab against the example app

Set the credential environment variables:

```bash
export BL_ALICE_PASSWORD=alice-pass
export BL_BOB_PASSWORD=bob-pass
```

Verify the clean app (should exit 0 — PASS):

```bash
npx boundarylab run --config examples/example-app/boundarylab.config.clean.json
```

Verify the leaky app (should exit 1 — FAIL with isolation violation):

```bash
npx boundarylab run --config examples/example-app/boundarylab.config.leaky.json
```

Save a JSON report:

```bash
npx boundarylab run \
  --config examples/example-app/boundarylab.config.leaky.json \
  --output leaky-report.json
```

Convert to HTML:

```bash
npx boundarylab report --input leaky-report.json --output leaky-report.html
```

## What the leaky variant does

On dashboard load, the leaky app writes the current account's private marker to
`localStorage['app.session.prev']`. When Account B logs in after Account A, the
login page reads that key and renders Account A's marker in visible DOM text.

BoundaryLab's DOM scanner and storage observer both detect this leak and report
a `data_isolation` violation.

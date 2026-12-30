#!/usr/bin/env node
import { VERSION, PROJECT_NAME } from "../core/version.js";

const HELP_TEXT = `
${PROJECT_NAME} v${VERSION}
Verification engine for data isolation, authorization, and synchronization failures.

USAGE
  boundarylab <command> [options]

COMMANDS
  demo      Run an isolation scenario demo against a local fixture
  version   Print version information

  The following commands are planned and not yet implemented:
  run       Run scenarios against a target application
  list      List available scenarios
  report    Generate a report from a previous run

OPTIONS
  --help, -h      Show help for a command
  --version, -v   Print version and exit

DEMO USAGE
  boundarylab demo --variant clean
  boundarylab demo --variant leaky

  boundarylab demo --scenario account-switch --variant clean   (default scenario)
  boundarylab demo --scenario account-switch --variant leaky
  boundarylab demo --scenario delayed-response --variant clean
  boundarylab demo --scenario delayed-response --variant leaky
  boundarylab demo --scenario permission-downgrade --variant clean
  boundarylab demo --scenario permission-downgrade --variant leaky

NOTE
  BoundaryLab is intended for use against authorized, isolated test environments only.
  Do not run against production systems.
`.trim();

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.length === 0 || args[0] === "--help" || args[0] === "-h") {
    console.log(HELP_TEXT);
    process.exit(0);
  }

  if (args[0] === "--version" || args[0] === "-v" || args[0] === "version") {
    console.log(`${PROJECT_NAME} ${VERSION}`);
    process.exit(0);
  }

  if (args[0] === "demo") {
    const variantFlag = args.indexOf("--variant");
    const variant = variantFlag !== -1 ? args[variantFlag + 1] : undefined;
    if (variant !== "clean" && variant !== "leaky") {
      console.error(
        `demo requires --variant clean or --variant leaky\nRun 'boundarylab --help' for usage.`
      );
      process.exit(2);
    }

    const scenarioFlag = args.indexOf("--scenario");
    const scenario = scenarioFlag !== -1 ? args[scenarioFlag + 1] : "account-switch";

    if (scenario === "delayed-response") {
      const { runDelayedResponseDemo } = await import("./demo.js");
      await runDelayedResponseDemo(variant);
      return;
    }

    if (scenario === "permission-downgrade") {
      const { runPermissionDowngradeDemo } = await import("./demo.js");
      await runPermissionDowngradeDemo(variant);
      return;
    }

    if (scenario !== "account-switch") {
      console.error(
        `Unknown scenario: ${scenario}\nValid scenarios: account-switch, delayed-response, permission-downgrade`
      );
      process.exit(2);
    }

    const { runDemo } = await import("./demo.js");
    await runDemo(variant);
    return;
  }

  const command = args[0];
  console.error(
    `Unknown command: ${command}\nRun 'boundarylab --help' for usage.`
  );
  process.exit(1);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
});

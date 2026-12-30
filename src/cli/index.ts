#!/usr/bin/env node
import { VERSION, PROJECT_NAME } from "../core/version.js";

const HELP_TEXT = `
${PROJECT_NAME} v${VERSION}
Verification engine for data isolation, authorization, and synchronization failures.

USAGE
  boundarylab <command> [options]

COMMANDS
  list      List registered scenarios
  demo      Run an isolation scenario demo against a local fixture
  run       Run an isolation scenario against an external application via config
  report    Convert a JSON report to HTML
  version   Print version information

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

RUN USAGE
  boundarylab run --config boundarylab.config.json
  boundarylab run --config boundarylab.config.json --format json
  boundarylab run --config boundarylab.config.json --output report.json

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

  if (args[0] === "list") {
    const { defaultRegistry } = await import("../engine/scenarios.js");
    const scenarios = defaultRegistry.list();
    console.log("Available scenarios:\n");
    for (const s of scenarios) {
      console.log(`  ${s.id}`);
      console.log(`    Name     : ${s.name}`);
      console.log(`    Variants : ${s.supportedVariants.join(", ")}`);
      console.log(`    ${s.description}`);
      console.log();
    }
    process.exit(0);
  }

  if (args[0] === "report") {
    const inputFlag = args.indexOf("--input");
    const outputFlag = args.indexOf("--output");
    const inputPath = inputFlag !== -1 ? args[inputFlag + 1] : undefined;
    const outputPath = outputFlag !== -1 ? args[outputFlag + 1] : undefined;

    if (!inputPath) {
      console.error("report requires --input <report.json>\nRun 'boundarylab --help' for usage.");
      process.exit(2);
    }
    if (!outputPath) {
      console.error("report requires --output <report.html>\nRun 'boundarylab --help' for usage.");
      process.exit(2);
    }

    const { readFile } = await import("fs/promises");
    const { validateReport } = await import("../reports/validator.js");
    const { renderHtml } = await import("../reports/html-renderer.js");
    const { writeHtmlReport, FileAlreadyExistsError } = await import("../reports/writer.js");

    let raw: string;
    try {
      raw = await readFile(inputPath, "utf-8");
    } catch (err: unknown) {
      console.error(`Failed to read input file: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(2);
    }

    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch (err: unknown) {
      console.error(`Invalid JSON in input file: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(2);
    }

    let report;
    try {
      report = validateReport(data);
    } catch (err: unknown) {
      console.error(`Report validation failed: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(2);
    }

    const html = renderHtml(report);

    try {
      await writeHtmlReport(html, outputPath);
    } catch (err: unknown) {
      const msg = err instanceof FileAlreadyExistsError
        ? err.message
        : `Failed to write output file: ${err instanceof Error ? err.message : String(err)}`;
      console.error(msg);
      process.exit(2);
    }

    console.log(`Report written to: ${outputPath}`);
    process.exit(0);
  }

  if (args[0] === "run") {
    const configFlag = args.indexOf("--config");
    const configPath = configFlag !== -1 ? args[configFlag + 1] : undefined;
    if (!configPath) {
      console.error("run requires --config <file>\nRun 'boundarylab --help' for usage.");
      process.exit(2);
    }

    const formatFlag = args.indexOf("--format");
    const formatArg = formatFlag !== -1 ? args[formatFlag + 1] : undefined;
    if (formatArg !== undefined && formatArg !== "text" && formatArg !== "json") {
      console.error(`--format must be "text" or "json"`);
      process.exit(2);
    }
    const format = formatArg as "text" | "json" | undefined;

    const outputFlag = args.indexOf("--output");
    const output = outputFlag !== -1 ? args[outputFlag + 1] : undefined;

    const { runFromConfig } = await import("./run.js");
    const runOpts: { format?: "text" | "json"; output?: string } = {};
    if (format !== undefined) runOpts.format = format;
    if (output !== undefined) runOpts.output = output;
    await runFromConfig(configPath, runOpts);
    return;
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

    const formatFlag = args.indexOf("--format");
    const formatArg = formatFlag !== -1 ? args[formatFlag + 1] : undefined;
    if (formatArg !== undefined && formatArg !== "text" && formatArg !== "json") {
      console.error(`--format must be "text" or "json"`);
      process.exit(2);
    }
    const format = formatArg as "text" | "json" | undefined;

    const outputFlag = args.indexOf("--output");
    const output = outputFlag !== -1 ? args[outputFlag + 1] : undefined;

    const opts = { format, output };

    if (scenario === "delayed-response") {
      const { runDelayedResponseDemo } = await import("./demo.js");
      await runDelayedResponseDemo(variant, opts);
      return;
    }

    if (scenario === "permission-downgrade") {
      const { runPermissionDowngradeDemo } = await import("./demo.js");
      await runPermissionDowngradeDemo(variant, opts);
      return;
    }

    if (scenario !== "account-switch") {
      console.error(
        `Unknown scenario "${scenario}". Valid: account-switch, delayed-response, permission-downgrade`
      );
      process.exit(2);
    }

    const { runDemo } = await import("./demo.js");
    await runDemo(variant, opts);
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

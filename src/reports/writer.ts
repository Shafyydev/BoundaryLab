import { open } from "fs/promises";
import type { BoundaryLabReport } from "./types.js";

export class FileAlreadyExistsError extends Error {
  readonly path: string;
  constructor(path: string) {
    super(`Output file already exists: ${path}`);
    this.name = "FileAlreadyExistsError";
    this.path = path;
  }
}

/**
 * Write content exclusively to outputPath using the "wx" open flag.
 * This is atomic on most filesystems: exactly one concurrent caller wins.
 * Throws FileAlreadyExistsError if the file already exists (EEXIST).
 * Throws on any other write failure.
 */
async function writeExclusive(outputPath: string, content: string): Promise<void> {
  let fh;
  try {
    fh = await open(outputPath, "wx");
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") {
      throw new FileAlreadyExistsError(outputPath);
    }
    throw err;
  }
  try {
    await fh.writeFile(content, "utf-8");
  } finally {
    await fh.close();
  }
}

/**
 * Serialise a report to JSON and write it exclusively to outputPath.
 * Throws FileAlreadyExistsError if the file already exists.
 */
export async function writeReport(report: BoundaryLabReport, outputPath: string): Promise<void> {
  await writeExclusive(outputPath, JSON.stringify(report, null, 2));
}

/**
 * Write an HTML string exclusively to outputPath.
 * Throws FileAlreadyExistsError if the file already exists.
 */
export async function writeHtmlReport(html: string, outputPath: string): Promise<void> {
  await writeExclusive(outputPath, html);
}

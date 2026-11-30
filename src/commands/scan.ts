import { Command, Option } from "commander";
import { green, red, yellow } from "colorette";
import { resolve } from "node:path";
import { DEFAULT_VIDEO_EXTENSIONS } from "../core/files.js";
import { flagFolders, totals } from "../core/metrics.js";
import { buildReport, saveReport } from "../core/reports.js";
import { DEFAULT_CONCURRENCY, scanTree } from "../core/scan.js";
import { DEFAULT_ROOT, ROOT_ENV_VAR } from "../paths.js";
import { createProgressReporter } from "../ui/progress.js";
import { printFlaggedList, printFolderTable, printTotals } from "../ui/tables.js";

export const DEFAULT_THRESHOLD_MB = 0.5;

/** Everything a scan run needs, already parsed. */
export interface ScanRequest {
  root: string;
  thresholdMb: number;
  /** Omit for the default video extensions. */
  extensions?: string[];
  concurrency: number;
  cache: boolean;
  verbose: boolean;
  json: boolean;
}

/** Raw option values as commander hands them over. */
interface ScanFlags {
  root: string;
  threshold: number;
  extensions: string;
  concurrency: number;
  json: boolean;
  verbose: boolean;
  cache: boolean;
}

export function createScanCommand(): Command {
  return new Command("scan")
    .description(
      "Find every video under a folder and report size, runtime and MB per minute, " +
        "grouped by subfolder (default command)."
    )
    .addOption(
      new Option("-r, --root <path>", "Folder to scan. Every subfolder is searched.")
        .default(DEFAULT_ROOT, "the current directory")
        .env(ROOT_ENV_VAR)
    )
    .addOption(
      new Option("-t, --threshold <mbPerMinute>", "Flag folders heavier than this MB/min threshold.")
        .default(DEFAULT_THRESHOLD_MB)
        .argParser(parseFloat)
    )
    .addOption(
      new Option(
        "-e, --extensions <list>",
        "Comma-separated list of video file extensions to include."
      ).default(DEFAULT_VIDEO_EXTENSIONS.join(","))
    )
    .addOption(
      new Option("-c, --concurrency <number>", "Max files read at once.")
        .default(DEFAULT_CONCURRENCY)
        .argParser((value: string) => Math.max(1, parseInt(value, 10)))
    )
    .option("--json", "Output machine-readable JSON instead of a table.", false)
    .option("--verbose", "Log warnings for files whose duration cannot be read.", false)
    .option("--no-cache", "Re-read every file instead of reusing durations from previous scans.")
    .action((flags: ScanFlags) =>
      runScan({
        root: flags.root,
        thresholdMb: Number.isFinite(flags.threshold) ? flags.threshold : DEFAULT_THRESHOLD_MB,
        extensions: flags.extensions.split(","),
        concurrency: flags.concurrency,
        cache: flags.cache,
        verbose: flags.verbose,
        json: flags.json,
      })
    );
}

/** Scan, save a report, and print it (tables, or JSON with `json`). */
export async function runScan(request: ScanRequest): Promise<void> {
  const root = resolve(request.root);
  const progress = request.json ? undefined : createProgressReporter();
  const warn = progress?.warn ?? ((line: string) => console.error(line));

  try {
    progress?.start(root);
    const folders = await scanTree({
      root,
      extensions: request.extensions,
      concurrency: request.concurrency,
      cache: request.cache,
      onFolderProgress: progress?.onFolderProgress,
      onFileProgress: progress?.onFileProgress,
      onDurationFailure: request.verbose
        ? (path) => warn(yellow(`Could not read duration for ${path}`))
        : undefined,
    });

    if (!folders.length) {
      console.log(yellow(`No video files found in ${root}`));
      return;
    }

    const report = buildReport(root, folders, request.thresholdMb);
    const savedPath = await saveReport(report);

    if (request.json) {
      console.log(JSON.stringify(report, null, 2));
      console.error(green(`Results saved to ${savedPath}`));
      return;
    }

    printFolderTable(folders);
    printFlaggedList(flagFolders(folders, request.thresholdMb), request.thresholdMb);
    printTotals(totals(folders));
    console.log(green(`Results saved to ${savedPath}`));
  } catch (error) {
    console.error(red((error as Error).message));
    process.exitCode = 1;
  }
}

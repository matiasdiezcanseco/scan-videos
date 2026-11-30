import { Command, Option } from "commander";
import { red } from "colorette";
import { flagFolders, SORT_KEYS, sortFolders, type SortKey } from "../core/metrics.js";
import { loadReport, resolveReportPath } from "../core/reports.js";
import { RESULTS_DIR } from "../paths.js";
import { printFlaggedTable, printReportHeader } from "../ui/tables.js";

export const DEFAULT_SORT: SortKey = "weight";

/** Everything a results run needs, already parsed. */
export interface ResultsRequest {
  resultsDir?: string;
  /** Report to analyze (absolute, or relative to `resultsDir`); default: newest. */
  file?: string;
  /** Override the threshold stored in the report. */
  thresholdMb?: number;
  /** Order of the flagged folders, largest first. Default "weight". */
  sort?: SortKey;
  /** Show only the first N flagged folders (after sorting). */
  limit?: number;
  json: boolean;
}

interface ResultsFlags {
  resultsDir: string;
  file?: string;
  threshold?: number;
  sort: SortKey;
  limit?: number;
  json: boolean;
}

export function createResultsCommand(): Command {
  return new Command("results")
    .description("Re-check a saved scan report against a (possibly different) threshold.")
    .addOption(
      new Option(
        "-d, --results-dir <path>",
        "Directory that contains saved scan reports."
      ).default(RESULTS_DIR)
    )
    .addOption(
      new Option(
        "-f, --file <filename>",
        "Specific report file to analyze (defaults to the most recent)."
      )
    )
    .addOption(
      new Option(
        "-t, --threshold <mbPerMinute>",
        "Override the MB/min threshold used to flag folders."
      ).argParser(parseFloat)
    )
    .addOption(
      new Option(
        "-s, --sort <key>",
        "Order folders by weight per minute or by total size (largest first)."
      )
        .choices(SORT_KEYS)
        .default(DEFAULT_SORT)
    )
    .addOption(
      new Option("-l, --limit <count>", "Only display the first N folders.").argParser(
        (value: string) => Math.max(1, parseInt(value, 10))
      )
    )
    .option("--json", "Emit JSON instead of tables.", false)
    .action((flags: ResultsFlags) =>
      runResults({
        resultsDir: flags.resultsDir,
        file: flags.file,
        thresholdMb: flags.threshold,
        sort: flags.sort,
        limit: flags.limit,
        json: flags.json,
      })
    );
}

/** Re-flag a saved report against a (possibly new) threshold and print it. */
export async function runResults(request: ResultsRequest): Promise<void> {
  try {
    const filePath = await resolveReportPath(request.resultsDir, request.file);
    const report = await loadReport(filePath);
    const thresholdMb = Number.isFinite(request.thresholdMb)
      ? request.thresholdMb!
      : report.thresholdMbPerMinute;

    const sort = request.sort ?? DEFAULT_SORT;
    const flagged = sortFolders(flagFolders(report.folders, thresholdMb), sort);
    const shown = request.limit ? flagged.slice(0, request.limit) : flagged;

    if (request.json) {
      console.log(
        JSON.stringify(
          {
            sourceFile: filePath,
            generatedAt: report.generatedAt,
            root: report.root,
            threshold: thresholdMb,
            sortedBy: sort,
            flaggedCount: shown.length,
            flagged: shown,
          },
          null,
          2
        )
      );
      return;
    }

    printReportHeader(filePath, report, thresholdMb, flagged.length);
    printFlaggedTable(shown, thresholdMb, sort);
  } catch (error) {
    console.error(red((error as Error).message));
    process.exitCode = 1;
  }
}

import { bold, cyan, green, red, yellow } from "colorette";
import { SORT_LABELS, type FolderStats, type SortKey, type Totals } from "../core/metrics.js";
import type { Report } from "../core/reports.js";
import { formatBytes, formatDuration, formatWeightPerMinute } from "./format.js";

export function printFolderTable(folders: readonly FolderStats[]) {
  console.log(`\n${bold(cyan("Folders"))}`);
  console.table(
    folders.map((entry) => ({
      Folder: entry.name,
      Videos: entry.videoCount,
      Duration: formatDuration(entry.totalDurationSeconds),
      Size: formatBytes(entry.totalSizeBytes),
      "Weight/Min": formatWeightPerMinute(entry.weightPerMinuteMb),
      "Missing Durations": entry.durationFailures,
    }))
  );
}

/** One line per folder over the threshold (used after a scan). */
export function printFlaggedList(flagged: readonly FolderStats[], thresholdMb: number) {
  console.log(`\n${bold("Threshold check")} (>${thresholdMb} MB/min)`);
  if (!flagged.length) {
    console.log(green("No folders exceed the weight per minute threshold."));
    return;
  }
  for (const entry of flagged) {
    console.log(
      red(
        ` ⚠ ${entry.name}: ${formatWeightPerMinute(entry.weightPerMinuteMb)} ` +
          `(videos=${entry.videoCount}, duration=${formatDuration(entry.totalDurationSeconds)})`
      )
    );
  }
}

export function printTotals(all: Totals) {
  console.log(`\n${bold(cyan("Totals"))}`);
  console.log(
    `${all.videos} videos, ${formatDuration(all.durationSeconds)} of runtime, ` +
      `${formatBytes(all.sizeBytes)} stored, ` +
      `${formatWeightPerMinute(all.weightPerMinuteMb)} average weight.`
  );
}

/** Header for the `results` command. */
export function printReportHeader(
  filePath: string,
  report: Report,
  thresholdMb: number,
  flaggedCount: number
) {
  console.log(`\n${bold(cyan("Saved report"))}: ${filePath} (generated ${report.generatedAt})`);
  console.log(
    `Threshold: ${thresholdMb} MB/min — ${flaggedCount}/${report.totalFolders} folders exceed it.`
  );
}

/** Table of folders over the threshold, already sorted by `sort` (used by `results`). */
export function printFlaggedTable(
  folders: readonly FolderStats[],
  thresholdMb: number,
  sort: SortKey
) {
  if (!folders.length) {
    console.log(green(`No folders exceed ${thresholdMb} MB/min.`));
    return;
  }
  // The column being sorted on comes right after the folder name.
  const weight = (entry: FolderStats) => formatWeightPerMinute(entry.weightPerMinuteMb);
  const size = (entry: FolderStats) => formatBytes(entry.totalSizeBytes);
  console.table(
    folders.map((entry) => ({
      Folder: entry.name,
      ...(sort === "size"
        ? { Size: size(entry), "Weight/Min": weight(entry) }
        : { "Weight/Min": weight(entry), Size: size(entry) }),
      Videos: entry.videoCount,
      Duration: formatDuration(entry.totalDurationSeconds),
      "Missing Durations": entry.durationFailures,
    }))
  );
  console.log(
    yellow(`Showing ${folders.length} folders sorted by ${SORT_LABELS[sort]} (largest first).`)
  );
}

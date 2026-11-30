import { bold, cyan, dim, yellow } from "colorette";
import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { DEFAULT_THRESHOLD_MB, runScan } from "../commands/scan.js";
import { DEFAULT_SORT, runResults } from "../commands/results.js";
import type { SortKey } from "../core/metrics.js";
import { listReports } from "../core/reports.js";
import { DEFAULT_CONCURRENCY } from "../core/scan.js";
import { CLI_NAME, DEFAULT_ROOT, ROOT_ENV_VAR } from "../paths.js";
import { formatDate } from "./format.js";
import { loadPreferences, savePreferences } from "./preferences.js";
import {
  Separator,
  confirm,
  endPromptSession,
  input,
  isPromptCancelled,
  number,
  select,
  startPromptSession,
} from "./prompts.js";

type Action = "scan" | "results" | "exit";

/** The menu shown when the CLI runs in a terminal with no arguments. */
export async function runInteractive(): Promise<void> {
  console.log(`\n${bold(cyan(CLI_NAME))} ${dim("(Ctrl+C to quit)")}\n`);

  startPromptSession();
  try {
    let first = true;
    while (true) {
      const action = await select<Action>({
        message: first ? "What do you want to do?" : "What next?",
        choices: [
          {
            name: "Scan a folder",
            value: "scan",
            description: "Find every video in a folder tree and measure size, runtime and MB/min.",
          },
          {
            name: "Review a saved report",
            value: "results",
            description: "Re-check a previous scan with a different threshold.",
          },
          new Separator(),
          { name: "Exit", value: "exit" },
        ],
      });
      first = false;

      if (action === "exit") return;
      if (action === "scan") await scanFlow();
      if (action === "results") await resultsFlow();
      console.log();
    }
  } catch (error) {
    // Ctrl+C inside a prompt: leave quietly instead of printing a stack trace.
    if (isPromptCancelled(error)) return;
    throw error;
  } finally {
    endPromptSession();
  }
}

async function scanFlow(): Promise<void> {
  const prefs = await loadPreferences();

  const root = await input({
    message: "Folder to scan (results are grouped by its subfolders):",
    default: prefs.root ?? process.env[ROOT_ENV_VAR] ?? resolve(DEFAULT_ROOT),
    validate: async (value) => (await isDirectory(value.trim())) || "That folder does not exist.",
  });

  const thresholdMb = await number({
    message: "Flag folders heavier than how many MB per minute?",
    default: prefs.threshold ?? DEFAULT_THRESHOLD_MB,
    min: 0,
    step: "any",
    required: true,
  });

  let concurrency = prefs.concurrency ?? DEFAULT_CONCURRENCY;
  let cache = true;
  let verbose = false;

  const tweak = await confirm({
    message: "Change advanced settings (parallelism, cache, logging)?",
    default: false,
  });
  if (tweak) {
    concurrency = await number({
      message: "How many files to read at once?",
      default: concurrency,
      min: 1,
      max: 64,
      required: true,
    });
    cache = await confirm({
      message: "Reuse durations from earlier scans? (much faster)",
      default: true,
    });
    verbose = await confirm({
      message: "List every file whose duration can't be read?",
      default: false,
    });
  }

  const resolvedRoot = resolve(root.trim());
  await savePreferences({ root: resolvedRoot, threshold: thresholdMb, concurrency });

  printEquivalentCommand([
    "scan",
    "-r",
    quote(resolvedRoot),
    "-t",
    String(thresholdMb),
    ...(concurrency !== DEFAULT_CONCURRENCY ? ["-c", String(concurrency)] : []),
    ...(cache ? [] : ["--no-cache"]),
    ...(verbose ? ["--verbose"] : []),
  ]);

  await runScan({ root: resolvedRoot, thresholdMb, concurrency, cache, verbose, json: false });
}

async function resultsFlow(): Promise<void> {
  const reports = await listReports();
  if (!reports.length) {
    console.log(yellow("No saved reports yet. Run a scan first."));
    return;
  }

  const report = await select({
    message: "Which report?",
    pageSize: 10,
    choices: reports.map((entry, index) => ({
      name: `${formatDate(entry.generatedAt)}  ${entry.root}` + (index === 0 ? dim("  (latest)") : ""),
      value: entry,
      description: `${entry.totalFolders} folders, threshold ${entry.thresholdMbPerMinute} MB/min`,
    })),
  });

  const thresholdMb = await number({
    message: "Flag folders heavier than how many MB per minute?",
    default: report.thresholdMbPerMinute,
    min: 0,
    step: "any",
    required: true,
  });

  const prefs = await loadPreferences();
  const sort = await select<SortKey>({
    message: "Sort folders by?",
    default: prefs.sort ?? DEFAULT_SORT,
    choices: [
      {
        name: "Weight per minute",
        value: "weight",
        description: "Most storage per minute of video first: where re-encoding saves the most.",
      },
      {
        name: "Total size",
        value: "size",
        description: "Biggest folders on disk first.",
      },
    ],
  });
  await savePreferences({ sort });

  const limit = await number({
    message: "Show at most how many folders? (leave empty for all)",
    min: 1,
    required: false,
  });

  printEquivalentCommand([
    "results",
    "-f",
    quote(report.fileName),
    "-t",
    String(thresholdMb),
    ...(sort !== DEFAULT_SORT ? ["-s", sort] : []),
    ...(limit ? ["-l", String(limit)] : []),
  ]);

  await runResults({ file: report.path, thresholdMb, sort, limit, json: false });
}

/** Show the flags that would repeat this run, so they are easy to learn. */
function printEquivalentCommand(args: string[]) {
  console.log(dim(`\nSame as: ${CLI_NAME} ${args.join(" ")}\n`));
}

function quote(value: string): string {
  return /\s/.test(value) ? `"${value}"` : value;
}

async function isDirectory(path: string): Promise<boolean> {
  if (!path) return false;
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

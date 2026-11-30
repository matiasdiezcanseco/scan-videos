import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { RESULTS_DIR } from "../paths.js";
import { flagFolders, type FolderStats } from "./metrics.js";

/** A saved scan, as written to `results/scan-<timestamp>.json`. */
export interface Report {
  generatedAt: string;
  root: string;
  thresholdMbPerMinute: number;
  totalFolders: number;
  flaggedFolders: number;
  flaggedFolderNames: string[];
  folders: FolderStats[];
}

/** Report metadata for choosing one without keeping every report in memory. */
export interface ReportSummary {
  path: string;
  fileName: string;
  generatedAt: string;
  root: string;
  totalFolders: number;
  thresholdMbPerMinute: number;
}

export function buildReport(root: string, folders: FolderStats[], thresholdMb: number): Report {
  const flagged = flagFolders(folders, thresholdMb);
  return {
    generatedAt: new Date().toISOString(),
    root,
    thresholdMbPerMinute: thresholdMb,
    totalFolders: folders.length,
    flaggedFolders: flagged.length,
    flaggedFolderNames: flagged.map((entry) => entry.name),
    folders,
  };
}

/** Write the report to `dir` and return its path. */
export async function saveReport(report: Report, dir: string = RESULTS_DIR): Promise<string> {
  await mkdir(dir, { recursive: true });
  const timestamp = report.generatedAt.replace(/[:.]/g, "-");
  const filePath = join(dir, `scan-${timestamp}.json`);
  await writeFile(filePath, JSON.stringify(report, null, 2), "utf8");
  return filePath;
}

export async function loadReport(filePath: string): Promise<Report> {
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`File not found: ${filePath}`);
    }
    throw error;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`Failed to parse report ${filePath}: ${(error as Error).message}`);
  }
  const report = upgradeLegacyReport(raw);
  if (!report) {
    throw new Error(`Failed to parse report ${filePath}: missing folder data`);
  }
  return report;
}

/** Shape written by versions before the folder terminology (still readable). */
interface LegacyReport {
  generatedAt: string;
  root: string;
  thresholdMbPerMinute: number;
  flaggedSeriesList?: string[];
  series: Array<Omit<FolderStats, "name" | "path"> & { seriesName: string; seriesPath: string }>;
}

/** Return a current-format report, converting the legacy one; null if neither. */
function upgradeLegacyReport(raw: unknown): Report | null {
  const candidate = raw as Partial<Report> & Partial<LegacyReport>;
  if (Array.isArray(candidate?.folders)) return candidate as Report;
  if (!Array.isArray(candidate?.series)) return null;

  const legacy = candidate as LegacyReport;
  const folders = legacy.series.map(({ seriesName, seriesPath, ...stats }) => ({
    name: seriesName,
    path: seriesPath,
    ...stats,
  }));
  const flagged = legacy.flaggedSeriesList ?? flagFolders(folders, legacy.thresholdMbPerMinute).map((f) => f.name);
  return {
    generatedAt: legacy.generatedAt,
    root: legacy.root,
    thresholdMbPerMinute: legacy.thresholdMbPerMinute,
    totalFolders: folders.length,
    flaggedFolders: flagged.length,
    flaggedFolderNames: flagged,
    folders,
  };
}

/** Every readable report in `dir`, newest first. Unreadable files are skipped. */
export async function listReports(dir: string = RESULTS_DIR): Promise<ReportSummary[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }

  const summaries = await Promise.all(
    names
      .filter((name) => name.endsWith(".json"))
      .map(async (fileName): Promise<ReportSummary | null> => {
        const path = join(dir, fileName);
        try {
          const report = await loadReport(path);
          return {
            path,
            fileName,
            generatedAt: report.generatedAt,
            root: report.root,
            totalFolders: report.totalFolders,
            thresholdMbPerMinute: report.thresholdMbPerMinute,
          };
        } catch {
          return null;
        }
      })
  );

  return summaries
    .filter((entry): entry is ReportSummary => entry !== null)
    .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
}

/**
 * Path of the report to analyze: `file` (absolute, or relative to `dir`)
 * when given, otherwise the newest report in `dir`.
 */
export async function resolveReportPath(dir: string = RESULTS_DIR, file?: string): Promise<string> {
  const directory = resolve(dir);
  if (file) {
    const candidate = isAbsolute(file) ? file : join(directory, file);
    const info = await stat(candidate).catch(() => null);
    if (!info) throw new Error(`File not found: ${candidate}`);
    if (!info.isFile()) throw new Error(`${candidate} exists but is not a file.`);
    return candidate;
  }

  if (!(await stat(directory).catch(() => null))) {
    throw new Error(`Results directory not found: ${directory}`);
  }
  const [latest] = await listReports(directory);
  if (!latest) throw new Error(`No JSON reports found in ${directory}`);
  return latest.path;
}

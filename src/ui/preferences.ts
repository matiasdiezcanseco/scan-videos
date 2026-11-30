import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { SortKey } from "../core/metrics.js";
import { PREFERENCES_PATH } from "../paths.js";

/** Answers remembered between interactive sessions. */
export interface Preferences {
  root?: string;
  threshold?: number;
  concurrency?: number;
  sort?: SortKey;
}

export async function loadPreferences(): Promise<Preferences> {
  try {
    return JSON.parse(await readFile(PREFERENCES_PATH, "utf8")) as Preferences;
  } catch {
    return {};
  }
}

/** Merge `changes` into the saved preferences, keeping the other answers. */
export async function savePreferences(changes: Preferences): Promise<void> {
  try {
    const merged = { ...(await loadPreferences()), ...changes };
    await mkdir(dirname(PREFERENCES_PATH), { recursive: true });
    await writeFile(PREFERENCES_PATH, JSON.stringify(merged, null, 2), "utf8");
  } catch {
    // Remembering answers is a convenience; never fail the run over it.
  }
}

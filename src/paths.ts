import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Project folder (parent of `src/`). Reports and the duration cache live here,
 * so the CLI behaves the same no matter which directory it is launched from.
 */
export const PROJECT_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  ".."
);

export const RESULTS_DIR = join(PROJECT_ROOT, "results");
export const CACHE_PATH = join(PROJECT_ROOT, ".cache", "durations.json");
export const PREFERENCES_PATH = join(PROJECT_ROOT, ".cache", "preferences.json");

/** Version from package.json, so `--version` never drifts from it. */
export const VERSION: string = JSON.parse(
  readFileSync(join(PROJECT_ROOT, "package.json"), "utf8")
).version;

/** Name of the installed command, used in help and hint text. */
export const CLI_NAME = "scan-videos";

/** Environment variable that sets the default folder to scan. */
export const ROOT_ENV_VAR = "SCAN_VIDEOS_ROOT";

/** Folder scanned when neither --root nor ROOT_ENV_VAR is given. */
export const DEFAULT_ROOT = ".";

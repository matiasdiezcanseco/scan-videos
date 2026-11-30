import { execFile } from "node:child_process";
import { promisify } from "node:util";
import ffprobe from "ffprobe-static";

const execFileAsync = promisify(execFile);
const PROBE_TIMEOUT_MS = 120_000;

/**
 * Measure a duration with ffprobe. Works for any format but reads megabytes
 * per file, so it is the fallback, not the default. Null on any failure.
 */
export async function probeDuration(filePath: string): Promise<number | null> {
  if (!ffprobe?.path) {
    throw new Error("ffprobe binary is not available.");
  }

  try {
    const { stdout } = await execFileAsync(
      ffprobe.path,
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { timeout: PROBE_TIMEOUT_MS, windowsHide: true }
    );
    const duration = parseFloat(stdout.trim());
    return Number.isFinite(duration) ? duration : null;
  } catch {
    return null;
  }
}

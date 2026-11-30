import { cyan, dim, yellow } from "colorette";
import type { FileProgress, FolderProgress } from "../core/scan.js";
import { formatDuration } from "./format.js";

const REDRAW_INTERVAL_MS = 100;

/**
 * Prints one line per finished folder plus, in a terminal, a live status line
 * with file counts and an ETA that is redrawn in place underneath them.
 */
export function createProgressReporter() {
  const live = Boolean(process.stdout.isTTY);
  let status = "";
  let lastDraw = 0;
  let readStart = 0;

  const draw = () => {
    if (live && status) process.stdout.write(`\r\x1b[2K${dim(status)}`);
  };
  const clear = () => {
    if (live && status) process.stdout.write("\r\x1b[2K");
  };
  /** Print a permanent line above the live status line. */
  const log = (line: string) => {
    clear();
    console.log(line);
    draw();
  };

  /** Call before scanning; listing a large tree can take a few seconds. */
  const start = (root: string) => log(cyan(`Looking for videos in ${root}...`));

  const onFolderProgress = ({ total, completed, folderName }: FolderProgress) => {
    if (total === 0 || completed === 0) return;

    const percent = Math.min(100, Math.round((completed / total) * 100));
    const label = folderName ? `Finished ${folderName}` : "Progress update";
    log(yellow(`[${completed}/${total}] ${percent}% - ${label}`));

    if (completed === total) {
      clear();
      status = "";
    }
  };

  const onFileProgress = ({ total, done, cached }: FileProgress) => {
    const now = Date.now();
    if (done === 0) {
      readStart = now;
      log(cyan(`Found ${total} videos. Reading durations (cached ones are instant)...`));
    }
    if (!live) return;

    // ETA from the reading rate only; cache hits finish instantly.
    const read = done - cached;
    const rate = read > 0 ? read / ((now - readStart) / 1000) : 0;
    const remaining = total - done;
    const eta = remaining > 0 && rate > 0 ? `, about ${formatDuration(remaining / rate)} left` : "";
    const percent = total ? Math.floor((done / total) * 100) : 100;
    status = `  ${done}/${total} files (${percent}%), ${cached} from cache${eta}`;

    if (now - lastDraw > REDRAW_INTERVAL_MS || done === total) {
      lastDraw = now;
      draw();
    }
  };

  /** For warnings printed mid-scan, so they don't collide with the status line. */
  const warn = (line: string) => {
    clear();
    console.warn(line);
    draw();
  };

  return { start, onFolderProgress, onFileProgress, warn };
}

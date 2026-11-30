const BYTES_IN_MB = 1024 * 1024;

/** Totals for one scanned folder: a subfolder of the root, or the root's own files. */
export interface FolderStats {
  /** Subfolder name, or ROOT_FILES_NAME for videos sitting directly in the root. */
  name: string;
  path: string;
  videoCount: number;
  totalDurationSeconds: number;
  totalSizeBytes: number;
  weightPerMinuteMb: number;
  /** Videos whose duration could not be read (counted in size, not runtime). */
  durationFailures: number;
}

export interface Totals {
  videos: number;
  durationSeconds: number;
  sizeBytes: number;
  weightPerMinuteMb: number;
}

/** Storage cost in MB per minute of video; 0 when there is no runtime. */
export function weightPerMinuteMb(sizeBytes: number, durationSeconds: number): number {
  const minutes = durationSeconds / 60;
  return minutes > 0 ? sizeBytes / BYTES_IN_MB / minutes : 0;
}

/** What a list of folders can be ordered by; always largest first. */
export const SORT_KEYS = ["weight", "size"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export const SORT_LABELS: Record<SortKey, string> = {
  weight: "weight per minute",
  size: "total size",
};

/** A sorted copy, largest first: MB/min for "weight", bytes on disk for "size". */
export function sortFolders(folders: readonly FolderStats[], key: SortKey): FolderStats[] {
  const value = (folder: FolderStats) =>
    key === "size" ? folder.totalSizeBytes : folder.weightPerMinuteMb;
  return [...folders].sort((a, b) => value(b) - value(a));
}

/** Folders heavier than `thresholdMb` MB/min, in the order given. */
export function flagFolders(folders: readonly FolderStats[], thresholdMb: number): FolderStats[] {
  return folders.filter((entry) => entry.weightPerMinuteMb > thresholdMb);
}

export function totals(folders: readonly FolderStats[]): Totals {
  let videos = 0;
  let durationSeconds = 0;
  let sizeBytes = 0;
  for (const entry of folders) {
    videos += entry.videoCount;
    durationSeconds += entry.totalDurationSeconds;
    sizeBytes += entry.totalSizeBytes;
  }
  return {
    videos,
    durationSeconds,
    sizeBytes,
    weightPerMinuteMb: weightPerMinuteMb(sizeBytes, durationSeconds),
  };
}

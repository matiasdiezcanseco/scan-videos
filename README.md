# scan-videos

CLI that scans a folder tree for video files and estimates how much storage they use. Point it at a large folder with any amount of nesting: it finds every video at any depth, reads each one's size and duration, and reports the **weight per minute** (MB of storage per minute of video), grouped by the folder's subfolders. Folders heavier than a threshold are highlighted, so you can quickly see where re-encoding or cleanup would save the most space.

## Requirements

- Node.js 20 or newer (the project executes TypeScript directly via [`tsx`](https://github.com/esbuild-kit/tsx)).
- ffprobe is bundled via [`ffprobe-static`](https://www.npmjs.com/package/ffprobe-static), so no external FFmpeg installation is necessary.

## Installation

```bash
npm install
npm link
```

`npm link` puts a `scan-videos` command on your `PATH` that you can run from any directory. It runs the TypeScript source directly, so edits take effect without a rebuild. Run `npm unlink -g scan-videos` to remove it. Without it, use `npm start -- <options>` from the project folder instead.

## Interactive mode

Run `scan-videos` with no arguments and it asks what you want to do:

```
? What do you want to do?
❯ Scan a folder
  Review a saved report
  ──────────────
  Exit
```

Each choice walks you through its settings with sensible defaults (folder to scan, MB/min threshold, which saved report, and so on), so you don't need to remember any flags. Your last answers are remembered in `.cache/preferences.json` and offered as defaults next time. Before running, it prints the equivalent command (for example `Same as: scan-videos scan -r "D:\Videos" -t 25`) in case you want to script it. `scan-videos menu` opens the same menu explicitly.

## Commands and flags

For scripting, the CLI (built with [commander](https://github.com/tj/commander.js)) also takes subcommands and flags:

| Command                  | What it does                                                      |
| ------------------------ | ----------------------------------------------------------------- |
| `scan-videos`            | Interactive menu (when run in a terminal with no arguments).      |
| `scan-videos scan`       | Scan a folder. The default, so `scan-videos -r <path>` works too. |
| `scan-videos results`    | Re-check a saved report.                                          |
| `scan-videos help <cmd>` | Show the options for a subcommand.                                |

### Scanning

```bash
scan-videos --root "D:\Videos" --threshold 25
```

How the tree is grouped:

- Every immediate subfolder of the root becomes one row, and includes all videos below it at any depth.
- Videos sitting directly in the root get their own `(root folder)` row.
- Folders with no videos are left out.

While it runs you'll see a line per finished folder and a live counter with an ETA. Every run also saves a JSON report to the project's `results/scan-<timestamp>.json`, whatever directory you run it from.

| Flag                      | Description                                                                 |
| ------------------------- | --------------------------------------------------------------------------- |
| `-r, --root <path>`       | Folder to scan. Defaults to `$SCAN_VIDEOS_ROOT`, else the current directory. |
| `-t, --threshold <mb>`    | MB per minute above which a folder is flagged. Default `0.5`.               |
| `-e, --extensions <list>` | Comma-separated list of video file extensions to include.                   |
| `-c, --concurrency <n>`   | Max files read at once. Defaults to `16`.                                   |
| `--json`                  | Output JSON instead of the formatted tables.                                |
| `--verbose`               | Log every file whose duration could not be read.                            |
| `--no-cache`              | Re-read every file instead of reusing cached durations.                     |

To skip typing the folder every time, set `SCAN_VIDEOS_ROOT` once (PowerShell shown). In a new terminal, `scan-videos scan` then uses it, and the interactive menu suggests it:

```powershell
setx SCAN_VIDEOS_ROOT "D:\Videos"
```

### How durations are read

For MKV/WebM and MP4/MOV/M4V files, the duration is read straight from the container header (`src/duration/`), which needs only a few KB per file. ffprobe is used only for other formats, or when a header has no usable duration. On a network share this is several times faster than running ffprobe on every file, which reads megabytes of each file to analyze its streams.

### Duration cache

Reading every file is still the slow part of a scan, especially over a network share. Durations are cached per file in `.cache/durations.json`, keyed by path, file size and modification time, so later scans only read new or changed files. Entries for deleted files are pruned automatically. Pass `--no-cache` to force a full re-read, or delete the `.cache` folder to reset it.

### Re-check saved reports

```bash
scan-videos results --threshold 25 --limit 20            # densest folders (MB per minute)
scan-videos results --threshold 0 --sort size --limit 20 # biggest folders on disk
```

Only folders over the threshold are listed, so use `--threshold 0` to rank every folder.

| Flag                       | Description                                                                            |
| -------------------------- | -------------------------------------------------------------------------------------- |
| `-d, --results-dir <path>` | Directory to read reports from (default: the project's `results/`).                    |
| `-f, --file <name>`        | Analyze a specific report instead of the most recent one.                              |
| `-t, --threshold <mb>`     | Override the weight-per-minute threshold (defaults to the value stored in the report). |
| `-s, --sort <key>`         | `weight` (MB per minute, default) or `size` (total bytes on disk), largest first.      |
| `-l, --limit <n>`          | Show only the first `n` folders after sorting.                                         |
| `--json`                   | Emit JSON payload for piping into other tools.                                         |

### Example output

```
Folders
┌─────────┬────────────────┬────────┬────────────┬───────────┬───────────────┬───────────────────┐
│ (index) │ Folder         │ Videos │ Duration   │ Size      │ Weight/Min    │ Missing Durations │
├─────────┼────────────────┼────────┼────────────┼───────────┼───────────────┼───────────────────┤
│ 0       │ 'Recordings'   │ 120    │ '41:10:03' │ '512 GB'  │ '212.3 MB/min' │ 0                │
│ 1       │ 'Archive'      │ 55     │ '20:02:15' │ '120 GB'  │ '102.2 MB/min' │ 0                │
│ 2       │ '(root folder)'│ 3      │ '1:30:00'  │ '2.1 GB'  │ '23.9 MB/min'  │ 0                │
└─────────┴────────────────┴────────┴────────────┴───────────┴───────────────┴───────────────────┘

Threshold check (>150 MB/min)
 ⚠ Recordings: 212.30 MB/min (videos=120, duration=41:10:03)

Totals
178 videos, 62:42:18 of runtime, 634 GB stored, 172.6 MB/min average weight.
```

### JSON output

```bash
scan-videos --root "D:\Videos" --json > report.json
```

The JSON payload lists every folder plus how many exceeded the threshold. Reports saved by older versions (which used a `series` field) still load in `scan-videos results`.

## Development

- `npm test` — Run the test suite (`node:test` via tsx; fixtures in `test/fixtures`).
- `npm run typecheck` — Type-check source and tests.
- `npm run dev` — Run the CLI in watch mode.

### Project structure

```
src/
  cli.ts          Commander setup; opens the menu when run with no arguments
  commands/       One file per subcommand: flag definitions + run function
  core/           Scanning logic; never prints, never knows about the CLI
    scan.ts         scanTree(): list videos, read durations, total per folder
    files.ts        Folder walking and video listing
    cache.ts        Per-file duration cache
    limiter.ts      Concurrency limiter
    metrics.ts      MB/min, threshold flagging, totals
    reports.ts      Save, list, load and pick saved reports
  duration/       Reading a file's duration
    index.ts        Header first, ffprobe as fallback
    matroska.ts     MKV/WebM header parser
    mp4.ts          MP4/MOV/M4V header parser
    ffprobe.ts      ffprobe fallback
  ui/             Terminal output: tables, progress line, interactive menu
  paths.ts        Command name, env var, and where results, cache and preferences live
```

The rule: `core/` and `duration/` do the work and return data; `commands/` and `ui/` turn that into terminal output. The interactive menu and the flags both call the same `runScan` / `runResults` functions in `commands/`.

Adjust `DEFAULT_VIDEO_EXTENSIONS` in `src/core/files.ts` to include other file types.

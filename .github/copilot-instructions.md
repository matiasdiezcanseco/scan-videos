# scan-videos

Node.js + TypeScript CLI that scans a folder tree for video files and estimates their storage weight (MB per minute of runtime), grouped by the root's immediate subfolders. Keep the tool content-agnostic: it measures video files, whatever they contain.

- Layout and module rules are described under "Project structure" in README.md: `core/` and `duration/` return data and never print; `commands/` and `ui/` handle terminal output.
- Run `npm run typecheck` and `npm test` before considering a change done.
- Write code, comments, commit messages and docs in English.

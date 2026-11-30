#!/usr/bin/env node
// Entry point for the `scan-videos` command: runs the TypeScript source via tsx.

// Node does file I/O on a thread pool of 4 by default, which caps parallel
// reads on a network share. It must be sized before the first fs call, so set
// it here and load everything else with dynamic imports afterwards.
process.env.UV_THREADPOOL_SIZE ??= "16";

const { register } = await import("tsx/esm/api");
register();
await import("../src/cli.ts");

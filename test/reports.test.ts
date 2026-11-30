import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  buildReport,
  listReports,
  loadReport,
  resolveReportPath,
  saveReport,
} from "../src/core/reports.js";
import type { FolderStats } from "../src/core/metrics.js";
import { tempDir } from "./helpers.js";

const folder = (name: string, weight: number): FolderStats => ({
  name,
  path: name,
  videoCount: 1,
  totalDurationSeconds: 60,
  totalSizeBytes: 1,
  weightPerMinuteMb: weight,
  durationFailures: 0,
});

describe("reports", () => {
  test("buildReport flags folders over the threshold", () => {
    const report = buildReport("/videos", [folder("heavy", 30), folder("light", 5)], 10);
    assert.equal(report.totalFolders, 2);
    assert.equal(report.flaggedFolders, 1);
    assert.deepEqual(report.flaggedFolderNames, ["heavy"]);
    assert.equal(report.thresholdMbPerMinute, 10);
  });

  test("save, list newest first, load, and resolve", async () => {
    const { dir, cleanup } = await tempDir();
    try {
      const older = { ...buildReport("/old", [folder("a", 1)], 1), generatedAt: "2026-01-01T00:00:00.000Z" };
      const newer = { ...buildReport("/new", [folder("b", 1)], 2), generatedAt: "2026-06-01T00:00:00.000Z" };
      const olderPath = await saveReport(older, dir);
      const newerPath = await saveReport(newer, dir);
      await writeFile(join(dir, "broken.json"), "{oops");
      await writeFile(join(dir, "notes.txt"), "ignored");

      const listed = await listReports(dir);
      assert.deepEqual(listed.map((r) => r.root), ["/new", "/old"]);
      assert.equal(listed[0].thresholdMbPerMinute, 2);

      assert.deepEqual(await loadReport(olderPath), older);
      assert.equal(await resolveReportPath(dir), newerPath);
      assert.equal(await resolveReportPath(dir, listed[1].fileName), olderPath);
    } finally {
      await cleanup();
    }
  });

  test("clear errors", async () => {
    const { dir, cleanup } = await tempDir();
    try {
      await assert.rejects(resolveReportPath(join(dir, "missing")), /Results directory not found/);
      await assert.rejects(resolveReportPath(dir), /No JSON reports found/);
      await assert.rejects(resolveReportPath(dir, "nope.json"), /File not found/);
      await writeFile(join(dir, "bad.json"), "{}");
      await assert.rejects(loadReport(join(dir, "bad.json")), /missing folder data/);
      assert.deepEqual(await listReports(join(dir, "missing")), []);
    } finally {
      await cleanup();
    }
  });
});

describe("legacy reports", () => {
  test("reports saved before the folder terminology still load", async () => {
    const { dir, cleanup } = await tempDir();
    try {
      const stats = {
        videoCount: 2,
        totalDurationSeconds: 120,
        totalSizeBytes: 5,
        weightPerMinuteMb: 7,
        durationFailures: 0,
      };
      const legacy = {
        generatedAt: "2025-01-01T00:00:00.000Z",
        root: "/old",
        thresholdMbPerMinute: 5,
        totalSeries: 1,
        flaggedSeries: 1,
        flaggedSeriesList: ["X"],
        series: [{ seriesName: "X", seriesPath: "/old/X", ...stats }],
      };
      const path = join(dir, "scan-legacy.json");
      await writeFile(path, JSON.stringify(legacy));

      const report = await loadReport(path);
      assert.deepEqual(report.folders, [{ name: "X", path: "/old/X", ...stats }]);
      assert.equal(report.totalFolders, 1);
      assert.deepEqual(report.flaggedFolderNames, ["X"]);
      assert.equal((await listReports(dir))[0].totalFolders, 1);
    } finally {
      await cleanup();
    }
  });
});

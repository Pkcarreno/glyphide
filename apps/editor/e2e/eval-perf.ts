import type { ChildProcess } from "node:child_process";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import type {
  EvalReport,
  MemorySoakSummary,
  MetricSummary,
} from "./eval-types.ts";
import {
  attachStrictErrorGuards,
  clickClearOutput,
  clickRunAndWait,
  disableAutoRun,
  getOutputSection,
  installPerfObservers,
  RUN_BUTTON_NAME,
  readGlyphideMeasures,
  readPerfSnapshot,
  replaceEditorCode,
  resetPerfMetrics,
  STOP_BUTTON_NAME,
  sampleCdpMemory,
  switchToMicroPython,
  waitForEngineReady,
} from "./helpers.ts";

const E2E_DIR = path.dirname(fileURLToPath(import.meta.url));
const EDITOR_DIR = path.resolve(E2E_DIR, "..");
const ROOT_DIR = path.resolve(EDITOR_DIR, "../..");
const PREVIEW_PORT = 4179;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}`;

interface CliOptions {
  cpuThrottlingRate: number;
  outPath: string;
  runs: number;
  skipBuild: boolean;
}

function parsePositiveInt(raw: string | undefined, min: number): number | null {
  if (!raw) {
    return null;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= min ? parsed : null;
}

function parseCliArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    cpuThrottlingRate: 4,
    outPath: path.join(E2E_DIR, ".eval-candidate.json"),
    runs: 5,
    skipBuild: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const nextArg = argv[i + 1];
    switch (arg) {
      case "--update-baseline":
        options.outPath = path.join(E2E_DIR, "baseline.json");
        break;
      case "--skip-build":
        options.skipBuild = true;
        break;
      case "--out":
        if (nextArg) {
          options.outPath = path.resolve(EDITOR_DIR, nextArg);
          i += 1;
        }
        break;
      case "--runs": {
        const parsed = parsePositiveInt(nextArg, 1);
        if (parsed !== null) {
          options.runs = parsed;
        }
        if (nextArg) {
          i += 1;
        }
        break;
      }
      case "--throttling": {
        const parsed = parsePositiveInt(nextArg, 1);
        if (parsed !== null) {
          options.cpuThrottlingRate = parsed;
        }
        if (nextArg) {
          i += 1;
        }
        break;
      }
      default:
        break;
    }
  }

  return options;
}

function roundMetric(value: number): number {
  return Math.round(value * 100) / 100;
}

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const index = (sorted.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) {
    return sorted[lower];
  }
  const weight = index - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

function summarizeSamples(rawSamples: number[]): MetricSummary {
  const samples = rawSamples.map(roundMetric);
  const sorted = [...samples].sort((a, b) => a - b);
  const median = roundMetric(quantile(sorted, 0.5));
  const p95 = roundMetric(quantile(sorted, 0.95));
  const iqr = roundMetric(quantile(sorted, 0.75) - quantile(sorted, 0.25));
  return { iqr, median, p95, samples };
}

function getGitSha(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: ROOT_DIR,
      encoding: "utf8",
    }).trim();
  } catch {
    return "unknown";
  }
}

function readBundleBytes(): Record<string, number> {
  let rawJson = "[]";
  try {
    rawJson = execFileSync("pnpm", ["run", "eval:size:json"], {
      cwd: EDITOR_DIR,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const execErr = error as { stdout?: Buffer | string };
    if (execErr.stdout) {
      rawJson = String(execErr.stdout);
    } else {
      throw error;
    }
  }

  const parsed = JSON.parse(rawJson) as Array<{ name: string; size: number }>;
  const result: Record<string, number> = {};
  for (const entry of parsed) {
    result[entry.name] = entry.size;
  }
  return result;
}

async function waitForServerReady(
  url: string,
  deadlineMs: number
): Promise<void> {
  try {
    const response = await fetch(url);
    if (response.ok) {
      return;
    }
  } catch {
    // Preview server is still starting.
  }

  if (Date.now() >= deadlineMs) {
    throw new Error(`Preview server did not become ready at ${url}`);
  }
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 200));
  return waitForServerReady(url, deadlineMs);
}

function startPreviewServer(): ChildProcess {
  return spawn(
    "pnpm",
    [
      "run",
      "preview",
      "--port",
      String(PREVIEW_PORT),
      "--host",
      "127.0.0.1",
      "--strictPort",
    ],
    {
      cwd: EDITOR_DIR,
      detached: true,
      stdio: "ignore",
    }
  );
}

function stopPreviewServer(child: ChildProcess): void {
  const { pid } = child;
  if (!pid) {
    return;
  }
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      // Process already exited.
    }
  }
}

interface IterationResult {
  errors: {
    consoleErrors: number;
    failedRequests: number;
    httpErrors: number;
    pageErrors: number;
  };
  metrics: Record<string, number>;
}

const LARGE_JS_BUFFER = Array.from(
  { length: 1000 },
  (_, index) => `// line ${index} padding-for-50kb-buffer-evaluation`
).join("\n");

const FLOOD_JS_CODE =
  'for (let i = 0; i < 2000; i += 1) { console.log("flood-" + i); }\nconsole.log("FLOOD_DONE");';

async function runSingleIteration(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  cpuThrottlingRate: number
): Promise<IterationResult> {
  let pageErrors = 0;
  let consoleErrors = 0;
  let failedRequests = 0;
  let httpErrors = 0;

  // Context A: Cold & warm load metrics with default settings
  const loadContext = await browser.newContext({
    viewport: { height: 720, width: 1280 },
  });
  let lcpMs = 0;
  let cls = 0;
  let quickjsLoadFactoryMs = 0;
  let quickjsColdInitMs = 0;
  let warmLoadMs = 0;

  try {
    const loadPage = await loadContext.newPage();
    const loadCdp = await loadContext.newCDPSession(loadPage);
    await loadCdp.send("Emulation.setCPUThrottlingRate", {
      rate: cpuThrottlingRate,
    });
    await installPerfObservers(loadPage);
    const loadErrors = attachStrictErrorGuards(loadPage);

    await loadPage.goto(PREVIEW_URL, { waitUntil: "load" });
    await waitForEngineReady(loadPage);
    await loadPage.locator(".cm-content").first().click();
    await loadPage.evaluate(
      () =>
        new Promise<void>((resolveFrame) => {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => resolveFrame())
          );
        })
    );

    const coldPerf = await readPerfSnapshot(loadPage);
    ({ cls, lcpMs } = coldPerf);

    const coldMeasures = await readGlyphideMeasures(loadPage);
    quickjsLoadFactoryMs =
      coldMeasures.find((m) => m.name === "glyphide:engine:load-factory")
        ?.duration ?? 0;
    quickjsColdInitMs =
      coldMeasures.find((m) => m.name === "glyphide:engine:init")?.duration ??
      0;

    const warmStart = performance.now();
    await loadPage.reload({ waitUntil: "load" });
    await waitForEngineReady(loadPage);
    warmLoadMs = performance.now() - warmStart;

    const loadErrorSnapshot = loadErrors.getSnapshot();
    loadErrors.detach();
    pageErrors += loadErrorSnapshot.pageErrors.length;
    consoleErrors += loadErrorSnapshot.consoleErrors.length;
    failedRequests += loadErrorSnapshot.failedRequests.length;
    httpErrors += loadErrorSnapshot.httpErrors.length;
  } finally {
    await loadContext.close();
  }

  // Context B: Interactive scenarios with auto-run disabled
  const evalContext = await browser.newContext({
    viewport: { height: 720, width: 1280 },
  });
  let typingMaxEventMs = 0;
  let typingLoafCount = 0;
  let urlSaveMedianMs = 0;
  let quickjsResetMs = 0;
  let quickjsRunMs = 0;
  let quickjsInterruptRecoverMs = 0;
  let floodLoafCount = 0;
  let outputFlushMaxMs = 0;
  let micropythonColdInitMs = 0;
  let micropythonResetMs = 0;
  let micropythonRunMs = 0;

  try {
    const page = await evalContext.newPage();
    const cdp = await evalContext.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", {
      rate: cpuThrottlingRate,
    });
    await disableAutoRun(page);
    await installPerfObservers(page);
    const errors = attachStrictErrorGuards(page);

    await page.goto(PREVIEW_URL, { waitUntil: "load" });
    await waitForEngineReady(page);

    // Scenario 2: 50 KB buffer typing
    await replaceEditorCode(page, LARGE_JS_BUFFER);
    await page.evaluate(
      () =>
        new Promise<void>((resolveFrame) => {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => resolveFrame())
          );
        })
    );
    await resetPerfMetrics(page);
    await page.keyboard.type("\nconst perfProbe = 1;", { delay: 25 });
    await page.evaluate(
      () =>
        new Promise<void>((resolveFrame) => {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => resolveFrame())
          );
        })
    );
    const typingPerf = await readPerfSnapshot(page);
    typingMaxEventMs = typingPerf.maxEventDurationMs;
    typingLoafCount = typingPerf.loafCount;
    const typingMeasures = await readGlyphideMeasures(page);
    const urlSaveDurations = typingMeasures
      .filter((m) => m.name === "glyphide:url:save")
      .map((m) => m.duration);
    urlSaveMedianMs = summarizeSamples(urlSaveDurations).median;

    // Scenario 3a: QuickJS clean run
    await clickClearOutput(page);
    await replaceEditorCode(page, 'console.log("EVAL_JS_OK");');
    await resetPerfMetrics(page);
    await clickRunAndWait(page);
    await getOutputSection(page)
      .getByText("EVAL_JS_OK")
      .waitFor({ state: "visible", timeout: 15_000 });
    const jsMeasures = await readGlyphideMeasures(page);
    quickjsResetMs =
      jsMeasures.find((m) => m.name === "glyphide:engine:reset")?.duration ?? 0;
    quickjsRunMs =
      jsMeasures.find((m) => m.name === "glyphide:engine:run")?.duration ?? 0;

    // Scenario 3b: QuickJS interrupt and recovery
    await clickClearOutput(page);
    await replaceEditorCode(page, "while (true) {}");
    await resetPerfMetrics(page);
    await page.getByRole("button", { name: RUN_BUTTON_NAME }).click();
    const stopButton = page.getByRole("button", { name: STOP_BUTTON_NAME });
    await stopButton.waitFor({ state: "visible", timeout: 10_000 });
    await stopButton.click();
    await getOutputSection(page)
      .getByText("Execution interrupted")
      .waitFor({ state: "visible", timeout: 15_000 });
    await clickClearOutput(page);
    await replaceEditorCode(page, 'console.log("EVAL_RECOVERED");');
    await clickRunAndWait(page);
    await getOutputSection(page)
      .getByText("EVAL_RECOVERED")
      .waitFor({ state: "visible", timeout: 15_000 });
    const recoverMeasures = await readGlyphideMeasures(page);
    quickjsInterruptRecoverMs =
      recoverMeasures.find(
        (m) => m.name === "glyphide:engine:interrupt-recover"
      )?.duration ?? 0;

    // Scenario 4 (QuickJS): 2,000-line console flood
    await clickClearOutput(page);
    await replaceEditorCode(page, FLOOD_JS_CODE);
    await resetPerfMetrics(page);
    await clickRunAndWait(page);
    await getOutputSection(page)
      .getByText('"flood-0"', { exact: true })
      .waitFor({ state: "visible", timeout: 20_000 });
    const floodPerf = await readPerfSnapshot(page);
    floodLoafCount = floodPerf.loafCount;
    const floodMeasures = await readGlyphideMeasures(page);
    const flushDurations = floodMeasures
      .filter((m) => m.name === "glyphide:output:flush")
      .map((m) => m.duration);
    outputFlushMaxMs =
      flushDurations.length > 0 ? Math.max(...flushDurations) : 0;

    // Scenario 5: MicroPython init + 2 consecutive runs
    await resetPerfMetrics(page);
    await switchToMicroPython(page);
    const pyInitMeasures = await readGlyphideMeasures(page);
    micropythonColdInitMs =
      pyInitMeasures.find((m) => m.name === "glyphide:engine:init")?.duration ??
      0;

    await clickClearOutput(page);
    await replaceEditorCode(page, 'print("PY_1")');
    await clickRunAndWait(page);
    await getOutputSection(page)
      .getByText("PY_1")
      .waitFor({ state: "visible", timeout: 15_000 });

    await clickClearOutput(page);
    await replaceEditorCode(page, 'print("PY_2")');
    await resetPerfMetrics(page);
    await clickRunAndWait(page);
    await getOutputSection(page)
      .getByText("PY_2")
      .waitFor({ state: "visible", timeout: 15_000 });
    const pyRunMeasures = await readGlyphideMeasures(page);
    micropythonResetMs =
      pyRunMeasures.find((m) => m.name === "glyphide:engine:reset")?.duration ??
      0;
    micropythonRunMs =
      pyRunMeasures.find((m) => m.name === "glyphide:engine:run")?.duration ??
      0;

    const evalErrorSnapshot = errors.getSnapshot();
    errors.detach();
    pageErrors += evalErrorSnapshot.pageErrors.length;
    consoleErrors += evalErrorSnapshot.consoleErrors.length;
    failedRequests += evalErrorSnapshot.failedRequests.length;
    httpErrors += evalErrorSnapshot.httpErrors.length;
  } finally {
    await evalContext.close();
  }

  return {
    errors: { consoleErrors, failedRequests, httpErrors, pageErrors },
    metrics: {
      cls,
      floodLoafCount,
      lcpMs,
      micropythonColdInitMs,
      micropythonResetMs,
      micropythonRunMs,
      outputFlushMaxMs,
      quickjsColdInitMs,
      quickjsInterruptRecoverMs,
      quickjsLoadFactoryMs,
      quickjsResetMs,
      quickjsRunMs,
      typingLoafCount,
      typingMaxEventMs,
      urlSaveMedianMs,
      warmLoadMs,
    },
  };
}

async function runSingleSoakCycle(
  page: Awaited<
    ReturnType<Awaited<ReturnType<typeof chromium.launch>>["newPage"]>
  >
): Promise<void> {
  await clickClearOutput(page);
  await clickRunAndWait(page);
  await clickClearOutput(page);

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("dialog").waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Close settings" }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
}

async function runSoakCyclesSequentially(
  page: Awaited<
    ReturnType<Awaited<ReturnType<typeof chromium.launch>>["newPage"]>
  >,
  cdp: Awaited<
    ReturnType<
      Awaited<
        ReturnType<Awaited<ReturnType<typeof chromium.launch>>["newContext"]>
      >["newCDPSession"]
    >
  >,
  cycle: number,
  totalCycles: number,
  warmupCycles: number,
  baseline: {
    domNodes: number;
    eventListeners: number;
    jsHeapUsedBytes: number;
  }
): Promise<{
  domNodes: number;
  eventListeners: number;
  jsHeapUsedBytes: number;
}> {
  if (cycle > totalCycles) {
    return baseline;
  }
  await runSingleSoakCycle(page);
  const nextBaseline =
    cycle === warmupCycles ? await sampleCdpMemory(cdp) : baseline;
  return runSoakCyclesSequentially(
    page,
    cdp,
    cycle + 1,
    totalCycles,
    warmupCycles,
    nextBaseline
  );
}

async function runMemorySoak(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  cpuThrottlingRate: number
): Promise<{
  errors: IterationResult["errors"];
  soak: MemorySoakSummary;
}> {
  const totalCycles = 10;
  const warmupCycles = 2;
  const context = await browser.newContext({
    viewport: { height: 720, width: 1280 },
  });

  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("HeapProfiler.enable");
    await cdp.send("Performance.enable");
    await cdp.send("Emulation.setCPUThrottlingRate", {
      rate: cpuThrottlingRate,
    });
    await disableAutoRun(page);
    const errors = attachStrictErrorGuards(page);

    await page.goto(PREVIEW_URL, { waitUntil: "load" });
    await waitForEngineReady(page);
    await replaceEditorCode(
      page,
      'for (let i = 0; i < 200; i += 1) { console.log("soak-" + i); }'
    );

    const baseline = await runSoakCyclesSequentially(
      page,
      cdp,
      1,
      totalCycles,
      warmupCycles,
      { domNodes: 0, eventListeners: 0, jsHeapUsedBytes: 0 }
    );

    const finalSample = await sampleCdpMemory(cdp);
    const errorSnapshot = errors.getSnapshot();
    errors.detach();

    return {
      errors: {
        consoleErrors: errorSnapshot.consoleErrors.length,
        failedRequests: errorSnapshot.failedRequests.length,
        httpErrors: errorSnapshot.httpErrors.length,
        pageErrors: errorSnapshot.pageErrors.length,
      },
      soak: {
        cycles: totalCycles,
        domNodesDelta: finalSample.domNodes - baseline.domNodes,
        eventListenersDelta:
          finalSample.eventListeners - baseline.eventListeners,
        jsHeapDeltaBytes:
          finalSample.jsHeapUsedBytes - baseline.jsHeapUsedBytes,
      },
    };
  } finally {
    await context.close();
  }
}

async function collectIterationsSequentially(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  cpuThrottlingRate: number,
  currentRun: number,
  totalRuns: number,
  sampleBuckets: Map<string, number[]>,
  totalErrors: IterationResult["errors"]
): Promise<void> {
  if (currentRun > totalRuns) {
    return;
  }
  process.stdout.write(
    `Running measured iteration ${currentRun}/${totalRuns}...\n`
  );
  const result = await runSingleIteration(browser, cpuThrottlingRate);
  totalErrors.pageErrors += result.errors.pageErrors;
  totalErrors.consoleErrors += result.errors.consoleErrors;
  totalErrors.failedRequests += result.errors.failedRequests;
  totalErrors.httpErrors += result.errors.httpErrors;

  for (const [metricName, value] of Object.entries(result.metrics)) {
    const bucket = sampleBuckets.get(metricName) ?? [];
    bucket.push(value);
    sampleBuckets.set(metricName, bucket);
  }

  return collectIterationsSequentially(
    browser,
    cpuThrottlingRate,
    currentRun + 1,
    totalRuns,
    sampleBuckets,
    totalErrors
  );
}

async function main(): Promise<void> {
  const options = parseCliArgs(process.argv.slice(2));

  if (!options.skipBuild) {
    process.stdout.write("Building workspace...\n");
    execFileSync("pnpm", ["build"], { cwd: ROOT_DIR, stdio: "inherit" });
  }

  const bundleBytes = readBundleBytes();
  const previewProcess = startPreviewServer();
  let browserVersion = "unknown";

  try {
    await waitForServerReady(PREVIEW_URL, Date.now() + 25_000);
    const browser = await chromium.launch();
    browserVersion = `chromium-${browser.version()}`;

    try {
      process.stdout.write("Running 1 warmup iteration...\n");
      await runSingleIteration(browser, options.cpuThrottlingRate);

      const sampleBuckets = new Map<string, number[]>();
      const totalErrors = {
        consoleErrors: 0,
        failedRequests: 0,
        httpErrors: 0,
        pageErrors: 0,
      };

      await collectIterationsSequentially(
        browser,
        options.cpuThrottlingRate,
        1,
        options.runs,
        sampleBuckets,
        totalErrors
      );

      process.stdout.write("Running 10-cycle CDP memory soak...\n");
      const soakResult = await runMemorySoak(
        browser,
        options.cpuThrottlingRate
      );
      totalErrors.pageErrors += soakResult.errors.pageErrors;
      totalErrors.consoleErrors += soakResult.errors.consoleErrors;
      totalErrors.failedRequests += soakResult.errors.failedRequests;
      totalErrors.httpErrors += soakResult.errors.httpErrors;

      const browserMetrics: Record<string, MetricSummary> = {};
      for (const [metricName, samples] of [...sampleBuckets.entries()].sort(
        ([a], [b]) => a.localeCompare(b)
      )) {
        browserMetrics[metricName] = summarizeSamples(samples);
      }

      const report: EvalReport = {
        browserMetrics,
        bundleBytes,
        gates: totalErrors,
        memorySoak: soakResult.soak,
        meta: {
          browser: browserVersion,
          cpuThrottlingRate: options.cpuThrottlingRate,
          gitSha: getGitSha(),
          runs: options.runs,
          timestamp: new Date().toISOString(),
        },
        schemaVersion: "1.0.0",
      };

      mkdirSync(path.dirname(options.outPath), { recursive: true });
      writeFileSync(options.outPath, `${JSON.stringify(report, null, 2)}\n`);
      process.stdout.write(`Wrote evaluation report to ${options.outPath}\n`);
    } finally {
      await browser.close();
    }
  } finally {
    stopPreviewServer(previewProcess);
  }
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});

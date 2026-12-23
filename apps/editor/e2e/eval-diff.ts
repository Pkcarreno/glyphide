import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { EvalReport, MetricSummary } from "./eval-types.ts";

const E2E_DIR = path.dirname(fileURLToPath(import.meta.url));
const EDITOR_DIR = path.resolve(E2E_DIR, "..");

type DiffStatus = "FAIL" | "IMPROVED" | "NEW" | "OK" | "REGRESS" | "WARN";

interface DiffRow {
  baseline: string;
  candidate: string;
  delta: string;
  metric: string;
  status: DiffStatus;
}

interface DiffEvaluation {
  failures: string[];
  rows: DiffRow[];
}

function parseArgs(argv: string[]): {
  baselinePath: string;
  candidatePath: string;
  json: boolean;
} {
  let json = false;
  const positional: string[] = [];

  for (const arg of argv) {
    if (arg === "--json") {
      json = true;
    } else {
      positional.push(arg);
    }
  }

  return {
    baselinePath: positional[0]
      ? path.resolve(EDITOR_DIR, positional[0])
      : path.join(E2E_DIR, "baseline.json"),
    candidatePath: positional[1]
      ? path.resolve(EDITOR_DIR, positional[1])
      : path.join(E2E_DIR, ".eval-candidate.json"),
    json,
  };
}

function readReport(filePath: string): EvalReport {
  return JSON.parse(readFileSync(filePath, "utf8")) as EvalReport;
}

function formatPercent(base: number, next: number): string {
  if (base === 0) {
    return next === 0 ? "0.0%" : "+inf%";
  }
  const pct = ((next - base) / base) * 100;
  const sign = pct >= 0 ? "+" : "";
  return `${sign}${pct.toFixed(1)}%`;
}

function formatTable(rows: DiffRow[]): string {
  const headers: DiffRow = {
    baseline: "Baseline",
    candidate: "Candidate",
    delta: "Delta",
    metric: "Metric",
    status: "OK",
  };
  const allRows = [
    { ...headers, status: "Status" as unknown as DiffStatus },
    ...rows,
  ];
  const widths = {
    baseline: Math.max(...allRows.map((r) => r.baseline.length)),
    candidate: Math.max(...allRows.map((r) => r.candidate.length)),
    delta: Math.max(...allRows.map((r) => r.delta.length)),
    metric: Math.max(...allRows.map((r) => r.metric.length)),
    status: Math.max(...allRows.map((r) => String(r.status).length)),
  };

  const lines = allRows.map((row) =>
    [
      row.metric.padEnd(widths.metric),
      row.baseline.padStart(widths.baseline),
      row.candidate.padStart(widths.candidate),
      row.delta.padStart(widths.delta),
      String(row.status).padEnd(widths.status),
    ].join("  ")
  );
  const divider = "-".repeat(lines[0].length);
  return [lines[0], divider, ...lines.slice(1)].join("\n");
}

function evaluateGateRows(
  baseline: EvalReport,
  candidate: EvalReport,
  out: DiffEvaluation
): void {
  const gateEntries = [
    ["gates.pageErrors", baseline.gates.pageErrors, candidate.gates.pageErrors],
    [
      "gates.consoleErrors",
      baseline.gates.consoleErrors,
      candidate.gates.consoleErrors,
    ],
    [
      "gates.failedRequests",
      baseline.gates.failedRequests,
      candidate.gates.failedRequests,
    ],
    ["gates.httpErrors", baseline.gates.httpErrors, candidate.gates.httpErrors],
  ] as const;

  for (const [metric, baseVal, candVal] of gateEntries) {
    const failed = candVal > 0;
    if (failed) {
      out.failures.push(`${metric}: expected 0, got ${candVal}`);
    }
    const diff = candVal - baseVal;
    out.rows.push({
      baseline: String(baseVal),
      candidate: String(candVal),
      delta: `${diff >= 0 ? "+" : ""}${diff}`,
      metric,
      status: failed ? "FAIL" : "OK",
    });
  }
}

function evaluateBundleEntry(
  key: string,
  baseVal: number | undefined,
  candVal: number | undefined,
  out: DiffEvaluation
): void {
  const metric = `bundle.${key}`;
  if (baseVal === undefined && candVal !== undefined) {
    out.rows.push({
      baseline: "-",
      candidate: `${candVal} B`,
      delta: "new",
      metric,
      status: "NEW",
    });
    return;
  }
  if (baseVal !== undefined && candVal === undefined) {
    out.rows.push({
      baseline: `${baseVal} B`,
      candidate: "-",
      delta: "missing",
      metric,
      status: "WARN",
    });
    return;
  }
  if (baseVal === undefined || candVal === undefined) {
    return;
  }

  const ratio = baseVal > 0 ? (candVal - baseVal) / baseVal : 0;
  let status: DiffStatus = "OK";
  if (ratio > 0.1) {
    status = "REGRESS";
    out.failures.push(
      `${metric}: grew by ${formatPercent(baseVal, candVal)} (${baseVal} -> ${candVal} B)`
    );
  } else if (ratio < -0.1) {
    status = "IMPROVED";
  }
  out.rows.push({
    baseline: `${baseVal} B`,
    candidate: `${candVal} B`,
    delta: formatPercent(baseVal, candVal),
    metric,
    status,
  });
}

function evaluateClsEntry(
  metric: string,
  baseVal: number,
  candVal: number,
  out: DiffEvaluation
): void {
  const absDelta = candVal - baseVal;
  const isRegress = candVal > 0.1 && candVal > baseVal + 0.05;
  if (isRegress) {
    out.failures.push(`${metric}: CLS regressed (${baseVal} -> ${candVal})`);
  }
  out.rows.push({
    baseline: baseVal.toFixed(3),
    candidate: candVal.toFixed(3),
    delta: `${absDelta >= 0 ? "+" : ""}${absDelta.toFixed(3)}`,
    metric,
    status: isRegress ? "REGRESS" : "OK",
  });
}

function evaluateLoafEntry(
  metric: string,
  baseVal: number,
  candVal: number,
  out: DiffEvaluation
): void {
  const absDelta = candVal - baseVal;
  const isRegress = absDelta >= 2 && candVal > baseVal * 1.15;
  if (isRegress) {
    out.failures.push(
      `${metric}: LoAF count regressed (${baseVal} -> ${candVal})`
    );
  }
  out.rows.push({
    baseline: String(baseVal),
    candidate: String(candVal),
    delta: `${absDelta >= 0 ? "+" : ""}${absDelta}`,
    metric,
    status: isRegress ? "REGRESS" : "OK",
  });
}

function evaluateTimingEntry(
  metric: string,
  baseVal: number,
  candVal: number,
  out: DiffEvaluation
): void {
  const absDelta = candVal - baseVal;
  let status: DiffStatus = "OK";
  if (candVal > baseVal * 1.15 && absDelta > 20) {
    status = "REGRESS";
    out.failures.push(
      `${metric}: median regressed ${baseVal.toFixed(1)} ms -> ${candVal.toFixed(1)} ms (${formatPercent(baseVal, candVal)})`
    );
  } else if (candVal < baseVal * 0.85 && baseVal - candVal > 20) {
    status = "IMPROVED";
  }

  out.rows.push({
    baseline: `${baseVal.toFixed(1)} ms`,
    candidate: `${candVal.toFixed(1)} ms`,
    delta: `${absDelta >= 0 ? "+" : ""}${absDelta.toFixed(1)} ms (${formatPercent(baseVal, candVal)})`,
    metric,
    status,
  });
}

function formatBytes(bytes: number): string {
  if (Math.abs(bytes) >= 1_000_000) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.round(bytes / 1024)} kB`;
}

function evaluateBytesEntry(
  metric: string,
  baselineValue: number,
  candidateValue: number,
  evaluation: DiffEvaluation
): void {
  const absoluteDelta = candidateValue - baselineValue;
  let status: DiffStatus = "OK";
  if (candidateValue > baselineValue * 1.25 && absoluteDelta > 2_000_000) {
    status = "REGRESS";
    evaluation.failures.push(
      `${metric}: bytes regressed ${formatBytes(baselineValue)} -> ${formatBytes(candidateValue)} (${formatPercent(baselineValue, candidateValue)})`
    );
  } else if (
    candidateValue < baselineValue * 0.75 &&
    baselineValue - candidateValue > 2_000_000
  ) {
    status = "IMPROVED";
  }

  evaluation.rows.push({
    baseline: formatBytes(baselineValue),
    candidate: formatBytes(candidateValue),
    delta: `${absoluteDelta >= 0 ? "+" : ""}${formatBytes(absoluteDelta)} (${formatPercent(baselineValue, candidateValue)})`,
    metric,
    status,
  });
}

function formatCandidateMetricValue(key: string, value: number): string {
  if (key.endsWith("Bytes")) {
    return formatBytes(value);
  }
  if (key.endsWith("LoafCount")) {
    return String(value);
  }
  if (key === "cls") {
    return value.toFixed(3);
  }
  return `${value.toFixed(1)} ms`;
}

function evaluateBrowserEntry(
  key: string,
  baseSummary: MetricSummary | undefined,
  candSummary: MetricSummary | undefined,
  out: DiffEvaluation
): void {
  const metric = `browser.${key}`;
  if (!baseSummary && candSummary) {
    out.rows.push({
      baseline: "-",
      candidate: formatCandidateMetricValue(key, candSummary.median),
      delta: "new",
      metric,
      status: "NEW",
    });
    return;
  }
  if (!(baseSummary && candSummary)) {
    out.rows.push({
      baseline: baseSummary ? String(baseSummary.median) : "-",
      candidate: candSummary ? String(candSummary.median) : "-",
      delta: "mismatch",
      metric,
      status: "WARN",
    });
    return;
  }

  const baseVal = baseSummary.median;
  const candVal = candSummary.median;

  if (key === "cls") {
    evaluateClsEntry(metric, baseVal, candVal, out);
    return;
  }

  if (key.endsWith("LoafCount")) {
    evaluateLoafEntry(metric, baseVal, candVal, out);
    return;
  }

  if (key.endsWith("Bytes")) {
    evaluateBytesEntry(metric, baseVal, candVal, out);
    return;
  }

  evaluateTimingEntry(metric, baseVal, candVal, out);
}

function evaluateSoakRows(
  baseline: EvalReport,
  candidate: EvalReport,
  out: DiffEvaluation
): void {
  const { memorySoak: baseSoak } = baseline;
  const { memorySoak: candSoak } = candidate;

  const domRegress =
    candSoak.domNodesDelta > 50 &&
    candSoak.domNodesDelta > baseSoak.domNodesDelta + 20;
  if (domRegress) {
    out.failures.push(
      `soak.domNodesDelta: ${baseSoak.domNodesDelta} -> ${candSoak.domNodesDelta}`
    );
  }
  const domDiff = candSoak.domNodesDelta - baseSoak.domNodesDelta;
  out.rows.push({
    baseline: String(baseSoak.domNodesDelta),
    candidate: String(candSoak.domNodesDelta),
    delta: `${domDiff >= 0 ? "+" : ""}${domDiff}`,
    metric: "soak.domNodesDelta",
    status: domRegress ? "REGRESS" : "OK",
  });

  const listenerRegress =
    candSoak.eventListenersDelta > 20 &&
    candSoak.eventListenersDelta > baseSoak.eventListenersDelta + 10;
  if (listenerRegress) {
    out.failures.push(
      `soak.eventListenersDelta: ${baseSoak.eventListenersDelta} -> ${candSoak.eventListenersDelta}`
    );
  }
  const listenerDiff =
    candSoak.eventListenersDelta - baseSoak.eventListenersDelta;
  out.rows.push({
    baseline: String(baseSoak.eventListenersDelta),
    candidate: String(candSoak.eventListenersDelta),
    delta: `${listenerDiff >= 0 ? "+" : ""}${listenerDiff}`,
    metric: "soak.eventListenersDelta",
    status: listenerRegress ? "REGRESS" : "OK",
  });

  const heapRegress =
    candSoak.jsHeapDeltaBytes > 10_000_000 &&
    candSoak.jsHeapDeltaBytes >
      Math.max(
        baseSoak.jsHeapDeltaBytes * 1.5,
        baseSoak.jsHeapDeltaBytes + 2_000_000
      );
  if (heapRegress) {
    out.failures.push(
      `soak.jsHeapDeltaBytes: ${baseSoak.jsHeapDeltaBytes} -> ${candSoak.jsHeapDeltaBytes}`
    );
  }
  out.rows.push({
    baseline: `${Math.round(baseSoak.jsHeapDeltaBytes / 1024)} kB`,
    candidate: `${Math.round(candSoak.jsHeapDeltaBytes / 1024)} kB`,
    delta: `${Math.round((candSoak.jsHeapDeltaBytes - baseSoak.jsHeapDeltaBytes) / 1024)} kB`,
    metric: "soak.jsHeapDeltaBytes",
    status: heapRegress ? "REGRESS" : "OK",
  });
}

function evaluateDiff(
  baseline: EvalReport,
  candidate: EvalReport
): DiffEvaluation {
  const out: DiffEvaluation = { failures: [], rows: [] };
  evaluateGateRows(baseline, candidate, out);

  const bundleKeys = new Set([
    ...Object.keys(baseline.bundleBytes),
    ...Object.keys(candidate.bundleBytes),
  ]);
  for (const key of bundleKeys) {
    evaluateBundleEntry(
      key,
      baseline.bundleBytes[key],
      candidate.bundleBytes[key],
      out
    );
  }

  const metricKeys = new Set([
    ...Object.keys(baseline.browserMetrics),
    ...Object.keys(candidate.browserMetrics),
  ]);
  for (const key of [...metricKeys].sort((a, b) => a.localeCompare(b))) {
    evaluateBrowserEntry(
      key,
      baseline.browserMetrics[key],
      candidate.browserMetrics[key],
      out
    );
  }

  evaluateSoakRows(baseline, candidate, out);
  return out;
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const baseline = readReport(args.baselinePath);
  const candidate = readReport(args.candidatePath);
  const { failures, rows } = evaluateDiff(baseline, candidate);

  if (args.json) {
    process.stdout.write(
      `${JSON.stringify({ failures, passed: failures.length === 0, rows }, null, 2)}\n`
    );
  } else {
    process.stdout.write(
      `Baseline: ${baseline.meta.gitSha} (${baseline.meta.timestamp})\n`
    );
    process.stdout.write(
      `Candidate: ${candidate.meta.gitSha} (${candidate.meta.timestamp})\n\n`
    );
    process.stdout.write(`${formatTable(rows)}\n\n`);
    if (failures.length > 0) {
      process.stdout.write("REGRESSIONS DETECTED:\n");
      for (const failure of failures) {
        process.stdout.write(`- ${failure}\n`);
      }
    } else {
      process.stdout.write("PASS: No regressions beyond tolerance.\n");
    }
  }

  if (failures.length > 0) {
    process.exitCode = 1;
  }
}

main();

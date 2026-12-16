interface EvalMeta {
  browser: string;
  cpuThrottlingRate: number;
  gitSha: string;
  runs: number;
  timestamp: string;
}

interface EvalGates {
  consoleErrors: number;
  failedRequests: number;
  httpErrors: number;
  pageErrors: number;
}

export interface MetricSummary {
  iqr: number;
  median: number;
  p95: number;
  samples: number[];
}

export interface MemorySoakSummary {
  cycles: number;
  domNodesDelta: number;
  eventListenersDelta: number;
  jsHeapDeltaBytes: number;
}

export interface EvalReport {
  browserMetrics: Record<string, MetricSummary>;
  bundleBytes: Record<string, number>;
  gates: EvalGates;
  memorySoak: MemorySoakSummary;
  meta: EvalMeta;
  schemaVersion: "1.0.0";
}

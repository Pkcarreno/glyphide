/**
 * Shared test helpers for QuickJSEngineAdapter spec files.
 */

import { EngineMethod } from "@glyphide/rpc-protocol/constants";
import { isEngineOutputBatchPayload } from "@glyphide/rpc-protocol/guards";
import type { OutputEncoding } from "@glyphide/rpc-protocol/output-batch";
import { decodeOutputBatch } from "@glyphide/rpc-protocol/output-batch";
import type { QuickJSEngineAdapter } from "./quickjs-adapter.ts";

export const INTERRUPTED_REGEX = /interrupted/iu;
export const OUT_OF_MEMORY_REGEX = /out of memory/iu;
export const RANGE_ERROR_REGEX = /RangeError/iu;
export const CANCELED_BY_RESET_REGEX = /reset/iu;
export const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export const TIME_LOG_REGEX = /^foo: \d+ ms$/u;

export function readLoggedJson<T>(
  notifications: CapturedNotification[],
  index = 0
): T {
  const data = notifications[index]?.params?.data as
    | Array<{ value: string }>
    | undefined;
  if (!data?.[0]) {
    throw new Error(`Expected logged JSON token at index ${index}`);
  }
  return JSON.parse(data[0].value) as T;
}

export interface CapturedResponse {
  error?: { code: number; message: string };
  id: string | number | null;
  result?: unknown;
}

export interface CapturedNotification {
  encoding?: OutputEncoding;
  method: string;
  params?: { type?: string; data?: unknown };
  transfer?: Transferable[];
}

export function captureDecodedNotification(
  notifications: CapturedNotification[],
  method: string,
  params?: object,
  transfer?: Transferable[]
): void {
  if (
    method === EngineMethod.OutputBatch &&
    isEngineOutputBatchPayload(params)
  ) {
    const decoded = decodeOutputBatch(params);
    for (const record of decoded) {
      notifications.push({
        encoding: record.encoding,
        method,
        params: { data: record.data, type: record.type },
        transfer,
      });
    }
    return;
  }
  notifications.push({
    method,
    params: params as CapturedNotification["params"],
    transfer,
  });
}

export function sendInitAndWait(
  target: Pick<QuickJSEngineAdapter, "handleMessage" | "setup">,
  requestId: number | string = "init",
  params?: Record<string, unknown>
): Promise<CapturedResponse> {
  return new Promise<CapturedResponse>((resolveResponse) => {
    target.setup(
      (response) => {
        if (response.id === requestId) {
          resolveResponse({
            error: response.error,
            id: response.id,
            result: response.result,
          });
        }
      },
      () => {
        /* noop */
      }
    );
    target.handleMessage({
      id: requestId,
      jsonrpc: "2.0",
      method: EngineMethod.Init,
      ...(params ? { params } : {}),
    });
  });
}

interface AdapterHarness {
  onNotification: (
    method: string,
    params?: object,
    transfer?: Transferable[]
  ) => void;
  onResponse: (response: CapturedResponse) => void;
  pending: Map<number | string | null, (response: CapturedResponse) => void>;
}

const adapterHarnesses = new WeakMap<QuickJSEngineAdapter, AdapterHarness>();

export function wireAdapter(
  target: QuickJSEngineAdapter,
  responses: CapturedResponse[],
  notifications: CapturedNotification[],
  eventOrder?: string[]
): void {
  const harness: AdapterHarness = {
    onNotification: (method, params, transfer) => {
      eventOrder?.push("batch");
      captureDecodedNotification(notifications, method, params, transfer);
    },
    onResponse: (response) => {
      responses.push(response);
      eventOrder?.push(
        `response:${response.error ? "error" : "ok"}:${String(response.id)}`
      );
      const resolver = harness.pending.get(response.id);
      if (resolver) {
        harness.pending.delete(response.id);
        resolver(response);
      }
    },
    pending: new Map(),
  };
  adapterHarnesses.set(target, harness);
  target.setup(
    (response) =>
      harness.onResponse({
        error: response.error,
        id: response.id,
        result: response.result,
      }),
    harness.onNotification
  );
}

export function sendRequest(
  target: QuickJSEngineAdapter,
  request: {
    id: number | string;
    method: EngineMethod;
    params?: object;
  }
): Promise<CapturedResponse> {
  const harness = adapterHarnesses.get(target);
  if (!harness) {
    throw new Error("Adapter harness not wired");
  }
  return new Promise<CapturedResponse>((resolveResponse) => {
    harness.pending.set(request.id, resolveResponse);
    target.handleMessage({
      id: request.id,
      jsonrpc: "2.0",
      method: request.method,
      ...(request.params ? { params: request.params } : {}),
    } as never);
  });
}

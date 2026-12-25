import { afterEach, describe, expect, it } from "vitest";
import { isolateJsBridgeRoot } from "./js-bridge-isolation.ts";

describe("js-bridge-isolation", () => {
  const hostRecord = globalThis as Record<string, unknown>;
  const savedProxyJsRef = hostRecord.proxy_js_ref;
  const savedProxyJsRefMap = hostRecord.proxy_js_ref_map;

  afterEach(() => {
    if (savedProxyJsRef === undefined) {
      Reflect.deleteProperty(globalThis, "proxy_js_ref");
    } else {
      hostRecord.proxy_js_ref = savedProxyJsRef;
    }
    if (savedProxyJsRefMap === undefined) {
      Reflect.deleteProperty(globalThis, "proxy_js_ref_map");
    } else {
      hostRecord.proxy_js_ref_map = savedProxyJsRefMap;
    }
  });

  it("throws when PyScript bridge globals are absent so isolation fails closed", () => {
    Reflect.deleteProperty(globalThis, "proxy_js_ref");
    Reflect.deleteProperty(globalThis, "proxy_js_ref_map");

    expect(() => isolateJsBridgeRoot()).toThrow(
      "Cannot isolate the MicroPython JS bridge root."
    );
  });

  it("replaces proxy_js_ref[0] with an empty frozen null-prototype object and blocks new proxy allocations", () => {
    const bridgeFn = () => "ok";
    const refArray: unknown[] = [globalThis, undefined, bridgeFn];
    const refMap = new Map<unknown, number>([
      [globalThis, 0],
      [bridgeFn, 2],
    ]);
    hostRecord.proxy_js_ref = refArray;
    hostRecord.proxy_js_ref_map = refMap;

    isolateJsBridgeRoot();

    const guardedRef = hostRecord.proxy_js_ref as unknown[];
    expect(Array.isArray(guardedRef)).toBe(true);
    expect(guardedRef[0]).not.toBe(globalThis);
    expect(Object.getPrototypeOf(guardedRef[0])).toBeNull();
    expect(Object.isFrozen(guardedRef[0])).toBe(true);
    expect(Reflect.ownKeys(guardedRef[0] as object)).toEqual([]);
    expect(refMap.has(globalThis)).toBe(false);
    expect(refMap.get(guardedRef[0])).toBe(0);

    // Existing dynamic slots can be cleared to undefined by PyScript GC cleanup.
    guardedRef[2] = undefined;
    expect(guardedRef[2]).toBeUndefined();

    // New host proxy allocations and root overwrites must fail closed.
    expect(() => {
      guardedRef[0] = globalThis;
    }).toThrow("Cannot allocate a new host JS proxy.");
    expect(() => {
      guardedRef[2] = { leaked: true };
    }).toThrow("Cannot allocate a new host JS proxy.");
    expect(() => {
      guardedRef[3] = { leaked: true };
    }).toThrow("Cannot allocate a new host JS proxy.");
  });
});

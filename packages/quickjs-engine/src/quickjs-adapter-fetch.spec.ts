/**
 * Unit tests for QuickJSEngineAdapter fetch bridge and network policy.
 */

import { EngineMethod } from "@glyphide/rpc-protocol/constants";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CapturedNotification,
  CapturedResponse,
} from "./quickjs-adapter.test-helpers.ts";
import {
  CANCELED_BY_RESET_REGEX,
  INTERRUPTED_REGEX,
  readLoggedJson,
  sendInitAndWait,
  sendRequest,
  wireAdapter,
} from "./quickjs-adapter.test-helpers.ts";
import { QuickJSEngineAdapter } from "./quickjs-adapter.ts";
import {
  DEFAULT_MAX_FETCH_RESPONSE_BYTES,
  MAX_MAX_FETCH_RESPONSE_BYTES,
  MIN_MAX_FETCH_RESPONSE_BYTES,
} from "./types.ts";

describe("QuickJSEngineAdapter — fetch", () => {
  let adapter: QuickJSEngineAdapter;

  beforeEach(() => {
    adapter = new QuickJSEngineAdapter();
  });

  afterEach(() => {
    adapter.dispose();
  });

  describe("fetch async lifecycle", () => {
    let originalFetch: typeof globalThis.fetch;

    beforeEach(async () => {
      originalFetch = globalThis.fetch;
      await sendInitAndWait(adapter);
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it("awaits async fetch and emits console output before RUN resolves", async () => {
      globalThis.fetch = () =>
        new Promise((resolve) => {
          setTimeout(
            () =>
              resolve({
                ok: true,
                status: 200,
                text: async () => JSON.stringify({ msg: "hello" }),
              } as Response),
            30
          );
        });

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      const eventOrder: string[] = [];
      wireAdapter(adapter, responses, notifications, eventOrder);

      const runPromise = sendRequest(adapter, {
        id: 20,
        method: EngineMethod.Run,
        params: {
          code: 'fetch("http://test.com").then(r => r.json()).then(d => console.log(d.msg));',
        },
      });

      // RUN must remain active while fetch is still in flight.
      await new Promise((r) => setTimeout(r, 10));
      expect(responses).toHaveLength(0);

      const response = await runPromise;
      expect(response.error).toBeUndefined();
      expect(response.result).toMatchObject({ executed: true });
      expect(eventOrder).toEqual(["batch", "response:ok:20"]);

      const logNotification = notifications.find(
        (n) => n.method === EngineMethod.OutputBatch && n.params?.type === "log"
      );
      expect(logNotification).toBeDefined();
      expect(logNotification?.params?.data).toEqual([
        { type: "string", value: "hello" },
      ]);
    });

    it("emits console output for fetch().then(r => r.text())", async () => {
      globalThis.fetch = async () =>
        ({
          ok: true,
          status: 200,
          text: async () => "plain text response",
        }) as Response;

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, {
        id: 21,
        method: EngineMethod.Run,
        params: {
          code: 'fetch("http://test.com").then(r => r.text()).then(t => console.log(t));',
        },
      });

      const logNotification = notifications.find(
        (n) => n.method === EngineMethod.OutputBatch && n.params?.type === "log"
      );
      expect(logNotification).toBeDefined();
      expect(logNotification?.params?.data).toEqual([
        { type: "string", value: "plain text response" },
      ]);
    });

    it("handles fetch network error without crashing the engine", async () => {
      globalThis.fetch = () => Promise.reject(new Error("Network failure"));

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      const response = await sendRequest(adapter, {
        id: 22,
        method: EngineMethod.Run,
        params: {
          code: 'fetch("http://bad.url").catch(e => console.error(e));',
        },
      });

      // Run should succeed (the promise itself is the return value)
      expect(responses).toHaveLength(1);
      expect(response.error).toBeUndefined();

      // The .catch handler should have emitted an error log
      const errorNotification = notifications.find(
        (n) =>
          n.method === EngineMethod.OutputBatch && n.params?.type === "error"
      );
      expect(errorNotification).toBeDefined();
    });

    it("executes chained .then() microtasks in order", async () => {
      globalThis.fetch = async () =>
        ({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ step: 1 }),
        }) as Response;

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, {
        id: 23,
        method: EngineMethod.Run,
        params: {
          code: `
            fetch("http://test.com")
              .then(r => r.json())
              .then(d => { console.log("step1", d.step); return d.step + 1; })
              .then(v => console.log("step2", v));
          `,
        },
      });

      const logs = notifications.filter(
        (n) => n.method === EngineMethod.OutputBatch && n.params?.type === "log"
      );

      expect(logs).toHaveLength(2);
      expect(logs[0].params?.data).toEqual([
        { type: "string", value: "step1" },
        { type: "number", value: 1 },
      ]);
      expect(logs[1].params?.data).toEqual([
        { type: "string", value: "step2" },
        { type: "number", value: 2 },
      ]);
    });
  });

  describe("fetch Host Bridge, HTTP/abort primitives, and network policy", () => {
    let originalFetch: typeof globalThis.fetch;

    beforeEach(() => {
      originalFetch = globalThis.fetch;
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it("validates maxFetchResponseBytes during INIT and echoes confirmed value without poisoning prior config", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      const defaultInit = await sendRequest(adapter, {
        id: "fetch-init-default",
        method: EngineMethod.Init,
      });
      expect(defaultInit.result).toMatchObject({
        maxFetchResponseBytes: DEFAULT_MAX_FETCH_RESPONSE_BYTES,
      });

      const validInit = await sendRequest(adapter, {
        id: "fetch-init-valid",
        method: EngineMethod.Init,
        params: { maxFetchResponseBytes: 8192 },
      });
      expect(validInit.error).toBeUndefined();
      expect(validInit.result).toMatchObject({ maxFetchResponseBytes: 8192 });

      const invalidValues: unknown[] = [
        0,
        -1,
        MIN_MAX_FETCH_RESPONSE_BYTES - 1,
        1024.5,
        MAX_MAX_FETCH_RESPONSE_BYTES + 1,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        "4096",
        null,
      ];

      for (const [index, badValue] of invalidValues.entries()) {
        // biome-ignore lint/performance/noAwaitInLoops: Sequential RPC checks verify prior config stays intact
        const response = await sendRequest(adapter, {
          id: `fetch-init-bad-${index}`,
          method: EngineMethod.Init,
          params: { maxFetchResponseBytes: badValue as number },
        });
        expect(response.error?.message).toContain(
          "Invalid maxFetchResponseBytes"
        );
      }

      const keepInit = await sendRequest(adapter, {
        id: "fetch-init-keep",
        method: EngineMethod.Init,
        params: { maxFetchResponseBytes: undefined },
      });
      expect(keepInit.result).toMatchObject({ maxFetchResponseBytes: 8192 });

      const minInit = await sendRequest(adapter, {
        id: "fetch-init-min",
        method: EngineMethod.Init,
        params: { maxFetchResponseBytes: MIN_MAX_FETCH_RESPONSE_BYTES },
      });
      expect(minInit.result).toMatchObject({
        maxFetchResponseBytes: MIN_MAX_FETCH_RESPONSE_BYTES,
      });

      const maxInit = await sendRequest(adapter, {
        id: "fetch-init-max",
        method: EngineMethod.Init,
        params: { maxFetchResponseBytes: MAX_MAX_FETCH_RESPONSE_BYTES },
      });
      expect(maxInit.result).toMatchObject({
        maxFetchResponseBytes: MAX_MAX_FETCH_RESPONSE_BYTES,
      });
    });

    it("ignores allowPrivateNetwork passed in ENGINE.INIT RPC params and honors constructor-only option", async () => {
      const fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
      globalThis.fetch = fetchMock;

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, {
        id: "init-rpc-override",
        method: EngineMethod.Init,
        params: { allowPrivateNetwork: true } as never,
      });

      await sendRequest(adapter, {
        id: "run-blocked",
        method: EngineMethod.Run,
        params: {
          code: `
            fetch("http://127.0.0.1:8080/secret")
              .then(() => console.log("unexpected-allow"))
              .catch(err => console.log(err instanceof TypeError, err.message));
          `,
        },
      });

      expect(fetchMock).not.toHaveBeenCalled();
      expect(notifications[0]?.params?.data).toEqual([
        { type: "boolean", value: true },
        {
          type: "string",
          value:
            "Blocked by fetch network policy: IPv4 address '127.0.0.1' is not allowed.",
        },
      ]);

      const localAdapter = new QuickJSEngineAdapter({
        allowPrivateNetwork: true,
        maxFetchResponseBytes: 1024,
      });
      try {
        const localResponses: CapturedResponse[] = [];
        const localNotifications: CapturedNotification[] = [];
        wireAdapter(localAdapter, localResponses, localNotifications);
        await sendRequest(localAdapter, {
          id: "local-init",
          method: EngineMethod.Init,
        });

        await sendRequest(localAdapter, {
          id: "local-run",
          method: EngineMethod.Run,
          params: {
            code: `
              Promise.all([
                fetch("http://127.0.0.1:8080/ok", { headers: { Cookie: "a=b", "X-Keep": "1" } }).then(r => r.text()),
                fetch("file:///etc/passwd").catch(e => e.message),
                fetch("http://user:pass@127.0.0.1:8080/ok").catch(e => e.message),
              ]).then(results => console.log(JSON.stringify(results)));
            `,
          },
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [, passedInit] = fetchMock.mock.calls[0] as unknown as [
          string,
          RequestInit,
        ];
        const passedHeaders = passedInit.headers as Headers;
        expect(passedHeaders.get("cookie")).toBeNull();
        expect(passedHeaders.get("x-keep")).toBe("1");

        const parsed = readLoggedJson<string[]>(localNotifications);
        expect(parsed[0]).toBe("ok");
        expect(parsed[1]).toContain("protocol 'file:' is not allowed");
        expect(parsed[2]).toContain("embedded URL credentials");
      } finally {
        localAdapter.dispose();
      }
    });

    it("exposes DOMException, Headers, AbortController, AbortSignal, Response, and fetch after INIT and Reset without leaking bridges", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });

      const probeCode = `
        const leaked = Object.getOwnPropertyNames(globalThis).filter(k => k.startsWith("__glyphide_"));
        console.log(
          typeof DOMException,
          typeof Headers,
          typeof AbortController,
          typeof AbortSignal,
          typeof Response,
          typeof fetch,
          leaked.length
        );
      `;

      await sendRequest(adapter, {
        id: "run-1",
        method: EngineMethod.Run,
        params: { code: probeCode },
      });
      await sendRequest(adapter, { id: "reset", method: EngineMethod.Reset });
      await sendRequest(adapter, {
        id: "run-2",
        method: EngineMethod.Run,
        params: { code: probeCode },
      });

      const expected = [
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "number", value: 0 },
      ];
      expect(notifications[0]?.params?.data).toEqual(expected);
      expect(notifications[1]?.params?.data).toEqual(expected);
    });

    it("implements DOMException with Error inheritance, legacy codes, and console error tokenization", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run",
        method: EngineMethod.Run,
        params: {
          code: `
            const abortErr = new DOMException("aborted", "AbortError");
            const timeoutErr = new DOMException("timed out", "TimeoutError");
            const defaultErr = new DOMException();
            console.log(
              abortErr instanceof Error,
              abortErr instanceof DOMException,
              abortErr.name,
              abortErr.message,
              abortErr.code,
              DOMException.ABORT_ERR,
              timeoutErr.code,
              defaultErr.name,
              defaultErr.message,
              defaultErr.code,
              Object.prototype.toString.call(abortErr)
            );
            console.log(abortErr);
          `,
        },
      });

      expect(notifications[0]?.params?.data).toEqual([
        { type: "boolean", value: true },
        { type: "boolean", value: true },
        { type: "string", value: "AbortError" },
        { type: "string", value: "aborted" },
        { type: "number", value: 20 },
        { type: "number", value: 20 },
        { type: "number", value: 23 },
        { type: "string", value: "Error" },
        { type: "string", value: "" },
        { type: "number", value: 0 },
        { type: "string", value: "[object DOMException]" },
      ]);
      const errorData = notifications[1]?.params?.data as
        | ConsoleToken[]
        | undefined;
      const [errorToken] = errorData ?? [];
      expect(errorToken).toMatchObject({
        message: "aborted",
        name: "AbortError",
        type: "error",
      });
    });

    it("implements Headers with case-insensitive ops, comma joining, sorted iteration, and validation", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run",
        method: EngineMethod.Run,
        params: {
          code: `
            const h = new Headers({ "X-Z": "last", "Content-Type": "text/plain" });
            h.append("x-a", "1");
            h.append("X-A", "2");
            h.set("X-B", "  trimmed  ");
            const copied = new Headers(h);
            copied.delete("x-z");
            const pairs = [...copied.entries()];
            const seen = [];
            copied.forEach(function(value, name, target) {
              seen.push(name + "=" + value + ":" + (target === copied) + ":" + this.tag);
            }, { tag: "ok" });
            let badName = false;
            let badVal = false;
            try { h.set("Bad Header", "1"); } catch (e) { badName = e instanceof TypeError; }
            try { h.set("X-Ok", "a\\nb"); } catch (e) { badVal = e instanceof TypeError; }
            console.log(JSON.stringify({
              getA: h.get("X-a"),
              hasZ: copied.has("x-z"),
              pairs,
              keys: [...copied.keys()],
              values: [...copied.values()],
              seen,
              badName,
              badVal,
            }));
          `,
        },
      });

      const parsed = readLoggedJson<Record<string, unknown>>(notifications);
      expect(parsed).toEqual({
        badName: true,
        badVal: true,
        getA: "1, 2",
        hasZ: false,
        keys: ["content-type", "x-a", "x-b"],
        pairs: [
          ["content-type", "text/plain"],
          ["x-a", "1, 2"],
          ["x-b", "trimmed"],
        ],
        seen: [
          "content-type=text/plain:true:ok",
          "x-a=1, 2:true:ok",
          "x-b=trimmed:true:ok",
        ],
        values: ["text/plain", "1, 2", "trimmed"],
      });
    });

    it("implements AbortController and AbortSignal including abort(), timeout(), listeners, and throwIfAborted()", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run",
        method: EngineMethod.Run,
        params: {
          code: `
            let illegalCtor = false;
            try { new AbortSignal(); } catch (e) { illegalCtor = e instanceof TypeError; }

            const controller = new AbortController();
            const events = [];
            const onceListener = () => events.push("once");
            const removedListener = () => events.push("removed");
            controller.signal.onabort = (ev) => events.push("onabort:" + ev.type);
            controller.signal.addEventListener("abort", onceListener, { once: true });
            controller.signal.addEventListener("abort", removedListener);
            controller.signal.removeEventListener("abort", removedListener);
            controller.abort("custom-stop");
            controller.abort("ignored-second");

            let threwReason = null;
            try { controller.signal.throwIfAborted(); } catch (e) { threwReason = e; }

            const staticAborted = AbortSignal.abort();
            const timeoutSignal = AbortSignal.timeout(20);
            timeoutSignal.addEventListener("abort", () => {
              console.log(JSON.stringify({
                illegalCtor,
                aborted: controller.signal.aborted,
                reason: controller.signal.reason,
                threwReason,
                events,
                staticName: staticAborted.reason.name,
                timeoutAborted: timeoutSignal.aborted,
                timeoutName: timeoutSignal.reason.name,
              }));
            });
          `,
        },
      });

      const parsed = readLoggedJson<Record<string, unknown>>(notifications);
      expect(parsed).toEqual({
        aborted: true,
        events: ["onabort:abort", "once"],
        illegalCtor: true,
        reason: "custom-stop",
        staticName: "AbortError",
        threwReason: "custom-stop",
        timeoutAborted: true,
        timeoutName: "TimeoutError",
      });
    });

    it("does not stall RUN on an unused AbortSignal.timeout after a fast fetch resolves", async () => {
      globalThis.fetch = async () => new Response("fast", { status: 200 });

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });

      const startMs = Date.now();
      await sendRequest(adapter, {
        id: "fast-timeout-signal",
        method: EngineMethod.Run,
        params: {
          code: `
            fetch("https://example.com/fast", { signal: AbortSignal.timeout(5000) })
              .then(r => r.text())
              .then(t => console.log(t));
          `,
        },
      });
      const elapsedMs = Date.now() - startMs;

      expect(elapsedMs).toBeLessThan(1000);
      expect(notifications[0]?.params?.data).toEqual([
        { type: "string", value: "fast" },
      ]);
    });

    it("exposes full Response surface, enforces bodyUsed, clones cleanly, and parses JSON in guest code", async () => {
      globalThis.fetch = () => {
        const response = new Response('{"value":42}', {
          headers: {
            "Content-Type": "application/json",
            "Set-Cookie": "secret=1; HttpOnly",
            "Set-Cookie2": "legacy=2",
            "X-Test": "present",
          },
          status: 201,
          statusText: "Created",
        });
        Object.defineProperty(response, "url", {
          value: "https://example.com/final",
        });
        Object.defineProperty(response, "redirected", { value: true });
        return Promise.resolve(response);
      };

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run",
        method: EngineMethod.Run,
        params: {
          code: `
            fetch("https://example.com/start").then(async (res) => {
              const cloned = res.clone();
              const bufClone = res.clone();
              const textBefore = res.bodyUsed;
              const jsonData = await res.json();
              const usedAfter = res.bodyUsed;
              let doubleReadTypeError = false;
              let cloneAfterReadTypeError = false;
              try { await res.text(); } catch (e) { doubleReadTypeError = e instanceof TypeError; }
              try { res.clone(); } catch (e) { cloneAfterReadTypeError = e instanceof TypeError; }
              const rawText = await cloned.text();
              const buf = await bufClone.arrayBuffer();
              const userResp = new Response("not-json", { status: 200 });
              let guestSyntaxError = false;
              try { await userResp.json(); } catch (e) { guestSyntaxError = e instanceof SyntaxError; }
              console.log(JSON.stringify({
                ok: res.ok,
                status: res.status,
                statusText: res.statusText,
                url: res.url,
                redirected: res.redirected,
                type: res.type,
                isHeaders: res.headers instanceof Headers,
                xTest: res.headers.get("x-test"),
                setCookie: res.headers.get("set-cookie"),
                setCookie2: res.headers.get("set-cookie2"),
                textBefore,
                usedAfter,
                jsonData,
                rawText,
                byteLength: buf.byteLength,
                doubleReadTypeError,
                cloneAfterReadTypeError,
                guestSyntaxError,
              }));
            });
          `,
        },
      });

      const parsed = readLoggedJson<Record<string, unknown>>(notifications);
      expect(parsed).toEqual({
        byteLength: 12,
        cloneAfterReadTypeError: true,
        doubleReadTypeError: true,
        guestSyntaxError: true,
        isHeaders: true,
        jsonData: { value: 42 },
        ok: true,
        rawText: '{"value":42}',
        redirected: true,
        setCookie: null,
        setCookie2: null,
        status: 201,
        statusText: "Created",
        textBefore: false,
        type: "default",
        url: "https://example.com/final",
        usedAfter: true,
        xTest: "present",
      });
    });

    it("validates fetch arguments, forces safe RequestInit options, strips headers, and rejects with real Error instances", async () => {
      const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
        const bodyText =
          init?.body instanceof Uint8Array
            ? new TextDecoder().decode(init.body)
            : String(init?.body ?? "");
        return Promise.resolve(new Response(bodyText, { status: 200 }));
      });
      globalThis.fetch = fetchMock;

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run",
        method: EngineMethod.Run,
        params: {
          code: `
            Promise.all([
              fetch().catch(e => ({ isTypeError: e instanceof TypeError, msg: e.message })),
              fetch({ href: "https://example.com/url-like" }, {
                method: "POST",
                credentials: "include",
                mode: "no-cors",
                redirect: "manual",
                headers: {
                  Cookie: "session=1",
                  Authorization: "Bearer secret",
                  "Proxy-Authorization": "Basic xyz",
                  "X-Allowed": "yes",
                },
                body: new Uint8Array([65, 66, 67]),
              }).then(r => r.text()),
            ]).then(out => console.log(JSON.stringify(out)));
          `,
        },
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      expect(calledUrl).toBe("https://example.com/url-like");
      expect(calledInit.credentials).toBe("omit");
      expect(calledInit.mode).toBe("cors");
      expect(calledInit.redirect).toBe("follow");
      expect(calledInit.method).toBe("POST");
      const sentHeaders = calledInit.headers as Headers;
      expect(sentHeaders.get("cookie")).toBeNull();
      expect(sentHeaders.get("authorization")).toBeNull();
      expect(sentHeaders.get("proxy-authorization")).toBeNull();
      expect(sentHeaders.get("x-allowed")).toBe("yes");

      const parsed =
        readLoggedJson<[Record<string, unknown>, string]>(notifications);
      expect(parsed[0].isTypeError).toBe(true);
      expect(String(parsed[0].msg)).not.toContain("getString");
      expect(parsed[1]).toBe("ABC");
    });

    it("supports aborting in-flight fetch with init.signal (including pre-aborted and synchronous abort)", async () => {
      let hostAborted = false;
      const fetchMock = vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              hostAborted = true;
              reject(new DOMException("aborted", "AbortError"));
            });
          })
      );
      globalThis.fetch = fetchMock;

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run-abort",
        method: EngineMethod.Run,
        params: {
          code: `
            const pre = fetch("https://example.com/pre", { signal: AbortSignal.abort("pre") })
              .catch(e => "pre:" + e);

            const acSync = new AbortController();
            const syncAbort = fetch("https://example.com/sync", { signal: acSync.signal })
              .catch(e => "sync:" + e.name);
            acSync.abort();

            const acMid = new AbortController();
            const midAbort = fetch("https://example.com/mid", { signal: acMid.signal })
              .catch(e => "mid:" + e.name);
            setTimeout(() => acMid.abort(), 15);

            Promise.all([pre, syncAbort, midAbort]).then(res => console.log(JSON.stringify(res)));
          `,
        },
      });

      expect(hostAborted).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const parsed = readLoggedJson<string[]>(notifications);
      expect(parsed).toEqual(["pre:pre", "sync:AbortError", "mid:AbortError"]);
    });

    it("blocks private targets, IPv4-mapped IPv6, and private redirects before reading response body", async () => {
      const fetchMock = vi.fn(() => {
        let bodyRead = false;
        const response = {
          body: {
            cancel: () => Promise.resolve(),
            getReader: () => {
              bodyRead = true;
              throw new Error("Body must not be read for blocked redirect");
            },
          },
          headers: new Headers(),
          ok: true,
          redirected: true,
          status: 200,
          statusText: "OK",
          type: "basic",
          url: "http://[::ffff:7f00:1]/secret",
        } as unknown as Response;
        expect(bodyRead).toBe(false);
        return Promise.resolve(response);
      });
      globalThis.fetch = fetchMock;

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run-policy",
        method: EngineMethod.Run,
        params: {
          code: `
            const targets = [
              "file:///etc/passwd",
              "data:text/plain,hi",
              "https://user:pass@example.com/",
              "http://localhost./",
              "http://foo.localhost/",
              "http://printer.local/",
              "http://metadata.google.internal/",
              "http://10.0.0.1/",
              "http://100.64.0.1/",
              "http://169.254.169.254/",
              "http://172.16.0.1/",
              "http://192.168.1.1/",
              "http://[::1]/",
              "http://[fe80::1]/",
              "http://[fc00::1]/",
              "http://[::ffff:127.0.0.1]/",
              "http://[::ffff:a9fe:a9fe]/",
              "https://example.com/redirects-to-private",
            ];
            Promise.all(
              targets.map(url =>
                fetch(url).then(
                  () => "ALLOWED:" + url,
                  e => (e instanceof TypeError && e.message.includes("Blocked by fetch network policy")) ? "OK" : "BAD:" + url + ":" + e.message
                )
              )
            ).then(results => console.log(JSON.stringify(results)));
          `,
        },
      });

      // Only the redirect test reaches host fetch; all initial policy violations fail before network I/O.
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const parsed = readLoggedJson<string[]>(notifications);
      expect(parsed.every((item) => item === "OK")).toBe(true);
    });

    it("enforces maxFetchResponseBytes on Content-Length and chunked streams", async () => {
      let mode: "content-length" | "chunked" = "content-length";
      let chunkCanceled = false;
      globalThis.fetch = () => {
        if (mode === "content-length") {
          return Promise.resolve({
            body: {
              cancel: () => Promise.resolve(),
              getReader: () => {
                throw new Error("Should abort before reading stream");
              },
            },
            headers: new Headers([["content-length", "4096"]]),
            ok: true,
            redirected: false,
            status: 200,
            statusText: "OK",
            type: "basic",
            url: "https://example.com/big",
          } as unknown as Response);
        }
        const stream = new ReadableStream<Uint8Array>({
          cancel: () => {
            chunkCanceled = true;
          },
          pull: (controller) => {
            controller.enqueue(new Uint8Array(600).fill(0x42));
          },
        });
        return Promise.resolve(new Response(stream, { status: 200 }));
      };

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, {
        id: "init-cap",
        method: EngineMethod.Init,
        params: { maxFetchResponseBytes: 1024 },
      });

      await sendRequest(adapter, {
        id: "run-cl",
        method: EngineMethod.Run,
        params: {
          code: 'fetch("https://example.com/big").catch(e => console.log(e instanceof TypeError, e.message));',
        },
      });

      mode = "chunked";
      await sendRequest(adapter, {
        id: "run-chunked",
        method: EngineMethod.Run,
        params: {
          code: 'fetch("https://example.com/stream").catch(e => console.log(e instanceof TypeError, e.message));',
        },
      });

      expect(chunkCanceled).toBe(true);
      expect(notifications[0]?.params?.data).toEqual([
        { type: "boolean", value: true },
        {
          type: "string",
          value:
            "Blocked by fetch network policy: response size exceeds maximum limit of 1024 bytes.",
        },
      ]);
      expect(notifications[1]?.params?.data).toEqual([
        { type: "boolean", value: true },
        {
          type: "string",
          value:
            "Blocked by fetch network policy: response size exceeds maximum limit of 1024 bytes.",
        },
      ]);
    });

    it("cancels in-flight fetch cleanly on Reset, dispose, and timeout, and interrupts loops inside fetch().then()", async () => {
      let abortedCount = 0;
      globalThis.fetch = (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            abortedCount += 1;
            reject(new DOMException("aborted", "AbortError"));
          });
        });

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, {
        id: "init-life",
        method: EngineMethod.Init,
        params: { timeout: 120 },
      });

      // Reset during in-flight fetch
      const resetRunPromise = sendRequest(adapter, {
        id: "run-reset",
        method: EngineMethod.Run,
        params: {
          code: 'fetch("https://example.com/hang").then(() => console.log("stale"));',
        },
      });
      await new Promise((r) => setTimeout(r, 15));
      const resetRes = await sendRequest(adapter, {
        id: "reset-mid",
        method: EngineMethod.Reset,
      });
      const resetRunRes = await resetRunPromise;
      expect(resetRes.error).toBeUndefined();
      expect(resetRunRes.error?.message).toMatch(CANCELED_BY_RESET_REGEX);
      expect(abortedCount).toBe(1);
      expect(notifications).toHaveLength(0);

      // Timeout during in-flight fetch keeps runtime healthy
      const timeoutRunRes = await sendRequest(adapter, {
        id: "run-timeout",
        method: EngineMethod.Run,
        params: {
          code: 'fetch("https://example.com/hang").then(() => console.log("late"));',
        },
      });
      expect(timeoutRunRes.error?.message).toMatch(INTERRUPTED_REGEX);
      expect(abortedCount).toBe(2);

      // Infinite loop inside fetch().then() obeys execution timeout
      globalThis.fetch = async () => new Response("go", { status: 200 });
      const loopRunRes = await sendRequest(adapter, {
        id: "run-loop",
        method: EngineMethod.Run,
        params: {
          code: 'fetch("https://example.com/go").then(() => { while (true) {} });',
        },
      });
      expect(loopRunRes.error?.message).toMatch(INTERRUPTED_REGEX);

      // Dispose during in-flight fetch exits cleanly with no JS_FreeRuntime abort
      globalThis.fetch = (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            abortedCount += 1;
            reject(new DOMException("aborted", "AbortError"));
          });
        });
      adapter.handleMessage({
        id: "run-dispose",
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: 'fetch("https://example.com/hang");' },
      });
      await new Promise((r) => setTimeout(r, 15));
      expect(() => adapter.dispose()).not.toThrow();
      expect(abortedCount).toBe(3);
    });
  });
});

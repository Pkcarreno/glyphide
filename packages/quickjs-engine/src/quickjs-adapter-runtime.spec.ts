/**
 * Unit tests for QuickJSEngineAdapter runtime APIs and compatibility.
 */

import { EngineMethod } from "@glyphide/rpc-protocol/constants";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CapturedNotification,
  CapturedResponse,
} from "./quickjs-adapter.test-helpers.ts";
import {
  OUT_OF_MEMORY_REGEX,
  RANGE_ERROR_REGEX,
  readLoggedJson,
  sendRequest,
  UUID_V4_REGEX,
  wireAdapter,
} from "./quickjs-adapter.test-helpers.ts";
import { QuickJSEngineAdapter } from "./quickjs-adapter.ts";

describe("QuickJSEngineAdapter — runtime", () => {
  let adapter: QuickJSEngineAdapter;

  beforeEach(() => {
    adapter = new QuickJSEngineAdapter();
  });

  afterEach(() => {
    adapter.dispose();
  });

  describe("Web utility APIs and structuredClone", () => {
    it("exposes URL, URLSearchParams, TextEncoder, TextDecoder, atob, btoa, performance, crypto, and structuredClone after INIT and Reset without leaking bridges", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });

      const probeCode = `
        const leaked = Object.getOwnPropertyNames(globalThis).filter(k => k.startsWith("__glyphide_"));
        console.log(
          typeof URL,
          typeof URLSearchParams,
          typeof TextEncoder,
          typeof TextDecoder,
          typeof atob,
          typeof btoa,
          typeof performance,
          typeof performance?.now,
          typeof crypto,
          typeof crypto?.randomUUID,
          typeof crypto?.getRandomValues,
          crypto?.subtle,
          typeof structuredClone,
          leaked.length
        );
      `;

      await sendRequest(adapter, {
        id: "run-init",
        method: EngineMethod.Run,
        params: { code: probeCode },
      });
      await sendRequest(adapter, { id: "reset", method: EngineMethod.Reset });
      await sendRequest(adapter, {
        id: "run-reset",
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
        { type: "string", value: "object" },
        { type: "string", value: "function" },
        { type: "string", value: "object" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "undefined" },
        { type: "string", value: "function" },
        { type: "number", value: 0 },
      ];
      expect(notifications[0]?.params?.data).toEqual(expected);
      expect(notifications[1]?.params?.data).toEqual(expected);
    });

    it("implements URL and URLSearchParams with live sync, URL.canParse(), iteration, and fetch(new URL(...)) compatibility", async () => {
      const originalFetch = globalThis.fetch;
      const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
        const headers = init?.headers as Headers | undefined;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              body: typeof init?.body === "string" ? init.body : null,
              contentType: headers?.get("content-type") ?? null,
              url: _url,
            }),
            { status: 200 }
          )
        );
      });
      globalThis.fetch = fetchMock;

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      try {
        await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
        await sendRequest(adapter, {
          id: "run-url",
          method: EngineMethod.Run,
          params: {
            code: `
              const base = new URL("https://example.com:8443/docs/page?a=1&b=two%20words#top");
              const rel = new URL("../api?x=10", base);
              const paramsRef = base.searchParams;
              paramsRef.append("c", "hi there!");
              const searchAfterAppend = base.search;
              paramsRef.set("a", "9");
              paramsRef.delete("b", "wrong");
              const stillHasB = paramsRef.has("b");
              paramsRef.delete("b", "two words");
              const hasBAfterMatch = paramsRef.has("b");
              paramsRef.sort();
              const sortedSearch = base.search;
              base.search = "?z=last&k=first";
              const refAfterSearchSet = paramsRef.toString();
              const sizeAfterSearchSet = paramsRef.size;
              base.href = "https://other.test/path?m=one";
              const refAfterHrefSet = paramsRef.toString();
              base.searchParams.delete("m");
              const searchWhenEmpty = base.search;

              const malformed = new URLSearchParams("?plus=a+b&bad=%ZZ&trunc=%2&utf8=%E2%82%AC&empty");
              const loneSurrogate = new URLSearchParams([["a", "\\uD800"]]);
              const mutated = new URLSearchParams([["a", "1"], ["b", "2"], ["c", "3"]]);
              const visitedDuringDelete = [];
              mutated.forEach((value, key) => {
                visitedDuringDelete.push(key + "=" + value);
                if (key === "a") {
                  mutated.delete("a");
                }
              });
              const liveIterParams = new URLSearchParams([["x", "1"], ["y", "2"]]);
              const liveIter = liveIterParams.entries();
              const liveFirst = liveIter.next().value;
              liveIterParams.delete("x");
              const liveSecond = liveIter.next().value;
              const fromPairs = new URLSearchParams([["k", "1"], ["k", "2"]]);
              const fromObj = new URLSearchParams({ p: "v", q: "w" });
              const fromMap = new URLSearchParams(new Map([["x", "y"]]));
              const fromCopy = new URLSearchParams(fromPairs);
              const entries = [];
              for (const pair of fromPairs) { entries.push(pair); }
              const keys = Array.from(fromPairs.keys());
              const values = Array.from(fromPairs.values());
              const forEachPairs = [];
              fromObj.forEach((v, k) => forEachPairs.push(k + "=" + v));

              let invalidUrlTypeError = false;
              try { new URL("not a url"); } catch (e) { invalidUrlTypeError = e instanceof TypeError; }
              let invalidPairTypeError = false;
              try { new URLSearchParams([["only-one"]]); } catch (e) { invalidPairTypeError = e instanceof TypeError; }
              let canParseMissingArgError = false;
              try { URL.canParse(); } catch (e) { canParseMissingArgError = e instanceof TypeError; }

              Promise.all([
                fetch(new URL("https://example.com/items?id=42")).then(r => r.json()),
                fetch("https://example.com/submit", {
                  method: "POST",
                  body: new URLSearchParams({ name: "Ada Lovelace", role: "dev" }),
                }).then(r => r.json()),
                new Response(new URLSearchParams({ ok: "1" })).headers.get("content-type"),
              ]).then(([getEcho, postEcho, respContentType]) => {
                console.log(JSON.stringify({
                  relHref: rel.href,
                  origin: base.origin,
                  protocol: base.protocol,
                  pathname: base.pathname,
                  searchAfterAppend,
                  stillHasB,
                  hasBAfterMatch,
                  sortedSearch,
                  refAfterSearchSet,
                  sizeAfterSearchSet,
                  refAfterHrefSet,
                  searchWhenEmpty,
                  malformedPlus: malformed.get("plus"),
                  malformedBad: malformed.get("bad"),
                  malformedTrunc: malformed.get("trunc"),
                  malformedUtf8: malformed.get("utf8"),
                  malformedEmpty: malformed.get("empty"),
                  loneSurrogateCode: loneSurrogate.get("a").charCodeAt(0),
                  visitedDuringDelete,
                  liveFirst,
                  liveSecond,
                  fromPairsAll: fromPairs.getAll("k"),
                  fromMapStr: fromMap.toString(),
                  fromCopyStr: fromCopy.toString(),
                  entries,
                  keys,
                  values,
                  forEachPairs,
                  canParseValid: URL.canParse("https://example.com"),
                  canParseRel: URL.canParse("/a", "https://example.com"),
                  canParseBad: URL.canParse("http://[invalid"),
                  invalidUrlTypeError,
                  invalidPairTypeError,
                  canParseMissingArgError,
                  getEcho,
                  postEcho,
                  respContentType,
                  sameParamsRef: base.searchParams === paramsRef,
                  toJson: base.toJSON(),
                  toStr: base.toString(),
                }));
              });
            `,
          },
        });

        const parsed = readLoggedJson<Record<string, unknown>>(notifications);
        expect(parsed).toEqual({
          canParseBad: false,
          canParseMissingArgError: true,
          canParseRel: true,
          canParseValid: true,
          entries: [
            ["k", "1"],
            ["k", "2"],
          ],
          forEachPairs: ["p=v", "q=w"],
          fromCopyStr: "k=1&k=2",
          fromMapStr: "x=y",
          fromPairsAll: ["1", "2"],
          getEcho: {
            body: null,
            contentType: null,
            url: "https://example.com/items?id=42",
          },
          hasBAfterMatch: false,
          invalidPairTypeError: true,
          invalidUrlTypeError: true,
          keys: ["k", "k"],
          liveFirst: ["x", "1"],
          liveSecond: ["y", "2"],
          loneSurrogateCode: 0xff_fd,
          malformedBad: "%ZZ",
          malformedEmpty: "",
          malformedPlus: "a b",
          malformedTrunc: "%2",
          malformedUtf8: "€",
          origin: "https://other.test",
          pathname: "/path",
          postEcho: {
            body: "name=Ada+Lovelace&role=dev",
            contentType: "application/x-www-form-urlencoded;charset=UTF-8",
            url: "https://example.com/submit",
          },
          protocol: "https:",
          refAfterHrefSet: "m=one",
          refAfterSearchSet: "z=last&k=first",
          relHref: "https://example.com:8443/api?x=10",
          respContentType: "application/x-www-form-urlencoded;charset=UTF-8",
          sameParamsRef: true,
          searchAfterAppend: "?a=1&b=two+words&c=hi+there%21",
          searchWhenEmpty: "",
          sizeAfterSearchSet: 2,
          sortedSearch: "?a=9&c=hi+there%21",
          stillHasB: true,
          toJson: "https://other.test/path",
          toStr: "https://other.test/path",
          values: ["1", "2"],
          visitedDuringDelete: ["a=1", "b=2", "c=3"],
        });
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it("implements TextEncoder and TextDecoder with UTF-8 encodeInto, encodings, BOM, fatal errors, and NUL survival", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run-text-codec",
        method: EngineMethod.Run,
        params: {
          code: `
            const enc = new TextEncoder();
            const dec = new TextDecoder();
            const emojiBytes = enc.encode("A€😀");
            const emptyBytes = enc.encode("");
            const nulBytes = enc.encode("a\\0b");
            const decodedNul = dec.decode(nulBytes);

            const target = new Uint8Array(6);
            const partial = enc.encodeInto("A€😀", target);
            const subBacking = new Uint8Array(10);
            const subView = subBacking.subarray(2, 5);
            const subRes = enc.encodeInto("hello", subView);

            const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69]);
            const strippedBom = dec.decode(bomBytes);
            const keptBomDec = new TextDecoder("UTF8", { ignoreBOM: true });
            const keptBom = keptBomDec.decode(bomBytes);
            const latinDec = new TextDecoder("latin1");
            const latinText = latinDec.decode(new Uint8Array([0xe9]));
            const fatalDec = new TextDecoder("utf-8", { fatal: true });
            let fatalTypeError = false;
            try { fatalDec.decode(new Uint8Array([0xff, 0xfe])); } catch (e) { fatalTypeError = e instanceof TypeError; }
            const replacementText = dec.decode(new Uint8Array([0xff]));

            const sliceSource = new Uint8Array([0, 65, 66, 67, 0]);
            const viewDecoded = dec.decode(sliceSource.subarray(1, 4));
            const dataViewDecoded = dec.decode(new DataView(sliceSource.buffer, 1, 3));
            const arrayBufDecoded = dec.decode(enc.encode("buf").buffer);

            let unknownEncodingRangeError = false;
            try { new TextDecoder("not-an-encoding"); } catch (e) { unknownEncodingRangeError = e instanceof RangeError; }
            let invalidDestTypeError = false;
            try { enc.encodeInto("x", new Int8Array(4)); } catch (e) { invalidDestTypeError = e instanceof TypeError; }
            let invalidInputTypeError = false;
            try { dec.decode("not-bytes"); } catch (e) { invalidInputTypeError = e instanceof TypeError; }

            console.log(JSON.stringify({
              encEncoding: enc.encoding,
              decEncoding: dec.encoding,
              decFatal: dec.fatal,
              decIgnoreBom: dec.ignoreBOM,
              emojiBytes: Array.from(emojiBytes),
              emptyLen: emptyBytes.length,
              nulLen: decodedNul.length,
              nulChar: decodedNul.charCodeAt(1),
              partial,
              target: Array.from(target),
              subRes,
              subView: Array.from(subView),
              subUntouched: subBacking[1] === 0 && subBacking[5] === 0,
              strippedBom,
              keptBomEnc: keptBomDec.encoding,
              keptBomCode0: keptBom.charCodeAt(0),
              latinEnc: latinDec.encoding,
              latinText,
              fatalTypeError,
              replacementCode: replacementText.charCodeAt(0),
              viewDecoded,
              dataViewDecoded,
              arrayBufDecoded,
              emptyDecode: dec.decode(new Uint8Array(0)),
              undefDecode: dec.decode(),
              unknownEncodingRangeError,
              invalidDestTypeError,
              invalidInputTypeError,
            }));
          `,
        },
      });

      const parsed = readLoggedJson<Record<string, unknown>>(notifications);
      expect(parsed).toEqual({
        arrayBufDecoded: "buf",
        dataViewDecoded: "ABC",
        decEncoding: "utf-8",
        decFatal: false,
        decIgnoreBom: false,
        emojiBytes: [65, 226, 130, 172, 240, 159, 152, 128],
        emptyDecode: "",
        emptyLen: 0,
        encEncoding: "utf-8",
        fatalTypeError: true,
        invalidDestTypeError: true,
        invalidInputTypeError: true,
        keptBomCode0: 0xfe_ff,
        keptBomEnc: "utf-8",
        latinEnc: "windows-1252",
        latinText: "é",
        nulChar: 0,
        nulLen: 3,
        partial: { read: 2, written: 4 },
        replacementCode: 0xff_fd,
        strippedBom: "hi",
        subRes: { read: 3, written: 3 },
        subUntouched: true,
        subView: [104, 101, 108],
        target: [65, 226, 130, 172, 0, 0],
        undefDecode: "",
        unknownEncodingRangeError: true,
        viewDecoded: "ABC",
      });
    });

    it("implements atob and btoa with full Latin-1 byte round-trip and DOMException InvalidCharacterError", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run-base64",
        method: EngineMethod.Run,
        params: {
          code: `
            const ascii = btoa("Hello, Glyphide!");
            const decodedAscii = atob(ascii);
            const allBytes = Array.from({ length: 256 }, (_, i) => String.fromCharCode(i)).join("");
            const roundTripped = atob(btoa(allBytes));
            let allMatch = roundTripped.length === 256;
            for (let i = 0; i < 256; i++) {
              if (roundTripped.charCodeAt(i) !== i) {
                allMatch = false;
                break;
              }
            }
            const unpadded = atob("YQ");
            const whitespace = atob(" Y Q = = \\n ");

            function captureError(fn) {
              try { fn(); return null; } catch (e) {
                return {
                  isDom: e instanceof DOMException,
                  isType: e instanceof TypeError,
                  name: e.name,
                  code: e.code,
                };
              }
            }

            console.log(JSON.stringify({
              ascii,
              decodedAscii,
              emptyBtoa: btoa(""),
              emptyAtob: atob(""),
              allMatch,
              unpadded,
              whitespace,
              btoaUnicode: captureError(() => btoa("😀")),
              atobInvalid: captureError(() => atob("a")),
              atobBadChar: captureError(() => atob("$$$")),
              atobNul: captureError(() => atob("YQ\\0==")),
              btoaMissing: captureError(() => btoa()),
              atobMissing: captureError(() => atob()),
            }));
          `,
        },
      });

      const parsed = readLoggedJson<Record<string, unknown>>(notifications);
      expect(parsed).toEqual({
        allMatch: true,
        ascii: "SGVsbG8sIEdseXBoaWRlIQ==",
        atobBadChar: {
          code: 5,
          isDom: true,
          isType: false,
          name: "InvalidCharacterError",
        },
        atobInvalid: {
          code: 5,
          isDom: true,
          isType: false,
          name: "InvalidCharacterError",
        },
        atobMissing: {
          code: undefined,
          isDom: false,
          isType: true,
          name: "TypeError",
        },
        atobNul: {
          code: 5,
          isDom: true,
          isType: false,
          name: "InvalidCharacterError",
        },
        btoaMissing: {
          code: undefined,
          isDom: false,
          isType: true,
          name: "TypeError",
        },
        btoaUnicode: {
          code: 5,
          isDom: true,
          isType: false,
          name: "InvalidCharacterError",
        },
        decodedAscii: "Hello, Glyphide!",
        emptyAtob: "",
        emptyBtoa: "",
        unpadded: "a",
        whitespace: "a",
      });
    });

    it("implements performance.now() and performance.timeOrigin anchored to context creation", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      const hostNowBefore = performance.now();
      const wallBefore = Date.now();
      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run-1",
        method: EngineMethod.Run,
        params: {
          code: `
            const origin1 = performance.timeOrigin;
            const t1 = performance.now();
            const t2 = performance.now();
            setTimeout(() => {
              const t3 = performance.now();
              const origin2 = performance.timeOrigin;
              console.log(JSON.stringify({ origin1, origin2, t1, t2, t3 }));
            }, 25);
          `,
        },
      });
      await new Promise((r) => setTimeout(r, 20));
      const wallBeforeReset = Date.now();
      await sendRequest(adapter, { id: "reset", method: EngineMethod.Reset });
      await sendRequest(adapter, {
        id: "run-2",
        method: EngineMethod.Run,
        params: {
          code: `
            console.log(JSON.stringify({
              originAfterReset: performance.timeOrigin,
              nowAfterReset: performance.now(),
            }));
          `,
        },
      });
      const wallAfterReset = Date.now();

      const first = readLoggedJson<Record<string, number>>(notifications, 0);
      const second = readLoggedJson<Record<string, number>>(notifications, 1);

      expect(first.t1).toBeGreaterThanOrEqual(0);
      expect(first.t1).toBeLessThan(Math.max(1000, hostNowBefore));
      expect(first.t2).toBeGreaterThanOrEqual(first.t1);
      expect(first.t3).toBeGreaterThan(first.t2);
      expect(first.origin1).toBe(first.origin2);
      expect(first.origin1).toBeGreaterThanOrEqual(wallBefore - 50);
      expect(first.origin1).toBeLessThanOrEqual(wallBefore + 1000);
      // Compare against wall-clock bounds instead of first.t3 so slower CI resets do not flake.
      expect(second.originAfterReset).toBeGreaterThan(first.origin1);
      expect(second.nowAfterReset).toBeGreaterThanOrEqual(0);
      expect(
        second.originAfterReset + second.nowAfterReset
      ).toBeGreaterThanOrEqual(wallBeforeReset - 50);
      expect(
        second.originAfterReset + second.nowAfterReset
      ).toBeLessThanOrEqual(wallAfterReset + 1000);
    });

    it("implements crypto.randomUUID() and crypto.getRandomValues() with quota and type checks", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run-crypto",
        method: EngineMethod.Run,
        params: {
          code: `
            const uuid1 = crypto.randomUUID();
            const uuid2 = crypto.randomUUID();
            const u8 = new Uint8Array(16);
            const sameRef = crypto.getRandomValues(u8) === u8;
            const anyNonZero = u8.some(b => b !== 0);

            const backing = new Uint8Array(12);
            const sub = backing.subarray(4, 8);
            crypto.getRandomValues(sub);
            const untouchedOutsideSub =
              backing[0] === 0 && backing[3] === 0 && backing[8] === 0 && backing[11] === 0;

            const allIntTypesOk = [
              new Int8Array(8),
              new Uint8Array(8),
              new Uint8ClampedArray(8),
              new Int16Array(4),
              new Uint16Array(4),
              new Int32Array(2),
              new Uint32Array(2),
              new BigInt64Array(1),
              new BigUint64Array(1),
            ].every(arr => crypto.getRandomValues(arr) === arr);

            const empty = crypto.getRandomValues(new Uint8Array(0));
            const maxU8 = crypto.getRandomValues(new Uint8Array(65536));
            const maxU32 = crypto.getRandomValues(new Uint32Array(16384));

            function captureError(fn) {
              try { fn(); return null; } catch (e) {
                return {
                  isDom: e instanceof DOMException,
                  isType: e instanceof TypeError,
                  name: e.name,
                  code: e.code,
                };
              }
            }

            console.log(JSON.stringify({
              subtleUndefined: crypto.subtle === undefined,
              uuid1,
              uuid2,
              uuidsDistinct: uuid1 !== uuid2,
              sameRef,
              anyNonZero,
              untouchedOutsideSub,
              allIntTypesOk,
              emptyLen: empty.byteLength,
              maxU8Len: maxU8.byteLength,
              maxU32Len: maxU32.byteLength,
              overU8: captureError(() => crypto.getRandomValues(new Uint8Array(65537))),
              overU32: captureError(() => crypto.getRandomValues(new Uint32Array(16385))),
              rejectF32: captureError(() => crypto.getRandomValues(new Float32Array(4))),
              rejectF64: captureError(() => crypto.getRandomValues(new Float64Array(4))),
              rejectDataView: captureError(() => crypto.getRandomValues(new DataView(new ArrayBuffer(8)))),
              rejectArrayBuffer: captureError(() => crypto.getRandomValues(new ArrayBuffer(8))),
              rejectArray: captureError(() => crypto.getRandomValues([1, 2, 3])),
              rejectNull: captureError(() => crypto.getRandomValues(null)),
              rejectMissing: captureError(() => crypto.getRandomValues()),
            }));
          `,
        },
      });

      const parsed = readLoggedJson<Record<string, unknown>>(notifications);
      expect(parsed.subtleUndefined).toBe(true);
      expect(String(parsed.uuid1)).toMatch(UUID_V4_REGEX);
      expect(String(parsed.uuid2)).toMatch(UUID_V4_REGEX);
      expect(parsed.uuidsDistinct).toBe(true);
      expect(parsed.sameRef).toBe(true);
      expect(parsed.anyNonZero).toBe(true);
      expect(parsed.untouchedOutsideSub).toBe(true);
      expect(parsed.allIntTypesOk).toBe(true);
      expect(parsed.emptyLen).toBe(0);
      expect(parsed.maxU8Len).toBe(65_536);
      expect(parsed.maxU32Len).toBe(65_536);
      expect(parsed.overU8).toEqual({
        code: 22,
        isDom: true,
        isType: false,
        name: "QuotaExceededError",
      });
      expect(parsed.overU32).toEqual({
        code: 22,
        isDom: true,
        isType: false,
        name: "QuotaExceededError",
      });
      for (const key of [
        "rejectF32",
        "rejectF64",
        "rejectDataView",
        "rejectArrayBuffer",
        "rejectArray",
        "rejectNull",
        "rejectMissing",
      ]) {
        expect(parsed[key]).toEqual({
          code: undefined,
          isDom: false,
          isType: true,
          name: "TypeError",
        });
      }
    });

    it("implements structuredClone for deep/circular built-ins and throws DataCloneError on non-cloneable values", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run-clone",
        method: EngineMethod.Run,
        params: {
          code: `
            const shared = { tag: "shared" };
            const backing = new Uint8Array([1, 2, 3, 4]).buffer;
            const regex = /abc/gi;
            regex.lastIndex = 2;
            const sparse = [];
            sparse[2] = "two";
            const circular = {
              name: "root",
              toString: "safe-own",
              constructor: "safe-ctor",
              ["__proto__"]: "safe-proto",
              first: shared,
              second: shared,
              negZero: -0,
              nan: Number.NaN,
              inf: Number.POSITIVE_INFINITY,
              big: 9007199254740993n,
              date: new Date("2025-05-01T12:00:00.000Z"),
              invalidDate: new Date("bad"),
              regex,
              emptyBuf: new ArrayBuffer(0),
              view: new DataView(backing, 1, 2),
              u8: new Uint8Array(backing, 0, 4),
              f64: new Float64Array([1.5, -2.5]),
              bi64: new BigInt64Array([42n]),
              sparse,
              boxedBool: new Boolean(true),
              boxedNum: new Number(7),
              boxedStr: new String("boxed"),
              boxedBig: Object(99n),
              map: new Map(),
              set: new Set(),
            };
            circular.self = circular;
            circular.map.set(circular, "self-key");
            circular.set.add(circular);

            const cloned = structuredClone(circular);
            cloned.u8[0] = 99;

            const typeErr = new TypeError("boom");
            typeErr.cause = circular;
            const renamedTypeErr = new TypeError("renamed");
            renamedTypeErr.name = "CustomType";
            const spoofedPlainErr = new Error("plain");
            spoofedPlainErr.name = "TypeError";
            const spoofedDate = { [Symbol.toStringTag]: "Date", ok: true };
            const spoofedPromise = { [Symbol.toStringTag]: "Promise", ok: true };
            const aggErr = new AggregateError([new RangeError("inner")], "outer");
            const domErr = new DOMException("nope", "AbortError");
            const clonedTypeErr = structuredClone(typeErr);
            const clonedRenamedTypeErr = structuredClone(renamedTypeErr);
            const clonedSpoofedPlainErr = structuredClone(spoofedPlainErr);
            const clonedSpoofedDate = structuredClone(spoofedDate);
            const clonedSpoofedPromise = structuredClone(spoofedPromise);
            const clonedAggErr = structuredClone(aggErr);
            const clonedDomErr = structuredClone(domErr);

            function captureCloneError(val) {
              try { structuredClone(val); return null; } catch (e) {
                return {
                  isDom: e instanceof DOMException,
                  name: e.name,
                  code: e.code,
                };
              }
            }

            console.log(JSON.stringify({
              isDifferentRoot: cloned !== circular,
              selfCycle: cloned.self === cloned,
              sharedIdentity: cloned.first === cloned.second && cloned.first !== shared,
              ownProtoSafe: Object.prototype.hasOwnProperty.call(cloned, "__proto__") && cloned["__proto__"] === "safe-proto",
              ownToStringSafe: cloned.toString === "safe-own",
              ownCtorSafe: cloned.constructor === "safe-ctor",
              negZero: Object.is(cloned.negZero, -0),
              isNaN: Number.isNaN(cloned.nan),
              isInf: cloned.inf === Number.POSITIVE_INFINITY,
              bigStr: cloned.big.toString(),
              dateOk: cloned.date instanceof Date && cloned.date !== circular.date && cloned.date.toISOString() === "2025-05-01T12:00:00.000Z",
              invalidDateOk: cloned.invalidDate instanceof Date && Number.isNaN(cloned.invalidDate.getTime()),
              regexOk: cloned.regex instanceof RegExp && cloned.regex.source === "abc" && cloned.regex.flags === "gi" && cloned.regex.lastIndex === 0,
              emptyBufOk: cloned.emptyBuf instanceof ArrayBuffer && cloned.emptyBuf.byteLength === 0,
              sharedBufferOk: cloned.view.buffer === cloned.u8.buffer && cloned.view.getUint8(0) === 2 && new Uint8Array(backing)[0] === 1,
              f64Ok: cloned.f64 instanceof Float64Array && cloned.f64[1] === -2.5,
              bi64Ok: cloned.bi64 instanceof BigInt64Array && cloned.bi64[0] === 42n,
              sparseOk: cloned.sparse.length === 3 && !(0 in cloned.sparse) && !(1 in cloned.sparse) && cloned.sparse[2] === "two",
              boxedOk:
                cloned.boxedBool instanceof Boolean && cloned.boxedBool.valueOf() === true &&
                cloned.boxedNum instanceof Number && cloned.boxedNum.valueOf() === 7 &&
                cloned.boxedStr instanceof String && cloned.boxedStr.valueOf() === "boxed" &&
                cloned.boxedBig instanceof BigInt && cloned.boxedBig.valueOf() === 99n,
              mapCycleOk: cloned.map instanceof Map && cloned.map.get(cloned) === "self-key",
              setCycleOk: cloned.set instanceof Set && cloned.set.has(cloned),
              typeErrOk:
                clonedTypeErr instanceof TypeError &&
                clonedTypeErr !== typeErr &&
                clonedTypeErr.message === "boom" &&
                clonedTypeErr.cause.self === clonedTypeErr.cause &&
                clonedTypeErr.cause !== circular,
              renamedTypeErrOk:
                clonedRenamedTypeErr instanceof TypeError &&
                clonedRenamedTypeErr.name === "CustomType",
              spoofedPlainErrOk:
                !(clonedSpoofedPlainErr instanceof TypeError) &&
                clonedSpoofedPlainErr instanceof Error &&
                clonedSpoofedPlainErr.name === "TypeError",
              spoofedTagsOk:
                clonedSpoofedDate.ok === true &&
                !(clonedSpoofedDate instanceof Date) &&
                clonedSpoofedPromise.ok === true &&
                !(clonedSpoofedPromise instanceof Promise),
              aggErrOk:
                clonedAggErr instanceof AggregateError &&
                clonedAggErr.message === "outer" &&
                clonedAggErr.errors[0] instanceof RangeError &&
                clonedAggErr.errors[0].message === "inner",
              domErrOk:
                clonedDomErr instanceof DOMException &&
                clonedDomErr.name === "AbortError" &&
                clonedDomErr.message === "nope" &&
                clonedDomErr.code === 20,
              fnErr: captureCloneError(() => {}),
              nestedFnErr: captureCloneError({ fn: () => {} }),
              symErr: captureCloneError(Symbol("s")),
              nestedSymErr: captureCloneError({ s: Symbol("s") }),
              promiseErr: captureCloneError(Promise.resolve(1)),
              weakMapErr: captureCloneError(new WeakMap()),
              weakSetErr: captureCloneError(new WeakSet()),
              urlErr: captureCloneError(new URL("https://example.com")),
              headersErr: captureCloneError(new Headers()),
            }));
          `,
        },
      });

      const parsed = readLoggedJson<Record<string, unknown>>(notifications);
      const dataCloneErr = {
        code: 25,
        isDom: true,
        name: "DataCloneError",
      };
      expect(parsed).toEqual({
        aggErrOk: true,
        bigStr: "9007199254740993",
        boxedOk: true,
        dateOk: true,
        domErrOk: true,
        emptyBufOk: true,
        f64Ok: true,
        bi64Ok: true,
        fnErr: dataCloneErr,
        headersErr: dataCloneErr,
        invalidDateOk: true,
        isDifferentRoot: true,
        isInf: true,
        isNaN: true,
        mapCycleOk: true,
        negZero: true,
        nestedFnErr: dataCloneErr,
        nestedSymErr: dataCloneErr,
        ownCtorSafe: true,
        ownProtoSafe: true,
        ownToStringSafe: true,
        promiseErr: dataCloneErr,
        regexOk: true,
        renamedTypeErrOk: true,
        selfCycle: true,
        setCycleOk: true,
        sharedBufferOk: true,
        sharedIdentity: true,
        sparseOk: true,
        spoofedPlainErrOk: true,
        spoofedTagsOk: true,
        symErr: dataCloneErr,
        typeErrOk: true,
        urlErr: dataCloneErr,
        weakMapErr: dataCloneErr,
        weakSetErr: dataCloneErr,
      });
    });
  });

  describe("standard guest JavaScript and prelude primordial hygiene", () => {
    it("allows eval, indirect eval, new Function, and guest prototype mutations", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, {
        id: "std-js-init",
        method: EngineMethod.Init,
      });

      const response = await sendRequest(adapter, {
        id: "std-js-run",
        method: EngineMethod.Run,
        params: {
          code: `
            const directEval = eval("20 + 22");
            const indirect = eval;
            const indirectEval = indirect("10 * 4 + 2");
            const dynamicFn = new Function("a", "b", "return a + b");
            const fnResult = dynamicFn(19, 23);

            Object.prototype.customMarker = "guest-ok";
            const plain = {};
            const hasMarker = plain.customMarker === "guest-ok";
            delete Object.prototype.customMarker;

            console.log(JSON.stringify({
              directEval,
              fnResult,
              hasMarker,
              indirectEval,
            }));
          `,
        },
      });

      expect(response.error).toBeUndefined();
      expect(readLoggedJson<Record<string, unknown>>(notifications)).toEqual({
        directEval: 42,
        fnResult: 42,
        hasMarker: true,
        indirectEval: 42,
      });
      expect(Object.hasOwn(Object.prototype, "customMarker")).toBe(false);
    });

    it("keeps console serialization working after heavy guest prototype and JSON pollution", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, {
        id: "console-primordial-init",
        method: EngineMethod.Init,
      });

      const response = await sendRequest(adapter, {
        id: "console-primordial-run",
        method: EngineMethod.Run,
        params: {
          code: `
            const sampleDate = new Date("2025-05-01T12:00:00.000Z");
            const sampleMap = new Map([["k", "v"]]);
            const sampleSet = new Set(["s1"]);
            const sampleErr = new Error("boom");
            const sampleRegex = /abc/gi;
            const sampleObj = { answer: 42 };
            const sampleArr = [1, 2, 3];

            Object.prototype.toString = () => { throw new Error("polluted Object.toString"); };
            Object.prototype.toJSON = () => "polluted-object-json";
            Object.prototype.get = () => { throw new Error("polluted descriptor get"); };
            Object.prototype.set = () => { throw new Error("polluted descriptor set"); };
            Object.prototype[Symbol.toStringTag] = "Map";
            Object.defineProperty(Array.prototype, "0", {
              configurable: true,
              set() { throw new Error("polluted Array index 0 setter"); },
            });
            Array.prototype.push = () => { throw new Error("polluted Array.push"); };
            Array.prototype.slice = () => { throw new Error("polluted Array.slice"); };
            Array.prototype.concat = () => { throw new Error("polluted Array.concat"); };
            Array.prototype.join = () => { throw new Error("polluted Array.join"); };
            Array.prototype.shift = () => { throw new Error("polluted Array.shift"); };
            Array.prototype.toJSON = () => "polluted-array-json";
            Function.prototype.call = () => { throw new Error("polluted Function.call"); };
            Function.prototype.apply = () => { throw new Error("polluted Function.apply"); };
            Function.prototype.toString = () => { throw new Error("polluted Function.toString"); };
            Function.prototype[Symbol.hasInstance] = () => { throw new Error("polluted hasInstance"); };
            String.prototype.slice = () => { throw new Error("polluted String.slice"); };
            String.prototype.charCodeAt = () => { throw new Error("polluted String.charCodeAt"); };
            String.prototype.indexOf = () => { throw new Error("polluted String.indexOf"); };
            String.prototype.split = () => { throw new Error("polluted String.split"); };
            String.prototype.trimEnd = () => { throw new Error("polluted String.trimEnd"); };
            WeakSet.prototype.has = () => { throw new Error("polluted WeakSet.has"); };
            WeakSet.prototype.add = () => { throw new Error("polluted WeakSet.add"); };
            WeakSet.prototype.delete = () => { throw new Error("polluted WeakSet.delete"); };
            Map.prototype.entries = () => { throw new Error("polluted Map.entries"); };
            Object.defineProperty(Map.prototype, "size", {
              configurable: true,
              get() { throw new Error("polluted Map.size"); },
            });
            Set.prototype.values = () => { throw new Error("polluted Set.values"); };
            Object.defineProperty(Set.prototype, "size", {
              configurable: true,
              get() { throw new Error("polluted Set.size"); },
            });
            Date.prototype.getTime = () => { throw new Error("polluted Date.getTime"); };
            Date.prototype.toISOString = () => { throw new Error("polluted Date.toISOString"); };
            Date.now = () => { throw new Error("polluted Date.now"); };
            Object.defineProperty(RegExp.prototype, "global", {
              configurable: true,
              get() { throw new Error("polluted RegExp.global"); },
            });
            JSON.stringify = () => { throw new Error("polluted JSON.stringify"); };

            console.log("primitive-ok", 7, true);
            console.log("fmt %s %d", "hi", 9);
            console.log(sampleObj, sampleArr, sampleMap, sampleSet, sampleDate, sampleRegex, sampleErr);
            console.time("t");
            console.timeEnd("t");
            console.count("c");
            console.trace("tr");
          `,
        },
      });

      expect(response.error).toBeUndefined();

      const firstLog = notifications[0]?.params?.data as ConsoleToken[];
      expect(firstLog).toEqual([
        { type: "string", value: "primitive-ok" },
        { type: "number", value: 7 },
        { type: "boolean", value: true },
      ]);

      const formattedLog = notifications[1]?.params?.data as ConsoleToken[];
      expect(formattedLog).toEqual([{ type: "string", value: "fmt hi 9" }]);

      const richLog = notifications[2]?.params?.data as ConsoleToken[];
      expect(richLog[0]).toEqual({
        properties: { answer: { type: "number", value: 42 } },
        type: "object",
      });
      expect(richLog[1]).toEqual({
        elements: [
          { type: "number", value: 1 },
          { type: "number", value: 2 },
          { type: "number", value: 3 },
        ],
        length: 3,
        type: "array",
      });
      expect(richLog[2]).toEqual({
        entries: [
          [
            { type: "string", value: "k" },
            { type: "string", value: "v" },
          ],
        ],
        size: 1,
        type: "map",
      });
      expect(richLog[3]).toEqual({
        elements: [{ type: "string", value: "s1" }],
        size: 1,
        type: "set",
      });
      expect(richLog[4]).toEqual({
        type: "date",
        value: "2025-05-01T12:00:00.000Z",
      });
      expect(richLog[5]).toEqual({
        flags: "gi",
        source: "abc",
        type: "regexp",
      });
      expect(richLog[6]).toMatchObject({
        message: "boom",
        name: "Error",
        type: "error",
      });

      const types = notifications.map((entry) => entry.params?.type);
      expect(types).toContain("timeEnd");
      expect(types).toContain("count");
      expect(types).toContain("trace");
    });

    it("keeps timers, fetch policy, fetch responses, URL, utilities, and structuredClone working after heavy guest prototype pollution", async () => {
      const originalFetch = globalThis.fetch;
      const mockFetch = vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ ok: true }), {
            headers: { "Content-Type": "application/json", "X-Reply": "clean" },
            status: 200,
          })
        )
      );
      globalThis.fetch = mockFetch as unknown as typeof globalThis.fetch;

      try {
        const responses: CapturedResponse[] = [];
        const notifications: CapturedNotification[] = [];
        wireAdapter(adapter, responses, notifications);

        await sendRequest(adapter, {
          id: "bridges-primordial-init",
          method: EngineMethod.Init,
        });

        const response = await sendRequest(adapter, {
          id: "bridges-primordial-run",
          method: EngineMethod.Run,
          params: {
            code: `
              const nativeThen = Promise.prototype.then;
              const nativeReflectApply = Reflect.apply;

              Object.prototype.toString = () => { throw new Error("polluted Object.toString"); };
              Object.prototype.toJSON = () => "polluted-object-json";
              Object.prototype.get = () => { throw new Error("polluted descriptor get"); };
              Object.prototype.set = () => { throw new Error("polluted descriptor set"); };
              Object.defineProperty(Object.prototype, "status", {
                configurable: true,
                set() { throw new Error("polluted status setter"); },
              });
              Object.defineProperty(Object.prototype, "errorKind", {
                configurable: true,
                set() { throw new Error("polluted errorKind setter"); },
              });
              Object.defineProperty(Object.prototype, "read", {
                configurable: true,
                set() { throw new Error("polluted read setter"); },
              });
              Object.defineProperty(Array.prototype, "0", {
                configurable: true,
                set() { throw new Error("polluted Array[0] setter"); },
              });
              Array.prototype.slice = () => { throw new Error("polluted Array.slice"); };
              Array.prototype.sort = () => { throw new Error("polluted Array.sort"); };
              Array.prototype.join = () => { throw new Error("polluted Array.join"); };
              Array.prototype.indexOf = () => { throw new Error("polluted Array.indexOf"); };
              Array.prototype.splice = () => { throw new Error("polluted Array.splice"); };
              Array.prototype.constructor = function() { throw new Error("polluted Array.constructor"); };
              Array.prototype.toJSON = () => "polluted-array-json";
              ArrayBuffer.prototype.constructor = function() { throw new Error("polluted ArrayBuffer.constructor"); };
              Uint8Array.prototype.constructor = function() { throw new Error("polluted Uint8Array.constructor"); };
              Promise.prototype.then = () => { throw new Error("polluted Promise.then"); };
              Promise.prototype.catch = () => { throw new Error("polluted Promise.catch"); };
              Promise.prototype.constructor = function() { throw new Error("polluted Promise.constructor"); };
              Function.prototype.call = () => { throw new Error("polluted Function.call"); };
              Function.prototype.apply = () => { throw new Error("polluted Function.apply"); };
              Function.prototype[Symbol.hasInstance] = () => { throw new Error("polluted hasInstance"); };
              RegExp.prototype.test = () => { throw new Error("polluted RegExp.test"); };
              RegExp.prototype.exec = () => { throw new Error("polluted RegExp.exec"); };
              Object.defineProperty(RegExp.prototype, "global", {
                configurable: true,
                get() { throw new Error("polluted RegExp.global"); },
              });
              String.prototype.toLowerCase = () => { throw new Error("polluted toLowerCase"); };
              String.prototype.toUpperCase = () => { throw new Error("polluted toUpperCase"); };
              String.prototype.replace = () => { throw new Error("polluted replace"); };
              String.prototype.slice = () => { throw new Error("polluted slice"); };
              String.prototype.split = () => { throw new Error("polluted split"); };
              String.prototype.indexOf = () => { throw new Error("polluted indexOf"); };
              String.prototype.charAt = () => { throw new Error("polluted charAt"); };
              String.prototype.charCodeAt = () => { throw new Error("polluted charCodeAt"); };
              Headers.prototype.has = () => { throw new Error("polluted Headers.has"); };
              Headers.prototype.set = () => { throw new Error("polluted Headers.set"); };
              const TypedArrayProto = Object.getPrototypeOf(Uint8Array.prototype);
              TypedArrayProto.set = () => { throw new Error("polluted TypedArray.set"); };
              TypedArrayProto.subarray = () => { throw new Error("polluted TypedArray.subarray"); };
              TypedArrayProto.slice = () => { throw new Error("polluted TypedArray.slice"); };
              Object.defineProperty(TypedArrayProto, "buffer", {
                configurable: true,
                get() { throw new Error("polluted TypedArray.buffer"); },
              });
              Object.defineProperty(TypedArrayProto, "byteLength", {
                configurable: true,
                get() { throw new Error("polluted TypedArray.byteLength"); },
              });
              Object.defineProperty(TypedArrayProto, "length", {
                configurable: true,
                get() { throw new Error("polluted TypedArray.length"); },
              });
              Object.defineProperty(ArrayBuffer.prototype, "byteLength", {
                configurable: true,
                get() { throw new Error("polluted ArrayBuffer.byteLength"); },
              });
              Object.defineProperty(Map.prototype, "size", {
                configurable: true,
                get() { throw new Error("polluted Map.size"); },
              });
              JSON.stringify = () => { throw new Error("polluted JSON.stringify"); };
              JSON.parse = () => { throw new Error("polluted JSON.parse"); };

              // 1. URL + URLSearchParams Host Bridge
              const url = new URL("https://example.com/path?b=2&a=1");
              url.searchParams.sort();
              url.searchParams.append("c", "3");
              const urlHref = url.href;

              // 2. TextEncoder / TextDecoder / atob / btoa / crypto / structuredClone
              const encoded = new TextEncoder().encode("hi");
              const intoTarget = new Uint8Array(4);
              const encodeIntoRes = new TextEncoder().encodeInto("hi", intoTarget);
              const decoded = new TextDecoder().decode(encoded);
              const b64 = btoa("hello");
              const unb64 = atob(b64);
              const uuid = crypto.randomUUID();
              const randomBuf = new Uint8Array(4);
              crypto.getRandomValues(randomBuf);
              const sampleBuffer = new ArrayBuffer(4);
              new Uint8Array(sampleBuffer)[0] = 9;
              const cloned = structuredClone({
                buf: sampleBuffer,
                err: new TypeError("oops"),
                nested: [1, 2],
                regex: /abc/gi,
              });

              // 3. Timers + queueMicrotask
              let microtaskRan = false;
              queueMicrotask(() => {
                microtaskRan = true;
              });

              let timerArg = "";
              setTimeout((arg) => {
                timerArg = arg;
                console.log("timer-ok", timerArg, microtaskRan);
              }, 1, "scheduled");

              // 4. Fetch policy enforcement with AbortSignal under pollution
              const controller = new AbortController();
              const blockedFetch = fetch("http://127.0.0.1/secret", {
                signal: controller.signal,
              });
              nativeReflectApply(nativeThen, blockedFetch, [
                () => console.log("policy-failed"),
                (err) => console.log("policy-blocked", err.message),
              ]);

              // 5. Public fetch success + Response.json() + Headers under pollution
              const okFetch = fetch("https://api.example.com/data", {
                headers: { "X-Client": "guest" },
                method: "POST",
                body: new URLSearchParams({ k: "v" }),
              });
              nativeReflectApply(nativeThen, okFetch, [
                (res) => {
                  const replyHeader = res.headers.get("x-reply");
                  nativeReflectApply(nativeThen, res.json(), [
                    (data) => {
                      console.log(
                        "fetch-ok",
                        res.status,
                        replyHeader,
                        data.ok,
                        urlHref,
                        encodeIntoRes.written,
                        decoded,
                        unb64,
                        uuid.length > 0,
                        cloned.nested[1],
                        cloned.err.message,
                        cloned.regex.source,
                        new Uint8Array(cloned.buf)[0]
                      );
                    },
                  ]);
                },
                (err) => console.log("fetch-failed", err.message),
              ]);
            `,
          },
        });

        expect(response.error).toBeUndefined();
        expect(mockFetch).toHaveBeenCalledTimes(1);

        const logs = notifications.map(
          (entry) => entry.params?.data as ConsoleToken[]
        );
        expect(logs).toContainEqual([
          { type: "string", value: "timer-ok" },
          { type: "string", value: "scheduled" },
          { type: "boolean", value: true },
        ]);

        const policyLog = logs.find(
          (tokens) =>
            tokens[0]?.type === "string" && tokens[0].value === "policy-blocked"
        );
        expect(policyLog).toBeDefined();
        expect(
          policyLog?.[1]?.type === "string" ? policyLog[1].value : ""
        ).toContain("Blocked by fetch network policy");

        const fetchOkLog = logs.find(
          (tokens) =>
            tokens[0]?.type === "string" && tokens[0].value === "fetch-ok"
        );
        expect(fetchOkLog).toEqual([
          { type: "string", value: "fetch-ok" },
          { type: "number", value: 200 },
          { type: "string", value: "clean" },
          { type: "boolean", value: true },
          { type: "string", value: "https://example.com/path?a=1&b=2&c=3" },
          { type: "number", value: 2 },
          { type: "string", value: "hi" },
          { type: "string", value: "hello" },
          { type: "boolean", value: true },
          { type: "number", value: 2 },
          { type: "string", value: "oops" },
          { type: "string", value: "abc" },
          { type: "number", value: 9 },
        ]);

        expect(Object.hasOwn(Object.prototype, "status")).toBe(false);
        expect(Object.hasOwn(Object.prototype, "toJSON")).toBe(false);
        expect(Object.hasOwn(Array.prototype, "toJSON")).toBe(false);
        expect(typeof JSON.stringify({})).toBe("string");
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  describe("quickjs-wasi ES2026, native rejection tracking, limits, and compatibility", () => {
    it("supports ES2026 using/DisposableStack, Uint8Array base64/hex, Array.fromAsync, and JSON.rawJSON", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      const runResponse = await sendRequest(adapter, {
        id: "run-es2026",
        method: EngineMethod.Run,
        params: {
          code: `
            const events = [];
            {
              using resource = {
                [Symbol.dispose]() { events.push("disposed"); },
              };
              events.push("used");
            }
            const stack = new DisposableStack();
            stack.defer(() => events.push("stack-disposed"));
            stack.dispose();

            const bytes = new Uint8Array([0, 1, 2, 255]);
            const b64 = bytes.toBase64();
            const fromB64 = Array.from(Uint8Array.fromBase64(b64));
            const hex = bytes.toHex();
            const fromHex = Array.from(Uint8Array.fromHex(hex));

            const raw = JSON.rawJSON("9007199254740993");
            const isRaw = JSON.isRawJSON(raw);
            const rawJsonText = JSON.stringify({ n: raw });

            const asyncArr = [];
            async function runAsync() {
              const collected = await Array.fromAsync([Promise.resolve(1), Promise.resolve(2)]);
              console.log(JSON.stringify({
                events,
                b64,
                fromB64,
                hex,
                fromHex,
                isRaw,
                rawJsonText,
                collected,
              }));
            }
            runAsync();
          `,
        },
      });

      expect(runResponse.error).toBeUndefined();
      // Wait one tick for async microtasks to emit console output if needed.
      await new Promise((r) => setTimeout(r, 10));
      const parsed = readLoggedJson<Record<string, unknown>>(notifications);
      expect(parsed).toEqual({
        b64: "AAEC/w==",
        collected: [1, 2],
        events: ["used", "disposed", "stack-disposed"],
        fromB64: [0, 1, 2, 255],
        fromHex: [0, 1, 2, 255],
        hex: "000102ff",
        isRaw: true,
        rawJsonText: '{"n":9007199254740993}',
      });
    });

    it("reports unhandled rejections from Promise.try and async functions and suppresses late handlers before flush", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      const runResponse = await sendRequest(adapter, {
        id: "run-rejections",
        method: EngineMethod.Run,
        params: {
          code: `
            Promise.try(() => { throw new Error("try-boom"); });
            (async () => { throw new Error("async-boom"); })();
            const suppressed = Promise.try(() => { throw new Error("handled-later"); });
            suppressed.catch(() => {});
          `,
        },
      });

      expect(runResponse.error).toBeUndefined();
      const serialized = JSON.stringify(notifications);
      expect(serialized).toContain("Uncaught (in promise):");
      expect(serialized).toContain("try-boom");
      expect(serialized).toContain("async-boom");
      expect(serialized).not.toContain("handled-later");
    });

    it("enforces memoryLimit on large strings and ArrayBuffers and recovers after Reset", async () => {
      const limitedAdapter = new QuickJSEngineAdapter({
        memoryLimit: 2 * 1024 * 1024,
        timeout: 5000,
      });
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(limitedAdapter, responses, notifications);

      try {
        await sendRequest(limitedAdapter, {
          id: "init",
          method: EngineMethod.Init,
        });

        const oomStringRun = await sendRequest(limitedAdapter, {
          id: "oom-string",
          method: EngineMethod.Run,
          params: {
            code: `
              const chunks = [];
              for (let i = 0; i < 10; i++) {
                chunks.push("x".repeat(512 * 1024));
              }
            `,
          },
        });
        expect(oomStringRun.error?.message).toMatch(OUT_OF_MEMORY_REGEX);

        const resetAfterString = await sendRequest(limitedAdapter, {
          id: "reset-1",
          method: EngineMethod.Reset,
        });
        expect(resetAfterString.error).toBeUndefined();

        const oomBufferRun = await sendRequest(limitedAdapter, {
          id: "oom-buffer",
          method: EngineMethod.Run,
          params: {
            code: `
              const buffers = [];
              for (let i = 0; i < 10; i++) {
                buffers.push(new ArrayBuffer(512 * 1024));
              }
            `,
          },
        });
        expect(oomBufferRun.error?.message).toMatch(OUT_OF_MEMORY_REGEX);

        const resetAfterBuffer = await sendRequest(limitedAdapter, {
          id: "reset-2",
          method: EngineMethod.Reset,
        });
        expect(resetAfterBuffer.error).toBeUndefined();

        const recovered = await sendRequest(limitedAdapter, {
          id: "recovered",
          method: EngineMethod.Run,
          params: { code: "21 * 2" },
        });
        expect(recovered.error).toBeUndefined();
        expect(recovered.result).toEqual({ executed: true, value: 42 });
      } finally {
        limitedAdapter.dispose();
      }
    });

    it("catches deep recursion as RangeError and keeps the VM usable for follow-up runs", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      const overflowRun = await sendRequest(adapter, {
        id: "overflow",
        method: EngineMethod.Run,
        params: {
          code: "function recurse() { return recurse() + 1; } recurse();",
        },
      });
      expect(overflowRun.error?.message).toMatch(RANGE_ERROR_REGEX);

      const followUp = await sendRequest(adapter, {
        id: "follow-up",
        method: EngineMethod.Run,
        params: { code: "'still-alive'" },
      });
      expect(followUp.error).toBeUndefined();
      expect(followUp.result).toEqual({
        executed: true,
        value: "still-alive",
      });
    });

    it("defines Symbol.dispose via ensureSymbolDispose when absent", async () => {
      const { ensureSymbolDispose } = await import(
        "./symbol-dispose-polyfill.ts"
      );
      const fakeSymbol: { dispose?: symbol } = {};
      const installed = ensureSymbolDispose(fakeSymbol);
      expect(typeof installed).toBe("symbol");
      expect(fakeSymbol.dispose).toBe(installed);
      expect(ensureSymbolDispose(fakeSymbol)).toBe(installed);
    });

    it("serializes fake builtin prototypes as plain objects and preserves builtin subclasses", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      const runResponse = await sendRequest(adapter, {
        id: "run-proto-edge",
        method: EngineMethod.Run,
        params: {
          code: `
            class MyDate extends Date {}
            class MyMap extends Map {}
            class MySet extends Set {}

            const fakeDate = Object.create(Date.prototype);
            fakeDate.kind = "fake-date";
            const fakeMap = Object.create(Map.prototype);
            fakeMap.kind = "fake-map";
            const fakeSet = Object.create(Set.prototype);
            fakeSet.kind = "fake-set";
            const fakeRegExp = Object.create(RegExp.prototype);
            fakeRegExp.kind = "fake-regexp";

            console.log(
              fakeDate,
              fakeMap,
              fakeSet,
              fakeRegExp,
              new MyDate("2025-05-01T12:00:00.000Z"),
              new MyMap([["k", 1]]),
              new MySet(["v"])
            );
          `,
        },
      });

      expect(runResponse.error).toBeUndefined();
      const tokens = notifications[0]?.params?.data as ConsoleToken[];
      expect(tokens[0]).toEqual({
        properties: { kind: { type: "string", value: "fake-date" } },
        type: "object",
      });
      expect(tokens[1]).toEqual({
        properties: { kind: { type: "string", value: "fake-map" } },
        type: "object",
      });
      expect(tokens[2]).toEqual({
        properties: { kind: { type: "string", value: "fake-set" } },
        type: "object",
      });
      expect(tokens[3]).toEqual({
        properties: { kind: { type: "string", value: "fake-regexp" } },
        type: "object",
      });
      expect(tokens[4]).toEqual({
        type: "date",
        value: "2025-05-01T12:00:00.000Z",
      });
      expect(tokens[5]).toEqual({
        entries: [
          [
            { type: "string", value: "k" },
            { type: "number", value: 1 },
          ],
        ],
        size: 1,
        type: "map",
      });
      expect(tokens[6]).toEqual({
        elements: [{ type: "string", value: "v" }],
        size: 1,
        type: "set",
      });
    });
  });
});

import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAX_FETCH_RESPONSE_BYTES,
  MAX_MAX_FETCH_RESPONSE_BYTES,
  MIN_MAX_FETCH_RESPONSE_BYTES,
} from "./constants.ts";
import {
  assertByteLengthAllowed,
  assertContentLengthAllowed,
  assertFetchResponseUrlAllowed,
  assertFetchUrlAllowed,
  cancelStreamSafely,
  FetchPolicyError,
  readBoundedResponseBody,
  sanitizeRequestHeaders,
  sanitizeResponseHeaders,
} from "./policy.ts";

describe("@glyphide/network-policy", () => {
  describe("response byte-limit constants", () => {
    it("exports the expected default, minimum, and maximum response byte limits", () => {
      expect(DEFAULT_MAX_FETCH_RESPONSE_BYTES).toBe(4 * 1024 * 1024);
      expect(MIN_MAX_FETCH_RESPONSE_BYTES).toBe(1024);
      expect(MAX_MAX_FETCH_RESPONSE_BYTES).toBe(64 * 1024 * 1024);
    });
  });

  describe("assertFetchUrlAllowed", () => {
    it("allows public http and https URLs", () => {
      expect(
        assertFetchUrlAllowed("https://example.com/api", {
          allowPrivateNetwork: false,
        }).href
      ).toBe("https://example.com/api");
      expect(
        assertFetchUrlAllowed("http://93.184.216.34/data", {
          allowPrivateNetwork: false,
        }).href
      ).toBe("http://93.184.216.34/data");
      expect(
        assertFetchUrlAllowed("https://[2606:2800:220:1:248:1893:25c8:1946]/", {
          allowPrivateNetwork: false,
        }).href
      ).toBe("https://[2606:2800:220:1:248:1893:25c8:1946]/");
    });

    it("rejects invalid URLs with FetchPolicyError", () => {
      expect(() =>
        assertFetchUrlAllowed("not a url", { allowPrivateNetwork: false })
      ).toThrow(FetchPolicyError);
      expect(() =>
        assertFetchUrlAllowed("not a url", { allowPrivateNetwork: false })
      ).toThrow("Blocked by fetch network policy");
    });

    it("rejects non-http(s) schemes even when allowPrivateNetwork is true", () => {
      for (const url of [
        "file:///etc/passwd",
        "data:text/plain,hi",
        "ftp://example.com/file",
        "javascript:alert(1)",
        "ws://example.com/socket",
      ]) {
        expect(() =>
          assertFetchUrlAllowed(url, { allowPrivateNetwork: false })
        ).toThrow(FetchPolicyError);
        expect(() =>
          assertFetchUrlAllowed(url, { allowPrivateNetwork: true })
        ).toThrow(FetchPolicyError);
      }
    });

    it("rejects embedded credentials even when allowPrivateNetwork is true", () => {
      for (const url of [
        "https://user:pass@example.com/",
        "https://user@example.com/",
        "https://:pass@example.com/",
        "http://admin:secret@127.0.0.1:8080/",
      ]) {
        expect(() =>
          assertFetchUrlAllowed(url, { allowPrivateNetwork: false })
        ).toThrow(FetchPolicyError);
        expect(() =>
          assertFetchUrlAllowed(url, { allowPrivateNetwork: true })
        ).toThrow(FetchPolicyError);
      }
    });

    it("blocks localhost, .localhost, .local, .internal, and trailing-dot forms", () => {
      for (const url of [
        "http://localhost/",
        "http://LOCALHOST:3000/",
        "http://localhost./",
        "http://sub.localhost/",
        "http://sub.localhost../",
        "http://printer.local/",
        "http://printer.local./",
        "http://metadata.google.internal/",
        "http://api.internal./",
      ]) {
        expect(() =>
          assertFetchUrlAllowed(url, { allowPrivateNetwork: false })
        ).toThrow(FetchPolicyError);
      }
    });

    it("blocks IPv4 loopback, RFC1918, link-local, metadata, CGNAT, multicast, and reserved ranges", () => {
      for (const url of [
        "http://0.0.0.0/",
        "http://0.1.2.3/",
        "http://10.0.0.1/",
        "http://10.255.255.255/",
        "http://100.64.0.1/",
        "http://100.127.255.254/",
        "http://127.0.0.1/",
        "http://127.255.255.254/",
        "http://2130706433/",
        "http://0x7f000001/",
        "http://169.254.169.254/latest/meta-data/",
        "http://172.16.0.1/",
        "http://172.31.255.254/",
        "http://192.168.0.1/",
        "http://192.168.1.100/",
        "http://224.0.0.1/",
        "http://239.255.255.255/",
        "http://240.0.0.1/",
        "http://255.255.255.255/",
      ]) {
        expect(() =>
          assertFetchUrlAllowed(url, { allowPrivateNetwork: false })
        ).toThrow(FetchPolicyError);
      }

      // Adjacent public addresses must remain allowed.
      expect(
        assertFetchUrlAllowed("http://100.63.255.255/", {
          allowPrivateNetwork: false,
        }).hostname
      ).toBe("100.63.255.255");
      expect(
        assertFetchUrlAllowed("http://100.128.0.1/", {
          allowPrivateNetwork: false,
        }).hostname
      ).toBe("100.128.0.1");
      expect(
        assertFetchUrlAllowed("http://172.15.255.255/", {
          allowPrivateNetwork: false,
        }).hostname
      ).toBe("172.15.255.255");
      expect(
        assertFetchUrlAllowed("http://172.32.0.1/", {
          allowPrivateNetwork: false,
        }).hostname
      ).toBe("172.32.0.1");
    });

    it("blocks IPv6 loopback, unspecified, link-local, ULA, multicast, and IPv4-mapped forms", () => {
      for (const url of [
        "http://[::]/",
        "http://[::1]/",
        "http://[fe80::1]/",
        "http://[febf::1]/",
        "http://[fc00::1]/",
        "http://[fd12:3456::1]/",
        "http://[ff02::1]/",
        "http://[::ffff:127.0.0.1]/",
        "http://[::ffff:7f00:1]/",
        "http://[::ffff:a9fe:a9fe]/",
        "http://[::ffff:10.0.0.1]/",
        "http://[::ffff:0a00:0001]/",
        "http://[::ffff:c0a8:0101]/",
        "http://[::ffff:5db8:d822]/",
        "http://[::127.0.0.1]/",
        "http://[64:ff9b::127.0.0.1]/",
        "http://[64:ff9b::a9fe:a9fe]/",
      ]) {
        expect(() =>
          assertFetchUrlAllowed(url, { allowPrivateNetwork: false })
        ).toThrow(FetchPolicyError);
      }

      // Public NAT64 destination stays allowed.
      expect(
        assertFetchUrlAllowed("http://[64:ff9b::93.184.216.34]/", {
          allowPrivateNetwork: false,
        }).hostname
      ).toBe("[64:ff9b::5db8:d822]");
    });

    it("allows private and loopback hosts when allowPrivateNetwork is true", () => {
      expect(
        assertFetchUrlAllowed("http://127.0.0.1:8080/json", {
          allowPrivateNetwork: true,
        }).href
      ).toBe("http://127.0.0.1:8080/json");
      expect(
        assertFetchUrlAllowed("http://localhost:3000/test", {
          allowPrivateNetwork: true,
        }).href
      ).toBe("http://localhost:3000/test");
    });

    it("checks final redirected response.url when non-empty", () => {
      expect(() =>
        assertFetchResponseUrlAllowed("", { allowPrivateNetwork: false })
      ).not.toThrow();
      expect(() =>
        assertFetchResponseUrlAllowed(undefined, { allowPrivateNetwork: false })
      ).not.toThrow();
      expect(() =>
        assertFetchResponseUrlAllowed("http://127.0.0.1/secret", {
          allowPrivateNetwork: false,
        })
      ).toThrow(FetchPolicyError);
      expect(() =>
        assertFetchResponseUrlAllowed("http://[::ffff:7f00:1]/secret", {
          allowPrivateNetwork: false,
        })
      ).toThrow(FetchPolicyError);
      expect(() =>
        assertFetchResponseUrlAllowed("https://example.com/final", {
          allowPrivateNetwork: false,
        })
      ).not.toThrow();
    });
  });

  describe("header sanitization", () => {
    it("strips cookie, authorization, and proxy-authorization case-insensitively", () => {
      expect(
        sanitizeRequestHeaders([
          ["Content-Type", "application/json"],
          ["Cookie", "session=abc"],
          ["authorization", "Bearer secret"],
          ["PROXY-AUTHORIZATION", "Basic xyz"],
          ["X-Custom", "ok"],
        ])
      ).toEqual([
        ["Content-Type", "application/json"],
        ["X-Custom", "ok"],
      ]);
    });

    it("omits set-cookie and set-cookie2 from Headers instances and header pairs", () => {
      const headers = new Headers([
        ["Content-Type", "application/json"],
        ["Set-Cookie", "session=victim; HttpOnly"],
        ["Set-Cookie2", "legacy=1"],
        ["X-Custom", "kept"],
      ]);
      expect(sanitizeResponseHeaders(headers)).toEqual([
        ["content-type", "application/json"],
        ["x-custom", "kept"],
      ]);
      expect(
        sanitizeResponseHeaders([
          ["Content-Type", "application/json"],
          ["Set-Cookie", "session=victim; HttpOnly"],
          ["SET-COOKIE2", "legacy=1"],
          ["X-Custom", "kept"],
        ])
      ).toEqual([
        ["Content-Type", "application/json"],
        ["X-Custom", "kept"],
      ]);
      expect(sanitizeResponseHeaders(undefined)).toEqual([]);
    });
  });

  describe("assertByteLengthAllowed", () => {
    it("allows byte lengths at or below maxBytes", () => {
      expect(() => assertByteLengthAllowed(0, 1024)).not.toThrow();
      expect(() => assertByteLengthAllowed(1024, 1024)).not.toThrow();
    });

    it("throws FetchPolicyError when byteLength exceeds maxBytes", () => {
      expect(() => assertByteLengthAllowed(1025, 1024)).toThrow(
        FetchPolicyError
      );
      expect(() => assertByteLengthAllowed(1025, 1024)).toThrow(
        "Blocked by fetch network policy: response size exceeds maximum limit of 1024 bytes."
      );
    });
  });

  describe("assertContentLengthAllowed", () => {
    it("ignores missing or non-numeric Content-Length values", () => {
      expect(() => assertContentLengthAllowed(undefined, 1024)).not.toThrow();
      expect(() => assertContentLengthAllowed(null, 1024)).not.toThrow();
      expect(() => assertContentLengthAllowed("", 1024)).not.toThrow();
      expect(() => assertContentLengthAllowed("invalid", 1024)).not.toThrow();
      expect(() => assertContentLengthAllowed("-10", 1024)).not.toThrow();
      expect(() => assertContentLengthAllowed("1024.5", 1024)).not.toThrow();
    });

    it("allows numeric Content-Length values at or below maxBytes and rejects larger ones", () => {
      expect(() => assertContentLengthAllowed(" 1024 ", 1024)).not.toThrow();
      expect(() => assertContentLengthAllowed("1025", 1024)).toThrow(
        FetchPolicyError
      );
      expect(() => assertContentLengthAllowed(" 2048 ", 1024)).toThrow(
        "Blocked by fetch network policy: response size exceeds maximum limit of 1024 bytes."
      );
    });
  });

  describe("cancelStreamSafely", () => {
    it("cancels a stream and swallows rejection errors", () => {
      let wasCanceled = false;
      const body = {
        cancel: () => {
          wasCanceled = true;
          return Promise.reject(new Error("already aborted"));
        },
      } as unknown as ReadableStream<Uint8Array>;

      expect(() => cancelStreamSafely(body)).not.toThrow();
      expect(wasCanceled).toBe(true);
      expect(() => cancelStreamSafely(null)).not.toThrow();
      expect(() => cancelStreamSafely(undefined)).not.toThrow();
    });
  });

  describe("readBoundedResponseBody", () => {
    it("rejects immediately when Content-Length exceeds maxBytes and aborts controller", async () => {
      const controller = new AbortController();
      let wasCanceled = false;
      const response = {
        body: {
          cancel: () => {
            wasCanceled = true;
            return Promise.resolve();
          },
          getReader: () => {
            throw new Error("Should not read stream when Content-Length fails");
          },
        },
        headers: new Headers([["content-length", "2048"]]),
      } as unknown as Response;

      await expect(
        readBoundedResponseBody(response, 1024, controller)
      ).rejects.toThrow("response size exceeds maximum limit");
      expect(wasCanceled).toBe(true);
      expect(controller.signal.aborted).toBe(true);
      expect(controller.signal.reason).toBeInstanceOf(FetchPolicyError);
    });

    it("streams chunks and aborts mid-stream when crossing maxBytes", async () => {
      const controller = new AbortController();
      let wasCanceled = false;
      let reads = 0;
      const stream = new ReadableStream<Uint8Array>({
        cancel: () => {
          wasCanceled = true;
        },
        pull: (streamController) => {
          reads += 1;
          streamController.enqueue(new Uint8Array(600).fill(0x41));
        },
      });
      const response = new Response(stream);

      await expect(
        readBoundedResponseBody(response, 1024, controller)
      ).rejects.toThrow(FetchPolicyError);
      expect(reads).toBe(2);
      expect(wasCanceled).toBe(true);
      expect(controller.signal.aborted).toBe(true);
      expect(controller.signal.reason).toBeInstanceOf(FetchPolicyError);
    });

    it("returns concatenated bytes when within maxBytes", async () => {
      const controller = new AbortController();
      const stream = new ReadableStream<Uint8Array>({
        start: (streamController) => {
          streamController.enqueue(new TextEncoder().encode("hello "));
          streamController.enqueue(new TextEncoder().encode("world"));
          streamController.close();
        },
      });
      const response = new Response(stream);

      const bytes = await readBoundedResponseBody(response, 1024, controller);
      expect(new TextDecoder().decode(bytes)).toBe("hello world");
      expect(controller.signal.aborted).toBe(false);
    });

    it("handles lightweight mocked responses without a ReadableStream body", async () => {
      const controller = new AbortController();
      const okResponse = {
        text: async () => "ok",
      } as unknown as Response;
      const bytes = await readBoundedResponseBody(okResponse, 1024, controller);
      expect(new TextDecoder().decode(bytes)).toBe("ok");

      const bigResponse = {
        text: async () => "x".repeat(2048),
      } as unknown as Response;
      await expect(
        readBoundedResponseBody(bigResponse, 1024, controller)
      ).rejects.toThrow(FetchPolicyError);
      expect(controller.signal.aborted).toBe(true);
    });
  });
});

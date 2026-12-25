# 17: Streaming 512 KB Decompression Cap for Shared URL Decoding

**What to build:**
Protect shared URL decoding in `@glyphide/url-migration` against decompression bombs by enforcing a strict streaming 512 KB decompressed byte ceiling (`MAX_DECOMPRESSED_BYTES`) in `decodePayload`. Replace unbounded synchronous inflation with streaming inflation that aborts mid-stream as soon as output exceeds 512 KB and returns `null` without allocating multi-megabyte buffers on the main thread before the Trust Gate renders.

**Blocked by:**

- None (can start immediately)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/401

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/398

**Status:** ready-for-agent

- [ ] `@glyphide/url-migration` exports `MAX_DECOMPRESSED_BYTES` set to 512 KB (`524_288`) annotated with `@public`.
- [ ] `decodePayload` uses streaming inflation to abort mid-stream as soon as accumulated output exceeds `MAX_DECOMPRESSED_BYTES` and returns `null`.
- [ ] Unit tests verify that a small compressed deflate bomb inflating above 512 KB (such as a 2 MB repeated payload) returns `null` cleanly without throwing.
- [ ] Valid compressed payloads up to 512 KB, including the existing 200 KB `fast-check` property fuzzing suite and all URL version migration tests, continue to pass without regression.
- [ ] `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm knip`, and `pnpm test` pass cleanly.

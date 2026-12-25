# 21: Build-Only Production Content Security Policy and Zero-Violation Gate

**What to build:**
Add a build-only production Content Security Policy plugin in `@glyphide/editor` (`apply: "build"`). Inject a strict `<meta http-equiv="Content-Security-Policy">` tag into the built index document without changing development hot reload, and verify zero `securitypolicyviolation` events or behavioral regressions in Playwright.

**Blocked by:**

- 20: Real-Browser Playwright Security Suite and CI Gate (#404)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/405

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/398

**Status:** ready-for-agent

- [ ] Inject `<meta http-equiv="Content-Security-Policy">` in production builds via a Vite HTML transform plugin with `apply: "build"`, and omit it during `vite dev`.
- [ ] The CSP enforces `default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `style-src 'self' 'unsafe-inline'`, `worker-src 'self'`, `img-src 'self' data: blob:`, `font-src 'self'`, `connect-src 'self' https: http:`, `object-src 'none'`, and `base-uri 'self'`.
- [ ] Playwright security tests attach a `securitypolicyviolation` listener via `addInitScript` and assert zero CSP violations, zero console errors, and zero page errors across cold load, CodeMirror editing, QuickJS execution, MicroPython execution, PWA registration, and mocked public `fetch`.
- [ ] All existing Playwright smoke, mobile, and security specs pass against the production build with zero changes to app functionality or visual behavior.
- [ ] `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm test:e2e` pass cleanly.

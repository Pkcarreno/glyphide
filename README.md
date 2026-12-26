# glyphide

A local-first web code playground for JavaScript and Python in the browser. It requires no login, works offline as a Progressive Web App (PWA), and shares scripts through lightweight URLs. Code runs inside WebAssembly sandboxes and isolated Web Workers.

## usage

Open [glyphide.com](https://glyphide.com) to start coding.

### printing output

Glyphide does not echo the last returned expression like a standard REPL. Add explicit print statements to show output in the console:

- **JavaScript**: Use the `console` API (`console.log`, `console.table`, `console.dir`, etc.).
- **Python**: Use the `print()` function.

Open the default starter code for [`javascript`](https://glyphide.com/?engine=KyzNTM7OKgYA) and [`python`](https://glyphide.com/?engine=y81MLsovqCzJyM8DAA). Both show data types and print methods. The JavaScript starter code also shows built-in Web APIs and async timers. You can turn off starter code in **Settings > Editor > Default Code on New Project**.

### sharing

Glyphide syncs your edits to the browser URL automatically. Share your project in three ways:

- **Direct Link**: Copy the URL from the Share dialog and send it to another person.
- **Embeddable iFrame**: Copy the HTML iframe snippet from the Share dialog for blogs or docs.
- **Local Files**: Use **Open File** (picker or drag-and-drop) for `.js` and `.py` files, or click **Download as file** in the Share dialog.

### migration

Glyphide converts legacy share links automatically. Open a JSoD or older Glyphide link on `glyphide.com`, and Glyphide rewrites it to the current link format.

### examples

#### javascript

```javascript
// Calculate compound interest
const principal = 1000;
const rate = 0.05;
const years = 10;

const result = principal * Math.pow(1 + rate, years);
console.log(`$${principal} becomes $${result.toFixed(2)} after ${years} years`);
```

[**Open it on Glyphide**](https://glyphide.com/?code=RY6xDoIwFEV3vuINDKCmFBMnwmTi5j9Qy1Ob1LZpH1FD-HcrFVlP7jm5VQVHoeWgBSFI-3B2MD0oQ-gxUCatCQTOKyOVExpaqDnnzY_7r9QCZ_ywoDcKH-ZZky0rDIOmyNbMBs6C7szZZ1HDdu7sklqmkNXItL0VXZ6Pf22CC8aLGCDSVGVkT-qFfbEvJxDX-BrycQ5NqdeVzQc&engine=KyzNTM7OKgYA)

#### python

```python
# Calculate compound interest
principal = 1000
rate = 0.05
years = 10

result = principal * (1 + rate) ** years
print(f"${principal} becomes ${result:.2f} after {years} years")
```

[**Open it on Glyphide**](https://glyphide.com/?code=RY7LCsMgFET3fsWQZpGkEEyhm0JW_RJrryBYIz4WRfz3GgPN8nLPmZkLnsLIZEQkyO3jtmTf0DaSpxCZ89pK7YTBioVzzvzOreAzv7MvCR_ag7FKJxPrcRoThgVX7MaIaULDW2IcVNfnP1nwolpNAX0-ch7zTRUIVVcgN68cejf-AA&engine=y81MLsovqCzJyM8DAA)

## technical overview

### architecture

Glyphide is a monorepo managed with **pnpm workspaces** and **Turborepo**. At runtime, WebAssembly engines run inside Dedicated Web Workers to stay separate from the main UI thread.

#### packages

| Workspace Package              | Type        | Description                                                                                                |
| ------------------------------ | ----------- | ---------------------------------------------------------------------------------------------------------- |
| `@glyphide/editor`             | Application | SolidJS 2 PWA with CodeMirror 6 and `EditorCore` reactive state management.                                |
| `@glyphide/rpc-protocol`       | Package     | Engine-agnostic JSON-RPC 2.0 contracts, runtime guards, and binary output batching.                        |
| `@glyphide/orchestrator`       | Package     | Main-thread controller with Message Bus validation, timeouts, Interrupt recovery, and cooperative Abort.   |
| `@glyphide/quickjs-engine`     | Package     | QuickJS WebAssembly worker adapter with structured console output, async timers, and Web API Host Bridges. |
| `@glyphide/micropython-engine` | Package     | MicroPython WebAssembly worker adapter with an isolated JS bridge and a policy-enforced HTTP Host Bridge.  |
| `@glyphide/network-policy`     | Package     | Zero-dependency outbound HTTP policy shared by both engines for URL, header, and response-size checks.     |
| `@glyphide/mock-engine`        | Package     | Headless test engine for contract and unit tests without real code execution.                              |
| `@glyphide/integration-tests`  | Package     | Vitest `integration` and `security` projects for cross-engine conformance and sandbox tests.               |
| `@glyphide/url-migration`      | Package     | Legacy URL converter for JSoD and Glyphide v1/v2 links with a 512 KB decompression limit.                  |

### running locally

#### prerequisites

- **Node.js**: `>= 24.0.0` (`.nvmrc` pins `v24.18.0`).
- **pnpm**: `package.json` pins `pnpm@12.8.1`. Run `corepack enable` or install `pnpm` directly.

#### scripts

Run all commands from the repository root with `pnpm`:

**core workflow**

- `pnpm dev`: Start development mode across the workspace.
- `pnpm build`: Build all packages and apps with Turborepo caching.
- `pnpm preview`: Preview the production build locally.
- `pnpm test`: Run Vitest unit, integration, and Node security tests.

**end-to-end and evaluation**

- `pnpm test:e2e`: Run the full Playwright browser suite (run `pnpm build` first).
- `pnpm test:e2e:security`: Run Chromium worker security and CSP tests (run `pnpm build` first).
- `pnpm test:security`: Run only the `security` project in `@glyphide/integration-tests`.
- `pnpm eval:size`: Check Brotli bundle limits in `apps/editor/.size-limit.json`.
- `pnpm eval:perf`: Run performance benchmarks against `apps/editor/e2e/baseline.json`.
- `pnpm eval:diff`: Compare benchmark results to the stored baseline.

**quality and maintenance**

- `pnpm typecheck`: Run TypeScript type checks across all packages.
- `pnpm lint`: Check linting and formatting rules with Ultracite (Biome).
- `pnpm lint:fix`: Fix linting and formatting issues automatically.
- `pnpm knip`: Find unused files, dependencies, and exports.
- `pnpm clean`: Remove build outputs and caches across the workspace.
- `pnpm nuke`: Run `pnpm clean` and delete `node_modules`, `.turbo`, and root `pnpm-lock.yaml`.

## faq

### is it safe?

Glyphide isolates untrusted code with six layers of protection:

- **Sandboxed Runtimes**: JavaScript and Python run inside WebAssembly sandboxes without access to local files, the operating system, or browser storage.
- **Separate Background Thread**: Code runs in isolated Web Workers, separate from the editor interface and page state.
- **Network Protection**: Scripts can call public `http:` and `https:` APIs. Glyphide blocks local and private network addresses (such as `localhost` and LAN IPs) and strips credentials like cookies and authorization headers.
- **Time and Memory Limits**: Built-in timeouts, memory caps, and timer caps stop infinite loops, runaway timers, and oversized responses from freezing the browser tab.
- **Safe Console Display**: The console renders output as plain text. Production builds also add a strict Content Security Policy to prevent script injection.
- **Trust Before Running**: Opening a shared link with code or loading a local file pauses execution until you review the script and grant trust.

Read [docs/security/threat-model.md](docs/security/threat-model.md) for the full technical boundaries, exact limits, and security invariants. Always review untrusted scripts before you run them.

### is there a limit on URL length?

Yes. Glyphide enforces a hard limit of 8000 characters on generated URLs. If a URL exceeds 8000 characters, Glyphide clears the address bar and stops URL sync. Glyphide does not save your code anywhere else in the browser, so download your script with **Download as file** to avoid losing work. For larger scripts, work with local files. URL sync starts again automatically when the encoded URL drops to 8000 characters or less.

### can i use third-party packages?

No. Glyphide runs self-contained scripts and does not support installing external npm or PyPI packages.

Both languages include built-in tools:

- **JavaScript (QuickJS)**: Standard language features, the `console` API, async timers (`setTimeout`, `setInterval`), `fetch` for HTTP requests, and common Web utilities (`URL`, `TextEncoder`/`TextDecoder`, `crypto`, `performance`, and `structuredClone`).
- **Python (MicroPython)**: The MicroPython standard library plus built-in HTTP clients (`requests`, `urequests`, and `urllib.request`).

Outbound HTTP requests in both languages work with public endpoints allowed by browser CORS and Glyphide network safety rules.

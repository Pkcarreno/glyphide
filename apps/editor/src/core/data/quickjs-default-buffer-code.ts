/**
 * Default QuickJS starter code for new projects.
 *
 * Tour order: primitives -> circular references -> collections and non-finite
 * numbers -> special objects and invalid Date -> functions -> extended console
 * API and console.dir -> grouping -> tables -> traces -> console timing ->
 * counters and assertions -> standard Web utilities -> offline HTTP and abort
 * primitives -> async microtasks and timers.
 *
 * @public
 */
export const QUICKJS_DEFAULT_BUFFER_CODE = `// Welcome to Glyphide.
// This is the default starter snippet. Every new project starts with this
// code in the buffer so you can see how the engine prints values and runs
// standard Web APIs.
//
// You can disable this default in Settings → Editor → Default Code on New
// Project. New projects then open with an empty buffer.

// 1. Primitives — console.log accepts any value, separated by spaces.
console.log("String", 42, true, null, undefined, Symbol("id"), 9007199254740991n);

// 2. Circular references — JSON.stringify throws on cycles. The console
// renders them with a "[Circular]" marker instead.
const nodeA = { id: "A" };
const nodeB = { id: "B", parent: nodeA };
nodeA.child = nodeB;
console.log("Circular Object:", nodeA);

// 3. Collections and non-finite numbers — Maps and Sets keep reference
// identity, and NaN, Infinity, and -Infinity keep their values in collections.
const dataMap = new Map([
  ["key", "value"],
  [{ isObject: true }, [NaN, Infinity, -Infinity]],
]);
const uniqueValues = new Set([1, 1, 2, NaN, Infinity, { a: 1 }]);
console.log("Collections:", dataMap, uniqueValues, {
  nonFinite: [NaN, Infinity, -Infinity],
});

// 4. Special objects — Regex, valid and invalid Date, and native Error types.
console.log("Regex & Dates:", /^[a-zA-Z]+$/gi, new Date(), new Date("invalid"));
console.log("Native Error:", new TypeError("The provided type is invalid"));

// 5. Functions — names, signatures, and bodies stay visible on display.
console.log(
  "Functions:",
  function calculateSum(a, b) { return a + b; },
  async (x) => await x,
  function* generateSequence() { yield 1; }
);

// 6. Extended console API — each method has its own icon and level.
// console.dir emits one value and skips %s string formatting.
console.info("Informational message");
console.warn("Deprecation warning");
console.error("Simulated network failure");
console.debug("Low-level trace");
console.dir("literal %s stays unformatted", { mode: "sandbox" });

// 7. Grouping — nest related log lines under a collapsible header.
console.group("Initialization Phase");
console.log("Loading JS engine...");
console.groupCollapsed("Dependencies");
console.log("Module A: OK");
console.log("Module B: OK");
console.groupEnd();
console.log("Engine ready.");
console.groupEnd();

// 8. Tables — render arrays of objects as a structured grid.
console.table([
  { id: 1, engine: "V8", status: "active" },
  { id: 2, engine: "SpiderMonkey", status: "inactive", extra: "ignored" },
]);

// 9. Stack traces — console.trace shows the call path that led here.
function startProcess() { continueProcess(); }
function continueProcess() { logCurrentTrace(); }
function logCurrentTrace() { console.trace("Current execution trace"); }
startProcess();

// 10. Console timing — measure how long a block of work takes.
console.time("Quick operation");
let total = 0;
for (let index = 0; index < 1000; index++) {
  total += index;
}
console.timeEnd("Quick operation");

// 11. Counters and assertions — useful for quick sanity checks.
console.count("Render");
console.count("Render");
console.assert(1 === 2, "Failed assertion: 1 is not equal to 2");

// 12. Standard Web utilities — URL sync, codecs, timing, crypto, and cloning.
console.groupCollapsed("Web Utilities");
const docsUrl = new URL("https://glyphide.com/docs?lang=js");
docsUrl.searchParams.set("tab", "apis");
const updatedFromParameters = docsUrl.href;
docsUrl.search = "?lang=js&tab=web";
const parsedParameters = new URLSearchParams(docsUrl.search);
console.log("URL:", {
  updatedFromParameters,
  href: docsUrl.href,
  search: docsUrl.search,
  tab: docsUrl.searchParams.get("tab"),
  parsedTab: parsedParameters.get("tab"),
  canParseValid: URL.canParse(docsUrl.href),
  canParseInvalid: URL.canParse("not a valid url"),
});

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const encodedBytes = encoder.encode("Glyphide 🚀");
console.log("Text codec:", {
  bytes: Array.from(encodedBytes),
  decoded: decoder.decode(encodedBytes),
});

const base64Text = btoa("Glyphide");
console.log("Base64:", {
  encoded: base64Text,
  decoded: atob(base64Text),
});

const startedAt = performance.now();
const elapsedMs = Number((performance.now() - startedAt).toFixed(3));
console.log("performance.now() (ms):", elapsedMs);

const randomBytes = new Uint8Array(4);
crypto.getRandomValues(randomBytes);
console.log("Crypto:", {
  uuid: crypto.randomUUID(),
  bytes: Array.from(randomBytes),
});

const clonedNode = structuredClone(nodeA);
clonedNode.id = "A-clone";
console.log("structuredClone:", {
  originalId: nodeA.id,
  cloneId: clonedNode.id,
  preservesCycle: clonedNode.child.parent === clonedNode,
});
console.groupEnd();

// 13. Offline HTTP and abort primitives — no network requests run by default.
console.groupCollapsed("Offline HTTP & Abort");
const headers = new Headers({ "Content-Type": "application/json" });
headers.append("X-Demo", "offline");
console.log("Headers:", Object.fromEntries(headers.entries()));

const offlineResponse = new Response(
  JSON.stringify({ status: "offline-ok" }),
  { headers, status: 200, statusText: "OK" }
);
console.log("Response:", {
  ok: offlineResponse.ok,
  status: offlineResponse.status,
  contentType: offlineResponse.headers.get("content-type"),
});

const abortController = new AbortController();
abortController.signal.addEventListener("abort", () => {
  console.log("AbortSignal:", {
    aborted: abortController.signal.aborted,
    reason: abortController.signal.reason,
  });
});
abortController.abort("demo-canceled");
console.groupEnd();

// Online fetch example (disabled in comments so default runs stay 100% offline).
// Uncomment to request a public HTTPS endpoint with a timeout signal:
// (async () => {
//   const response = await fetch("https://httpbin.org/json", {
//     signal: AbortSignal.timeout(5000),
//   });
//   console.log("Fetched:", response.status, await response.json());
// })();

// 14. Async microtasks and timers — the runner waits until async work finishes.
offlineResponse.json().then((payload) => {
  console.log("Response JSON:", payload);
});

queueMicrotask(() => {
  console.log("Microtask:", "runs before timers");
});

const canceledTimerId = setTimeout(() => {
  console.log("Canceled timer: should not run");
}, 5);
clearTimeout(canceledTimerId);

setTimeout(
  (label, delayMs) => {
    console.log("setTimeout:", label, \`\${delayMs}ms\`);
  },
  10,
  "extra-arg",
  10
);

let tickCount = 0;
const intervalId = setInterval(() => {
  tickCount += 1;
  console.log("setInterval tick:", tickCount);
  if (tickCount >= 2) {
    clearInterval(intervalId);
  }
}, 10);

// Edit anything above, then press Ctrl/Cmd + Enter to run your code.
`;

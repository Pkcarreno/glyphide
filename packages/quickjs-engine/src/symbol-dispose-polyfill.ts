/**
 * Defines `Symbol.dispose` on `target` when missing so `quickjs-wasi`
 * modules load cleanly on older browser runtimes.
 */
export function ensureSymbolDispose(target: object = Symbol): symbol {
  const existing = (target as { dispose?: unknown }).dispose;
  if (typeof existing === "symbol") {
    return existing;
  }
  const polyfill = Symbol("Symbol.dispose");
  Object.defineProperty(target, "dispose", {
    configurable: false,
    enumerable: false,
    value: polyfill,
    writable: false,
  });
  return polyfill;
}

ensureSymbolDispose(Symbol);

import type { MicroPythonInstance } from "@micropython/micropython-webassembly-pyscript/micropython.mjs";

interface PyScriptBridgeGlobals {
  proxy_js_ref?: unknown[];
  proxy_js_ref_map?: Map<unknown, number>;
}

const NON_NEGATIVE_INTEGER_REGEX = /^\d+$/u;
const FIRST_DYNAMIC_REF_INDEX = 2;

const ISOLATED_JS_MODULE_SCRIPT = `
def _install_isolated_js_modules():
    import sys

    class _IsolatedJsModule:
        def __dir__(self):
            return []

        def __setattr__(self, _name, _value):
            raise AttributeError("The js module is read-only.")

    isolated_module = _IsolatedJsModule()
    sys.modules["js"] = isolated_module
    sys.modules["jsffi"] = isolated_module

_install_isolated_js_modules()
del _install_isolated_js_modules
`;

function createGuardedProxyRefTable(backing: unknown[]): unknown[] {
  return new Proxy(backing, {
    defineProperty() {
      throw new TypeError("Cannot allocate a new host JS proxy.");
    },
    deleteProperty() {
      throw new TypeError("Cannot allocate a new host JS proxy.");
    },
    set(target, prop, value) {
      // Allow PyScript's GC hook (`proxy_js_free_obj`) to clear existing dynamic slots
      // while blocking any new host object registration (for example via `jsffi`).
      if (typeof prop === "string" && NON_NEGATIVE_INTEGER_REGEX.test(prop)) {
        const index = Number(prop);
        if (
          index >= FIRST_DYNAMIC_REF_INDEX &&
          index < target.length &&
          value === undefined
        ) {
          return Reflect.set(target, prop, undefined);
        }
      }
      throw new TypeError("Cannot allocate a new host JS proxy.");
    },
  });
}

/**
 * Replaces `proxy_js_ref[0]` with an empty frozen object that has a null prototype.
 * Removes `globalThis` from `proxy_js_ref_map` and blocks new proxy allocations.
 * Throws an error if the PyScript bridge globals are absent.
 */
export function isolateJsBridgeRoot(): void {
  const bridgeGlobals = globalThis as unknown as PyScriptBridgeGlobals;
  if (
    !(
      Array.isArray(bridgeGlobals.proxy_js_ref) &&
      bridgeGlobals.proxy_js_ref_map instanceof Map
    )
  ) {
    throw new Error("Cannot isolate the MicroPython JS bridge root.");
  }

  const isolatedRoot = Object.freeze(Object.create(null)) as Record<
    string,
    never
  >;
  const backing = bridgeGlobals.proxy_js_ref;
  backing[0] = isolatedRoot;
  bridgeGlobals.proxy_js_ref_map.delete(globalThis);
  bridgeGlobals.proxy_js_ref_map.set(isolatedRoot, 0);
  bridgeGlobals.proxy_js_ref = createGuardedProxyRefTable(backing);
}

/**
 * Isolates MicroPython `import js` and `import jsffi` at the bridge root and module table.
 * Makes `dir(js)` return an empty list and raises `AttributeError` for host globals.
 */
export function isolateJsBridge(mp: MicroPythonInstance): void {
  isolateJsBridgeRoot();
  mp.runPython(ISOLATED_JS_MODULE_SCRIPT);
}

import wasmUrl from "quickjs-wasi/quickjs.wasm?url";

let wasmModulePromise: Promise<WebAssembly.Module> | null = null;

function isNodeRuntime(): boolean {
  const hostProcess = (
    globalThis as { process?: { versions?: { node?: string } } }
  ).process;
  return (
    typeof hostProcess?.versions?.node === "string" &&
    hostProcess.versions.node.length > 0
  );
}

async function compileWasmFromFetch(): Promise<WebAssembly.Module> {
  const response = await fetch(wasmUrl);
  if (!response.ok) {
    throw new Error(
      `Failed to load QuickJS WebAssembly module: HTTP ${response.status}`
    );
  }
  return await WebAssembly.compile(await response.arrayBuffer());
}

async function compileWasmInBrowser(): Promise<WebAssembly.Module> {
  if (typeof WebAssembly.compileStreaming === "function") {
    try {
      return await WebAssembly.compileStreaming(fetch(wasmUrl));
    } catch {
      return await compileWasmFromFetch();
    }
  }
  return await compileWasmFromFetch();
}

async function compileWasmInNode(): Promise<WebAssembly.Module> {
  const fsModuleId = "node:fs/promises";
  const fsModule = (await import(/* @vite-ignore */ fsModuleId)) as {
    readFile: (path: string | URL) => Promise<Uint8Array<ArrayBuffer>>;
  };

  let filePath: string | URL;
  if (wasmUrl.startsWith("/@fs")) {
    filePath = wasmUrl.slice("/@fs".length);
  } else if (wasmUrl.startsWith("file://")) {
    filePath = new URL(wasmUrl);
  } else {
    const moduleBuiltinId = "node:module";
    const moduleBuiltin = (await import(
      /* @vite-ignore */ moduleBuiltinId
    )) as {
      createRequire: (url: string) => {
        resolve: (specifier: string) => string;
      };
    };
    filePath = moduleBuiltin
      .createRequire(import.meta.url)
      .resolve("quickjs-wasi/quickjs.wasm");
  }

  const bytes = await fsModule.readFile(filePath);
  return await WebAssembly.compile(bytes);
}

/**
 * Loads and caches the compiled `quickjs.wasm` WebAssembly module.
 * Clears the cached promise after a rejection so later `INIT` calls retry.
 */
export function loadQuickJSWasmModule(): Promise<WebAssembly.Module> {
  if (!wasmModulePromise) {
    const loadPromise = isNodeRuntime()
      ? compileWasmInNode()
      : compileWasmInBrowser();
    wasmModulePromise = loadPromise.catch((error: unknown) => {
      wasmModulePromise = null;
      throw error;
    });
  }
  return wasmModulePromise;
}

/**
 * Starts loading the QuickJS WebAssembly module in the background.
 * Ignores errors here so subsequent `INIT` calls retry and report them over RPC.
 */
export function preloadQuickJSWasmModule(): void {
  loadQuickJSWasmModule().catch(() => {
    // Defer error surfacing to the explicit INIT RPC lifecycle.
  });
}

import { createRequire } from "node:module";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import type { Plugin } from "vite";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const require = createRequire(import.meta.url);
const pkg = require("./package.json");

/**
 * Backward compatibility transform for lucide-solid.
 * In Solid 2.0, splitProps was removed from solid-js.
 * This plugin injects a reactive splitProps shim directly into lucide-solid modules.
 */
const SOLID_JS_IMPORT_REGEX =
  /import\s*\{(?<imports>[^}]+)\}\s*from\s*['"]solid-js['"]/u;
// Match lazy engine worker and runtime chunks emitted by QuickJS and MicroPython.
const LAZY_ENGINE_CHUNK_REGEX =
  /(?:^|\/)(?:quickjs|micropython|emscripten-module|ffi-|module-|worker-factory)/u;
const CODEMIRROR_CORE_REGEX =
  /node_modules[\\/](?:codemirror|@codemirror[\\/](?:view|state|language|commands|autocomplete|search|lint)|@lezer[\\/](?:common|highlight)|style-mod|w3c-keyname|crelt)[\\/]/u;
const MICROPYTHON_NODE_IMPORT_REGEX =
  /await\s+import\(["'](?:node:module|path|url|fs)["']\)/gu;
const PRODUCTION_CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "worker-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https: http:",
  "object-src 'none'",
  "base-uri 'self'",
].join("; ");

function lucideSolidCompatPlugin(): Plugin {
  return {
    name: "lucide-solid-compat",
    enforce: "pre",
    transform(code, id) {
      if (id.includes("lucide-solid") && code.includes("splitProps")) {
        const shim = `
function splitProps(props, descriptors) {
  const local = {};
  const blocked = new Set(descriptors);
  for (const key of descriptors) {
    Object.defineProperty(local, key, {
      get() { return props[key]; },
      enumerable: true,
    });
  }
  const rest = {};
  for (const key in props) {
    if (!blocked.has(key)) {
      Object.defineProperty(rest, key, {
        get() { return props[key]; },
        enumerable: true,
      });
    }
  }
  return [local, rest];
}
`;
        return {
          code: code.replace(SOLID_JS_IMPORT_REGEX, (_match, imports) => {
            const cleanImports = imports
              .split(",")
              .map((s: string) => s.trim())
              .filter((s: string) => s !== "splitProps")
              .join(", ");
            return `import { ${cleanImports} } from "solid-js";\n${shim}`;
          }),
          map: null,
        };
      }
    },
  };
}

// Stub unreachable Node-guarded dynamic imports in micropython.mjs so browser
// worker bundling omits external shims and a shared runtime round-trip chunk.
function micropythonBrowserCompatPlugin(): Plugin {
  return {
    enforce: "pre",
    name: "micropython-browser-compat",
    transform(code, id) {
      if (
        id.includes("micropython-webassembly-pyscript") &&
        id.endsWith("micropython.mjs")
      ) {
        return {
          code: code.replace(
            MICROPYTHON_NODE_IMPORT_REGEX,
            "await Promise.resolve({})"
          ),
          map: null,
        };
      }
    },
  };
}

// Inject a strict Content Security Policy meta tag in production builds only
// so development HMR inline scripts and WebSocket connections stay unaffected.
function productionCspPlugin(): Plugin {
  return {
    apply: "build",
    name: "production-csp",
    transformIndexHtml: {
      handler() {
        return [
          {
            attrs: {
              content: PRODUCTION_CSP_POLICY,
              "http-equiv": "Content-Security-Policy",
            },
            injectTo: "head-prepend",
            tag: "meta",
          },
        ];
      },
      order: "post",
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_URL ?? "/",
  build: {
    modulePreload: {
      resolveDependencies: (_filename, deps, { hostType }) =>
        hostType === "html"
          ? deps.filter((dep) => !LAZY_ENGINE_CHUNK_REGEX.test(dep))
          : deps,
    },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "codemirror-core",
              test: CODEMIRROR_CORE_REGEX,
            },
          ],
        },
      },
    },
    target: "esnext",
  },
  define: {
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(pkg.version),
  },
  plugins: [
    lucideSolidCompatPlugin(),
    productionCspPlugin(),
    tailwindcss(),
    solid(),
    VitePWA({
      devOptions: {
        enabled: process.env.VITE_SW_DEV === "true",
      },
      injectRegister: "auto",
      manifest: {
        background_color: "#fdfefb",
        categories: ["developer"],
        description:
          "Browser-based code editor for JavaScript and Python with sandboxed WebAssembly execution.",
        display: "standalone",
        id: "com.pkcarreno.glyphide",
        name: "Glyphide",
        orientation: "portrait",
        short_name: "Glyphide",
        theme_color: "#fdfefb",
      },
      pwaAssets: {
        config: true,
        includeHtmlHeadLinks: true,
        injectThemeColor: false,
        overrideManifestIcons: true,
      },
      registerType: "prompt",
      strategies: "generateSW",
      workbox: {
        globIgnores: [
          "**/node_modules/**/*",
          "sw.js",
          "workbox-*.js",
          // Exclude lazy worker bundles and upstream quickjs-emscripten-core dynamic chunks from precaching.
          "assets/quickjs-worker-*.js",
          "assets/micropython-worker-*.js",
          "assets/worker-factory-*.js",
          "assets/emscripten-module*.js",
          "assets/ffi-*.js",
          "assets/module-*.js",
        ],
        globPatterns: ["**/*.{js,css,html}"],
        runtimeCaching: [
          {
            handler: "CacheFirst",
            options: {
              cacheName: "engine-bundles",
              expiration: {
                maxAgeSeconds: 30 * 24 * 60 * 60,
                maxEntries: 50,
              },
            },
            urlPattern: /\.(?:wasm|js|wasm\.map)$/u,
          },
          {
            handler: "CacheFirst",
            options: {
              cacheName: "fonts",
              expiration: {
                maxAgeSeconds: 365 * 24 * 60 * 60,
                maxEntries: 20,
              },
            },
            urlPattern: /\.(?:woff2?|ttf|otf|eot)$/u,
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "solid-js/web": "@solidjs/web",
    },
  },
  server: {
    port: 3000,
  },
  worker: {
    format: "es",
    plugins: () => [micropythonBrowserCompatPlugin()],
  },
});

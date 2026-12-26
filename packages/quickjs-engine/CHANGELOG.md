# Changelog

## [0.4.0](https://github.com/Pkcarreno/glyphide/compare/@glyphide/quickjs-engine-v0.3.1...@glyphide/quickjs-engine-v0.4.0) (2026-12-26)


### Features

* **network-policy:** extract shared network policy package and migrate QuickJS ([#400](https://github.com/Pkcarreno/glyphide/issues/400)) ([#408](https://github.com/Pkcarreno/glyphide/issues/408)) ([c959644](https://github.com/Pkcarreno/glyphide/commit/c959644552613092f824f4a467ab951f80a3a8c4))
* **quickjs-engine:** add URL, TextEncoder/Decoder, atob/btoa, performance, crypto, and structuredClone Host Bridges ([#358](https://github.com/Pkcarreno/glyphide/issues/358)) ([6f67884](https://github.com/Pkcarreno/glyphide/commit/6f67884c0709c5cefacf9fe8d21b95dc2ec29695))
* **quickjs-engine:** harden fetch Host Bridge with Headers, Response, AbortController, and network policy ([#357](https://github.com/Pkcarreno/glyphide/issues/357)) ([055e891](https://github.com/Pkcarreno/glyphide/commit/055e89121cfb63d2d958446a2ae544fd65aed321))
* **quickjs-engine:** implement await-until-idle lifecycle, timers, and uncaught async errors ([#355](https://github.com/Pkcarreno/glyphide/issues/355)) ([4ddb605](https://github.com/Pkcarreno/glyphide/commit/4ddb6052e98d5644c15dbec999d11d61cfe51a69))


### Bug Fixes

* **engines:** reduce output batch streaming latency for low-volume logs ([#364](https://github.com/Pkcarreno/glyphide/issues/364)) ([868dad9](https://github.com/Pkcarreno/glyphide/commit/868dad9a87efaebb72d20eb793dccc21d3ef636f))
* **quickjs-engine:** guard Invalid Date, preserve non-finite numbers, and add console.dir ([#356](https://github.com/Pkcarreno/glyphide/issues/356)) ([6740f0c](https://github.com/Pkcarreno/glyphide/commit/6740f0cf19aed247e49faa021896bc10da3d167c))


### Performance Improvements

* **engines:** replace OutputRateLimiter with inline binary batching ([#339](https://github.com/Pkcarreno/glyphide/issues/339)) ([#344](https://github.com/Pkcarreno/glyphide/issues/344)) ([3a614dc](https://github.com/Pkcarreno/glyphide/commit/3a614dc014716d6520ed700a5173fc3111b4ea0a))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @glyphide/rpc-protocol bumped to 1.3.0
  * devDependencies
    * @glyphide/orchestrator bumped to 1.2.0
  * peerDependencies
    * @glyphide/orchestrator bumped to 1.2.0

## [0.3.1](https://github.com/Pkcarreno/glyphide/compare/@glyphide/quickjs-engine-v0.3.0...@glyphide/quickjs-engine-v0.3.1) (2026-12-22)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @glyphide/rpc-protocol bumped to 1.2.1
  * devDependencies
    * @glyphide/orchestrator bumped to 1.1.1
  * peerDependencies
    * @glyphide/orchestrator bumped to 1.1.1

## [0.3.0](https://github.com/Pkcarreno/glyphide/compare/@glyphide/quickjs-engine-v0.2.4...@glyphide/quickjs-engine-v0.3.0) (2026-12-16)


### Features

* **orchestrator:** typed JSON-RPC contracts, single-pass Message Bus, and cooperative Abort ([#319](https://github.com/Pkcarreno/glyphide/issues/319)) ([5b13e6f](https://github.com/Pkcarreno/glyphide/commit/5b13e6f854e409de676aed94e03b71ad084c7aee))


### Bug Fixes

* **deps:** bump the all group with 14 updates ([#318](https://github.com/Pkcarreno/glyphide/issues/318)) ([241402e](https://github.com/Pkcarreno/glyphide/commit/241402e092b6174402a52461bd8c0dd385f3993a))
* **deps:** bump the all group with 7 updates ([#314](https://github.com/Pkcarreno/glyphide/issues/314)) ([836752c](https://github.com/Pkcarreno/glyphide/commit/836752c6b6b7218f794cee9b3af93a461e8f5945))


### Performance Improvements

* **quickjs-engine:** deduplicate QuickJS WASM variants and cut cold load latency ([#330](https://github.com/Pkcarreno/glyphide/issues/330)) ([4535732](https://github.com/Pkcarreno/glyphide/commit/4535732e54101c7d7421dfdde19eeff4c367b929))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @glyphide/rpc-protocol bumped to 1.2.0
  * devDependencies
    * @glyphide/orchestrator bumped to 1.1.0
  * peerDependencies
    * @glyphide/orchestrator bumped to 1.1.0

## [0.2.4](https://github.com/Pkcarreno/glyphide/compare/@glyphide/quickjs-engine-v0.2.3...@glyphide/quickjs-engine-v0.2.4) (2026-12-01)


### Bug Fixes

* **deps:** bump the all group across 1 directory with 13 updates ([466b07d](https://github.com/Pkcarreno/glyphide/commit/466b07d3ea0afe2bbfb3857c9063952cec0e330b))
* **deps:** bump the all group across 1 directory with 13 updates ([3192bd5](https://github.com/Pkcarreno/glyphide/commit/3192bd59496e3dde66a86f9c00f50b533be074a6))
* **deps:** bump the all group across 1 directory with 7 updates ([7c0f21f](https://github.com/Pkcarreno/glyphide/commit/7c0f21fb062a4475041be9a006889363628ccd39))
* **deps:** bump the all group across 1 directory with 7 updates ([8b8cb59](https://github.com/Pkcarreno/glyphide/commit/8b8cb5953e2fc5c6e3ffd3430d9467d0ca685a1b))
* **deps:** bump the all group with 12 updates ([#311](https://github.com/Pkcarreno/glyphide/issues/311)) ([0f47995](https://github.com/Pkcarreno/glyphide/commit/0f47995bfc63ad122532fe9c463c2b359a8fbeef))
* **deps:** bump the all group with 7 updates ([93ecac0](https://github.com/Pkcarreno/glyphide/commit/93ecac043bbbc208805a3576cf74c372f2bf68d3))
* **deps:** bump the all group with 7 updates ([e7abc6a](https://github.com/Pkcarreno/glyphide/commit/e7abc6abbd7c476c6ffb733d5973d467a8c855d7))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @glyphide/rpc-protocol bumped to 1.1.4
  * devDependencies
    * @glyphide/orchestrator bumped to 1.0.6
  * peerDependencies
    * @glyphide/orchestrator bumped to 1.0.6

## [0.2.3](https://github.com/Pkcarreno/glyphide/compare/@glyphide/quickjs-engine-v0.2.2...@glyphide/quickjs-engine-v0.2.3) (2026-10-20)

### Bug Fixes

- **deps:** bump the all group with 7 updates ([8eebaf9](https://github.com/Pkcarreno/glyphide/commit/8eebaf978c62b4cc55c797a108a800df51a92066))
- **deps:** bump the all group with 7 updates ([9e3064d](https://github.com/Pkcarreno/glyphide/commit/9e3064dbac2ffdba8b3cd26d7181b7c796b4a042))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @glyphide/rpc-protocol bumped to 1.1.3
  - devDependencies
    - @glyphide/orchestrator bumped to 1.0.5
  - peerDependencies
    - @glyphide/orchestrator bumped to 1.0.5

## [0.2.2](https://github.com/Pkcarreno/glyphide/compare/@glyphide/quickjs-engine-v0.2.1...@glyphide/quickjs-engine-v0.2.2) (2026-10-15)

### Bug Fixes

- **deps:** bump the all group with 10 updates ([8dc655d](https://github.com/Pkcarreno/glyphide/commit/8dc655d471638e33e87cd446cccd01403500dfd4))
- **deps:** bump the all group with 10 updates ([43c788b](https://github.com/Pkcarreno/glyphide/commit/43c788bea14b6758818ba16ca62679f57f289262))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @glyphide/rpc-protocol bumped to 1.1.2
  - devDependencies
    - @glyphide/orchestrator bumped to 1.0.4
  - peerDependencies
    - @glyphide/orchestrator bumped to 1.0.4

## [0.2.1](https://github.com/Pkcarreno/glyphide/compare/@glyphide/quickjs-engine-v0.2.0...@glyphide/quickjs-engine-v0.2.1) (2026-10-07)

### Bug Fixes

- **deps:** bump the all group with 10 updates ([27176fe](https://github.com/Pkcarreno/glyphide/commit/27176fe9ebb12e4b4de99b44360c2aacaea56d5e))
- **deps:** bump the all group with 10 updates ([1288b41](https://github.com/Pkcarreno/glyphide/commit/1288b410ef9177929cd9a7f0c9c65519975550b1))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @glyphide/rpc-protocol bumped to 1.1.1
  - devDependencies
    - @glyphide/orchestrator bumped to 1.0.3
  - peerDependencies
    - @glyphide/orchestrator bumped to 1.0.3

## [0.2.0](https://github.com/Pkcarreno/glyphide/compare/@glyphide/quickjs-engine-v0.1.1...@glyphide/quickjs-engine-v0.2.0) (2026-10-03)

### Features

- **engine,editor:** implement output rate limiting and console header dropped counter ([2791240](https://github.com/Pkcarreno/glyphide/commit/2791240fe22ff71ce276b54ea2b416ece0b35417))
- **engine:** add configurable output rate limiter defaulting to 5000 logs/sec ([0ec17a6](https://github.com/Pkcarreno/glyphide/commit/0ec17a6ee9c39995d9eee49ef6aea44ce30c758a))

### Bug Fixes

- **deps:** bump the all group across 1 directory with 17 updates ([c7df9bd](https://github.com/Pkcarreno/glyphide/commit/c7df9bdbea6ea364a2457797efdc1bb90def222e))
- **deps:** bump the all group across 1 directory with 17 updates ([51b5a4d](https://github.com/Pkcarreno/glyphide/commit/51b5a4dbbf8467899cddbe1451c4a1ee1526ae49))
- **deps:** bump the all group with 10 updates ([37e89a0](https://github.com/Pkcarreno/glyphide/commit/37e89a033858fcffd6af1e9cd8a034dc71e1bc77))
- **deps:** bump the all group with 10 updates ([73852f6](https://github.com/Pkcarreno/glyphide/commit/73852f607c235fff4688aef5feb78ee40ed8f909))
- **deps:** bump the all group with 10 updates ([19af526](https://github.com/Pkcarreno/glyphide/commit/19af52656d7e53fec65f51fdef489b09084d0197))
- **deps:** bump the all group with 10 updates ([106b85e](https://github.com/Pkcarreno/glyphide/commit/106b85ec6601923a81f18c72de9b3216d9cfcf6b))
- **editor:** update lucide icon imports and dedupe lezer dependencies ([0189d19](https://github.com/Pkcarreno/glyphide/commit/0189d1944eb426d4a84862db3749e0a365942912))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @glyphide/rpc-protocol bumped to 1.1.0
  - devDependencies
    - @glyphide/orchestrator bumped to 1.0.2
  - peerDependencies
    - @glyphide/orchestrator bumped to 1.0.2

## [0.1.1](https://github.com/Pkcarreno/glyphide/compare/@glyphide/quickjs-engine-v0.1.0...@glyphide/quickjs-engine-v0.1.1) (2026-08-01)

### Bug Fixes

- **deps:** bump the all group across 1 directory with 15 updates ([4b8dc82](https://github.com/Pkcarreno/glyphide/commit/4b8dc82d74a7132b55f2b790b91bc5ec034a5e2a))
- **deps:** bump the all group across 1 directory with 15 updates ([1c64d40](https://github.com/Pkcarreno/glyphide/commit/1c64d401ca5ae1940daf827e05d50397b2f1ac8d))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @glyphide/rpc-protocol bumped to 1.0.1
  - devDependencies
    - @glyphide/orchestrator bumped to 1.0.1
  - peerDependencies
    - @glyphide/orchestrator bumped to 1.0.1

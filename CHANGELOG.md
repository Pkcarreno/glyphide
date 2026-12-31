# Changelog

## [3.5.1](https://github.com/Pkcarreno/glyphide/compare/v3.5.0...v3.5.1) (2026-12-31)


### Bug Fixes

* **editor:** prevent mobile auto-zoom and unify mobile output background ([#428](https://github.com/Pkcarreno/glyphide/issues/428)) ([2d438da](https://github.com/Pkcarreno/glyphide/commit/2d438da3c83aba2a214858ffd4d6bcd2f70651a4))


### Performance Improvements

* **editor:** use 4 playwright workers in CI and invoke vite directly ([#437](https://github.com/Pkcarreno/glyphide/issues/437)) ([9eee049](https://github.com/Pkcarreno/glyphide/commit/9eee049d507a72958e246b3930a160ce13df8eaf))
* **editor:** use vmThreads for isolated tests and run pure models in node ([#434](https://github.com/Pkcarreno/glyphide/issues/434)) ([bd26988](https://github.com/Pkcarreno/glyphide/commit/bd26988d3c4db66f66acda44704c22db158f2889))
* **quickjs-engine:** split quickjs adapter spec into four parallel files ([#435](https://github.com/Pkcarreno/glyphide/issues/435)) ([456e62a](https://github.com/Pkcarreno/glyphide/commit/456e62a0e0c9c58aeedb97f92b7db00b4eace2d4))

## [3.5.0](https://github.com/Pkcarreno/glyphide/compare/v3.4.0...v3.5.0) (2026-12-27)


### Features

* **quickjs-engine:** migrate runtime from quickjs-emscripten to quickjs-wasi ([#421](https://github.com/Pkcarreno/glyphide/issues/421)) ([#422](https://github.com/Pkcarreno/glyphide/issues/422)) ([a3f83c5](https://github.com/Pkcarreno/glyphide/commit/a3f83c5b0c0e323d34b2c8f107b8b809224cba32))


### Bug Fixes

* **deps:** bump es-toolkit from 1.52.0 to 1.54.0 ([#354](https://github.com/Pkcarreno/glyphide/issues/354)) ([e83b8dd](https://github.com/Pkcarreno/glyphide/commit/e83b8ddcb18ad62f37aa3a2f08409094f9f11781))
* **deps:** bump the production-dependencies group across 1 directory with 4 updates ([#417](https://github.com/Pkcarreno/glyphide/issues/417)) ([c4f2871](https://github.com/Pkcarreno/glyphide/commit/c4f2871a454283fb3fe81b7bce0db2880d6ed07d))
* **editor:** avoid iOS Safari edge pockets from fixed overlays ([#424](https://github.com/Pkcarreno/glyphide/issues/424)) ([a49868e](https://github.com/Pkcarreno/glyphide/commit/a49868efc48152d0b94c7f1af2c239c0309d0759))
* **editor:** fix markdown lint and exclude non-app files from Tailwind scan ([#426](https://github.com/Pkcarreno/glyphide/issues/426)) ([6e5a161](https://github.com/Pkcarreno/glyphide/commit/6e5a161494f65f9a2beb10f2e5402df3fdcf4da8))

## [3.4.0](https://github.com/Pkcarreno/glyphide/compare/@glyphide/editor-v3.3.1...@glyphide/editor-v3.4.0) (2026-12-26)


### Features

* **editor:** add build-only production CSP and zero-violation gate ([#405](https://github.com/Pkcarreno/glyphide/issues/405)) ([#413](https://github.com/Pkcarreno/glyphide/issues/413)) ([9d5e619](https://github.com/Pkcarreno/glyphide/commit/9d5e619968b7bbe1668749edf1076bca39d51b1a))
* **editor:** add mobile section-index dropdown and E2E scroll tests ([#390](https://github.com/Pkcarreno/glyphide/issues/390)) ([#395](https://github.com/Pkcarreno/glyphide/issues/395)) ([a856a83](https://github.com/Pkcarreno/glyphide/commit/a856a83bfac902d56ac81642e6ecf79e3f09dc47))
* **editor:** add mobile workspace layout, top toaster, and action bar ([#368](https://github.com/Pkcarreno/glyphide/issues/368)) ([#372](https://github.com/Pkcarreno/glyphide/issues/372)) ([c6a3d9a](https://github.com/Pkcarreno/glyphide/commit/c6a3d9a64a33efb72566fede7e6cb4a74c7c1053))
* **editor:** add paged binary arena and compression to OutputModel ([#340](https://github.com/Pkcarreno/glyphide/issues/340)) ([#345](https://github.com/Pkcarreno/glyphide/issues/345)) ([e6217a4](https://github.com/Pkcarreno/glyphide/commit/e6217a41bcbf584954993ad87bb0f5c02aab0813))
* **editor:** add tucked expandable read-only context bar to MobileActionBar ([#369](https://github.com/Pkcarreno/glyphide/issues/369)) ([#373](https://github.com/Pkcarreno/glyphide/issues/373)) ([7c215a5](https://github.com/Pkcarreno/glyphide/commit/7c215a5fb8c259ef6f7b819590f68794ef98671d))
* **editor:** add window-scroll mode to VirtualList for mobile ConsolePane ([#377](https://github.com/Pkcarreno/glyphide/issues/377)) ([#380](https://github.com/Pkcarreno/glyphide/issues/380)) ([7964b36](https://github.com/Pkcarreno/glyphide/commit/7964b36fa0d68c78b026f5157d8341ec00ce875e))
* **editor:** enable mobile document scrolling and full safe-area dock ([#376](https://github.com/Pkcarreno/glyphide/issues/376)) ([#379](https://github.com/Pkcarreno/glyphide/issues/379)) ([c6c6b74](https://github.com/Pkcarreno/glyphide/commit/c6c6b74074a9fccb2a1adfcab7fcf032aad0227a))
* **editor:** expose Max Active Timers and Max Fetch Response settings for QuickJS ([#353](https://github.com/Pkcarreno/glyphide/issues/353)) ([#359](https://github.com/Pkcarreno/glyphide/issues/359)) ([043cc33](https://github.com/Pkcarreno/glyphide/commit/043cc33ffc33dd6ebc605628a874482fb495417e))
* **editor:** extend QuickJS default starter script for Web APIs and timers ([#361](https://github.com/Pkcarreno/glyphide/issues/361)) ([a8a3fa3](https://github.com/Pkcarreno/glyphide/commit/a8a3fa398410a9a85ceb3fa8b302191d923267a0))
* **editor:** hide MobileActionBar on virtual keyboard and add mobile E2E smoke coverage ([#370](https://github.com/Pkcarreno/glyphide/issues/370)) ([#374](https://github.com/Pkcarreno/glyphide/issues/374)) ([9fedb84](https://github.com/Pkcarreno/glyphide/commit/9fedb84b8875c0141c4973a08652e6b488f36f01))
* **editor:** move output usage telemetry to status bar ([#365](https://github.com/Pkcarreno/glyphide/issues/365)) ([42a6b91](https://github.com/Pkcarreno/glyphide/commit/42a6b91f77220348533a412cadb107f957bfa2b5))
* **editor:** rebuild SettingsModal with continuous scroll and desktop rail ([#389](https://github.com/Pkcarreno/glyphide/issues/389)) ([#394](https://github.com/Pkcarreno/glyphide/issues/394)) ([50179eb](https://github.com/Pkcarreno/glyphide/commit/50179eb266adb6bea3873bdf22a5105b6b1c8d49))
* **editor:** remove ConsolePane header and relocate Clear to StatusBar ([#367](https://github.com/Pkcarreno/glyphide/issues/367)) ([#371](https://github.com/Pkcarreno/glyphide/issues/371)) ([9863997](https://github.com/Pkcarreno/glyphide/commit/98639979dffa30b54a328a1911b846b752a91478))
* **editor:** replace mobile pane toggler with two-tab switcher ([#414](https://github.com/Pkcarreno/glyphide/issues/414)) ([c9273bb](https://github.com/Pkcarreno/glyphide/commit/c9273bb7f75fe43539ac119e8f0e7bbccec8571e))
* **editor:** show empty state message in ConsolePane ([#381](https://github.com/Pkcarreno/glyphide/issues/381)) ([#382](https://github.com/Pkcarreno/glyphide/issues/382)) ([9bf2a08](https://github.com/Pkcarreno/glyphide/commit/9bf2a08a73882d332705a76c59660c1784260be2))
* **editor:** validate SettingsModel and add config domain docs ([#387](https://github.com/Pkcarreno/glyphide/issues/387)) ([#392](https://github.com/Pkcarreno/glyphide/issues/392)) ([591d659](https://github.com/Pkcarreno/glyphide/commit/591d6598908848fbdaa7bb7fb74d81dd1708f1e5))
* **quickjs-engine:** add URL, TextEncoder/Decoder, atob/btoa, performance, crypto, and structuredClone Host Bridges ([#358](https://github.com/Pkcarreno/glyphide/issues/358)) ([6f67884](https://github.com/Pkcarreno/glyphide/commit/6f67884c0709c5cefacf9fe8d21b95dc2ec29695))
* **quickjs-engine:** harden fetch Host Bridge with Headers, Response, AbortController, and network policy ([#357](https://github.com/Pkcarreno/glyphide/issues/357)) ([055e891](https://github.com/Pkcarreno/glyphide/commit/055e89121cfb63d2d958446a2ae544fd65aed321))
* **quickjs-engine:** implement await-until-idle lifecycle, timers, and uncaught async errors ([#355](https://github.com/Pkcarreno/glyphide/issues/355)) ([4ddb605](https://github.com/Pkcarreno/glyphide/commit/4ddb6052e98d5644c15dbec999d11d61cfe51a69))


### Bug Fixes

* **editor:** clamp StepperInput values and fix InputGroup overflow ([#384](https://github.com/Pkcarreno/glyphide/issues/384)) ([7d75391](https://github.com/Pkcarreno/glyphide/commit/7d75391a2662f04b73e08aab68ede293c05fdddd))
* **editor:** enforce mobile bottom scroll clearance in CodeField and VirtualList ([#375](https://github.com/Pkcarreno/glyphide/issues/375)) ([#378](https://github.com/Pkcarreno/glyphide/issues/378)) ([0db0116](https://github.com/Pkcarreno/glyphide/commit/0db01162d51e26eea6d98c93c2c7ed53fbbd5b63))
* **editor:** harden Dialog for mobile safe areas and scroll lock ([#386](https://github.com/Pkcarreno/glyphide/issues/386)) ([#391](https://github.com/Pkcarreno/glyphide/issues/391)) ([1fbb1eb](https://github.com/Pkcarreno/glyphide/commit/1fbb1eb2ca2a678bdba71129487ce658d29773e3))
* **editor:** use default subtle ring and borders on MobileActionBar ([#396](https://github.com/Pkcarreno/glyphide/issues/396)) ([e6118c3](https://github.com/Pkcarreno/glyphide/commit/e6118c3e34d619bc939ff90006eedb6168e28b96))
* **quickjs-engine:** guard Invalid Date, preserve non-finite numbers, and add console.dir ([#356](https://github.com/Pkcarreno/glyphide/issues/356)) ([6740f0c](https://github.com/Pkcarreno/glyphide/commit/6740f0cf19aed247e49faa021896bc10da3d167c))


### Performance Improvements

* **editor:** add sparse group projection, scalable VirtualList, auto-tail, and stress evals ([#346](https://github.com/Pkcarreno/glyphide/issues/346)) ([7d1fa70](https://github.com/Pkcarreno/glyphide/commit/7d1fa708f85f9c1458651603d2618844ae770c0e))
* **engines:** replace OutputRateLimiter with inline binary batching ([#339](https://github.com/Pkcarreno/glyphide/issues/339)) ([#344](https://github.com/Pkcarreno/glyphide/issues/344)) ([3a614dc](https://github.com/Pkcarreno/glyphide/commit/3a614dc014716d6520ed700a5173fc3111b4ea0a))

## [3.3.1](https://github.com/Pkcarreno/glyphide/compare/@glyphide/editor-v3.3.0...@glyphide/editor-v3.3.1) (2026-12-22)


### Bug Fixes

* **deps:** bump the all group across 1 directory with 12 updates ([#333](https://github.com/Pkcarreno/glyphide/issues/333)) ([b8ac538](https://github.com/Pkcarreno/glyphide/commit/b8ac5382e1ae41c73faa0b607b124f8893f7ebad))

## [3.3.0](https://github.com/Pkcarreno/glyphide/compare/@glyphide/editor-v3.2.0...@glyphide/editor-v3.3.0) (2026-12-16)


### Features

* **editor:** add performance evaluation pilot, E2E error gates, and fuzzing ([#322](https://github.com/Pkcarreno/glyphide/issues/322)) ([4f6c834](https://github.com/Pkcarreno/glyphide/commit/4f6c834294db544aac940c5d71276dbd48b4c22c))
* **orchestrator:** typed JSON-RPC contracts, single-pass Message Bus, and cooperative Abort ([#319](https://github.com/Pkcarreno/glyphide/issues/319)) ([5b13e6f](https://github.com/Pkcarreno/glyphide/commit/5b13e6f854e409de676aed94e03b71ad084c7aee))


### Bug Fixes

* **deps:** bump the all group with 14 updates ([#318](https://github.com/Pkcarreno/glyphide/issues/318)) ([241402e](https://github.com/Pkcarreno/glyphide/commit/241402e092b6174402a52461bd8c0dd385f3993a))
* **deps:** bump the all group with 7 updates ([#314](https://github.com/Pkcarreno/glyphide/issues/314)) ([836752c](https://github.com/Pkcarreno/glyphide/commit/836752c6b6b7218f794cee9b3af93a461e8f5945))
* **editor:** align Tabs keyboard navigation and SettingsModal orientation with WAI-ARIA ([#321](https://github.com/Pkcarreno/glyphide/issues/321)) ([be2a9cf](https://github.com/Pkcarreno/glyphide/commit/be2a9cf87a566363e0fbc3f9f917dacd33cc361d))
* **editor:** prevent header tooltips from intercepting clicks on controls underneath ([#328](https://github.com/Pkcarreno/glyphide/issues/328)) ([391b8d5](https://github.com/Pkcarreno/glyphide/commit/391b8d562fe44478d3c3f79a541d46b12a6de6e4))


### Performance Improvements

* **editor:** decouple URL persistence and eliminate redundant doc stringification ([#329](https://github.com/Pkcarreno/glyphide/issues/329)) ([375db40](https://github.com/Pkcarreno/glyphide/commit/375db4021cfd5cd8a473ee829e47dae199dc75cb))
* **quickjs-engine:** deduplicate QuickJS WASM variants and cut cold load latency ([#330](https://github.com/Pkcarreno/glyphide/issues/330)) ([4535732](https://github.com/Pkcarreno/glyphide/commit/4535732e54101c7d7421dfdde19eeff4c367b929))

## [3.2.0](https://github.com/Pkcarreno/glyphide/compare/@glyphide/editor-v3.1.3...@glyphide/editor-v3.2.0) (2026-12-01)


### Features

* **editor:** declarative WASM engine lifecycle with Loading and Errored boundaries ([#253](https://github.com/Pkcarreno/glyphide/issues/253)) ([a286e4a](https://github.com/Pkcarreno/glyphide/commit/a286e4a29f5082660c9fe5ea5e31e579c4e4a57b))
* **editor:** declarative WASM engine lifecycle with Loading and Errored boundaries ([#253](https://github.com/Pkcarreno/glyphide/issues/253)) ([70dd595](https://github.com/Pkcarreno/glyphide/commit/70dd595f6c2403c445eba25d7c7e0bdce2a1c7bb))
* **editor:** load CodeMirror languages with async memo ([#252](https://github.com/Pkcarreno/glyphide/issues/252)) ([0268d82](https://github.com/Pkcarreno/glyphide/commit/0268d82137c0087207e57015a110e6d9e5c4a03e))
* **editor:** load CodeMirror languages with async memo ([#252](https://github.com/Pkcarreno/glyphide/issues/252)) ([a36ef23](https://github.com/Pkcarreno/glyphide/commit/a36ef23bf7a27b9805667b2ada3db2bcb2c6603a))
* **editor:** transactional code execution workflow with action and optimistic UI ([#254](https://github.com/Pkcarreno/glyphide/issues/254)) ([d83767a](https://github.com/Pkcarreno/glyphide/commit/d83767a783d522a262973ecc5886937ab82dc975))
* **editor:** transactional code execution workflow with action and optimistic UI ([#254](https://github.com/Pkcarreno/glyphide/issues/254)) ([6557dcb](https://github.com/Pkcarreno/glyphide/commit/6557dcb6d24bcbd1de5b82c51690a59f52f81551))


### Bug Fixes

* **deps:** bump the all group across 1 directory with 11 updates ([9d94f2a](https://github.com/Pkcarreno/glyphide/commit/9d94f2a37b64b5aed1851ac3a84b972874281586))
* **deps:** bump the all group across 1 directory with 11 updates ([418c176](https://github.com/Pkcarreno/glyphide/commit/418c176fc07891cd88cfc9c84f86827621132e3c))
* **deps:** bump the all group across 1 directory with 13 updates ([466b07d](https://github.com/Pkcarreno/glyphide/commit/466b07d3ea0afe2bbfb3857c9063952cec0e330b))
* **deps:** bump the all group across 1 directory with 13 updates ([3192bd5](https://github.com/Pkcarreno/glyphide/commit/3192bd59496e3dde66a86f9c00f50b533be074a6))
* **deps:** bump the all group across 1 directory with 7 updates ([7c0f21f](https://github.com/Pkcarreno/glyphide/commit/7c0f21fb062a4475041be9a006889363628ccd39))
* **deps:** bump the all group across 1 directory with 7 updates ([8b8cb59](https://github.com/Pkcarreno/glyphide/commit/8b8cb5953e2fc5c6e3ffd3430d9467d0ca685a1b))
* **deps:** bump the all group with 12 updates ([#311](https://github.com/Pkcarreno/glyphide/issues/311)) ([0f47995](https://github.com/Pkcarreno/glyphide/commit/0f47995bfc63ad122532fe9c463c2b359a8fbeef))
* **deps:** bump the all group with 7 updates ([93ecac0](https://github.com/Pkcarreno/glyphide/commit/93ecac043bbbc208805a3576cf74c372f2bf68d3))
* **deps:** bump the all group with 7 updates ([e7abc6a](https://github.com/Pkcarreno/glyphide/commit/e7abc6abbd7c476c6ffb733d5973d467a8c855d7))
* **editor:** add keyed rows, reactive index, and cache pruning to VirtualList ([#291](https://github.com/Pkcarreno/glyphide/issues/291)) ([8ed3fd1](https://github.com/Pkcarreno/glyphide/commit/8ed3fd111da66e0924f7f062f1977639390a1ab6))
* **editor:** clean up timers on unmount in ShareModal and Toast ([#292](https://github.com/Pkcarreno/glyphide/issues/292)) ([39c0f36](https://github.com/Pkcarreno/glyphide/commit/39c0f36e9efc0a6df507f677a5dc3a85e69361b5)), closes [#269](https://github.com/Pkcarreno/glyphide/issues/269)
* **editor:** isolate Tabs disabled state per instance and track reactively ([#293](https://github.com/Pkcarreno/glyphide/issues/293)) ([916122c](https://github.com/Pkcarreno/glyphide/commit/916122c105f463ed6ecdc647831dbc52c609708e))
* **editor:** move offset and placement to Dropdown.Root and clean up rAF/refs ([#295](https://github.com/Pkcarreno/glyphide/issues/295)) ([24b8433](https://github.com/Pkcarreno/glyphide/commit/24b843374d6fcb66a51724903e316bd51ff0fc74))
* **editor:** sync CodeField with reactive resolvedTheme in SettingsModel ([70ee5c3](https://github.com/Pkcarreno/glyphide/commit/70ee5c3bbe3cd62ed41b90847d006cb63e782d49))
* **editor:** sync CodeField with reactive resolvedTheme in SettingsModel ([667066b](https://github.com/Pkcarreno/glyphide/commit/667066bbedbe1b9a20d4d4197f8667651175eef1))
* **editor:** update lucide icon imports to match renamed icons ([93c0958](https://github.com/Pkcarreno/glyphide/commit/93c09587fc7150a0475b4edd34e4b92f080ec565))

## [3.1.3](https://github.com/Pkcarreno/glyphide/compare/@glyphide/editor-v3.1.2...@glyphide/editor-v3.1.3) (2026-10-20)

### Bug Fixes

- **deps:** bump the all group with 7 updates ([8eebaf9](https://github.com/Pkcarreno/glyphide/commit/8eebaf978c62b4cc55c797a108a800df51a92066))
- **deps:** bump the all group with 7 updates ([9e3064d](https://github.com/Pkcarreno/glyphide/commit/9e3064dbac2ffdba8b3cd26d7181b7c796b4a042))

## [3.1.2](https://github.com/Pkcarreno/glyphide/compare/@glyphide/editor-v3.1.1...@glyphide/editor-v3.1.2) (2026-10-15)

### Bug Fixes

- **deps:** bump the all group with 10 updates ([8dc655d](https://github.com/Pkcarreno/glyphide/commit/8dc655d471638e33e87cd446cccd01403500dfd4))
- **deps:** bump the all group with 10 updates ([43c788b](https://github.com/Pkcarreno/glyphide/commit/43c788bea14b6758818ba16ca62679f57f289262))

## [3.1.1](https://github.com/Pkcarreno/glyphide/compare/@glyphide/editor-v3.1.0...@glyphide/editor-v3.1.1) (2026-10-07)

### Bug Fixes

- **deps:** bump the all group with 10 updates ([27176fe](https://github.com/Pkcarreno/glyphide/commit/27176fe9ebb12e4b4de99b44360c2aacaea56d5e))
- **deps:** bump the all group with 10 updates ([1288b41](https://github.com/Pkcarreno/glyphide/commit/1288b410ef9177929cd9a7f0c9c65519975550b1))
- **editor:** harden ConsoleTokenView object seam against malformed properties ([1778711](https://github.com/Pkcarreno/glyphide/commit/17787115496b0652ef741363da12976c22b44615))
- **editor:** harden ConsoleTokenView object seam against malformed properties ([b3bf140](https://github.com/Pkcarreno/glyphide/commit/b3bf1401e79e90d50a370911d4d32d8df7160ffb))

## [3.1.0](https://github.com/Pkcarreno/glyphide/compare/@glyphide/editor-v3.0.1...@glyphide/editor-v3.1.0) (2026-10-03)

### Features

- **editor:** improve mobile pwa reload button ux ([b3fd8f7](https://github.com/Pkcarreno/glyphide/commit/b3fd8f746b10d6b2e4574f05d0ebb5f38f71afed))
- **editor:** improve mobile pwa reload button ux ([a26349e](https://github.com/Pkcarreno/glyphide/commit/a26349ef15b46f20048fdd28aa520ad44a782122))
- **editor:** isolate omitted output metrics into reactive OutputModel stats ([c7cb6e8](https://github.com/Pkcarreno/glyphide/commit/c7cb6e8f0b22cedd20431da8a6af1b44f0dc3e3c))
- **editor:** optimize technical seo and crawler discovery assets ([d868899](https://github.com/Pkcarreno/glyphide/commit/d8688998a8d793e731beadaaa609b1cd72dc0ab9))
- **editor:** optimize technical seo and crawler discovery assets ([285b99b](https://github.com/Pkcarreno/glyphide/commit/285b99b4f087e1f9cfae2a13346bb73e2a4092a2))
- **editor:** render omitted log counter with breakdown tooltip in ConsolePane header ([da7c2a1](https://github.com/Pkcarreno/glyphide/commit/da7c2a179e6586edad172e34f50c192b6b5a0fc4))
- **engine,editor:** implement output rate limiting and console header dropped counter ([2791240](https://github.com/Pkcarreno/glyphide/commit/2791240fe22ff71ce276b54ea2b416ece0b35417))
- **engine:** add configurable output rate limiter defaulting to 5000 logs/sec ([0ec17a6](https://github.com/Pkcarreno/glyphide/commit/0ec17a6ee9c39995d9eee49ef6aea44ce30c758a))

### Bug Fixes

- **deps:** bump the all group across 1 directory with 17 updates ([c7df9bd](https://github.com/Pkcarreno/glyphide/commit/c7df9bdbea6ea364a2457797efdc1bb90def222e))
- **deps:** bump the all group across 1 directory with 17 updates ([51b5a4d](https://github.com/Pkcarreno/glyphide/commit/51b5a4dbbf8467899cddbe1451c4a1ee1526ae49))
- **deps:** bump the all group with 10 updates ([37e89a0](https://github.com/Pkcarreno/glyphide/commit/37e89a033858fcffd6af1e9cd8a034dc71e1bc77))
- **deps:** bump the all group with 10 updates ([73852f6](https://github.com/Pkcarreno/glyphide/commit/73852f607c235fff4688aef5feb78ee40ed8f909))
- **deps:** bump the all group with 10 updates ([19af526](https://github.com/Pkcarreno/glyphide/commit/19af52656d7e53fec65f51fdef489b09084d0197))
- **deps:** bump the all group with 10 updates ([106b85e](https://github.com/Pkcarreno/glyphide/commit/106b85ec6601923a81f18c72de9b3216d9cfcf6b))
- **deps:** bump the all group with 7 updates ([c36f54e](https://github.com/Pkcarreno/glyphide/commit/c36f54eef3127a60ae23dc18bdbbd5a99f545e63))
- **deps:** bump the all group with 7 updates ([89e7cbe](https://github.com/Pkcarreno/glyphide/commit/89e7cbe848d4632dda3757e61c420e38ba537371))
- **deps:** bump the all group with 7 updates ([19885cb](https://github.com/Pkcarreno/glyphide/commit/19885cbf4612e2855692096116e29f7bc9ef7628))
- **deps:** bump the all group with 7 updates ([51ddcbf](https://github.com/Pkcarreno/glyphide/commit/51ddcbf27165ddb426c4e6386ac6a611d54e62f6))
- **deps:** bump the all group with 8 updates ([97a3ae1](https://github.com/Pkcarreno/glyphide/commit/97a3ae1e3766d311b14042345bedca0254cf7041))
- **deps:** bump the all group with 8 updates ([4ff0543](https://github.com/Pkcarreno/glyphide/commit/4ff0543b290d34d4af1d7b3aaefd2053c94ef0ed))
- **editor:** terminate previous engine when switching execution engine ([d70a339](https://github.com/Pkcarreno/glyphide/commit/d70a3396279c6620be15856515e978b93f773441))
- **editor:** terminate previous engine when switching execution engine ([498fc3b](https://github.com/Pkcarreno/glyphide/commit/498fc3b48b5b678831fc51660b0f7315ce722dc7))
- **editor:** update lucide icon imports and dedupe lezer dependencies ([0189d19](https://github.com/Pkcarreno/glyphide/commit/0189d1944eb426d4a84862db3749e0a365942912))
- **editor:** wrap headless core and engine effect in reactive roots ([374979b](https://github.com/Pkcarreno/glyphide/commit/374979b2e5430b1f12d09832e3e162c662336d62))

### Performance Improvements

- **editor:** migrate test environment from jsdom to happy-dom ([c771bd2](https://github.com/Pkcarreno/glyphide/commit/c771bd23cfeef0102a82cbb3b79f44492d283198))
- **editor:** migrate test environment to happy-dom and scope reactive roots ([e70edbd](https://github.com/Pkcarreno/glyphide/commit/e70edbde02676343803d473774400e57c1b45c88))

## [3.0.1](https://github.com/Pkcarreno/glyphide/compare/@glyphide/editor-v3.0.0...@glyphide/editor-v3.0.1) (2026-08-01)

### Bug Fixes

- **deps:** bump the all group across 1 directory with 15 updates ([4b8dc82](https://github.com/Pkcarreno/glyphide/commit/4b8dc82d74a7132b55f2b790b91bc5ec034a5e2a))
- **deps:** bump the all group across 1 directory with 15 updates ([1c64d40](https://github.com/Pkcarreno/glyphide/commit/1c64d401ca5ae1940daf827e05d50397b2f1ac8d))
- **editor:** add missing ::selection styles ([a393123](https://github.com/Pkcarreno/glyphide/commit/a39312337ffadeb4f5f0e66f7a1bb998c72c94cd))
- **editor:** add safe-area container for mobile viewport ([0b501e9](https://github.com/Pkcarreno/glyphide/commit/0b501e9340a8c203391afcba907370902b66e124))
- **editor:** improve header menu button affordance with Button component and chevron icon ([70b9c95](https://github.com/Pkcarreno/glyphide/commit/70b9c954652c7cf8836c9397dc32241126f599b1))
- **editor:** remove .focus-ring utility and inline focus classes ([17e956d](https://github.com/Pkcarreno/glyphide/commit/17e956d03d543eb21d46537602880dcb0ee65d9d))
- **editor:** replace custom class property for a tailwind standard one ([08929c5](https://github.com/Pkcarreno/glyphide/commit/08929c53092cba2972535f2f509129b1b9fd5a46))
- **editor:** set default text align in ExpandableNode button to left ([81d75d0](https://github.com/Pkcarreno/glyphide/commit/81d75d0471e0c0e1732494cfc100eb29ecb82e6c))
- **editor:** show real app info in Header dropdown instead of placeholder ([2e650c9](https://github.com/Pkcarreno/glyphide/commit/2e650c993f6a8a1fb2848f1a9b95913c01484d79))
- prevent flaky cancelAnimationFrame TypeError in CI tests ([5f64f6f](https://github.com/Pkcarreno/glyphide/commit/5f64f6fb691134d702d279b18994dddaca14290a))
- prevent flaky cancelAnimationFrame TypeError in CI tests ([3954235](https://github.com/Pkcarreno/glyphide/commit/39542359d7adcb19b5fecb69593fa3505ed6fb56))

## [3.0.0](https://github.com/Pkcarreno/glyphide/compare/v2.3.0...v3.0.0) (2026-07-27)

### ⚠ BREAKING CHANGES

- The application's URL structure and data encoding format have been completely redesigned.

### Features

- complete architectural rewrite ([e131644](https://github.com/Pkcarreno/glyphide/commit/e1316441db08036a314849548b1516d721dee35b))
- **demo:** build minimal demo interface por engine execution ([8e94e18](https://github.com/Pkcarreno/glyphide/commit/8e94e1875aee9fc42a27e4b990ed08121cf37b01))
- **editor:** add compound popover and compactNumberInput primitives ([62e61cf](https://github.com/Pkcarreno/glyphide/commit/62e61cf7e1af2eafba95fb722d58bb4ed60f09f0))
- **editor:** add DropdownPrimitive compound component ([0c5b971](https://github.com/Pkcarreno/glyphide/commit/0c5b97188c2a36a7bf3b8d04e06dd6f1c3d9e8be))
- **editor:** add file load/download as URL sharing backup ([0af7e14](https://github.com/Pkcarreno/glyphide/commit/0af7e1484d06a0f532f5cc7a3b9df3df48f69809))
- **editor:** add granular reset buttons to settings modal ([c12b0a0](https://github.com/Pkcarreno/glyphide/commit/c12b0a0c13102904c7a1a1202ddddd022d870450))
- **editor:** add Input primitive component ([f2ebe17](https://github.com/Pkcarreno/glyphide/commit/f2ebe17e821fbc1d8083a91a2a580848a0d3ab4a))
- **editor:** add per-engine default code snippets with settings toggle ([eabc1f1](https://github.com/Pkcarreno/glyphide/commit/eabc1f17594e1d9fec3d8b23aad4d65c5f5012c5))
- **editor:** add project rename modal ([2336ff3](https://github.com/Pkcarreno/glyphide/commit/2336ff3df073eb25241c8d899fdac509618884cc))
- **editor:** add PWA support with offline capability ([e691d18](https://github.com/Pkcarreno/glyphide/commit/e691d18dd93d06ce933d5d1bbb9b3e11ff9dce4a))
- **editor:** add read-only mode to CodeField ([cc303fb](https://github.com/Pkcarreno/glyphide/commit/cc303fb3bfc564217011e614cb54b87fcc23c4cb))
- **editor:** add ready-state gating to EngineSettingsModal ([b473f84](https://github.com/Pkcarreno/glyphide/commit/b473f84bb9f2bcf2f7fa09c7a8741b6e6a86497c))
- **editor:** add SEO, social sharing, and PWA baseline ([ab5924b](https://github.com/Pkcarreno/glyphide/commit/ab5924bb80852d0172fa7e64af5c2076e27c5f4c))
- **editor:** add share modal overlay with link and iframe options ([914b1f1](https://github.com/Pkcarreno/glyphide/commit/914b1f1b4ccd8f1ace4cfca6e1e530fa192be019))
- **editor:** add StepperInput and InputGroup components ([ef96254](https://github.com/Pkcarreno/glyphide/commit/ef96254e0eea068a37319785593505cacba63370))
- **editor:** add structured output rendering to ConsolePane ([d014632](https://github.com/Pkcarreno/glyphide/commit/d0146322af9ac0d94bcfd10000a6554be6c5e1f9))
- **editor:** add Tabs primitive component and integrate in SettingsModal ([c34eed0](https://github.com/Pkcarreno/glyphide/commit/c34eed0e4f62a1144f3d452fe98187ff5f8d31df))
- **editor:** add transparent URL migration for legacy v1/v2 links ([a55e9eb](https://github.com/Pkcarreno/glyphide/commit/a55e9eb7834381ca747e6b13c6e9594cc9634d58))
- **editor:** add trust mode for shared code from URL ([8c942ea](https://github.com/Pkcarreno/glyphide/commit/8c942ea7e5c2852caee7d2faab347accf4817f66))
- **editor:** add word wrap toggle support to code editor ([d5d42ed](https://github.com/Pkcarreno/glyphide/commit/d5d42eddfeae365279f4603f635b2a5f997b21dd))
- **editor:** display execution stale indicator in status bar ([98c9e5c](https://github.com/Pkcarreno/glyphide/commit/98c9e5c19a85e2d0132706c13dc97759a1ee4d62))
- **editor:** enable dynamic engine parameter configuration via registry ([8762373](https://github.com/Pkcarreno/glyphide/commit/87623732736acb8feef8791078e9b5115a3273b9))
- **editor:** enhance console rendering for complex AST tokens ([c090702](https://github.com/Pkcarreno/glyphide/commit/c090702ede362cb321fac991a3b4d8dc664e0e7c))
- **editor:** implement autorun debouncing and execution stale tracking ([780440f](https://github.com/Pkcarreno/glyphide/commit/780440f5ddcfdb4101bf1001ac3edcecee4b6ec3))
- **editor:** implement base UI layout and design system primitives ([d867158](https://github.com/Pkcarreno/glyphide/commit/d86715803e6ebfa13279a01cde78efbdd685696d))
- **editor:** implement cmdk-like command menu and engine selector ([20b57b5](https://github.com/Pkcarreno/glyphide/commit/20b57b534b0b5ab791d8cb7b3dbb0f5b44799b63))
- **editor:** implement CodeField component with CodeMirror ([d2a34aa](https://github.com/Pkcarreno/glyphide/commit/d2a34aadabad9946b221a5a228e8ed4f8b6cf80d))
- **editor:** implement EditorCore business logic and models ([a43e82d](https://github.com/Pkcarreno/glyphide/commit/a43e82d9d5a836bfbe2096ebd82709e863d00241))
- **editor:** implement engine output formatters and fix cross-engine output ([eced3f3](https://github.com/Pkcarreno/glyphide/commit/eced3f3b32ecf394e9dbd2404797a83a99d974f3))
- **editor:** implement engine settings popover ([ecdc20e](https://github.com/Pkcarreno/glyphide/commit/ecdc20e826eadf769911a364b903d6453b9ad6fe))
- **editor:** implement ephemeral toast notification system ([106d58e](https://github.com/Pkcarreno/glyphide/commit/106d58e3d3520d39133ec0c95001ecbfaf2318bf))
- **editor:** implement FileDrop primitive with drag-and-drop support ([cb6c589](https://github.com/Pkcarreno/glyphide/commit/cb6c5890f0c90bac98c2dfc007be361fce33dc53))
- **editor:** implement hybrid Mayu/Ayu color palette with brand accent ([558d8c0](https://github.com/Pkcarreno/glyphide/commit/558d8c045408012a7fd1d82b18b8fb28f86420ea))
- **editor:** implement interactive expansion for console tokens ([9d88932](https://github.com/Pkcarreno/glyphide/commit/9d88932472867c832457d280f993664add776770))
- **editor:** implement recursive rendering for console groups ([55a362e](https://github.com/Pkcarreno/glyphide/commit/55a362ec2c4c3d64f86432c23fea34af613c3276))
- **editor:** implement robust UI mapping for extended console methods ([3f226f1](https://github.com/Pkcarreno/glyphide/commit/3f226f176f6b5c221b5a176991b6a7106bda3814))
- **editor:** implement scalable and dynamic typography ([15d8218](https://github.com/Pkcarreno/glyphide/commit/15d82180a386e7596bebfcebc51fe23174cc58b7))
- **editor:** implement scalable overlay architecture ([7ed6513](https://github.com/Pkcarreno/glyphide/commit/7ed6513ccc4f1360e1df3e260b0279924b857c13))
- **editor:** implement table and debug rendering in console pane ([f1d07aa](https://github.com/Pkcarreno/glyphide/commit/f1d07aa476e46a3e2400e0e3d7b0cf172dc77222))
- **editor:** implement VirtualList for high-performance ConsolePane rendering ([e62c349](https://github.com/Pkcarreno/glyphide/commit/e62c34924ba0d25640886dbe8d205b0fab3e0ef8))
- **editor:** improve SettingsModal layout and spacing ([b8ad962](https://github.com/Pkcarreno/glyphide/commit/b8ad962c935263ee6badc0336a40ee48e9afdcdc))
- **editor:** inline Logo SVG as LogoSquare component ([aab8dc1](https://github.com/Pkcarreno/glyphide/commit/aab8dc1fe2b48a9437cedb31a6fd03fb4095935d))
- **editor:** integrate micropython engine into editor ([f6ef036](https://github.com/Pkcarreno/glyphide/commit/f6ef0361fbb44319ed4fb06680e6a20907f4622c))
- **editor:** introduce accesible Select atom primitive ([baf57fd](https://github.com/Pkcarreno/glyphide/commit/baf57fd454d11e2cc27641a248366819baecf44f))
- **editor:** scaffold SolidJS SPA package with Vite, Tailwind and vitest ([e0211b8](https://github.com/Pkcarreno/glyphide/commit/e0211b8acc5492ed76204ad2dfcfd25f819025aa))
- **editor:** sync document title and header with project display name ([3e440d7](https://github.com/Pkcarreno/glyphide/commit/3e440d7fca34231411d0cbe38f452f7ada7acca3))
- **editor:** track and display cursor and text selection length and lines ([bcbc9cd](https://github.com/Pkcarreno/glyphide/commit/bcbc9cd9bd55b96dbb619da7a142d21039771308))
- **editor:** wire ui components to dynamic engine state ([d3279f9](https://github.com/Pkcarreno/glyphide/commit/d3279f9b4ffec9eb14cb82e933106c483492e646))
- implement stringifyToken renderer to support structured console output ([7236bf6](https://github.com/Pkcarreno/glyphide/commit/7236bf6f16735e6d6ec9d24dd5aa9b6cd533f3de))
- implement structured console output serialization ([8e2d210](https://github.com/Pkcarreno/glyphide/commit/8e2d2106115353a29378beee4315e87edc0c85d3))
- integrate knip into validation pipeline ([116845c](https://github.com/Pkcarreno/glyphide/commit/116845ceda14c3fe0c7ed51bd00e7ee8eebe456c))
- **micropython-engine:** add synchronous HTTP client support ([0280044](https://github.com/Pkcarreno/glyphide/commit/028004435bce4683e9bf0ede409aab9b2403de27))
- **micropython-engine:** implement micropython execution engine ([a84ac95](https://github.com/Pkcarreno/glyphide/commit/a84ac95d85ca8f170e0819a343a48d4272eb0632))
- **orchestrator:** implement engine orchestrator and message bus ([53f073f](https://github.com/Pkcarreno/glyphide/commit/53f073f91c2cc5aaf94639d43dc7acb9e319cb29))
- **protocol:** add asynchronous input request flow to engine rpc ([3255cf2](https://github.com/Pkcarreno/glyphide/commit/3255cf2b5580505b5dabdb1d539ff7cf6e8091f0))
- **quickjs-engine:** add support for console grouping methods ([c3abcc6](https://github.com/Pkcarreno/glyphide/commit/c3abcc6b7c1207607eceb8da393304926577cb99))
- **quickjs-engine:** expand AST builder to support debug and table ([74cadad](https://github.com/Pkcarreno/glyphide/commit/74cadad430ecf2f8e4b842dd4aae2b143c4a8505))
- **quickjs-engine:** expand AST serialization to support complex native objects ([f7c7f73](https://github.com/Pkcarreno/glyphide/commit/f7c7f7339c04c9ea03c1696aca440ffbc45f8008))
- **quickjs-engine:** implement extended console methods and serialization ([d8dad97](https://github.com/Pkcarreno/glyphide/commit/d8dad9770f5d3a55121d869e4c3129af44dcf25c))
- **quickjs:** implement webassembly quickjs engine adapter ([ff5e934](https://github.com/Pkcarreno/glyphide/commit/ff5e934d54043abef5d68cbdb13be8e99d4ec807))
- **rpc:** formalize init handshake and capability negotiation ([6c09394](https://github.com/Pkcarreno/glyphide/commit/6c093940f2bb0a4f931cfd849c3d616e532015a6))
- **rpc:** introduce json-rpc 2.0 protocol definitions ([54bd257](https://github.com/Pkcarreno/glyphide/commit/54bd2571ac99197ceab1e871a0287e24813ef55f))

### Bug Fixes

- **build:** add orchestrator to devDependencies for turborepo topological sort ([47ee2b8](https://github.com/Pkcarreno/glyphide/commit/47ee2b8e593a5a4e933fc5acf5b756c58817bcf8))
- **demo-web:** remove top-level-await plugin ([37baddd](https://github.com/Pkcarreno/glyphide/commit/37badddf071c1b3092d5a38e5248600b089ad7d1))
- **editor:** align test RAF mock with browser async semantics ([22cd158](https://github.com/Pkcarreno/glyphide/commit/22cd158ccc7e7c08148423120e10eb43acf1686c))
- **editor:** bind global keyboard shortcuts in capture phase ([4c068ae](https://github.com/Pkcarreno/glyphide/commit/4c068ae49320fe36556ae71ef0131409562b0af7))
- **editor:** bind select value as property to reflect correct state ([d65221e](https://github.com/Pkcarreno/glyphide/commit/d65221ebd9ee786c074932b9f357caa99f6989cf))
- **editor:** correct SettingsModal tab layout and add missing autoRunDelay ([b0bafd3](https://github.com/Pkcarreno/glyphide/commit/b0bafd361c9037b8e2e2ce15c2b551a39963e1b3))
- **editor:** disable copy controls when URL exceeds share limit ([8e42f70](https://github.com/Pkcarreno/glyphide/commit/8e42f70bb6b53915ff0ce63b7c89d8529df1acc8))
- **editor:** dropdown group vertical padding ([9a41942](https://github.com/Pkcarreno/glyphide/commit/9a41942b98e20fc2cf60d9ac209d1fd6ede002df))
- **editor:** dropdown separator set border color to none ([3062bc6](https://github.com/Pkcarreno/glyphide/commit/3062bc64e0b4700627b20c842f01128d3f82ad3a))
- **editor:** enforce typography system consistency across UI shell ([c94a5e4](https://github.com/Pkcarreno/glyphide/commit/c94a5e4df6b8b7fcc91eeb59987309c5c08adce0))
- **editor:** force full width expansion through all container layers ([31267aa](https://github.com/Pkcarreno/glyphide/commit/31267aa8ff4078bb3a9b1a73059c26e75f742bec))
- **editor:** implement conditional URL persistence to prevent feedback loop ([68e085f](https://github.com/Pkcarreno/glyphide/commit/68e085f26321df5d3358d5d37e9ffe4ab011a4f4))
- **editor:** make ExpandableNode chevron rotate via button group ([7d4e1f0](https://github.com/Pkcarreno/glyphide/commit/7d4e1f04c31a0198fadd5ccbbeb112a8ae7588c8))
- **editor:** make PWA update button visually prominent and self-explanatory ([3b1bd77](https://github.com/Pkcarreno/glyphide/commit/3b1bd77f213cddfd2652c15c069d00b2af37c9e3))
- **editor:** move header & statusbar controls into project dropdown on mobile ([f6952a0](https://github.com/Pkcarreno/glyphide/commit/f6952a089507b5b1933416063ba37a93de612c1f))
- **editor:** move Update App button to dropdown on mobile ([54b1931](https://github.com/Pkcarreno/glyphide/commit/54b1931ca8de315590cf6b6255e92670e605f9da))
- **editor:** prevent auto-run execution on engine switch ([5fd4644](https://github.com/Pkcarreno/glyphide/commit/5fd46446b4942545fec246882be70bfae6fe907b))
- **editor:** prevent console items vertical collapse ([71952f3](https://github.com/Pkcarreno/glyphide/commit/71952f367dce9e7ca07a8d9e08f4008e0b1890e4))
- **editor:** prevent file load from bypassing trust gate ([31bd5ab](https://github.com/Pkcarreno/glyphide/commit/31bd5ab06b152f12a3888b730b329f20528dbeac))
- **editor:** prevent white background flash and correct overscroll color ([0e3880b](https://github.com/Pkcarreno/glyphide/commit/0e3880bb9d1757b24583e36e09acdd3fcda4878d))
- **editor:** reduce top padding and remove top border in settings content ([df20ea8](https://github.com/Pkcarreno/glyphide/commit/df20ea8db9ff29b53b9973e7bbbe7875af96d455))
- **editor:** resolve codemirror blank text rendering on scroll ([e70ad68](https://github.com/Pkcarreno/glyphide/commit/e70ad681c8734ac1c6073b27bb6f30245682e479))
- **editor:** resolve lucide-solid barrel import to prevent full bundle load ([725ba83](https://github.com/Pkcarreno/glyphide/commit/725ba83918a8476f26d1a165d23a614dd5706d6a))
- **editor:** resolve text contrast issue in search panel inputs ([f3adac0](https://github.com/Pkcarreno/glyphide/commit/f3adac00473b4990380315cdf856aecd953c7c1e))
- **editor:** responsive SettingsModal close button ([c1cb9ee](https://github.com/Pkcarreno/glyphide/commit/c1cb9ee80e06876f8f85063c22d4a311683293d6))
- **editor:** tweak PWA manifest parameters ([2d27808](https://github.com/Pkcarreno/glyphide/commit/2d278083976fd62085f456729ac7a7494606b40b))
- **editor:** update default ui font size and enable auto-run ([bcd2265](https://github.com/Pkcarreno/glyphide/commit/bcd22650b1baff1f99da13043fe4738af63157fa))
- **editor:** update theme dynamically when Browser color scheme changes ([9f8bcaf](https://github.com/Pkcarreno/glyphide/commit/9f8bcafe919d711c283fcc5a4b63ff252c78b05f))
- enforce engine interruption on timeout and resolve restart loops ([6cc7b8a](https://github.com/Pkcarreno/glyphide/commit/6cc7b8a28633459fc89c36a4ea233bc8e8e0d4be))
- **engine:** resolve execution interruption leaks and state reset ([eee2413](https://github.com/Pkcarreno/glyphide/commit/eee24139e4feb06eb52867ef4cf101580aa6b2ff))
- lint files from biome update ([f846f04](https://github.com/Pkcarreno/glyphide/commit/f846f043325dc8d0a5625eb991ccc42651c05ed6))
- **micropython-engine:** fix engine reset failure on repeated execution ([3b8a371](https://github.com/Pkcarreno/glyphide/commit/3b8a37167291bb5c5b1d80844a355108fb6b0fd7))
- **micropython-engine:** resolve memory leaks and implement proper execution resets ([206e773](https://github.com/Pkcarreno/glyphide/commit/206e773af8ff768c848a29f57d264543f28abc70))
- **mock-engine:** add create worker function ([737973c](https://github.com/Pkcarreno/glyphide/commit/737973cbd01fafc0b76be141b79e61ed1493529f))
- **orchestrator:** force terminate freezing worker on interrupt and respawn ([bf24e16](https://github.com/Pkcarreno/glyphide/commit/bf24e160039b654c09f7d797076081ed5def08e6))
- **quickjs-engine:** lint issues ([57a8b7b](https://github.com/Pkcarreno/glyphide/commit/57a8b7b746945c578a22be96e27e8edad851017f))
- **quickjs-engine:** prevent lifetime not alife crash on Promise dump ([eea9139](https://github.com/Pkcarreno/glyphide/commit/eea9139cc546ba31242558d8ffcaa068f5e456b1))
- **quickjs-engine:** proxy fetch RequestInit arguments to native engine ([5f40f3c](https://github.com/Pkcarreno/glyphide/commit/5f40f3cd0a8859408f33fc07e2e070821ebf1632))
- redundant ignore file on knip ([a0f068f](https://github.com/Pkcarreno/glyphide/commit/a0f068f5eabe8d6c574a2021dd49598b30f7fb74))
- resolve ultracite linter rules across workspace ([1f7521e](https://github.com/Pkcarreno/glyphide/commit/1f7521e679358d5d35254713a384203115308244))
- **workspace:** migrate tsc command to typecheck ([c71464c](https://github.com/Pkcarreno/glyphide/commit/c71464ccb8b846fb133c41327e5cae6092c2ccf0))

## [2.3.0](https://github.com/Pkcarreno/glyphide/compare/v2.2.4...v2.3.0) (2026-03-31)

### Features

- add ultracite and use biome as formatter ([fa418ea](https://github.com/Pkcarreno/glyphide/commit/fa418ea29f2f3b8ff11f11abf3bb09ad9e10d165))
- migrate from husky to lefthook ([2dc3853](https://github.com/Pkcarreno/glyphide/commit/2dc3853048740301087fb300e5d820fbbf283d47))

### Bug Fixes

- **app:** improve astro config ([bd35658](https://github.com/Pkcarreno/glyphide/commit/bd3565877eab4928ad4660af3f5eed33134154ac))
- **app:** type inference issue ([2e2b0fb](https://github.com/Pkcarreno/glyphide/commit/2e2b0fb7b94e74219a2e41a61c19baa71230220d))
- **app:** typecheck issues ([8c03008](https://github.com/Pkcarreno/glyphide/commit/8c03008ced5333bf167258f91ddaccf81311626a))
- lefthook workflow on pre push ([d154cb3](https://github.com/Pkcarreno/glyphide/commit/d154cb36fb44248630eb005f029259411e68ca90))
- lefthook workflow post merge ([cdb53d8](https://github.com/Pkcarreno/glyphide/commit/cdb53d82643a4f713fa4835cf3a37ace31cb2df0))
- lint ([1a3f81b](https://github.com/Pkcarreno/glyphide/commit/1a3f81b22f6d2e01d1761fa34337a024d163b660))
- only run astro check on pnpm check ([0f6a6f1](https://github.com/Pkcarreno/glyphide/commit/0f6a6f13290e2b02ab08aa48afe6694e69fecbd0))
- **quickjs:** include url polyfill ([cb0cf87](https://github.com/Pkcarreno/glyphide/commit/cb0cf87b599c88d3e422e2436ce9906e3c277aa7))
- update tsconfig per package ([ca82dc8](https://github.com/Pkcarreno/glyphide/commit/ca82dc89375beb3b4c89ee6f6209addb4cab1bd6))

## [2.2.4](https://github.com/Pkcarreno/glyphide/compare/v2.2.3...v2.2.4) (2026-01-31)

### Bug Fixes

- **deps:** bump the all group across 1 directory with 33 updates ([60bb8f5](https://github.com/Pkcarreno/glyphide/commit/60bb8f552d28173e02c0f73deb0134a9d86d7052))
- lint and tsc issues & migrate resizable to v4 apis ([6f42fbc](https://github.com/Pkcarreno/glyphide/commit/6f42fbc29a5b4c2ec5fa669bf0929c307c0e3e98))

## [2.2.3](https://github.com/Pkcarreno/glyphide/compare/v2.2.2...v2.2.3) (2025-11-23)

### Bug Fixes

- add buffer and events polyfills ([dd7f1fd](https://github.com/Pkcarreno/glyphide/commit/dd7f1fd2fc799faf67b99ede028ba4a603f132bc))
- add tailwind directives to biome ([f2eaf85](https://github.com/Pkcarreno/glyphide/commit/f2eaf85b4b59cba525eb97a01fa44ec61ef8520f))
- codemirror packages issues ([4f9f766](https://github.com/Pkcarreno/glyphide/commit/4f9f76646168bcd6e5818144960b2a0e64eb094e))
- **deps:** bump the all group across 1 directory with 37 updates ([e80b215](https://github.com/Pkcarreno/glyphide/commit/e80b215ce1e7d29025e9733ac08c49a85f386df7))

## [2.2.2](https://github.com/Pkcarreno/glyphide/compare/v2.2.1...v2.2.2) (2025-09-17)

### Bug Fixes

- **deps:** bump the all group with 9 updates ([28363d5](https://github.com/Pkcarreno/glyphide/commit/28363d5173d4c38a5b3edd561816f8819d87ddf6))
- **deps:** bump the all group with 9 updates ([9c1d9a8](https://github.com/Pkcarreno/glyphide/commit/9c1d9a815d461b7f168dd0bf8cce1d9060dbfded))

## [2.2.1](https://github.com/Pkcarreno/glyphide/compare/v2.2.0...v2.2.1) (2025-09-10)

### Bug Fixes

- **deps:** bump the all group with 16 updates ([4b651d5](https://github.com/Pkcarreno/glyphide/commit/4b651d5e9d93a8ef3ba1323d720265fcc47bd33d))

## [2.2.0](https://github.com/Pkcarreno/glyphide/compare/v2.1.3...v2.2.0) (2025-09-03)

### Features

- **app:** improve UX of share button ([fddbb11](https://github.com/Pkcarreno/glyphide/commit/fddbb114236c8407e37f74f34e2ec4d122b10869))
- **app:** move untrusted button in mobile view near to thumb area ([0b37243](https://github.com/Pkcarreno/glyphide/commit/0b372438bb3f73594aa9b6ba66b3b08de081bde5))

### Bug Fixes

- add separator component ([77d307c](https://github.com/Pkcarreno/glyphide/commit/77d307ccf2647265554934f7c435cba3ced09ed9))
- align menu content ([0a8436f](https://github.com/Pkcarreno/glyphide/commit/0a8436f69347572bf40d2eb6d26bee45ec6c0948))
- **app:** remove unused dep ([f4faa00](https://github.com/Pkcarreno/glyphide/commit/f4faa009844a132ff31bfaf7cf5bb53e0ab41741))
- improve menu button UI ([ff1f1e5](https://github.com/Pkcarreno/glyphide/commit/ff1f1e5dce57392342496c8c01c4dceeebf1f77e))
- improve title margins ([15c4909](https://github.com/Pkcarreno/glyphide/commit/15c490909de2359752180a2075523be83ba0d549))
- improve UI styles ([5bee724](https://github.com/Pkcarreno/glyphide/commit/5bee7244cc3bac6f3a3b988837bf9873f07b46fb))
- remove unused file ([b73a510](https://github.com/Pkcarreno/glyphide/commit/b73a510f9be45f25dc1820afc0a9d4ad0c163b6b))
- removed unused imports ([e66dbb6](https://github.com/Pkcarreno/glyphide/commit/e66dbb6dbd29aa95481b00080eb066c0807740d2))

## [2.1.3](https://github.com/Pkcarreno/glyphide/compare/v2.1.2...v2.1.3) (2025-08-26)

### Bug Fixes

- **deps:** bump the all group with 8 updates ([3ac2bda](https://github.com/Pkcarreno/glyphide/commit/3ac2bda8e3955fadc4c0917ef99f7946f69d5049))

## [2.1.2](https://github.com/Pkcarreno/glyphide/compare/v2.1.1...v2.1.2) (2025-08-22)

### Bug Fixes

- **deps:** bump the all group across 1 directory with 12 updates ([aafc1fc](https://github.com/Pkcarreno/glyphide/commit/aafc1fc5efe34d34b99220a09916c92aba153e62))

## [2.1.1](https://github.com/Pkcarreno/glyphide/compare/v2.1.0...v2.1.1) (2025-08-22)

### Bug Fixes

- **app:** accesibility issue ([f6e260b](https://github.com/Pkcarreno/glyphide/commit/f6e260bb68412bae949d6531ab2034add18fad08))
- **app:** add id to log entries ([756ae2f](https://github.com/Pkcarreno/glyphide/commit/756ae2fc2cdd33df828b5ff70a7e81667cb65920))
- **app:** visuals of buttons in output drawer (mobile) ([92d12dc](https://github.com/Pkcarreno/glyphide/commit/92d12dc5d5c49b74c8c58156826edc75d903d676))

## [2.1.0](https://github.com/Pkcarreno/glyphide/compare/v2.0.6...v2.1.0) (2025-08-20)

### Features

- **app:** empty message on output panel ([2b7b95b](https://github.com/Pkcarreno/glyphide/commit/2b7b95bcdc843fded393347986fab83cc32b6eb4))
- **app:** improve UI/UX of untrusted mode dialog ([f9186fd](https://github.com/Pkcarreno/glyphide/commit/f9186fd6057603de343dc674109554a57bd092dc))
- **app:** new 'open in app' button for embeded variant ([c5c5ea4](https://github.com/Pkcarreno/glyphide/commit/c5c5ea45063e220e5244b78012ffe39963ab9c18))
- improve UI of actions bar ([7bd9895](https://github.com/Pkcarreno/glyphide/commit/7bd9895597c492e8ca230123833e5caff2b03332))
- **knip:** add knip to CI/CD workflow ([4348ef1](https://github.com/Pkcarreno/glyphide/commit/4348ef1909fbe6ad10ac78ec518b5f096c186b77))

### Bug Fixes

- add vite to quickjs package ([2d92841](https://github.com/Pkcarreno/glyphide/commit/2d928414a4b6811745ce27de2b34b2664732eb94))
- **app:** added aria label to text editor ([b3dcb3d](https://github.com/Pkcarreno/glyphide/commit/b3dcb3dbbdfa3129e3ca969ce6ea0c2da1c7a976))
- **app:** added buttons accesible names ([e2d055c](https://github.com/Pkcarreno/glyphide/commit/e2d055c62c1e8440dab0898ccc90731fdb275942))
- **app:** ignore biome unknown rules in css files temporaly ([8b77b7e](https://github.com/Pkcarreno/glyphide/commit/8b77b7eb64cf7efacbfe75678eae420dbbead116))
- **app:** js-base64 as normal dependency ([151cee6](https://github.com/Pkcarreno/glyphide/commit/151cee66f07b93f74fb0903b71b72a608a5fab67))
- **app:** mobile height in migration page ([b9486c9](https://github.com/Pkcarreno/glyphide/commit/b9486c995e0cc234d991195923a7948fafccea76))
- **app:** remove some biome suppression comment ([ee5e411](https://github.com/Pkcarreno/glyphide/commit/ee5e4115fb0a621936ad686061437d86ffed497b))
- **app:** remove unused icon ([c4fa3a3](https://github.com/Pkcarreno/glyphide/commit/c4fa3a31077355fee5f65e76ad632c7bf7b9ecc0))
- **app:** replace lodash with es-toolkit ([c4420c0](https://github.com/Pkcarreno/glyphide/commit/c4420c035f52bd79c85e2734c487590c97195aee))
- **app:** type issue with serviceworkeraction ([0d0c9da](https://github.com/Pkcarreno/glyphide/commit/0d0c9daa51013baafb933375e034bf7007852552))
- **knip:** config ([8f3b118](https://github.com/Pkcarreno/glyphide/commit/8f3b118f70b55078a2500abf4e747c11b22b4420))
- **quickjs:** error log message ([692dcc4](https://github.com/Pkcarreno/glyphide/commit/692dcc42ff9078c5a9f6aa238f3ad55e0466a811))
- update deps ([87f9237](https://github.com/Pkcarreno/glyphide/commit/87f923791efe243983ed4e378e1459cd36bab385))

## [2.0.6](https://github.com/Pkcarreno/glyphide/compare/v2.0.5...v2.0.6) (2025-07-04)

### Bug Fixes

- **app:** background color on new outputs badge ([5629e89](https://github.com/Pkcarreno/glyphide/commit/5629e895a82097690bf6fb5b690a37367fb5b2f7))
- **app:** set min height in editor layout to small viewport ([af52fdf](https://github.com/Pkcarreno/glyphide/commit/af52fdfc8f7b92a9b3250a21066245221a2c1b3d))

## [2.0.5](https://github.com/Pkcarreno/glyphide/compare/v2.0.4...v2.0.5) (2025-07-04)

### Bug Fixes

- **app:** migrate url function return re encoded values on v2 migration ([06d3037](https://github.com/Pkcarreno/glyphide/commit/06d30377932ef0ec00b759e5ad51cd91ff5de67d))
- **app:** remove debug log ([4f6584f](https://github.com/Pkcarreno/glyphide/commit/4f6584fc89ea576be0ad27ff7b58fbc0442fe773))
- **app:** set height to small viewport ([522b77b](https://github.com/Pkcarreno/glyphide/commit/522b77b6354bed94544506aff672f01d2b451ef2))

## [2.0.4](https://github.com/Pkcarreno/glyphide/compare/v2.0.3...v2.0.4) (2025-07-04)

### Bug Fixes

- **app:** use es import on worker ([bf700cc](https://github.com/Pkcarreno/glyphide/commit/bf700cc7ec092621acfc825e8b9a1afbc042bf4a))
- **quickjs:** add ./package.json export ([6900201](https://github.com/Pkcarreno/glyphide/commit/690020133ddaef8b9b0ec292febb5357bdcb66cb))
- **repo:** add general checks before push ([3c91239](https://github.com/Pkcarreno/glyphide/commit/3c912397e7063a459e6434038cfec7745324afd1))

## [2.0.3](https://github.com/Pkcarreno/glyphide/compare/v2.0.2...v2.0.3) (2025-07-04)

### Bug Fixes

- **app:** improve UI of mobile open output drawer button ([5d391d3](https://github.com/Pkcarreno/glyphide/commit/5d391d3cd9e943fd7e209762625dc1d4a2a725e2))
- **app:** theme behavior ([cf2f6bf](https://github.com/Pkcarreno/glyphide/commit/cf2f6bfcfaaf9e81cadb53b1dae62616c583797f))
- quickjs related file not in bundle ([fd68ed2](https://github.com/Pkcarreno/glyphide/commit/fd68ed2332e06aa905776e5f788780b35a6707fc))
- **repo:** add deep clean command ([500aa83](https://github.com/Pkcarreno/glyphide/commit/500aa838313a060e848d820c4ce0b3d37bb3cf1a))

## [2.0.2](https://github.com/Pkcarreno/glyphide/compare/v2.0.1...v2.0.2) (2025-07-02)

### Bug Fixes

- **app:** make sw registration only on client ([cb4b707](https://github.com/Pkcarreno/glyphide/commit/cb4b707a79fb25c40636c25be4bd502f4d03ed8e))

## [2.0.1](https://github.com/Pkcarreno/glyphide/compare/v2.0.0...v2.0.1) (2025-07-02)

### Bug Fixes

- **app:** relative path to types on worker ([8cc5af9](https://github.com/Pkcarreno/glyphide/commit/8cc5af9d8a3b82dad8be7bbeaa37448841272e69))

## [2.0.0](https://github.com/Pkcarreno/glyphide/compare/v1.8.4...v2.0.0) (2025-07-02)

### ⚠ BREAKING CHANGES

- **repo:** monorepo project structure
- new url pattern for scripts
- Major UI upgrade
- migrate from react vite SPA to Astro.js

### Features

- add disabled prop to codemirror editor component ([af968cd](https://github.com/Pkcarreno/glyphide/commit/af968cd904dda4bf86f6356a75249a83de4481bd))
- **app:** add astro button component ([450302d](https://github.com/Pkcarreno/glyphide/commit/450302d6b3e316aeb30b80ebe55e10660eb97f66))
- **app:** add dim variant ([268f948](https://github.com/Pkcarreno/glyphide/commit/268f948ffe24f406b0d956544c7a360d7b8d1cea))
- **app:** add migrate url feature ([f3f9f20](https://github.com/Pkcarreno/glyphide/commit/f3f9f20ee3d88ec601c95beedec22888e31d5961))
- **app:** enable service worker registration ([5003453](https://github.com/Pkcarreno/glyphide/commit/50034531e0c1ba7ae51b2842e8726b49feedf403))
- **app:** improve metadata ([e9a634d](https://github.com/Pkcarreno/glyphide/commit/e9a634d7c075655cc03603dca31ad1f09888928b))
- **app:** improve textarea component ([7283d21](https://github.com/Pkcarreno/glyphide/commit/7283d215de37f2dcffb9926b3796657b0ce410c7))
- **app:** improve ui ([bd5a5e9](https://github.com/Pkcarreno/glyphide/commit/bd5a5e9a468770d8b5d4bc5ca6ada3988ee783c5))
- **app:** sync theme-color to app theme state ([88fba0a](https://github.com/Pkcarreno/glyphide/commit/88fba0a9f6afbf37e494d4f0fa91aed7ae679f9a))
- **app:** wrap main components in error boundary ([e9770bd](https://github.com/Pkcarreno/glyphide/commit/e9770bd19d19f0beaabb578e5918ac4325078fd7))
- improve CI/CD ([6b8be9a](https://github.com/Pkcarreno/glyphide/commit/6b8be9a04704cb37c2d231ff82a8ecc83032dfef))
- major Update ([8e74124](https://github.com/Pkcarreno/glyphide/commit/8e74124be9958af5e4f213c56229dddcd15a15db))
- migrate config and tooling ([8ae8eb9](https://github.com/Pkcarreno/glyphide/commit/8ae8eb9113a5fd10d67c53c7bcf2fa5c11633056))
- migrate to biome v2 ([926e32a](https://github.com/Pkcarreno/glyphide/commit/926e32afc6fb6e475bc9c6c891e0928249c9098a))
- **repo:** migrate to monorepo ([8a53f40](https://github.com/Pkcarreno/glyphide/commit/8a53f40267d81ac1d137f20bd9619d540db60ca8))
- **turbo:** set ui to tui ([9b9dee9](https://github.com/Pkcarreno/glyphide/commit/9b9dee9b04538d68721044f9b38e9acc36c9c16a))
- upgrade public assets ([c32991a](https://github.com/Pkcarreno/glyphide/commit/c32991a3086e45a87494d50c7237f36d1284d926))
- use url queryparams instead of zustand with url hash for better script state management ([35097dd](https://github.com/Pkcarreno/glyphide/commit/35097dd4b0af511bb3f125c8917f6fe06918580f))

### Bug Fixes

- add shamefully hoist at CI level ([dd37f13](https://github.com/Pkcarreno/glyphide/commit/dd37f13af4785305d6b7bfe9d295988324a592e9))
- **app:** add astro types in tsconfig ([bcf914b](https://github.com/Pkcarreno/glyphide/commit/bcf914baaf3dd4efe40e45ff921e923d18c3bc93))
- **app:** add importMeta types ([ea8cc4c](https://github.com/Pkcarreno/glyphide/commit/ea8cc4c2705a0628e1f2867eecace743b888cffa))
- **app:** comment Documentation link ([af934a0](https://github.com/Pkcarreno/glyphide/commit/af934a006ecd8e3a4099c6b84fb39539e9725dda))
- **app:** content ([038e91d](https://github.com/Pkcarreno/glyphide/commit/038e91db11701fa5046d6b2f1ca4daf8085c0b6d))
- **app:** edit new script link ([79c810d](https://github.com/Pkcarreno/glyphide/commit/79c810dccc2fc19ffd2a899c521ac1be81a8513d))
- **app:** improve input features ([9778a8c](https://github.com/Pkcarreno/glyphide/commit/9778a8c1c4fde89d0e65e05f8f5956ec31dc7d7a))
- **app:** improve migration form ux ([5e1743b](https://github.com/Pkcarreno/glyphide/commit/5e1743bd2472f5ed027e5a23f2f738544c629449))
- **app:** merging conflict ([189f566](https://github.com/Pkcarreno/glyphide/commit/189f566450e54c1b37b4a871fb6bffd99af6c9a6))
- **app:** padding on migration header ([0164d75](https://github.com/Pkcarreno/glyphide/commit/0164d75b044e6e46702d974c09073191f9435a81))
- **app:** use main package.json to retrieve app version ([d70e34b](https://github.com/Pkcarreno/glyphide/commit/d70e34bfe0d1e03b2b4b2af02b0af25603fa6031))
- ignore not supported languages ([3161b64](https://github.com/Pkcarreno/glyphide/commit/3161b64b21452b1183c72567631afb7b0e45ada1))
- improve types related to log ([3cc5537](https://github.com/Pkcarreno/glyphide/commit/3cc553785c5e98f014efd49adb269ff5dab5d8d4))
- **lint:** biome v2 fixes ([15df27e](https://github.com/Pkcarreno/glyphide/commit/15df27ec610e8a8a9bee96bb2c949d86a866c0e4))
- remove comment ([14f842a](https://github.com/Pkcarreno/glyphide/commit/14f842a99e615f5e1a0e8d2606525b212d49c686))
- remove shamefully hoist ref ([64c7791](https://github.com/Pkcarreno/glyphide/commit/64c7791e77741d2aaa46bc0a7784aabede0f3660))
- rules ([b856ca4](https://github.com/Pkcarreno/glyphide/commit/b856ca4e847be8fe716594e8fe62287cf665c0b7))
- set shamefully hoist on workspace ([26c4294](https://github.com/Pkcarreno/glyphide/commit/26c4294aca3040bcf55f98ccf029c5c40b096003))

## [1.8.4](https://github.com/Pkcarreno/jsod/compare/v1.8.3...v1.8.4) (2025-03-15)

### Bug Fixes

- main route start from `/` base path ([bcf1a55](https://github.com/Pkcarreno/jsod/commit/bcf1a559da001533f4e2f038f927280f1d0ff65b))
- new redirect page for old links ([45684d5](https://github.com/Pkcarreno/jsod/commit/45684d51c7b45984d643b4e780fcecaf6653c502))

## [1.8.3](https://github.com/Pkcarreno/jsod/compare/v1.8.2...v1.8.3) (2025-03-15)

### Bug Fixes

- change base url to domain level ([f836f2a](https://github.com/Pkcarreno/jsod/commit/f836f2ac109213725beec18c1fc2b2403bd7198f))
- new domain ([2990f4e](https://github.com/Pkcarreno/jsod/commit/2990f4eaaf02161a248748d159233c53b0d101f1))
- new domain ([549ebaf](https://github.com/Pkcarreno/jsod/commit/549ebaf1861613f5f5fb3a3a3b52cc9ff8701847))

## [1.8.2](https://github.com/Pkcarreno/jsod/compare/v1.8.1...v1.8.2) (2025-01-20)

### Bug Fixes

- **ui:** hide layout toggler on mobile view ([ce7ca99](https://github.com/Pkcarreno/jsod/commit/ce7ca99f8cc65cb08807e7ca529639e4ea79ffb1))

## [1.8.1](https://github.com/Pkcarreno/jsod/compare/v1.8.0...v1.8.1) (2025-01-20)

### Bug Fixes

- **header:** new title label/input ([5215cad](https://github.com/Pkcarreno/jsod/commit/5215cad95a991dd417cae07205961aacee4079cb))
- remove unused elements ([9de48d1](https://github.com/Pkcarreno/jsod/commit/9de48d107dc969ba9f8c64e0a6d40b21473fda38))

## [1.8.0](https://github.com/Pkcarreno/jsod/compare/v1.7.2...v1.8.0) (2025-01-17)

### Features

- migrate to lucide icons ([c5b7bfe](https://github.com/Pkcarreno/jsod/commit/c5b7bfef73b60094812368b9a08a55558391a6e8))

### Bug Fixes

- add verticacl margin to open panel buttons ([eac30c2](https://github.com/Pkcarreno/jsod/commit/eac30c26423b6688021ba0bb65528b716671db90))
- simpler toggle layout text ([ed980e0](https://github.com/Pkcarreno/jsod/commit/ed980e0fedbd9f6ce195b27a262a1fec047246a1))

## [1.7.2](https://github.com/Pkcarreno/jsod/compare/v1.7.1...v1.7.2) (2025-01-10)

### Bug Fixes

- **store:** default settings ([334305c](https://github.com/Pkcarreno/jsod/commit/334305c885e129497d322d399a20dfe8acb410d3))

## [1.7.1](https://github.com/Pkcarreno/jsod/compare/v1.7.0...v1.7.1) (2025-01-08)

### Bug Fixes

- action button styles ([5ec8d49](https://github.com/Pkcarreno/jsod/commit/5ec8d49f5e6cf64ad236d8451babdafd4af3852d))
- add placeholder setting ([e5aa8df](https://github.com/Pkcarreno/jsod/commit/e5aa8df821fb18f52161c0d5ef5a0abf7bcdc6ca))
- animate action button ([c07a1a0](https://github.com/Pkcarreno/jsod/commit/c07a1a0a5365602af76253ba5344a15c97bee57a))
- implement placeholder on editor with a 'how to use' guide ([0ff7c34](https://github.com/Pkcarreno/jsod/commit/0ff7c34a806ac8a9c6f76520d0847b7f82d4970d))
- improve action button animation & add execution layer provider ([c5a9826](https://github.com/Pkcarreno/jsod/commit/c5a9826b19a13cdc5d34663cde583088b1b2f9f1))
- layout button styles ([d946457](https://github.com/Pkcarreno/jsod/commit/d946457f692ffedbc997caf2fb8813c4208e21bb))
- prevent multiple executions ([71a9c3f](https://github.com/Pkcarreno/jsod/commit/71a9c3f6a4f848a4184e96ef4f51f746228eef30))

## [1.7.0](https://github.com/Pkcarreno/jsod/compare/v1.6.0...v1.7.0) (2025-01-01)

### Features

- change autorun modifier location ([b09375d](https://github.com/Pkcarreno/jsod/commit/b09375ded29d79d1d1755e2e5a7d8d8a96510ca3))
- improve script details section ([4a2bbab](https://github.com/Pkcarreno/jsod/commit/4a2bbab52f9a829b86ddb3ce82f31ea6ab415311))
- **settings:** make autorun setting true by default ([99b5301](https://github.com/Pkcarreno/jsod/commit/99b530178eddc220fa2096995e72e2edb5429f0a))
- use react document metadata instead of react-helmet-async ([6c2c3fc](https://github.com/Pkcarreno/jsod/commit/6c2c3fc6e6a8de1647cda5cd60c5f7904d351f75))
- **workflow:** rework desktop footer and on panels collapse action buttons location ([47514fb](https://github.com/Pkcarreno/jsod/commit/47514fb780c260cd8dd960041eb8e9d49c45742c))

### Bug Fixes

- **config:** workaround to codemirror 'unrecognized extension value in' ([d0dde9d](https://github.com/Pkcarreno/jsod/commit/d0dde9df75d7d1acf1b6c5876c15927d2369930d))
- **deps:** remove unused component and related: tabs ([2043a2d](https://github.com/Pkcarreno/jsod/commit/2043a2d6fd5a94c8475cb9413bc402356e420f7d))
- hide layout button on mobile screen size ([f026faf](https://github.com/Pkcarreno/jsod/commit/f026faf9e557223a1f97a157fc18dd06c967b7f8))
- **types:** upgrade to react 19 types ([fb1e1cc](https://github.com/Pkcarreno/jsod/commit/fb1e1cceb3d058c3c846dc107d9545be0b614e5b))
- **vite:** disable basic ssl in order to run dev enviroment ([245dc9c](https://github.com/Pkcarreno/jsod/commit/245dc9c8ec07ddfc41eac5ed5857f1d6353b8828))
- **workflow:** remove first time dialog and place about content on FAQ ([5e7226a](https://github.com/Pkcarreno/jsod/commit/5e7226a0ffb2c50d34f7aa2cf7f7710a455d4c29))

## [1.6.0](https://github.com/Pkcarreno/jsod/compare/v1.5.0...v1.6.0) (2024-11-02)

### Features

- add helmet & script title and description ([318eb2c](https://github.com/Pkcarreno/jsod/commit/318eb2c7b713ae9ca1d3ea1296617f0c77511453))

### Bug Fixes

- **engine:** increase memory limit & max stack size in quickjs runtime ([faf64a0](https://github.com/Pkcarreno/jsod/commit/faf64a0ff9d5528076264a5c50cec7453513deec))
- improve clickability of untrusted mode sign ([7f5d322](https://github.com/Pkcarreno/jsod/commit/7f5d322747187391dc1c860949bfbcae32a979bd))
- **meta:** improve metatags ([0b7d36d](https://github.com/Pkcarreno/jsod/commit/0b7d36dc384358984de9ded69916aa1cccd6274a))

## [1.5.0](https://github.com/Pkcarreno/jsod/compare/v1.4.0...v1.5.0) (2024-10-12)

### Features

- **editor:** vim motions ([1ed8e1d](https://github.com/Pkcarreno/jsod/commit/1ed8e1dcff5ce8307f1c1d44b6d4efa5cb5d334e))
- **log:** add debug mode ([c3f1765](https://github.com/Pkcarreno/jsod/commit/c3f1765c2962a58e1b2519e7fdc45e57a14e3929))
- **output:** rework output workflow ([c2de00b](https://github.com/Pkcarreno/jsod/commit/c2de00b43c8f00c510bdf31b693e1c70c67cce68))

### Bug Fixes

- **engine:** insert loop threshold in runtime ([ebfeec8](https://github.com/Pkcarreno/jsod/commit/ebfeec8aaa0748e55d5b651db6c2d47b5275ceff))
- **settings:** increase loop threshold interval ([b04e18d](https://github.com/Pkcarreno/jsod/commit/b04e18d8da5346b00ddb98412850a87e34662386))
- **settings:** increase runtime timeout interval ([05fcaef](https://github.com/Pkcarreno/jsod/commit/05fcaeff7b5e49a05e8cfd02f0a99dc148edd44d))
- **settings:** update loop threshold defaults ([798d1c9](https://github.com/Pkcarreno/jsod/commit/798d1c97a7bc7b25e7e475084688eb41037562fe))
- **ui:** tab inactive illegible on dark mode ([c1c9230](https://github.com/Pkcarreno/jsod/commit/c1c9230b4cd5bcb34057acfc1a19ab727d085c15))

## [1.4.0](https://github.com/Pkcarreno/jsod/compare/v1.3.4...v1.4.0) (2024-10-06)

### Features

- add embed option on share menu ([f47885c](https://github.com/Pkcarreno/jsod/commit/f47885c4339f5ca267f3350ff12f38bcfa2001b0))
- **embeded:** make app embedable ([00258f0](https://github.com/Pkcarreno/jsod/commit/00258f0a8fe507296ed184c47074f1852d5bdaf8))

### Bug Fixes

- **output:** improve render value behavior ([81e6e13](https://github.com/Pkcarreno/jsod/commit/81e6e137640ed3b0c374cffbf31deee3162d9718))
- **ui:** make dialog scrollable ([02f1d8e](https://github.com/Pkcarreno/jsod/commit/02f1d8e7274e8f85663c44b25a5a9233e8b2a5f2))

## [1.3.4](https://github.com/Pkcarreno/jsod/compare/v1.3.3...v1.3.4) (2024-09-05)

### Bug Fixes

- modules incompatibility ([c5a13a2](https://github.com/Pkcarreno/jsod/commit/c5a13a2d54f3a92e6389aa45f30189d838fd0613))

## [1.3.3](https://github.com/Pkcarreno/jsod/compare/v1.3.2...v1.3.3) (2024-08-06)

### Bug Fixes

- increase workbox maximum file size to cache on buildtime ([ac8f178](https://github.com/Pkcarreno/jsod/commit/ac8f17861cdeee9f27906d2ef6ed7e749c15bb18))

## [1.3.2](https://github.com/Pkcarreno/jsod/compare/v1.3.1...v1.3.2) (2024-07-16)

### Bug Fixes

- **sonner:** add important modifier to button styles ([150108a](https://github.com/Pkcarreno/jsod/commit/150108ab7331049a9bd1640d7004ec9050f2ce3b))

## [1.3.1](https://github.com/Pkcarreno/jsod/compare/v1.3.0...v1.3.1) (2024-07-08)

### Bug Fixes

- issue at resolving packages ([ab184d1](https://github.com/Pkcarreno/jsod/commit/ab184d1322cac3c41c5f2be5b7d481e8f9e7c953))

## [1.3.0](https://github.com/Pkcarreno/jsod/compare/v1.2.1...v1.3.0) (2024-07-07)

### Features

- expose globals to codemirror eslint ([78661f8](https://github.com/Pkcarreno/jsod/commit/78661f8badf01e401bb4e61aa230ab0c4e3b2e47))

### Bug Fixes

- codemirror eslint incompatible type ([e2a8138](https://github.com/Pkcarreno/jsod/commit/e2a8138d031cec0948d620925459465d283618ad))

## [1.2.1](https://github.com/Pkcarreno/jsod/compare/v1.2.0...v1.2.1) (2024-06-29)

### Bug Fixes

- handle long output ([6b57469](https://github.com/Pkcarreno/jsod/commit/6b57469d5cdfd3134298b4ad14c2b336a595d7d4))
- tweak scrollbar on chromium based browsers ([3e4d255](https://github.com/Pkcarreno/jsod/commit/3e4d255675b196742698ed42678bc51e9b15915a))

## [1.2.0](https://github.com/Pkcarreno/jsod/compare/v1.1.0...v1.2.0) (2024-06-08)

### Features

- show badge on bottom bar in mobile view ([02dcefd](https://github.com/Pkcarreno/jsod/commit/02dcefdf5c84614bd1585b80223b02a108840cf5))
- shows repeated log counter ([bea17ec](https://github.com/Pkcarreno/jsod/commit/bea17ec675181aab5480b13a29ac526618359331))

## [1.1.0](https://github.com/Pkcarreno/jsod/compare/v1.0.2...v1.1.0) (2024-06-05)

### Features

- **pwa:** prompt offline ready and new update ([d15a49f](https://github.com/Pkcarreno/jsod/commit/d15a49f6380b3a4226c725c28f56dfc8c43e90e5))

### Bug Fixes

- improve app icon ([6ecd3f1](https://github.com/Pkcarreno/jsod/commit/6ecd3f13723ce6adbe92a327b8a2766759ba8d1a))
- improve url compatibility ([9b2a41a](https://github.com/Pkcarreno/jsod/commit/9b2a41ad6818c9ba9c460385bed7703b277d7bb0))

## [1.0.2](https://github.com/Pkcarreno/jsod/compare/v1.0.1...v1.0.2) (2024-06-03)

### Bug Fixes

- add screenshots to manifest ([4e8cf1f](https://github.com/Pkcarreno/jsod/commit/4e8cf1f01bd877a7c7d98304c5e1c992a728c4d2))
- add wasm to files to be cached ([d4cdfbd](https://github.com/Pkcarreno/jsod/commit/d4cdfbdb1af4ce3f77e29749c6c7022086eb2a76))
- path to icons ([b769360](https://github.com/Pkcarreno/jsod/commit/b769360aa96a2704f28bff0899c2d39d82738df3))
- shared link refresh on time ([d609569](https://github.com/Pkcarreno/jsod/commit/d609569a8216c60108a2d286b9f0bccb458fcce2))

## [1.0.1](https://github.com/Pkcarreno/jsod/compare/v1.0.0...v1.0.1) (2024-06-02)

### Bug Fixes

- limited fonts to be exported ([de55270](https://github.com/Pkcarreno/jsod/commit/de55270c508a7f94251f86b7425bfdcd73fd13eb))
- resolve worker format ([107cd58](https://github.com/Pkcarreno/jsod/commit/107cd586e5853844a973ff8b9e0ccbcdb319d8ca))

## 1.0.0 (2024-06-02)

### Features

- first commit ([1b32fd3](https://github.com/Pkcarreno/jsod/commit/1b32fd32fa605e9d5b342e40d07083a591952350))

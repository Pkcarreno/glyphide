# Changelog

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


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @glyphide/micropython-engine bumped to 0.4.0
    * @glyphide/orchestrator bumped to 1.2.0
    * @glyphide/quickjs-engine bumped to 0.4.0
    * @glyphide/rpc-protocol bumped to 1.3.0
    * @glyphide/url-migration bumped to 1.2.0

## [3.3.1](https://github.com/Pkcarreno/glyphide/compare/@glyphide/editor-v3.3.0...@glyphide/editor-v3.3.1) (2026-12-22)


### Bug Fixes

* **deps:** bump the all group across 1 directory with 12 updates ([#333](https://github.com/Pkcarreno/glyphide/issues/333)) ([b8ac538](https://github.com/Pkcarreno/glyphide/commit/b8ac5382e1ae41c73faa0b607b124f8893f7ebad))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @glyphide/micropython-engine bumped to 0.3.1
    * @glyphide/orchestrator bumped to 1.1.1
    * @glyphide/quickjs-engine bumped to 0.3.1
    * @glyphide/rpc-protocol bumped to 1.2.1
    * @glyphide/url-migration bumped to 1.1.1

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


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @glyphide/micropython-engine bumped to 0.3.0
    * @glyphide/orchestrator bumped to 1.1.0
    * @glyphide/quickjs-engine bumped to 0.3.0
    * @glyphide/rpc-protocol bumped to 1.2.0
    * @glyphide/url-migration bumped to 1.1.0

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


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @glyphide/micropython-engine bumped to 0.2.4
    * @glyphide/orchestrator bumped to 1.0.6
    * @glyphide/quickjs-engine bumped to 0.2.4
    * @glyphide/rpc-protocol bumped to 1.1.4
    * @glyphide/url-migration bumped to 1.0.6

## [3.1.3](https://github.com/Pkcarreno/glyphide/compare/@glyphide/editor-v3.1.2...@glyphide/editor-v3.1.3) (2026-10-20)

### Bug Fixes

- **deps:** bump the all group with 7 updates ([8eebaf9](https://github.com/Pkcarreno/glyphide/commit/8eebaf978c62b4cc55c797a108a800df51a92066))
- **deps:** bump the all group with 7 updates ([9e3064d](https://github.com/Pkcarreno/glyphide/commit/9e3064dbac2ffdba8b3cd26d7181b7c796b4a042))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @glyphide/micropython-engine bumped to 0.2.3
    - @glyphide/orchestrator bumped to 1.0.5
    - @glyphide/quickjs-engine bumped to 0.2.3
    - @glyphide/rpc-protocol bumped to 1.1.3
    - @glyphide/url-migration bumped to 1.0.5

## [3.1.2](https://github.com/Pkcarreno/glyphide/compare/@glyphide/editor-v3.1.1...@glyphide/editor-v3.1.2) (2026-10-15)

### Bug Fixes

- **deps:** bump the all group with 10 updates ([8dc655d](https://github.com/Pkcarreno/glyphide/commit/8dc655d471638e33e87cd446cccd01403500dfd4))
- **deps:** bump the all group with 10 updates ([43c788b](https://github.com/Pkcarreno/glyphide/commit/43c788bea14b6758818ba16ca62679f57f289262))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @glyphide/micropython-engine bumped to 0.2.2
    - @glyphide/orchestrator bumped to 1.0.4
    - @glyphide/quickjs-engine bumped to 0.2.2
    - @glyphide/rpc-protocol bumped to 1.1.2
    - @glyphide/url-migration bumped to 1.0.4

## [3.1.1](https://github.com/Pkcarreno/glyphide/compare/@glyphide/editor-v3.1.0...@glyphide/editor-v3.1.1) (2026-10-07)

### Bug Fixes

- **deps:** bump the all group with 10 updates ([27176fe](https://github.com/Pkcarreno/glyphide/commit/27176fe9ebb12e4b4de99b44360c2aacaea56d5e))
- **deps:** bump the all group with 10 updates ([1288b41](https://github.com/Pkcarreno/glyphide/commit/1288b410ef9177929cd9a7f0c9c65519975550b1))
- **editor:** harden ConsoleTokenView object seam against malformed properties ([1778711](https://github.com/Pkcarreno/glyphide/commit/17787115496b0652ef741363da12976c22b44615))
- **editor:** harden ConsoleTokenView object seam against malformed properties ([b3bf140](https://github.com/Pkcarreno/glyphide/commit/b3bf1401e79e90d50a370911d4d32d8df7160ffb))

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @glyphide/micropython-engine bumped to 0.2.1
    - @glyphide/orchestrator bumped to 1.0.3
    - @glyphide/quickjs-engine bumped to 0.2.1
    - @glyphide/rpc-protocol bumped to 1.1.1
    - @glyphide/url-migration bumped to 1.0.3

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

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @glyphide/micropython-engine bumped to 0.2.0
    - @glyphide/orchestrator bumped to 1.0.2
    - @glyphide/quickjs-engine bumped to 0.2.0
    - @glyphide/rpc-protocol bumped to 1.1.0
    - @glyphide/url-migration bumped to 1.0.2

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

### Dependencies

- The following workspace dependencies were updated
  - dependencies
    - @glyphide/micropython-engine bumped to 0.1.1
    - @glyphide/orchestrator bumped to 1.0.1
    - @glyphide/quickjs-engine bumped to 0.1.1
    - @glyphide/rpc-protocol bumped to 1.0.1
    - @glyphide/url-migration bumped to 1.0.1

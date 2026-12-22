# Changelog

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

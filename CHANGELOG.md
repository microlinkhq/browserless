# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [17.21.2](https://github.com/microlinkhq/browserless/compare/v17.21.1...v17.21.2) (2027-01-02)

### Bug Fixes

* **lighthouse:** load Lighthouse before the first run with warmup ([#1243](https://github.com/microlinkhq/browserless/issues/1243)) ([743a6fa](https://github.com/microlinkhq/browserless/commit/743a6fa4cf0144dcfbba0a6ca8dddfb1116115ca))

## [17.21.1](https://github.com/microlinkhq/browserless/compare/v17.21.0...v17.21.1) (2027-01-02)

### Bug Fixes

* **goto:** load the ad blocker before the first navigation with warmup ([#1241](https://github.com/microlinkhq/browserless/issues/1241)) ([7521653](https://github.com/microlinkhq/browserless/commit/7521653e305990f570af286ce0e8bbcd46b180a6))

## [17.21.0](https://github.com/microlinkhq/browserless/compare/v17.20.5...v17.21.0) (2027-01-02)

### Features

* **screenshot:** draw the page small while it scrolls with lowResScroll ([#1240](https://github.com/microlinkhq/browserless/issues/1240)) ([e1da971](https://github.com/microlinkhq/browserless/commit/e1da971bcba134a81398da8bf0883950b3e72147))

## [17.20.5](https://github.com/microlinkhq/browserless/compare/v17.20.4...v17.20.5) (2027-01-02)

### Bug Fixes

* **browserless:** give the abort of an abandoned call its cause ([#1239](https://github.com/microlinkhq/browserless/issues/1239)) ([a6b0af2](https://github.com/microlinkhq/browserless/commit/a6b0af224f0fa1a56e105aa03c3aaf5cd681337b))
* **screenshot:** load images that arrive after the scroll passed them ([#1235](https://github.com/microlinkhq/browserless/issues/1235)) ([4298bd5](https://github.com/microlinkhq/browserless/commit/4298bd5b691d19f3bf5d0b8d7f4eba2e37478134))

## [17.20.4](https://github.com/microlinkhq/browserless/compare/v17.20.3...v17.20.4) (2027-01-02)

### Bug Fixes

* **brand:** never leave a read's deadline as an unhandled rejection ([#1238](https://github.com/microlinkhq/browserless/issues/1238)) ([65e3d9a](https://github.com/microlinkhq/browserless/commit/65e3d9a0e6cdd599a6f01af4bbfaeebca98f5b58))

## [17.20.3](https://github.com/microlinkhq/browserless/compare/v17.20.2...v17.20.3) (2027-01-02)

### Bug Fixes

* **screenshot:** scroll the document when its inner scroller is shorter ([#1234](https://github.com/microlinkhq/browserless/issues/1234)) ([eef3980](https://github.com/microlinkhq/browserless/commit/eef3980372cb4046a8e7baf8ab62088dd3b7a79e))

## [17.20.2](https://github.com/microlinkhq/browserless/compare/v17.20.1...v17.20.2) (2027-01-02)

### Bug Fixes

* **brand:** take the body from copy outside links when paragraphs are short ([#1233](https://github.com/microlinkhq/browserless/issues/1233)) ([f7dd26b](https://github.com/microlinkhq/browserless/commit/f7dd26bc144b50fc033308cd80ebe3a62ae80eee))

## [17.20.1](https://github.com/microlinkhq/browserless/compare/v17.20.0...v17.20.1) (2027-01-02)

### Bug Fixes

* **screenshot:** keep mediaType after another CDP session detaches ([#1226](https://github.com/microlinkhq/browserless/issues/1226)) ([c9658c6](https://github.com/microlinkhq/browserless/commit/c9658c6c24e252b6b93d24b9f7412ca746f4cde6))

## [17.20.0](https://github.com/microlinkhq/browserless/compare/v17.19.2...v17.20.0) (2027-01-01)

### Features

* **pdf:** free blank canvases before printing with releaseBlankCanvases ([#1232](https://github.com/microlinkhq/browserless/issues/1232)) ([d1ccbd0](https://github.com/microlinkhq/browserless/commit/d1ccbd0bec3bdb3580e1889538e761d0892924ab))

## [17.19.2](https://github.com/microlinkhq/browserless/compare/v17.19.1...v17.19.2) (2027-01-01)

### Bug Fixes

* **brand:** read primary and the button from the page's own calls to action ([#1230](https://github.com/microlinkhq/browserless/issues/1230)) ([3098203](https://github.com/microlinkhq/browserless/commit/3098203c6de403e3b2cd68ada7076e3857844f7f))

## [17.19.1](https://github.com/microlinkhq/browserless/compare/v17.19.0...v17.19.1) (2027-01-01)

### Bug Fixes

* **goto:** tell a custom waitUntilAuto that the response is late ([#1229](https://github.com/microlinkhq/browserless/issues/1229)) ([fb95365](https://github.com/microlinkhq/browserless/commit/fb95365f7e777126a4f06c6e60713603bb97e365))

## [17.19.0](https://github.com/microlinkhq/browserless/compare/v17.18.1...v17.19.0) (2027-01-01)

### Features

* **screenshot:** keep the full-page scroll on its root with lockScrollRoot ([#1227](https://github.com/microlinkhq/browserless/issues/1227)) ([856f286](https://github.com/microlinkhq/browserless/commit/856f2864e3384c146c2629fc8b8053f0525deed1))

## [17.18.1](https://github.com/microlinkhq/browserless/compare/v17.18.0...v17.18.1) (2027-01-01)

### Bug Fixes

* **brand:** read the body from text the page exposes, not from mockups ([#1224](https://github.com/microlinkhq/browserless/issues/1224)) ([af384bf](https://github.com/microlinkhq/browserless/commit/af384bfe7a306ddd26b448fc4e8996d1c2034cbc))

## [17.18.0](https://github.com/microlinkhq/browserless/compare/v17.17.0...v17.18.0) (2027-01-01)

### Features

* **screenshot:** add onScrollStep to stop a scroll that is too slow ([#1225](https://github.com/microlinkhq/browserless/issues/1225)) ([aa0e39a](https://github.com/microlinkhq/browserless/commit/aa0e39a97d261426c7ca9ffaa242ec1ca659c342))

## [17.17.0](https://github.com/microlinkhq/browserless/compare/v17.16.0...v17.17.0) (2027-01-01)

### Features

* **brand:** read the rendered header wordmark behind an opt-in option ([#1222](https://github.com/microlinkhq/browserless/issues/1222)) ([31161e2](https://github.com/microlinkhq/browserless/commit/31161e2de3c53a0016d943747707cdab45844b97))

## [17.16.0](https://github.com/microlinkhq/browserless/compare/v17.15.0...v17.16.0) (2026-12-31)

### Features

* **goto:** stubImages answers aborted images with a transparent pixel ([#1223](https://github.com/microlinkhq/browserless/issues/1223)) ([8fafc8b](https://github.com/microlinkhq/browserless/commit/8fafc8bc64dc89fd6c36b8d0a8bdf467837ccaea))

## [17.15.0](https://github.com/microlinkhq/browserless/compare/v17.14.0...v17.15.0) (2026-12-31)

### Features

* **goto:** hide blocked iframes instead of removing them with hideBlockedFrames ([#1220](https://github.com/microlinkhq/browserless/issues/1220)) ([2ce2c91](https://github.com/microlinkhq/browserless/commit/2ce2c910ccb48efcba16cb65f4dd52bcc1d9d31b))

## [17.14.0](https://github.com/microlinkhq/browserless/compare/v17.13.3...v17.14.0) (2026-12-31)

### Features

* **screenshot:** add beforeScroll to stop a full-page capture before it scrolls ([#1219](https://github.com/microlinkhq/browserless/issues/1219)) ([fe0648e](https://github.com/microlinkhq/browserless/commit/fe0648e3dc79bf4d1e207a2b7327460ac1084bae))

## [17.13.3](https://github.com/microlinkhq/browserless/compare/v17.13.2...v17.13.3) (2026-12-31)

### Bug Fixes

* **goto:** download HaGeZi from the author's mirrors, with fallback ([#1221](https://github.com/microlinkhq/browserless/issues/1221)) ([c2867fc](https://github.com/microlinkhq/browserless/commit/c2867fccbacc0f1178ea70ca10b05bad2c50ed74))

## [17.13.2](https://github.com/microlinkhq/browserless/compare/v17.13.1...v17.13.2) (2026-12-30)

### Bug Fixes

* **brand:** bound the screens and stylesheets reads by their share of the deadline ([#1218](https://github.com/microlinkhq/browserless/issues/1218)) ([de9c4e7](https://github.com/microlinkhq/browserless/commit/de9c4e771c427aba5ca4d5d2083ca1d7f7a1f030))

## [17.13.1](https://github.com/microlinkhq/browserless/compare/v17.13.0...v17.13.1) (2026-12-30)

### Bug Fixes

* **browserless:** remove Chrome's temp folder when it is killed ([#1217](https://github.com/microlinkhq/browserless/issues/1217)) ([a631331](https://github.com/microlinkhq/browserless/commit/a63133146106f9fb3b1f71fe1df672798805c977))

## [17.13.0](https://github.com/microlinkhq/browserless/compare/v17.12.2...v17.13.0) (2026-12-30)

### Features

* **goto:** add waitOutsideBudget ([#1216](https://github.com/microlinkhq/browserless/issues/1216)) ([81a58b1](https://github.com/microlinkhq/browserless/commit/81a58b15c96028de762c6f07e8d85ecd0014d302))

## [17.12.2](https://github.com/microlinkhq/browserless/compare/v17.12.1...v17.12.2) (2026-12-29)

### Bug Fixes

* **brand:** bound the forced states read by its share of the deadline ([#1214](https://github.com/microlinkhq/browserless/issues/1214)) ([cbfce94](https://github.com/microlinkhq/browserless/commit/cbfce94f0e397d806fabfab7c263301e8b569c84))

## [17.12.1](https://github.com/microlinkhq/browserless/compare/v17.12.0...v17.12.1) (2026-12-29)

### Performance Improvements

* **lighthouse:** analyze the trace on the audit worker ([#1213](https://github.com/microlinkhq/browserless/issues/1213)) ([b07fb78](https://github.com/microlinkhq/browserless/commit/b07fb780d031384fdad1e837a272f5065223b4ba))

## [17.12.0](https://github.com/microlinkhq/browserless/compare/v17.11.0...v17.12.0) (2026-12-29)

### Features

* **lighthouse:** compute the report on a worker thread ([#1212](https://github.com/microlinkhq/browserless/issues/1212)) ([717ffbf](https://github.com/microlinkhq/browserless/commit/717ffbfda7dbeb22a3bc4b98914470c3880627a1))

## [17.11.0](https://github.com/microlinkhq/browserless/compare/v17.10.1...v17.11.0) (2026-12-29)

### Features

* **goto:** end the post-load steps with the navigation budget ([#1210](https://github.com/microlinkhq/browserless/issues/1210)) ([a2884a7](https://github.com/microlinkhq/browserless/commit/a2884a7a6645537b22be66abe339b139f66e727a))

## [17.10.1](https://github.com/microlinkhq/browserless/compare/v17.10.0...v17.10.1) (2026-12-29)

### Bug Fixes

* **brand:** keep credentials out of the timeout line url ([#1209](https://github.com/microlinkhq/browserless/issues/1209)) ([f31113c](https://github.com/microlinkhq/browserless/commit/f31113cc0b86d4f323c77e59241cc1cc70ed2e54))

## [17.10.0](https://github.com/microlinkhq/browserless/compare/v17.9.0...v17.10.0) (2026-12-29)

### Features

* **brand:** log step timings and the steps a timeout cut short ([#1208](https://github.com/microlinkhq/browserless/issues/1208)) ([3b95f18](https://github.com/microlinkhq/browserless/commit/3b95f18eed7df8d0eb9279910880b71d7f6eaf77))

## [17.9.0](https://github.com/microlinkhq/browserless/compare/v17.8.0...v17.9.0) (2026-12-28)

### Features

* **goto:** keep the network idle wait within the navigation budget ([#1207](https://github.com/microlinkhq/browserless/issues/1207)) ([fb54793](https://github.com/microlinkhq/browserless/commit/fb547932f9d6c96ad82d322b21a33a9c40b95e8d))

## [17.8.0](https://github.com/microlinkhq/browserless/compare/v17.7.0...v17.8.0) (2026-12-28)

### Features

* **goto:** keep the response of a parsed document whose load is late ([#1202](https://github.com/microlinkhq/browserless/issues/1202)) ([22917d5](https://github.com/microlinkhq/browserless/commit/22917d59484fd0bfc7b829f56790ae3a5db7b80f))

## [17.7.0](https://github.com/microlinkhq/browserless/compare/v17.6.10...v17.7.0) (2026-12-28)

### Features

* **brand:** name the document a read comes from ([#1205](https://github.com/microlinkhq/browserless/issues/1205)) ([93059d6](https://github.com/microlinkhq/browserless/commit/93059d6b38590d4ff0722c6ddfed81d7a51b10c4))
* **goto:** brand Edge and Opera client hints behind brandedClientHints ([#1206](https://github.com/microlinkhq/browserless/issues/1206)) ([8442a3a](https://github.com/microlinkhq/browserless/commit/8442a3a8bf3b02b739c6e050746e071adef4e570))

## [17.6.10](https://github.com/microlinkhq/browserless/compare/v17.6.9...v17.6.10) (2026-12-28)

### Bug Fixes

* **browserless:** open pages through newPage, each in its own window ([#1204](https://github.com/microlinkhq/browserless/issues/1204)) ([dbfdeb8](https://github.com/microlinkhq/browserless/commit/dbfdeb80b922ac7ee4de5d9635e9d46073a8c01d)), references [#1199](https://github.com/microlinkhq/browserless/issues/1199)
* **goto:** size the window to hold the page ([#1199](https://github.com/microlinkhq/browserless/issues/1199)) ([c1ef8bf](https://github.com/microlinkhq/browserless/commit/c1ef8bf22721b95c758f6cc5a3ed65d7a899b3d3))

## [17.6.9](https://github.com/microlinkhq/browserless/compare/v17.6.8...v17.6.9) (2026-12-28)

### Bug Fixes

* **screenshot:** answer EIMAGESIZE for a capture or overlay past libvips limits ([#1203](https://github.com/microlinkhq/browserless/issues/1203)) ([7b3a02d](https://github.com/microlinkhq/browserless/commit/7b3a02d6f0e4eef23aa5e37adbc8c4969e9ac8a3))

## [17.6.8](https://github.com/microlinkhq/browserless/compare/v17.6.7...v17.6.8) (2026-12-28)

### Bug Fixes

* **function:** keep the platform of the user agent in a function ([#1198](https://github.com/microlinkhq/browserless/issues/1198)) ([5b74782](https://github.com/microlinkhq/browserless/commit/5b74782768db02cc826d1cf2fd750441ef7e70f9))

## [17.6.7](https://github.com/microlinkhq/browserless/compare/v17.6.6...v17.6.7) (2026-12-28)

### Bug Fixes

* **goto:** keep the platform of the user agent beside credentials ([#1200](https://github.com/microlinkhq/browserless/issues/1200)) ([7aecdcc](https://github.com/microlinkhq/browserless/commit/7aecdccabc83faba9403fa2624f6400378aefbff))
* **goto:** report the platform of agents that are not Chrome ([#1201](https://github.com/microlinkhq/browserless/issues/1201)) ([e87c825](https://github.com/microlinkhq/browserless/commit/e87c825ca41d1d037a16d533576cafac7c1e7030))

## [17.6.6](https://github.com/microlinkhq/browserless/compare/v17.6.5...v17.6.6) (2026-12-27)

### Bug Fixes

* **brand:** count no area for a color a gradient covers ([#1196](https://github.com/microlinkhq/browserless/issues/1196)) ([fea3c8d](https://github.com/microlinkhq/browserless/commit/fea3c8dcd022f32f7f91c6b37d8b3c16b9aee0d5)), references [#117AF3](https://github.com/microlinkhq/browserless/issues/117AF3)

## [17.6.5](https://github.com/microlinkhq/browserless/compare/v17.6.4...v17.6.5) (2026-12-27)

### Bug Fixes

* **screenshot:** answer EIMAGESIZE for a JPEG too large to encode ([#1194](https://github.com/microlinkhq/browserless/issues/1194)) ([4413704](https://github.com/microlinkhq/browserless/commit/44137042954a70c7369ba4e2fd0439bf4f7c2cda))

## [17.6.4](https://github.com/microlinkhq/browserless/compare/v17.6.3...v17.6.4) (2026-12-27)

**Note:** Version bump only for package browserless

## [17.6.3](https://github.com/microlinkhq/browserless/compare/v17.6.2...v17.6.3) (2026-12-27)

### Bug Fixes

* **brand:** follow the document a page replaces itself with ([#1192](https://github.com/microlinkhq/browserless/issues/1192)) ([2cf3189](https://github.com/microlinkhq/browserless/commit/2cf3189e106c7fc4abe13ae5aae534595cab7876))

## [17.6.2](https://github.com/microlinkhq/browserless/compare/v17.6.1...v17.6.2) (2026-12-27)

### Bug Fixes

* **brand:** report no color for a button filled by a gradient ([#1190](https://github.com/microlinkhq/browserless/issues/1190)) ([0c9bb54](https://github.com/microlinkhq/browserless/commit/0c9bb54d5488f8b5e95ff43936a2217d6a04da41)), references [#00C4CC](https://github.com/microlinkhq/browserless/issues/00C4CC) [#117AF3](https://github.com/microlinkhq/browserless/issues/117AF3)
* **goto:** build the adblock engine at pack time, not on install ([#1191](https://github.com/microlinkhq/browserless/issues/1191)) ([6b3eadd](https://github.com/microlinkhq/browserless/commit/6b3eadddba95400f06e05a4004a7c626b1a80ca7))

## [17.6.1](https://github.com/microlinkhq/browserless/compare/v17.6.0...v17.6.1) (2026-12-27)

### Bug Fixes

* **screenshot:** keep the theme when a large JSON takes longer than one step ([#1188](https://github.com/microlinkhq/browserless/issues/1188)) ([f538319](https://github.com/microlinkhq/browserless/commit/f53831957618c1f8245865cd5332c2cbec85b78f))

## [17.6.0](https://github.com/microlinkhq/browserless/compare/v17.5.5...v17.6.0) (2026-12-27)

### Features

* **function:** add the installSsrf option ([#1189](https://github.com/microlinkhq/browserless/issues/1189)) ([17f798b](https://github.com/microlinkhq/browserless/commit/17f798bc571580a4eac71c5ab8ba0935c4636d75))

## [17.5.5](https://github.com/microlinkhq/browserless/compare/v17.5.4...v17.5.5) (2026-12-27)

**Note:** Version bump only for package browserless

## [17.5.4](https://github.com/microlinkhq/browserless/compare/v17.5.3...v17.5.4) (2026-12-26)

### Bug Fixes

* **screenshot:** reject a capture the main frame navigates away from ([#1186](https://github.com/microlinkhq/browserless/issues/1186)) ([39307a6](https://github.com/microlinkhq/browserless/commit/39307a6a510f2b3f233989ef69cd424e37f5d068))

## [17.5.3](https://github.com/microlinkhq/browserless/compare/v17.5.2...v17.5.3) (2026-12-26)

### Bug Fixes

* **brand:** read the body style from the paragraphs ([#1185](https://github.com/microlinkhq/browserless/issues/1185)) ([0c3d6b7](https://github.com/microlinkhq/browserless/commit/0c3d6b76de909d3b30eac788be24edf1e8a5fe1a))

## [17.5.2](https://github.com/microlinkhq/browserless/compare/v17.5.1...v17.5.2) (2026-12-26)

### Bug Fixes

* **function:** capture at the scale of the page ([#1184](https://github.com/microlinkhq/browserless/issues/1184)) ([ec9ca36](https://github.com/microlinkhq/browserless/commit/ec9ca360fb1fc1542a2cfe9b1d76c65a3c41e163))

## [17.5.1](https://github.com/microlinkhq/browserless/compare/v17.5.0...v17.5.1) (2026-12-26)

### Bug Fixes

* **function:** run in the viewport the page was opened with ([#1183](https://github.com/microlinkhq/browserless/issues/1183)) ([9c20143](https://github.com/microlinkhq/browserless/commit/9c2014323140453a13a910b45ab7bdf030af2d23))

## [17.5.0](https://github.com/microlinkhq/browserless/compare/v17.4.1...v17.5.0) (2026-12-26)

### Features

* **screenshot:** take got options for the overlay background ([#1182](https://github.com/microlinkhq/browserless/issues/1182)) ([cfdfcec](https://github.com/microlinkhq/browserless/commit/cfdfcece975643f840816c9f74a1d9c53fb49445))

## [17.4.1](https://github.com/microlinkhq/browserless/compare/v17.4.0...v17.4.1) (2026-12-25)

### Bug Fixes

* **goto,screenshot:** use got 16 ([#1181](https://github.com/microlinkhq/browserless/issues/1181)) ([d03c6f1](https://github.com/microlinkhq/browserless/commit/d03c6f152d9192442b425b47d89dcc7151a54aba))

## [17.4.0](https://github.com/microlinkhq/browserless/compare/v17.3.0...v17.4.0) (2026-12-24)

### Features

* **goto:** send credential headers only to the origin of the url ([#1180](https://github.com/microlinkhq/browserless/issues/1180)) ([ff0fbee](https://github.com/microlinkhq/browserless/commit/ff0fbee3a0e03a5db7d706313f1cafde03222fe3))

## [17.3.0](https://github.com/microlinkhq/browserless/compare/v17.2.0...v17.3.0) (2026-12-24)

### Features

* **brand:** read colors.text from paragraphs ([#1179](https://github.com/microlinkhq/browserless/issues/1179)) ([7b20106](https://github.com/microlinkhq/browserless/commit/7b20106f00e967f14ad0c4422fa4569615ce179f))

## [17.2.0](https://github.com/microlinkhq/browserless/compare/v17.1.16...v17.2.0) (2026-12-21)

### Features

* **function:** move the sandbox to @cloudflare/puppeteer 3.0.0 ([#1178](https://github.com/microlinkhq/browserless/issues/1178)) ([4ace55c](https://github.com/microlinkhq/browserless/commit/4ace55cd1507964f24fe139c6e6c8673d40a99a6)), references [microlink/api#17](https://github.com/microlink/api/issues/17)

## [17.1.16](https://github.com/microlinkhq/browserless/compare/v17.1.15...v17.1.16) (2026-12-20)

### Bug Fixes

* **test:** kill Chrome when the test process ends ([#1177](https://github.com/microlinkhq/browserless/issues/1177)) ([c79f99d](https://github.com/microlinkhq/browserless/commit/c79f99d0d239704a7bff6b2b701fd5bfc72ae439))

## [17.1.15](https://github.com/microlinkhq/browserless/compare/v17.1.14...v17.1.15) (2026-12-20)

### Bug Fixes

* **screenshot:** highlight only the top of a large pretty payload ([#1174](https://github.com/microlinkhq/browserless/issues/1174)) ([724acf4](https://github.com/microlinkhq/browserless/commit/724acf4347625d8f9bcad0243d0bfd91ccd0537b))

## [17.1.14](https://github.com/microlinkhq/browserless/compare/v17.1.13...v17.1.14) (2026-12-20)

### Bug Fixes

* **screenshot:** wait on animation frames while preparing a full document ([#1175](https://github.com/microlinkhq/browserless/issues/1175)) ([a7e74c6](https://github.com/microlinkhq/browserless/commit/a7e74c6a0a6048dcbb817fa68673374f19de74d2))

## [17.1.13](https://github.com/microlinkhq/browserless/compare/v17.1.12...v17.1.13) (2026-12-20)

### Bug Fixes

* **screenshot:** keep the indentation of a pretty line cut at the limit ([#1176](https://github.com/microlinkhq/browserless/issues/1176)) ([3419670](https://github.com/microlinkhq/browserless/commit/34196708412836b75d9b5e04fee05a47e9ae1fbf))

## [17.1.12](https://github.com/microlinkhq/browserless/compare/v17.1.11...v17.1.12) (2026-12-19)

### Bug Fixes

* **screenshot:** highlight pretty code in Node, not in the page ([#1172](https://github.com/microlinkhq/browserless/issues/1172)) ([6b9644d](https://github.com/microlinkhq/browserless/commit/6b9644d6cf3f09543d0513dc488f7fb92ebb7ea7))

## [17.1.11](https://github.com/microlinkhq/browserless/compare/v17.1.10...v17.1.11) (2026-12-19)

### Bug Fixes

* **brand:** read headings from the text they paint ([#1161](https://github.com/microlinkhq/browserless/issues/1161)) ([5693a41](https://github.com/microlinkhq/browserless/commit/5693a41be868adea1eccaae3e03fbd7ee3564a47))

## [17.1.10](https://github.com/microlinkhq/browserless/compare/v17.1.9...v17.1.10) (2026-12-19)

### Bug Fixes

* **lighthouse:** run one Lighthouse at a time per process ([#1173](https://github.com/microlinkhq/browserless/issues/1173)) ([80d74c6](https://github.com/microlinkhq/browserless/commit/80d74c6b11611cf96bad5da4e1c8000164ebcd01))

## [17.1.9](https://github.com/microlinkhq/browserless/compare/v17.1.8...v17.1.9) (2026-12-18)

### Bug Fixes

* **browserless:** recover a lost page without closing the other calls' context ([#1167](https://github.com/microlinkhq/browserless/issues/1167)) ([15ecef1](https://github.com/microlinkhq/browserless/commit/15ecef19ac88ac8e3312e3199b66e95dcc20bc3f)), closes [#1166](https://github.com/microlinkhq/browserless/issues/1166)

## [17.1.8](https://github.com/microlinkhq/browserless/compare/v17.1.7...v17.1.8) (2026-12-18)

### Bug Fixes

* **function:** keep the rejected result and classify only Puppeteer protocol errors ([#1168](https://github.com/microlinkhq/browserless/issues/1168)) ([c4f543b](https://github.com/microlinkhq/browserless/commit/c4f543baf04a072704d1c1fedacbc4dd10db8752))

## [17.1.7](https://github.com/microlinkhq/browserless/compare/v17.1.6...v17.1.7) (2026-12-18)

### Bug Fixes

* **lighthouse:** keep the host debug namespaces across runs ([#1169](https://github.com/microlinkhq/browserless/issues/1169)) ([6c895c9](https://github.com/microlinkhq/browserless/commit/6c895c90b0d62c3c1dc76405d1aba83106df4c7e))

## [17.1.6](https://github.com/microlinkhq/browserless/compare/v17.1.5...v17.1.6) (2026-12-18)

### Bug Fixes

* **goto:** keep a replayed animation on the virtual clock ([#1165](https://github.com/microlinkhq/browserless/issues/1165)) ([54943ef](https://github.com/microlinkhq/browserless/commit/54943ef26ce4430f5978d4f8ee09ce289392f93e))

## [17.1.5](https://github.com/microlinkhq/browserless/compare/v17.1.4...v17.1.5) (2026-12-18)

### Bug Fixes

* **screenshot:** retry a page or browser gone during the element wait ([#1164](https://github.com/microlinkhq/browserless/issues/1164)) ([4eb5edb](https://github.com/microlinkhq/browserless/commit/4eb5edb0d8d95927acd563457d6a75510a6e691f))

## [17.1.4](https://github.com/microlinkhq/browserless/compare/v17.1.3...v17.1.4) (2026-12-18)

### Bug Fixes

* **agent:** let settle surface errors other than a navigation ([#1159](https://github.com/microlinkhq/browserless/issues/1159)) ([e249f38](https://github.com/microlinkhq/browserless/commit/e249f383fff817a7b45d7762f16a5d2f6f3535ff))
* **agent:** validate only the options extract uses ([#1158](https://github.com/microlinkhq/browserless/issues/1158)) ([2da801b](https://github.com/microlinkhq/browserless/commit/2da801b0f4296825b3f7958b26b0d2bde825a359))

## [17.1.3](https://github.com/microlinkhq/browserless/compare/v17.1.2...v17.1.3) (2026-12-18)

### Bug Fixes

* **brand:** wait for a late scroll handler before ruling a layer out ([#1157](https://github.com/microlinkhq/browserless/issues/1157)) ([7592aa6](https://github.com/microlinkhq/browserless/commit/7592aa6d69f3157d8b15fd0738f08bd4f9aaff94))

## [17.1.2](https://github.com/microlinkhq/browserless/compare/v17.1.1...v17.1.2) (2026-12-18)

### Bug Fixes

* **screenshot:** paint cross-origin iframes below the viewport in a full page ([#1142](https://github.com/microlinkhq/browserless/issues/1142)) ([e4f4dfa](https://github.com/microlinkhq/browserless/commit/e4f4dfa3519fcdab576761c7cce83952ce4442a0))

## [17.1.1](https://github.com/microlinkhq/browserless/compare/v17.1.0...v17.1.1) (2026-12-18)

### Bug Fixes

* **screenshot:** write path only after the overlay succeeds ([#1150](https://github.com/microlinkhq/browserless/issues/1150)) ([c631dae](https://github.com/microlinkhq/browserless/commit/c631daefd0afea213ae1df63cf8a0bfeb0273db1))

## [17.1.0](https://github.com/microlinkhq/browserless/compare/v17.0.3...v17.1.0) (2026-12-18)

### Features

* **screenshot:** show the url in the overlay address bar ([#1148](https://github.com/microlinkhq/browserless/issues/1148)) ([9cca8b0](https://github.com/microlinkhq/browserless/commit/9cca8b022042b2af29aecdb4fbe86240867e983b))

## [17.0.3](https://github.com/microlinkhq/browserless/compare/v17.0.2...v17.0.3) (2026-12-18)

### Bug Fixes

* **screenshot:** draw the overlay frame as svg sized to the capture ([#1146](https://github.com/microlinkhq/browserless/issues/1146)) ([2b1df30](https://github.com/microlinkhq/browserless/commit/2b1df30fa5fe98239669d14a7ed98449add15b07)), closes [#1145](https://github.com/microlinkhq/browserless/issues/1145)

## [17.0.2](https://github.com/microlinkhq/browserless/compare/v17.0.1...v17.0.2) (2026-12-17)

### Bug Fixes

* **goto:** detach abortTypes when setup throws before navigating ([#1144](https://github.com/microlinkhq/browserless/issues/1144)) ([d6ee1b1](https://github.com/microlinkhq/browserless/commit/d6ee1b13bd45829c33ac6167107322f03bca1fbb)), closes [#1141](https://github.com/microlinkhq/browserless/issues/1141)

## [17.0.1](https://github.com/microlinkhq/browserless/compare/v17.0.0...v17.0.1) (2026-12-17)

### Bug Fixes

* **goto:** release interception when adblock enable fails late ([#1139](https://github.com/microlinkhq/browserless/issues/1139)) ([0e9b1a8](https://github.com/microlinkhq/browserless/commit/0e9b1a87687782b70d59e4c0112dd4af298b166f)), closes [#1102](https://github.com/microlinkhq/browserless/issues/1102)
* **screenshot:** encode overlays in the requested type ([#1143](https://github.com/microlinkhq/browserless/issues/1143)) ([02f12cc](https://github.com/microlinkhq/browserless/commit/02f12cc3567eb6fa8b2a03b289491f3aeaad5ea8))

## [17.0.0](https://github.com/microlinkhq/browserless/compare/v16.1.5...v17.0.0) (2026-12-16)

### ⚠ BREAKING CHANGES

* these exports are gone. None has a user in this
  repository or in the Microlink API.

  - @browserless/screenshot: createPrepare, dismissDialogs,
    captureWithNavigationRetry, waitForDomStability,
    scrollFullPageToLoadContent, expandOverflow, getPageMeta,
    checkPageReady, tryHydrateScroll, resolveScrollTimeout and
    prepareFullDocument. Use createCapture(goto) and its prepare and
    output steps instead of createPrepare.
  - @browserless/goto: goto.devices, goto.findDevice and
    goto.deviceDescriptors. Read them from goto.getDevice.
  - @browserless/devices: the syncChromeVersion, desktopUserAgent and
    hostDesktopPlatform statics.
  - @browserless/function: isHttpResponse and serializeResponse.
  - @browserless/capture/frames: frameCount.

  @browserless/benchmark is now private and stops publishing.

  Kept because something uses them: isWhiteScreenshot and
  SCREENSHOT_DEFAULT_OPTS (screenshot), DEFAULT_OPTS (pdf), inspect and
  pageAccessOf (function), goto.run, and a public @browserless/test,
  which html-get's tests install from npm.

### Code Refactoring

* remove unused public exports ([#1137](https://github.com/microlinkhq/browserless/issues/1137)) ([5e5e943](https://github.com/microlinkhq/browserless/commit/5e5e94351614fe17c27050f7b1481fbdc91da1f5))

## [16.1.5](https://github.com/microlinkhq/browserless/compare/v16.1.4...v16.1.5) (2026-12-16)

**Note:** Version bump only for package browserless

## [16.1.4](https://github.com/microlinkhq/browserless/compare/v16.1.3...v16.1.4) (2026-12-16)

### Bug Fixes

* **function:** apply retry on the default path ([#1135](https://github.com/microlinkhq/browserless/issues/1135)) ([d1f4422](https://github.com/microlinkhq/browserless/commit/d1f4422f51895041115eed5a1d77aee769da6aa9))

## [16.1.3](https://github.com/microlinkhq/browserless/compare/v16.1.2...v16.1.3) (2026-12-15)

### Bug Fixes

* **capture:** one device-pixel size, and frames bounds its own encoder ([#1132](https://github.com/microlinkhq/browserless/issues/1132)) ([75285d5](https://github.com/microlinkhq/browserless/commit/75285d5c41a13e6221cf7100e3651580a220f5dd)), closes [#1084](https://github.com/microlinkhq/browserless/issues/1084)

## [16.1.2](https://github.com/microlinkhq/browserless/compare/v16.1.1...v16.1.2) (2026-12-15)

### Bug Fixes

* click verified points instead of tripping puppeteer 26.2's shadow host coverage check ([#1134](https://github.com/microlinkhq/browserless/issues/1134)) ([5a04ad6](https://github.com/microlinkhq/browserless/commit/5a04ad6dee5f4e2dab7e54c12dc3e754cea78f5b)), closes [#1133](https://github.com/microlinkhq/browserless/issues/1133), references [#15927](https://github.com/microlinkhq/browserless/issues/15927)

## [16.1.1](https://github.com/microlinkhq/browserless/compare/v16.1.0...v16.1.1) (2026-12-15)

### Bug Fixes

* **release:** publish every scoped package as public ([#1131](https://github.com/microlinkhq/browserless/issues/1131)) ([e8dc63c](https://github.com/microlinkhq/browserless/commit/e8dc63c11770c6970ab1c051402c348760881390))

## [16.1.0](https://github.com/microlinkhq/browserless/compare/v16.0.0...v16.1.0) (2026-12-15)

### Features

* **brand:** follow scroll reveals that move content or grow a clip ([#1128](https://github.com/microlinkhq/browserless/issues/1128)) ([61af105](https://github.com/microlinkhq/browserless/commit/61af1057e28712bb5b7c2f6e9ca1a40a48a8941c)), references [#1123](https://github.com/microlinkhq/browserless/issues/1123)

## [16.0.0](https://github.com/microlinkhq/browserless/compare/v15.1.3...v16.0.0) (2026-12-14)

### ⚠ BREAKING CHANGES

* **lighthouse:** an unknown `preset` rejects with
  `Unknown Lighthouse preset` instead of running the default config.

### Bug Fixes

* **lighthouse:** throw on an unknown preset ([#1130](https://github.com/microlinkhq/browserless/issues/1130)) ([a5b34d5](https://github.com/microlinkhq/browserless/commit/a5b34d5229495341ee16056ab3e399a72601d753)), closes [#1083](https://github.com/microlinkhq/browserless/issues/1083)

## [15.1.3](https://github.com/microlinkhq/browserless/compare/v15.1.2...v15.1.3) (2026-12-14)

### Bug Fixes

* **screenshot:** keep animations disabled on the prettified page ([#1127](https://github.com/microlinkhq/browserless/issues/1127)) ([63849e0](https://github.com/microlinkhq/browserless/commit/63849e086019009f7d4beeb9a2dd3ef580c5d168)), closes [#1089](https://github.com/microlinkhq/browserless/issues/1089)

## [15.1.2](https://github.com/microlinkhq/browserless/compare/v15.1.1...v15.1.2) (2026-12-14)

### Bug Fixes

* **goto:** accept a trailing semicolon in the cookie header ([#1126](https://github.com/microlinkhq/browserless/issues/1126)) ([9ce4f27](https://github.com/microlinkhq/browserless/commit/9ce4f27615b97010e9a772cb10ec6db8d6dee5d8)), references [#1091](https://github.com/microlinkhq/browserless/issues/1091)

## [15.1.1](https://github.com/microlinkhq/browserless/compare/v15.1.0...v15.1.1) (2026-12-13)

**Note:** Version bump only for package browserless

## [15.1.0](https://github.com/microlinkhq/browserless/compare/v15.0.17...v15.1.0) (2026-12-13)

### Features

* **brand:** extract a page's design from what it shows ([#1122](https://github.com/microlinkhq/browserless/issues/1122)) ([15162b0](https://github.com/microlinkhq/browserless/commit/15162b00ec0513f15f9dbd3d971babff08671704))

## [15.0.17](https://github.com/microlinkhq/browserless/compare/v15.0.16...v15.0.17) (2026-12-12)

**Note:** Version bump only for package browserless

## [15.0.16](https://github.com/microlinkhq/browserless/compare/v15.0.15...v15.0.16) (2026-12-11)

### Bug Fixes

* **browserless:** relaunch after a failed launch instead of caching the error ([#1120](https://github.com/microlinkhq/browserless/issues/1120)) ([1c5787e](https://github.com/microlinkhq/browserless/commit/1c5787ee4532e4458c1d1dc8eaec80ca879bc854))

## [15.0.15](https://github.com/microlinkhq/browserless/compare/v15.0.14...v15.0.15) (2026-12-11)

### Bug Fixes

* **browserless:** don't leave an unhandled rejection when the browser fails to launch ([#1119](https://github.com/microlinkhq/browserless/issues/1119)) ([5b178a2](https://github.com/microlinkhq/browserless/commit/5b178a2e931747eb4764169d24e112066deeae47))

## [15.0.14](https://github.com/microlinkhq/browserless/compare/v15.0.13...v15.0.14) (2026-12-10)

**Note:** Version bump only for package browserless

## [15.0.13](https://github.com/microlinkhq/browserless/compare/v15.0.12...v15.0.13) (2026-12-10)

**Note:** Version bump only for package browserless

## [15.0.12](https://github.com/microlinkhq/browserless/compare/v15.0.11...v15.0.12) (2026-12-10)

### Bug Fixes

* **function:** build every template through buildTemplate again ([#1116](https://github.com/microlinkhq/browserless/issues/1116)) ([392df5d](https://github.com/microlinkhq/browserless/commit/392df5d64f3cb7ae916dd0fb2f94feed0c65f7cd)), references [#1096](https://github.com/microlinkhq/browserless/issues/1096)

## [15.0.11](https://github.com/microlinkhq/browserless/compare/v15.0.10...v15.0.11) (2026-12-10)

**Note:** Version bump only for package browserless

## [15.0.10](https://github.com/microlinkhq/browserless/compare/v15.0.9...v15.0.10) (2026-12-10)

**Note:** Version bump only for package browserless

## [15.0.9](https://github.com/microlinkhq/browserless/compare/v15.0.8...v15.0.9) (2026-12-10)

**Note:** Version bump only for package browserless

## [15.0.8](https://github.com/microlinkhq/browserless/compare/v15.0.7...v15.0.8) (2026-12-10)

**Note:** Version bump only for package browserless

## [15.0.7](https://github.com/microlinkhq/browserless/compare/v15.0.6...v15.0.7) (2026-12-10)

### Bug Fixes

* **benchmark:** drop the --firefox flag and the puppeteer-firefox fallback ([#1110](https://github.com/microlinkhq/browserless/issues/1110)) ([d47c65e](https://github.com/microlinkhq/browserless/commit/d47c65e278e1509818c5b3eb1af2898bcf3d9ea1)), closes [#1094](https://github.com/microlinkhq/browserless/issues/1094)

## [15.0.6](https://github.com/microlinkhq/browserless/compare/v15.0.5...v15.0.6) (2026-12-09)

### Bug Fixes

* **capture:** fail screenshot recordings on real frame errors, skip stalled frames ([#1109](https://github.com/microlinkhq/browserless/issues/1109)) ([33f8fb0](https://github.com/microlinkhq/browserless/commit/33f8fb0ded307211cca659e6a756493cee2b012e)), closes [#1093](https://github.com/microlinkhq/browserless/issues/1093)

## [15.0.5](https://github.com/microlinkhq/browserless/compare/v15.0.4...v15.0.5) (2026-12-09)

**Note:** Version bump only for package browserless

## [15.0.4](https://github.com/microlinkhq/browserless/compare/v15.0.3...v15.0.4) (2026-12-09)

### Bug Fixes

* **browserless:** keep WebGL working on macOS ([#1106](https://github.com/microlinkhq/browserless/issues/1106)) ([7a27661](https://github.com/microlinkhq/browserless/commit/7a276610a6597be25a4ab25f716575c696b84345)), closes [#1088](https://github.com/microlinkhq/browserless/issues/1088)

## [15.0.3](https://github.com/microlinkhq/browserless/compare/v15.0.2...v15.0.3) (2026-12-09)

### Bug Fixes

* **browserless:** make index.d.ts match the runtime and type-check it ([#1104](https://github.com/microlinkhq/browserless/issues/1104)) ([70a8c84](https://github.com/microlinkhq/browserless/commit/70a8c84c2aca06ac5215981fabfb7a1fd1e0c2cc)), closes [#1085](https://github.com/microlinkhq/browserless/issues/1085)

## [15.0.2](https://github.com/microlinkhq/browserless/compare/v15.0.1...v15.0.2) (2026-12-09)

### Bug Fixes

* **screenshot:** throw when the requested element never becomes visible ([#1103](https://github.com/microlinkhq/browserless/issues/1103)) ([ef4de09](https://github.com/microlinkhq/browserless/commit/ef4de09e3ff5db468aff4c16225363070f8a4fda)), closes [#1080](https://github.com/microlinkhq/browserless/issues/1080)

## [15.0.1](https://github.com/microlinkhq/browserless/compare/v15.0.0...v15.0.1) (2026-12-09)

### Bug Fixes

* **goto:** keep one onPageRequest listener per page ([#1100](https://github.com/microlinkhq/browserless/issues/1100)) ([81569ef](https://github.com/microlinkhq/browserless/commit/81569ef8eb8bafa56e98251f900135f2671710c6)), closes [#1078](https://github.com/microlinkhq/browserless/issues/1078)

## [15.0.0](https://github.com/microlinkhq/browserless/compare/v14.9.1...v15.0.0) (2026-12-09)

### ⚠ BREAKING CHANGES

* untangle the monorepo so a change lands in one package (#1096)

### Features

* untangle the monorepo so a change lands in one package ([#1096](https://github.com/microlinkhq/browserless/issues/1096)) ([f6f8911](https://github.com/microlinkhq/browserless/commit/f6f891196d8f1f1d619c99945b3fe7fe80df4f76))

## [14.9.1](https://github.com/microlinkhq/browserless/compare/v14.9.0...v14.9.1) (2026-12-07)

**Note:** Version bump only for package browserless

## [14.9.0](https://github.com/microlinkhq/browserless/compare/v14.8.1...v14.9.0) (2026-12-06)

### Features

* **function:** pageAccess lets createFunction skip the parse ([#1071](https://github.com/microlinkhq/browserless/issues/1071)) ([91facba](https://github.com/microlinkhq/browserless/commit/91facba02b3cd7b7196ab726016248c3a10f239b))

## [14.8.1](https://github.com/microlinkhq/browserless/compare/v14.8.0...v14.8.1) (2026-12-06)

### Bug Fixes

* **screenshot:** fail a full-page webp over webp's side limit with EIMAGESIZE ([#1067](https://github.com/microlinkhq/browserless/issues/1067)) ([d4de62c](https://github.com/microlinkhq/browserless/commit/d4de62c4c031cf67d85bfe81b62e6694f101f0bc))

## [14.8.0](https://github.com/microlinkhq/browserless/compare/v14.7.4...v14.8.0) (2026-12-06)

### Features

* **function:** usesPage skips the page analysis, onAttemptFailed can stop a getPage retry ([#1068](https://github.com/microlinkhq/browserless/issues/1068)) ([c7c5442](https://github.com/microlinkhq/browserless/commit/c7c5442408051e32d8107fb76c6f4d3d9e8e350f))

## [14.7.4](https://github.com/microlinkhq/browserless/compare/v14.7.3...v14.7.4) (2026-12-02)

### Bug Fixes

* **capture:** keep the clock when an iframe is removed ([#1064](https://github.com/microlinkhq/browserless/issues/1064)) ([5c9f870](https://github.com/microlinkhq/browserless/commit/5c9f870bb2aec1fbd522e5df22d5ff67a5504368))

## [14.7.3](https://github.com/microlinkhq/browserless/compare/v14.7.2...v14.7.3) (2026-12-01)

**Note:** Version bump only for package browserless

## [14.7.2](https://github.com/microlinkhq/browserless/compare/v14.7.1...v14.7.2) (2026-11-30)

### Bug Fixes

* **capture:** keep pages working as in a browser in the frames mode ([#1060](https://github.com/microlinkhq/browserless/issues/1060)) ([39add97](https://github.com/microlinkhq/browserless/commit/39add97797f60f2507ab0b3fb426c1a9aefce21d))
* **capture:** keep the frames mode going when the page misbehaves ([#1059](https://github.com/microlinkhq/browserless/issues/1059)) ([a3d0d16](https://github.com/microlinkhq/browserless/commit/a3d0d16b4bd3b0087d6af1a6e1d25288c7940a63))

## [14.7.1](https://github.com/microlinkhq/browserless/compare/v14.7.0...v14.7.1) (2026-11-29)

### Bug Fixes

* **capture:** match the page's scale and colors in the frames mode ([#1058](https://github.com/microlinkhq/browserless/issues/1058)) ([69a607b](https://github.com/microlinkhq/browserless/commit/69a607b3c27bb47c701917a17caba6d6a19b76bf))

## [14.7.0](https://github.com/microlinkhq/browserless/compare/v14.6.2...v14.7.0) (2026-11-29)

### Features

* **goto:** stubStylesheets answers aborted stylesheets with an empty 200 ([#1057](https://github.com/microlinkhq/browserless/issues/1057)) ([01a1338](https://github.com/microlinkhq/browserless/commit/01a133882f4d1ca274c6aae61702d16519a0786f))

## [14.6.2](https://github.com/microlinkhq/browserless/compare/v14.6.1...v14.6.2) (2026-11-29)

### Bug Fixes

* **capture:** encode frames whose width or height is odd ([#1056](https://github.com/microlinkhq/browserless/issues/1056)) ([ffad980](https://github.com/microlinkhq/browserless/commit/ffad98026aa4babcd534a08d55d9614331a304fe))

## [14.6.1](https://github.com/microlinkhq/browserless/compare/v14.6.0...v14.6.1) (2026-11-29)

### Bug Fixes

* **capture:** keep the frames clock from outrunning real time during goto ([#1055](https://github.com/microlinkhq/browserless/issues/1055)) ([99d61b0](https://github.com/microlinkhq/browserless/commit/99d61b0c8fa85bd4839d9e91131958eef75233f8))

## [14.6.0](https://github.com/microlinkhq/browserless/compare/v14.5.0...v14.6.0) (2026-11-29)

### Features

* **capture:** add the frames mode, stepped on a virtual clock ([#1052](https://github.com/microlinkhq/browserless/issues/1052)) ([4498676](https://github.com/microlinkhq/browserless/commit/4498676ee33fa34c388170f1b2c65ab0630b163e)), references [timesnap#64](https://github.com/timesnap/issues/64) [timesnap#41](https://github.com/timesnap/issues/41)

## [14.5.0](https://github.com/microlinkhq/browserless/compare/v14.4.0...v14.5.0) (2026-11-27)

### Features

* **goto:** add HaGeZi Multi PRO to the adblock engine ([#1053](https://github.com/microlinkhq/browserless/issues/1053)) ([a2d3204](https://github.com/microlinkhq/browserless/commit/a2d320497585c959954ad4a4bf0471ef6e154cd2))

## [14.4.0](https://github.com/microlinkhq/browserless/compare/v14.3.3...v14.4.0) (2026-11-26)

### Features

* **capture:** add `untilLoaded` to the record mode ([#1051](https://github.com/microlinkhq/browserless/issues/1051)) ([e41d8b7](https://github.com/microlinkhq/browserless/commit/e41d8b7a06ab6c69012cea450af14e4a263df93a))

## [14.3.3](https://github.com/microlinkhq/browserless/compare/v14.3.2...v14.3.3) (2026-11-26)

**Note:** Version bump only for package browserless

## [14.3.2](https://github.com/microlinkhq/browserless/compare/v14.3.1...v14.3.2) (2026-11-22)

### Bug Fixes

* **screenshot:** close consent banners that open while the page is scrolled ([#1047](https://github.com/microlinkhq/browserless/issues/1047)) ([9f4c3db](https://github.com/microlinkhq/browserless/commit/9f4c3db8f9aa0da12e56b5a2e1927062c87d9666))
* **screenshot:** give a scroll-locked page autoconsent's poll to find its banner ([#1048](https://github.com/microlinkhq/browserless/issues/1048)) ([7aae797](https://github.com/microlinkhq/browserless/commit/7aae7972fc2a9263086ad11bcc5e8b56b5e5a486))

### Performance Improvements

* drop two waits that cannot change the capture ([#1046](https://github.com/microlinkhq/browserless/issues/1046)) ([c433a4b](https://github.com/microlinkhq/browserless/commit/c433a4b598253ef59bd61fc9f96e61a91e9740ed))

## [14.3.1](https://github.com/microlinkhq/browserless/compare/v14.3.0...v14.3.1) (2026-11-22)

### Bug Fixes

* **screenshot:** skip decoding images that draw nothing ([#1045](https://github.com/microlinkhq/browserless/issues/1045)) ([dd36f84](https://github.com/microlinkhq/browserless/commit/dd36f84a575aaf3e614c830c8da582d9924b68f2))

## [14.3.0](https://github.com/microlinkhq/browserless/compare/v14.2.0...v14.3.0) (2026-11-21)

### Features

* **capture:** add page.record() mode ([#914](https://github.com/microlinkhq/browserless/issues/914)) ([fb1833d](https://github.com/microlinkhq/browserless/commit/fb1833d8e14da76ed308401419917f5170b1adfb))
* **pdf:** prepare pages with the screenshot pipeline ([#1044](https://github.com/microlinkhq/browserless/issues/1044)) ([af44721](https://github.com/microlinkhq/browserless/commit/af44721e571e302f88a584688367aaea73b34ace))

## [14.2.0](https://github.com/microlinkhq/browserless/compare/v14.1.14...v14.2.0) (2026-11-20)

### Features

* **screenshot:** wait for unfinished viewports and closed cookie banners before capture ([#1041](https://github.com/microlinkhq/browserless/issues/1041)) ([2eff029](https://github.com/microlinkhq/browserless/commit/2eff029043047c68227135a09a5c34f898254d3b))

### Bug Fixes

* **goto:** keep the early prehide working when one selector is invalid ([#1043](https://github.com/microlinkhq/browserless/issues/1043)) ([6bd4acc](https://github.com/microlinkhq/browserless/commit/6bd4acc99ff5cb968810074670dfba6555b17052)), references [#1042](https://github.com/microlinkhq/browserless/issues/1042) [#1042](https://github.com/microlinkhq/browserless/issues/1042)

## [14.1.14](https://github.com/microlinkhq/browserless/compare/v14.1.13...v14.1.14) (2026-11-17)

**Note:** Version bump only for package browserless

## [14.1.13](https://github.com/microlinkhq/browserless/compare/v14.1.12...v14.1.13) (2026-11-16)

**Note:** Version bump only for package browserless

## [14.1.12](https://github.com/microlinkhq/browserless/compare/v14.1.11...v14.1.12) (2026-11-16)

**Note:** Version bump only for package browserless

## [14.1.11](https://github.com/microlinkhq/browserless/compare/v14.1.10...v14.1.11) (2026-11-15)

**Note:** Version bump only for package browserless

## [14.1.10](https://github.com/microlinkhq/browserless/compare/v14.1.9...v14.1.10) (2026-11-10)

**Note:** Version bump only for package browserless

## [14.1.9](https://github.com/microlinkhq/browserless/compare/v14.1.8...v14.1.9) (2026-11-09)

**Note:** Version bump only for package browserless

## [14.1.8](https://github.com/microlinkhq/browserless/compare/v14.1.7...v14.1.8) (2026-11-07)

**Note:** Version bump only for package browserless

## [14.1.7](https://github.com/microlinkhq/browserless/compare/v14.1.6...v14.1.7) (2026-11-07)

### Bug Fixes

* **browserless:** handle the rejection of an unused browser context ([#1028](https://github.com/microlinkhq/browserless/issues/1028)) ([dd5a04a](https://github.com/microlinkhq/browserless/commit/dd5a04a6641b80343b06f3fad02451f1000acc02)), closes [#1019](https://github.com/microlinkhq/browserless/issues/1019)

## [14.1.6](https://github.com/microlinkhq/browserless/compare/v14.1.5...v14.1.6) (2026-11-07)

**Note:** Version bump only for package browserless

## [14.1.5](https://github.com/microlinkhq/browserless/compare/v14.1.4...v14.1.5) (2026-11-06)

**Note:** Version bump only for package browserless

## [14.1.4](https://github.com/microlinkhq/browserless/compare/v14.1.3...v14.1.4) (2026-11-05)

### Bug Fixes

* **browserless:** a call after destroyContext rejects instead of reopening ([#1023](https://github.com/microlinkhq/browserless/issues/1023)) ([3c71f19](https://github.com/microlinkhq/browserless/commit/3c71f19e33623788b2e5b1c5e4d222342675b2a9)), closes [#1018](https://github.com/microlinkhq/browserless/issues/1018)

## [14.1.3](https://github.com/microlinkhq/browserless/compare/v14.1.2...v14.1.3) (2026-11-03)

### Bug Fixes

* **browserless:** a call running when its context is destroyed does not retry ([#1017](https://github.com/microlinkhq/browserless/issues/1017)) ([0efe6b8](https://github.com/microlinkhq/browserless/commit/0efe6b8fb3f289d0d402afdf0933387057162bfe))

## [14.1.2](https://github.com/microlinkhq/browserless/compare/v14.1.1...v14.1.2) (2026-11-03)

### Bug Fixes

* **browserless:** keep proxy credentials out of Chromium ([#1016](https://github.com/microlinkhq/browserless/issues/1016)) ([54e15bf](https://github.com/microlinkhq/browserless/commit/54e15bf60127dded24a72abb79b1d2dd1c639e3c))

## [14.1.1](https://github.com/microlinkhq/browserless/compare/v14.1.0...v14.1.1) (2026-11-01)

### Bug Fixes

* **agent:** hand the decision model the state ai prepared ([#1011](https://github.com/microlinkhq/browserless/issues/1011)) ([b693f8f](https://github.com/microlinkhq/browserless/commit/b693f8fcd5ed64cc7ee20eb72908503db78ef7ae))

## [14.1.0](https://github.com/microlinkhq/browserless/compare/v14.0.33...v14.1.0) (2026-10-27)

### Features

* **function:** pass function values under `args` ([#1009](https://github.com/microlinkhq/browserless/issues/1009)) ([c9801c6](https://github.com/microlinkhq/browserless/commit/c9801c6920c6728f84e3b0f1899da6ea26203f9e))

## [14.0.33](https://github.com/microlinkhq/browserless/compare/v14.0.32...v14.0.33) (2026-10-27)

**Note:** Version bump only for package browserless

## [14.0.32](https://github.com/microlinkhq/browserless/compare/v14.0.31...v14.0.32) (2026-10-26)

**Note:** Version bump only for package browserless

## [14.0.31](https://github.com/microlinkhq/browserless/compare/v14.0.30...v14.0.31) (2026-10-23)

**Note:** Version bump only for package browserless

## [14.0.30](https://github.com/microlinkhq/browserless/compare/v14.0.29...v14.0.30) (2026-10-22)

### Bug Fixes

* add the browser socket to a hosts list ([#1003](https://github.com/microlinkhq/browserless/issues/1003)) ([8d85005](https://github.com/microlinkhq/browserless/commit/8d8500587446b20e35a511362b3bb51494665407))

## [14.0.29](https://github.com/microlinkhq/browserless/compare/v14.0.28...v14.0.29) (2026-10-22)

**Note:** Version bump only for package browserless

## [14.0.28](https://github.com/microlinkhq/browserless/compare/v14.0.27...v14.0.28) (2026-10-22)

**Note:** Version bump only for package browserless

## [14.0.27](https://github.com/microlinkhq/browserless/compare/v14.0.26...v14.0.27) (2026-10-20)

**Note:** Version bump only for package browserless

## [14.0.26](https://github.com/microlinkhq/browserless/compare/v14.0.25...v14.0.26) (2026-10-19)

**Note:** Version bump only for package browserless

## [14.0.25](https://github.com/microlinkhq/browserless/compare/v14.0.24...v14.0.25) (2026-10-14)

**Note:** Version bump only for package browserless

## [14.0.24](https://github.com/microlinkhq/browserless/compare/v14.0.23...v14.0.24) (2026-10-14)

### Bug Fixes

* **function:** pass the browser socket as an isolate egress exception ([#994](https://github.com/microlinkhq/browserless/issues/994)) ([c1ce767](https://github.com/microlinkhq/browserless/commit/c1ce7677ae68e56fc32e1edce061c45985e56c0b))

## [14.0.23](https://github.com/microlinkhq/browserless/compare/v14.0.22...v14.0.23) (2026-10-13)

**Note:** Version bump only for package browserless

## [14.0.22](https://github.com/microlinkhq/browserless/compare/v14.0.21...v14.0.22) (2026-10-13)

**Note:** Version bump only for package browserless

## [14.0.21](https://github.com/microlinkhq/browserless/compare/v14.0.20...v14.0.21) (2026-10-13)

### Bug Fixes

* respawn Chrome when it stops answering CDP ([#988](https://github.com/microlinkhq/browserless/issues/988)) ([17ee2f4](https://github.com/microlinkhq/browserless/commit/17ee2f471e38382eabd970abeb427c88ca100c65))

## [14.0.20](https://github.com/microlinkhq/browserless/compare/v14.0.19...v14.0.20) (2026-10-13)

**Note:** Version bump only for package browserless

## [14.0.19](https://github.com/microlinkhq/browserless/compare/v14.0.18...v14.0.19) (2026-10-13)

**Note:** Version bump only for package browserless

## [14.0.18](https://github.com/microlinkhq/browserless/compare/v14.0.17...v14.0.18) (2026-10-10)

**Note:** Version bump only for package browserless

## [14.0.17](https://github.com/microlinkhq/browserless/compare/v14.0.16...v14.0.17) (2026-10-09)

### Bug Fixes

* **screenshot:** scale full-page captures past the png budget ([#986](https://github.com/microlinkhq/browserless/issues/986)) ([9f55486](https://github.com/microlinkhq/browserless/commit/9f55486154cfdf5c4714b69a51f9c48c0f554634))

## [14.0.16](https://github.com/microlinkhq/browserless/compare/v14.0.15...v14.0.16) (2026-10-09)

**Note:** Version bump only for package browserless

## [14.0.15](https://github.com/microlinkhq/browserless/compare/v14.0.14...v14.0.15) (2026-10-09)

### Performance Improvements

* **agent:** read a shared scope's text once per snapshot ([#984](https://github.com/microlinkhq/browserless/issues/984)) ([23987d6](https://github.com/microlinkhq/browserless/commit/23987d65ce4bae87430ba5e25dcfbf29e08ef1b0))

## [14.0.14](https://github.com/microlinkhq/browserless/compare/v14.0.13...v14.0.14) (2026-10-08)

### Bug Fixes

* **agent:** wait for a delayed same-tab navigation before observing ([#979](https://github.com/microlinkhq/browserless/issues/979)) ([7f10496](https://github.com/microlinkhq/browserless/commit/7f1049602cf982314a588eaedd04c7822e2ca110))

## [14.0.13](https://github.com/microlinkhq/browserless/compare/v14.0.12...v14.0.13) (2026-10-08)

### Bug Fixes

* **agent:** observe a control again only after it stops being busy ([#978](https://github.com/microlinkhq/browserless/issues/978)) ([22b2f49](https://github.com/microlinkhq/browserless/commit/22b2f4947fe61e70e30713a6c6eb23d572fd5550))

## [14.0.12](https://github.com/microlinkhq/browserless/compare/v14.0.11...v14.0.12) (2026-10-08)

### Bug Fixes

* **agent:** find listbox options that render outside aria-controls ([#977](https://github.com/microlinkhq/browserless/issues/977)) ([5cd1023](https://github.com/microlinkhq/browserless/commit/5cd10238b4e67861bff91f2c5aedccc75cb6d34a))

## [14.0.11](https://github.com/microlinkhq/browserless/compare/v14.0.10...v14.0.11) (2026-10-08)

### Bug Fixes

* **agent:** index in-flow icon controls that have no accessible name ([#976](https://github.com/microlinkhq/browserless/issues/976)) ([dcf45ee](https://github.com/microlinkhq/browserless/commit/dcf45ee319c4dc8c0831a214c03043cc41351a47))

## [14.0.10](https://github.com/microlinkhq/browserless/compare/v14.0.9...v14.0.10) (2026-10-08)

### Bug Fixes

* **agent:** hit-test each line of a wrapping link ([#974](https://github.com/microlinkhq/browserless/issues/974)) ([196566f](https://github.com/microlinkhq/browserless/commit/196566f3e3f2dc8a22947cb0d552bc7a1620904c))
* **agent:** offer a transparent checkbox through its visible label ([#975](https://github.com/microlinkhq/browserless/issues/975)) ([1637c72](https://github.com/microlinkhq/browserless/commit/1637c72f723aac9f2486340b79c11823288d594a))

## [14.0.9](https://github.com/microlinkhq/browserless/compare/v14.0.8...v14.0.9) (2026-10-08)

### Bug Fixes

* **agent:** let the text helper clear a field with an empty string ([#973](https://github.com/microlinkhq/browserless/issues/973)) ([1c6dcfe](https://github.com/microlinkhq/browserless/commit/1c6dcfec443b908440070af82d6fa07901ab2aee))
* **agent:** report an indeterminate checkbox as mixed ([#972](https://github.com/microlinkhq/browserless/issues/972)) ([0765c3d](https://github.com/microlinkhq/browserless/commit/0765c3d4a79152e859d8c86bdffaf80da205b1e8))

## [14.0.8](https://github.com/microlinkhq/browserless/compare/v14.0.7...v14.0.8) (2026-10-08)

### Bug Fixes

* **agent:** report aria-pressed so a toggle is not clicked blind ([#971](https://github.com/microlinkhq/browserless/issues/971)) ([e2978bd](https://github.com/microlinkhq/browserless/commit/e2978bdce61d30b6414b6c133d1ca1d24ef821f3))

## [14.0.7](https://github.com/microlinkhq/browserless/compare/v14.0.6...v14.0.7) (2026-10-08)

### Bug Fixes

* **agent:** keep an element's own text when aria-labelledby lists itself ([#970](https://github.com/microlinkhq/browserless/issues/970)) ([adbfd4a](https://github.com/microlinkhq/browserless/commit/adbfd4a07a9c859345a594c4cd35e9fb54171c06))

## [14.0.6](https://github.com/microlinkhq/browserless/compare/v14.0.5...v14.0.6) (2026-10-08)

### Bug Fixes

* **agent:** do not name an unlabeled select from its options ([#969](https://github.com/microlinkhq/browserless/issues/969)) ([ab210ef](https://github.com/microlinkhq/browserless/commit/ab210efd2a38a0b2288559728a877cf348cfdd09))

## [14.0.5](https://github.com/microlinkhq/browserless/compare/v14.0.4...v14.0.5) (2026-10-08)

### Bug Fixes

* **agent:** keep a literal arrow in an ordinary control label ([#967](https://github.com/microlinkhq/browserless/issues/967)) ([164be05](https://github.com/microlinkhq/browserless/commit/164be0519410f1622e224a0070b34c9d9de84793))
* **agent:** name a button from its text, not its value ([#968](https://github.com/microlinkhq/browserless/issues/968)) ([96c16a7](https://github.com/microlinkhq/browserless/commit/96c16a7f789a8e5d43b284b613612a31c90581be))

## [14.0.4](https://github.com/microlinkhq/browserless/compare/v14.0.3...v14.0.4) (2026-10-08)

### Bug Fixes

* **agent:** index pointer rows the element table could not see ([#966](https://github.com/microlinkhq/browserless/issues/966)) ([25a9564](https://github.com/microlinkhq/browserless/commit/25a9564a4877f661604c364ae430696635a7e549))
* **agent:** tell the text helper which same-labeled field it is filling ([#965](https://github.com/microlinkhq/browserless/issues/965)) ([8b92ba1](https://github.com/microlinkhq/browserless/commit/8b92ba16d03e3f736f2dcb701f88169c6202e10a))

## [14.0.3](https://github.com/microlinkhq/browserless/compare/v14.0.2...v14.0.3) (2026-10-08)

### Bug Fixes

* **agent:** read form text through the native innerText getter ([#964](https://github.com/microlinkhq/browserless/issues/964)) ([bb5f1fc](https://github.com/microlinkhq/browserless/commit/bb5f1fc698edf27c8c82489ca27ec53f8bf9aa42))

## [14.0.2](https://github.com/microlinkhq/browserless/compare/v14.0.1...v14.0.2) (2026-10-08)

### Performance Improvements

* **agent:** skip off-screen subtrees when reading page text ([#963](https://github.com/microlinkhq/browserless/issues/963)) ([ec2ce8c](https://github.com/microlinkhq/browserless/commit/ec2ce8c915205892fd69dca38569c3de460efa69))

## [14.0.1](https://github.com/microlinkhq/browserless/compare/v14.0.0...v14.0.1) (2026-10-08)

### Bug Fixes

* **agent:** hide the node map and stop when a field value is missing ([#962](https://github.com/microlinkhq/browserless/issues/962)) ([8b18674](https://github.com/microlinkhq/browserless/commit/8b186743962e540f58579614c86d22e1421e7518))

## [14.0.0](https://github.com/microlinkhq/browserless/compare/v13.16.4...v14.0.0) (2026-10-08)

### ⚠ BREAKING CHANGES

* **agent:** page.extract(instruction, schema) is removed.
* **agent:** results are plain objects. `status: 'done'` is now
  `'success'`, `await result()` is `await result.profiling()`, extract's data is
  in `data`, and BlockedError is no longer thrown but returned as `error`.
* **agent:** the default export no longer runs a goal.
* **agent:** the value extract resolves to is a function carrying the
  data, so `typeof` is 'function' and deep equality needs `.toJSON()`.

### Features

* **agent:** page.goal and page.extract, plus browserless exec ([#958](https://github.com/microlinkhq/browserless/issues/958)) ([b6ca363](https://github.com/microlinkhq/browserless/commit/b6ca3636f7e7f3da3d536f55bfe9beec70311b06)), references [#960](https://github.com/microlinkhq/browserless/issues/960)

## [13.16.4](https://github.com/microlinkhq/browserless/compare/v13.16.3...v13.16.4) (2026-10-07)

**Note:** Version bump only for package browserless

## [13.16.3](https://github.com/microlinkhq/browserless/compare/v13.16.2...v13.16.3) (2026-10-06)

**Note:** Version bump only for package browserless

## [13.16.2](https://github.com/microlinkhq/browserless/compare/v13.16.1...v13.16.2) (2026-10-01)

**Note:** Version bump only for package browserless

## [13.16.1](https://github.com/microlinkhq/browserless/compare/v13.16.0...v13.16.1) (2026-10-01)

**Note:** Version bump only for package browserless

## [13.16.0](https://github.com/microlinkhq/browserless/compare/v13.15.0...v13.16.0) (2026-10-01)

### Features

* **function:** take the page from the target instead of enumerating ([#954](https://github.com/microlinkhq/browserless/issues/954)) ([ed5131d](https://github.com/microlinkhq/browserless/commit/ed5131d2773dba02966e897265a726c59cfe20ae)), references [#952](https://github.com/microlinkhq/browserless/issues/952)

## [13.15.0](https://github.com/microlinkhq/browserless/compare/v13.14.2...v13.15.0) (2026-10-01)

### Features

* **function:** name the spans spent reaching the page ([#953](https://github.com/microlinkhq/browserless/issues/953)) ([090dc13](https://github.com/microlinkhq/browserless/commit/090dc13ab8e6666b02ca9c3dcdd874c4b26a7964))

## [13.14.2](https://github.com/microlinkhq/browserless/compare/v13.14.1...v13.14.2) (2026-09-30)

### Bug Fixes

* **function:** resolve the supplied page without a CDP round trip ([#952](https://github.com/microlinkhq/browserless/issues/952)) ([089dee5](https://github.com/microlinkhq/browserless/commit/089dee53e14f6c1ce20ca69ce8715fbb17dfb2f7))

## [13.14.1](https://github.com/microlinkhq/browserless/compare/v13.14.0...v13.14.1) (2026-09-30)

**Note:** Version bump only for package browserless

## [13.14.0](https://github.com/microlinkhq/browserless/compare/v13.13.1...v13.14.0) (2026-09-29)

### Features

* **function:** resolve page methods when the snippet asks for them ([#950](https://github.com/microlinkhq/browserless/issues/950)) ([50bf036](https://github.com/microlinkhq/browserless/commit/50bf0368813985c35d6a3a6477223c35859bd88f))

## [13.13.1](https://github.com/microlinkhq/browserless/compare/v13.13.0...v13.13.1) (2026-09-28)

**Note:** Version bump only for package browserless

## [13.13.0](https://github.com/microlinkhq/browserless/compare/v13.12.5...v13.13.0) (2026-09-26)

### Features

* **function:** let a caller supply the page and keep the context ([#948](https://github.com/microlinkhq/browserless/issues/948)) ([ed1578a](https://github.com/microlinkhq/browserless/commit/ed1578a924b7b3a719c8724cc26b02e73f502d43))

## [13.12.5](https://github.com/microlinkhq/browserless/compare/v13.12.4...v13.12.5) (2026-09-26)

### Bug Fixes

* **goto:** keep a full idle window on screenshot and PDF retries ([#945](https://github.com/microlinkhq/browserless/issues/945)) ([56b046a](https://github.com/microlinkhq/browserless/commit/56b046acc55c9315d068580929b9e00a033d5f63)), references [#941](https://github.com/microlinkhq/browserless/issues/941)
* **screenshot:** wait for lazy images in the viewport ([#947](https://github.com/microlinkhq/browserless/issues/947)) ([e39abd7](https://github.com/microlinkhq/browserless/commit/e39abd763882f51b73e1869a9a77a81e1879d18d))

## [13.12.4](https://github.com/microlinkhq/browserless/compare/v13.12.3...v13.12.4) (2026-09-21)

### Performance Improvements

* **function:** build the template once and fill the user code per call ([#943](https://github.com/microlinkhq/browserless/issues/943)) ([7cbc5be](https://github.com/microlinkhq/browserless/commit/7cbc5be4a35f0ce9bb0b4ad31d22867fcdd23326))

## [13.12.3](https://github.com/microlinkhq/browserless/compare/v13.12.2...v13.12.3) (2026-09-21)

**Note:** Version bump only for package browserless

## [13.12.2](https://github.com/microlinkhq/browserless/compare/v13.12.1...v13.12.2) (2026-09-20)

### Performance Improvements

* **goto:** credit the network idle window already served ([#941](https://github.com/microlinkhq/browserless/issues/941)) ([96a3d3d](https://github.com/microlinkhq/browserless/commit/96a3d3d18adaf5f68e0fa7a27aa6b21b19303911))

## [13.12.1](https://github.com/microlinkhq/browserless/compare/v13.12.0...v13.12.1) (2026-09-20)

### Bug Fixes

* **function:** bump isolated-function to 0.2.7 ([cb08f0a](https://github.com/microlinkhq/browserless/commit/cb08f0a8fc0092bd255378f72762f6185d26c551))

## [13.12.0](https://github.com/microlinkhq/browserless/compare/v13.11.2...v13.12.0) (2026-09-20)

### Features

* **function:** export inspect for page calls ([#940](https://github.com/microlinkhq/browserless/issues/940)) ([378cd06](https://github.com/microlinkhq/browserless/commit/378cd064ef34d60cab559459fc8594fd52884a44))

## [13.11.2](https://github.com/microlinkhq/browserless/compare/v13.11.1...v13.11.2) (2026-09-20)

### Bug Fixes

* **screenshot:** keep the capture binary until it is returned ([#938](https://github.com/microlinkhq/browserless/issues/938)) ([352757e](https://github.com/microlinkhq/browserless/commit/352757ea59337118ebcf8dbcbe4b60a4740abc34))

## [13.11.1](https://github.com/microlinkhq/browserless/compare/v13.11.0...v13.11.1) (2026-09-20)

### Bug Fixes

* **function:** pass url into stub-page templates ([#939](https://github.com/microlinkhq/browserless/issues/939)) ([5c04d07](https://github.com/microlinkhq/browserless/commit/5c04d07f7889ddb7e384898e0426fb2931b52000))

## [13.11.0](https://github.com/microlinkhq/browserless/compare/v13.10.1...v13.11.0) (2026-09-19)

### Features

* **function:** add extendPage ([#937](https://github.com/microlinkhq/browserless/issues/937)) ([8dbd970](https://github.com/microlinkhq/browserless/commit/8dbd970637412366f3c868a55ee0cde73741e823))

## [13.10.1](https://github.com/microlinkhq/browserless/compare/v13.10.0...v13.10.1) (2026-09-17)

### Bug Fixes

* use @kikobeats/got to support Node.js 24.20 ([#936](https://github.com/microlinkhq/browserless/issues/936)) ([c607fa6](https://github.com/microlinkhq/browserless/commit/c607fa6180ad8985238fa9fc5f2438fc8610afe6)), references [nodejs/node#64847](https://github.com/nodejs/node/issues/64847)

## [13.10.0](https://github.com/microlinkhq/browserless/compare/v13.9.23...v13.10.0) (2026-09-16)

### Features

* **function:** pass url into user functions ([#935](https://github.com/microlinkhq/browserless/issues/935)) ([e0de015](https://github.com/microlinkhq/browserless/commit/e0de015ff06a6c19e3ea075e94edfbec87147835))

## [13.9.23](https://github.com/microlinkhq/browserless/compare/v13.9.22...v13.9.23) (2026-09-14)

### Bug Fixes

* **errors:** treat Connection closed as context reset ([#934](https://github.com/microlinkhq/browserless/issues/934)) ([b896195](https://github.com/microlinkhq/browserless/commit/b8961951e14d294900b450654a364b2b3924d127))

## [13.9.22](https://github.com/microlinkhq/browserless/compare/v13.9.21...v13.9.22) (2026-09-13)

### Bug Fixes

* **devices:** derive the default desktop identity from the host OS ([#932](https://github.com/microlinkhq/browserless/issues/932)) ([ece0f27](https://github.com/microlinkhq/browserless/commit/ece0f2761c423e7f8f1cdf6bf365db989e3ab410)), references [#929](https://github.com/microlinkhq/browserless/issues/929)
* **goto:** deny notifications by default ([#931](https://github.com/microlinkhq/browserless/issues/931)) ([9670a9a](https://github.com/microlinkhq/browserless/commit/9670a9a17b45a33eb11f0906ec434ace6e3acfdc)), references [#922](https://github.com/microlinkhq/browserless/issues/922)
* **goto:** dismiss notification opt-in overlays ([#933](https://github.com/microlinkhq/browserless/issues/933)) ([784b7b5](https://github.com/microlinkhq/browserless/commit/784b7b593628b4856adad4a688e500ad4ed4835b)), references [#922](https://github.com/microlinkhq/browserless/issues/922)

## [13.9.21](https://github.com/microlinkhq/browserless/compare/v13.9.20...v13.9.21) (2026-09-12)

### Bug Fixes

* **goto:** run overlay dismissal in an isolated world ([#925](https://github.com/microlinkhq/browserless/issues/925)) ([816f421](https://github.com/microlinkhq/browserless/commit/816f421d5b273db9e9c16bcb8478cd405ae3b626))

## [13.9.20](https://github.com/microlinkhq/browserless/compare/v13.9.19...v13.9.20) (2026-09-12)

### Bug Fixes

* **goto:** run autoconsent in an isolated world ([#926](https://github.com/microlinkhq/browserless/issues/926)) ([38a6716](https://github.com/microlinkhq/browserless/commit/38a67163a5e9d959f7244f394fc50ff8c311edbe))

## [13.9.19](https://github.com/microlinkhq/browserless/compare/v13.9.18...v13.9.19) (2026-09-12)

### Bug Fixes

* **goto:** emulate a screen consistent with the device viewport ([#923](https://github.com/microlinkhq/browserless/issues/923)) ([ea04f0b](https://github.com/microlinkhq/browserless/commit/ea04f0b928fd4d7ed5969be28be9349e648a400d))
* **goto:** send UA Client Hints consistent with the user agent ([#929](https://github.com/microlinkhq/browserless/issues/929)) ([161e40d](https://github.com/microlinkhq/browserless/commit/161e40d328d96bb8a11064d7ced6aeb974a43c22))

## [13.9.18](https://github.com/microlinkhq/browserless/compare/v13.9.17...v13.9.18) (2026-09-11)

**Note:** Version bump only for package browserless

## [13.9.17](https://github.com/microlinkhq/browserless/compare/v13.9.16...v13.9.17) (2026-09-11)

### Bug Fixes

* **goto:** run Ghostery DOM scans in an isolated world ([#927](https://github.com/microlinkhq/browserless/issues/927)) ([584cb75](https://github.com/microlinkhq/browserless/commit/584cb751a9d9857b330d84430b2ec3d153a1eb81))
* **screenshot:** run page helpers in an isolated world ([#924](https://github.com/microlinkhq/browserless/issues/924)) ([c89eada](https://github.com/microlinkhq/browserless/commit/c89eada92e2231a23ee1ece09e710818a4ab7802))

## [13.9.16](https://github.com/microlinkhq/browserless/compare/v13.9.15...v13.9.16) (2026-09-11)

### Bug Fixes

* **browserless:** read text() in an isolated world ([#920](https://github.com/microlinkhq/browserless/issues/920)) ([24e12f6](https://github.com/microlinkhq/browserless/commit/24e12f6c9e10d418f3cc5a6b72621fcf7d2dc791))
* **browserless:** stop disabling standard Web APIs ([#922](https://github.com/microlinkhq/browserless/issues/922)) ([c743487](https://github.com/microlinkhq/browserless/commit/c743487d77684d9fa6ff118a6f160aaf42a6c1bd))
* **goto:** flatten shadow DOM in an isolated world ([#921](https://github.com/microlinkhq/browserless/issues/921)) ([18d5e78](https://github.com/microlinkhq/browserless/commit/18d5e78eca5dd3b7fc232b840a2109cbac8d8ff2))

## [13.9.15](https://github.com/microlinkhq/browserless/compare/v13.9.14...v13.9.15) (2026-09-10)

**Note:** Version bump only for package browserless

## [13.9.14](https://github.com/microlinkhq/browserless/compare/v13.9.13...v13.9.14) (2026-09-10)

### Bug Fixes

* **devices:** sync Chrome UA with Puppeteer ([#918](https://github.com/microlinkhq/browserless/issues/918)) ([615406e](https://github.com/microlinkhq/browserless/commit/615406e6352c8b5e71c77fec023d3bae7dba001c))

## [13.9.13](https://github.com/microlinkhq/browserless/compare/v13.9.12...v13.9.13) (2026-09-09)

**Note:** Version bump only for package browserless

## [13.9.12](https://github.com/microlinkhq/browserless/compare/v13.9.11...v13.9.12) (2026-09-08)

**Note:** Version bump only for package browserless

## [13.9.11](https://github.com/microlinkhq/browserless/compare/v13.9.10...v13.9.11) (2026-09-06)

### Bug Fixes

* **errors:** treat Target closed as context disconnect ([#913](https://github.com/microlinkhq/browserless/issues/913)) ([5e7981d](https://github.com/microlinkhq/browserless/commit/5e7981d5967a16941b01736ee7d4c08dbf6c8c9c))
* move --sequential after pnpm run ([5316dd4](https://github.com/microlinkhq/browserless/commit/5316dd4ac2d8c7e91c972cdde9cf1fc5e30dc975))

## [13.9.10](https://github.com/microlinkhq/browserless/compare/v13.9.9...v13.9.10) (2026-09-02)

### Bug Fixes

* json lint ([5f52774](https://github.com/microlinkhq/browserless/commit/5f52774bebe7a2ea301aee5da5256719f46f7235))

## [13.9.9](https://github.com/microlinkhq/browserless/compare/v13.9.8...v13.9.9) (2026-09-01)

**Note:** Version bump only for package browserless

## [13.9.8](https://github.com/microlinkhq/browserless/compare/v13.9.7...v13.9.8) (2026-08-31)

**Note:** Version bump only for package browserless

## [13.9.7](https://github.com/microlinkhq/browserless/compare/v13.9.6...v13.9.7) (2026-08-28)

**Note:** Version bump only for package browserless

## [13.9.6](https://github.com/microlinkhq/browserless/compare/v13.9.5...v13.9.6) (2026-08-27)

**Note:** Version bump only for package browserless

## [13.9.5](https://github.com/microlinkhq/browserless/compare/v13.9.4...v13.9.5) (2026-08-25)

**Note:** Version bump only for package browserless

## [13.9.4](https://github.com/microlinkhq/browserless/compare/v13.9.3...v13.9.4) (2026-08-24)

**Note:** Version bump only for package browserless

## [13.9.3](https://github.com/microlinkhq/browserless/compare/v13.9.2...v13.9.3) (2026-08-23)

### Bug Fixes

* **ai:** publish as a public scoped package ([#899](https://github.com/microlinkhq/browserless/issues/899)) ([5b0ca15](https://github.com/microlinkhq/browserless/commit/5b0ca15ae97217e18d0772aa3af36b381112302d))

## [13.9.2](https://github.com/microlinkhq/browserless/compare/v13.9.1...v13.9.2) (2026-08-23)

### Bug Fixes

* **screenshot:** bound the capture navigation retry ([#898](https://github.com/microlinkhq/browserless/issues/898)) ([ef80e7b](https://github.com/microlinkhq/browserless/commit/ef80e7b87aa91025635e0264e68bd34ef9461212))

## [13.9.1](https://github.com/microlinkhq/browserless/compare/v13.9.0...v13.9.1) (2026-08-23)

### Bug Fixes

* restore workspace link so release CI installs ([#895](https://github.com/microlinkhq/browserless/issues/895)) ([ea38369](https://github.com/microlinkhq/browserless/commit/ea3836944a46912a409ce5202997dedea68268af))
* **screenshot:** require full hydrate before skipping prepare scroll ([#880](https://github.com/microlinkhq/browserless/issues/880)) ([9b2d68a](https://github.com/microlinkhq/browserless/commit/9b2d68a504d060865d2732e967ce9f3508c59b5d))
* write npm token outside the repo ([#896](https://github.com/microlinkhq/browserless/issues/896)) ([911f82b](https://github.com/microlinkhq/browserless/commit/911f82b07e0d5ae058e78d9267bc1851958762a1))

## [13.9.0](https://github.com/microlinkhq/browserless/compare/v13.8.3...v13.9.0) (2026-08-21)

### Features

* **ai:** add Chrome Built-in AI package ([#887](https://github.com/microlinkhq/browserless/issues/887)) ([49a51b8](https://github.com/microlinkhq/browserless/commit/49a51b8d5cd65d0f76d113d25c92bb8aa7de64d5))
* **ai:** download R2 model for CI tests ([#894](https://github.com/microlinkhq/browserless/issues/894)) ([88270cf](https://github.com/microlinkhq/browserless/commit/88270cf5c92eaec846379935f66c54a2063de32d))

### Bug Fixes

* pin changelog preset to 10.2.1 ([#892](https://github.com/microlinkhq/browserless/issues/892)) ([dd3c3d5](https://github.com/microlinkhq/browserless/commit/dd3c3d5d5909950d3dd10dab8ef63e47d116c4e7))

## [13.8.3](https://github.com/microlinkhq/browserless/compare/v13.8.2...v13.8.3) (2026-08-18)

**Note:** Version bump only for package browserless

## [13.8.2](https://github.com/microlinkhq/browserless/compare/v13.8.1...v13.8.2) (2026-08-17)

### Reverts

* drop actions runner from goto ([#877](https://github.com/microlinkhq/browserless/issues/877)) ([#884](https://github.com/microlinkhq/browserless/issues/884)) ([50136c1](https://github.com/microlinkhq/browserless/commit/50136c1c716545cce9b78abd7b50f5ba7b82a2e3))

## [13.8.1](https://github.com/microlinkhq/browserless/compare/v13.8.0...v13.8.1) (2026-08-17)

### Bug Fixes

* drop ignoreHTTPSErrors from launch ([#883](https://github.com/microlinkhq/browserless/issues/883)) ([48cdfaf](https://github.com/microlinkhq/browserless/commit/48cdfaf23620cc0199186af37831e16bb8992acc))

## [13.8.0](https://github.com/microlinkhq/browserless/compare/v13.7.1...v13.8.0) (2026-08-17)

### Features

* **goto:** add actions runner with locators and auto-batching ([#877](https://github.com/microlinkhq/browserless/issues/877)) ([4ff7810](https://github.com/microlinkhq/browserless/commit/4ff781095ec65782a5fe9edcb195c33ea35f300c))

## [13.7.1](https://github.com/microlinkhq/browserless/compare/v13.7.0...v13.7.1) (2026-08-10)

**Note:** Version bump only for package browserless

## [13.7.0](https://github.com/microlinkhq/browserless/compare/v13.6.13...v13.7.0) (2026-08-09)

### Features

* **cli:** add load timings to page-weight ([#873](https://github.com/microlinkhq/browserless/issues/873)) ([3ac7973](https://github.com/microlinkhq/browserless/commit/3ac7973e04b10c5a7eb735d805ac9a3f4f67c492))

### Bug Fixes

* **function:** resolve nodePaths under an isolated store ([#875](https://github.com/microlinkhq/browserless/issues/875)) ([6308f0d](https://github.com/microlinkhq/browserless/commit/6308f0dd38fa9aeeaf0914c054e44ecd176e844e))
* **screencast:** deliver frames without CDP timestamp ([#876](https://github.com/microlinkhq/browserless/issues/876)) ([2e21df5](https://github.com/microlinkhq/browserless/commit/2e21df5f84cf302369acbfce9c9dbb3855f7a2e1))

## [13.6.13](https://github.com/microlinkhq/browserless/compare/v13.6.12...v13.6.13) (2026-08-05)

**Note:** Version bump only for package browserless

## [13.6.12](https://github.com/microlinkhq/browserless/compare/v13.6.11...v13.6.12) (2026-08-05)

### Bug Fixes

* context leaks, screenshot readiness, and prepare scroll ([#869](https://github.com/microlinkhq/browserless/issues/869)) ([c3aa05a](https://github.com/microlinkhq/browserless/commit/c3aa05a6001934bd219708158ae34973cfe789aa)), closes [#852](https://github.com/microlinkhq/browserless/issues/852) [#858](https://github.com/microlinkhq/browserless/issues/858)

## [13.6.11](https://github.com/microlinkhq/browserless/compare/v13.6.10...v13.6.11) (2026-07-27)

### Bug Fixes

* **screenshot:** drop `quality` when the output is not a lossy encoder ([#858](https://github.com/microlinkhq/browserless/issues/858)) ([e9ff455](https://github.com/microlinkhq/browserless/commit/e9ff455b1e93e8ee215d903a4ea26931111b4d22))

## [13.6.10](https://github.com/microlinkhq/browserless/compare/v13.6.9...v13.6.10) (2026-07-27)

### Bug Fixes

* **errors:** qualify an unsatisfiable page range with its own code ([#857](https://github.com/microlinkhq/browserless/issues/857)) ([b8cf0a7](https://github.com/microlinkhq/browserless/commit/b8cf0a733ec6878133dd035124581d90af563d15))

## [13.6.9](https://github.com/microlinkhq/browserless/compare/v13.6.8...v13.6.9) (2026-07-25)

### Bug Fixes

* **pdf:** wait for SPA content before printing ([#852](https://github.com/microlinkhq/browserless/issues/852)) ([54a2a2b](https://github.com/microlinkhq/browserless/commit/54a2a2b3c31fd1a249b6cd99b332f227bfe60127))

## [13.6.8](https://github.com/microlinkhq/browserless/compare/v13.6.7...v13.6.8) (2026-07-22)

**Note:** Version bump only for package browserless

## [13.6.7](https://github.com/microlinkhq/browserless/compare/v13.6.6...v13.6.7) (2026-07-20)

### Bug Fixes

* **errors:** treat detached-frame and early-main-frame as retryable ([#846](https://github.com/microlinkhq/browserless/issues/846)) ([3d529b1](https://github.com/microlinkhq/browserless/commit/3d529b189e72e922e5258f5ba8b60189b6710826))

## [13.6.6](https://github.com/microlinkhq/browserless/compare/v13.6.5...v13.6.6) (2026-07-20)

### Bug Fixes

* **screenshot:** never let the text walk fail a capture ([#845](https://github.com/microlinkhq/browserless/issues/845)) ([a6f8db5](https://github.com/microlinkhq/browserless/commit/a6f8db5376b56be0e0aa9835cda35acaa5f4a070))

## [13.6.5](https://github.com/microlinkhq/browserless/compare/v13.6.4...v13.6.5) (2026-07-18)

### Bug Fixes

* **pdf:** budget readiness from the load allowance, return it to the caller ([#841](https://github.com/microlinkhq/browserless/issues/841)) ([c7fcf15](https://github.com/microlinkhq/browserless/commit/c7fcf1534ab9444b7dd107ed59c81bde1e780a79))

## [13.6.4](https://github.com/microlinkhq/browserless/compare/v13.6.3...v13.6.4) (2026-07-16)

### Bug Fixes

* **pdf:** detect covered content in readiness gate, keep zero-screenshot fast path ([#839](https://github.com/microlinkhq/browserless/issues/839)) ([c377fad](https://github.com/microlinkhq/browserless/commit/c377fade76b3f324002a30a106c5873f6f865145)), closes [#837](https://github.com/microlinkhq/browserless/issues/837)

## [13.6.3](https://github.com/microlinkhq/browserless/compare/v13.6.2...v13.6.3) (2026-07-15)

### Bug Fixes

* **pdf:** navigation-tolerant readiness gate; skip screenshot poll for painted pages ([#837](https://github.com/microlinkhq/browserless/issues/837)) ([b599f2e](https://github.com/microlinkhq/browserless/commit/b599f2ee1c0f46c054e96170ad9174979713510e))

## [13.6.2](https://github.com/microlinkhq/browserless/compare/v13.6.1...v13.6.2) (2026-07-14)

**Note:** Version bump only for package browserless

## [13.6.1](https://github.com/microlinkhq/browserless/compare/v13.6.0...v13.6.1) (2026-07-12)

### Bug Fixes

* **goto:** skip dismiss when CMP exposes a reject button (multilingual) ([#829](https://github.com/microlinkhq/browserless/issues/829)) ([24e99d1](https://github.com/microlinkhq/browserless/commit/24e99d13809d88607cd94ceb3c4bb879d0f3844e))

## [13.6.0](https://github.com/microlinkhq/browserless/compare/v13.5.3...v13.6.0) (2026-07-09)

### Features

* **goto:** widen autoconsent heuristics and fix consent fallback inj… ([#827](https://github.com/microlinkhq/browserless/issues/827)) ([797bbea](https://github.com/microlinkhq/browserless/commit/797bbea8084f1b33773dedc966899158a5fa1ef4))

## [13.5.3](https://github.com/microlinkhq/browserless/compare/v13.5.2...v13.5.3) (2026-06-30)

### Bug Fixes

* **capture:** serialize muxer emits under stdin backpressure ([#819](https://github.com/microlinkhq/browserless/issues/819)) ([1099700](https://github.com/microlinkhq/browserless/commit/109970017c7c38f42ab46fde82cbf1c1656de4b2))
* **report:** read loaded Mesa version from libgallium .so ([#817](https://github.com/microlinkhq/browserless/issues/817)) ([0d592d8](https://github.com/microlinkhq/browserless/commit/0d592d891c67a9de71d4fd6d1a4f5334ab41c47d))

## [13.5.2](https://github.com/microlinkhq/browserless/compare/v13.5.1...v13.5.2) (2026-06-28)

### Performance Improvements

* **capture:** optimize EBML cluster headers ([#815](https://github.com/microlinkhq/browserless/issues/815)) ([e830ad9](https://github.com/microlinkhq/browserless/commit/e830ad9ed827e794cccfee3c2965ea339c70f625))
* **screencast:** ack synchronously on the non-backpressure path ([#814](https://github.com/microlinkhq/browserless/issues/814)) ([4ff2caf](https://github.com/microlinkhq/browserless/commit/4ff2caf64458f8fa654fe0e3dfd411e745d820eb)), closes [#813](https://github.com/microlinkhq/browserless/issues/813)
* **screencast:** frame backpressure ([#812](https://github.com/microlinkhq/browserless/issues/812)) ([52bd07c](https://github.com/microlinkhq/browserless/commit/52bd07c677f3c04a8d00ce8fdc7f2bb62e7c963e))

## [13.5.1](https://github.com/microlinkhq/browserless/compare/v13.5.0...v13.5.1) (2026-06-28)

### Performance Improvements

* **capture:** default mp4 encoder h264-ultrafast → veryfast ([#811](https://github.com/microlinkhq/browserless/issues/811)) ([bd9fba4](https://github.com/microlinkhq/browserless/commit/bd9fba47d16076ce2f8374ad15791a3937e45424))

## [13.5.0](https://github.com/microlinkhq/browserless/compare/v13.4.1...v13.5.0) (2026-06-26)

### Features

* **browserless:** add report() hardware & GPU diagnostics ([#810](https://github.com/microlinkhq/browserless/issues/810)) ([47b1865](https://github.com/microlinkhq/browserless/commit/47b1865493aa136ae5b928b58cb887b289dfe0e6))

## [13.4.1](https://github.com/microlinkhq/browserless/compare/v13.4.0...v13.4.1) (2026-06-26)

### Bug Fixes

* **capture:** apply device viewport before recording starts ([#804](https://github.com/microlinkhq/browserless/issues/804)) ([a39c856](https://github.com/microlinkhq/browserless/commit/a39c8567691852ac6fc88508da27e47ede309a67))

## [13.4.0](https://github.com/microlinkhq/browserless/compare/v13.3.0...v13.4.0) (2026-06-25)

### Features

* **capture:** screenshot backend that captures WebGL/canvas ([#806](https://github.com/microlinkhq/browserless/issues/806)) ([8ee8983](https://github.com/microlinkhq/browserless/commit/8ee8983a4a2a8f8135965f0672831c3680288bd8))

## [13.3.0](https://github.com/microlinkhq/browserless/compare/v13.2.0...v13.3.0) (2026-06-25)

### Features

* **capture:** screencast backend (CDP + ffmpeg) behind a backend opt ([#805](https://github.com/microlinkhq/browserless/issues/805)) ([d0d43e2](https://github.com/microlinkhq/browserless/commit/d0d43e20789ea1b960aa0b6a449822fa338a0c05))

## [13.2.0](https://github.com/microlinkhq/browserless/compare/v13.1.9...v13.2.0) (2026-06-24)

### Features

* **capture:** record from navigation start at a constant frame rate ([#803](https://github.com/microlinkhq/browserless/issues/803)) ([0b014a0](https://github.com/microlinkhq/browserless/commit/0b014a094be7d43ff8c3652937d7e0545cb4d77b))

## [13.1.9](https://github.com/microlinkhq/browserless/compare/v13.1.8...v13.1.9) (2026-06-24)

### Bug Fixes

* esm dependency ([dd3b951](https://github.com/microlinkhq/browserless/commit/dd3b951b3703f895036c6c1eee19477f0fe3fafa))

## [13.1.8](https://github.com/microlinkhq/browserless/compare/v13.1.7...v13.1.8) (2026-06-23)

### Bug Fixes

* **lighthouse:** retry context teardown masked as perf-mark error ([#801](https://github.com/microlinkhq/browserless/issues/801)) ([b4cfe8a](https://github.com/microlinkhq/browserless/commit/b4cfe8ad22115da226daa680fc42f00305b89489))

## [13.1.7](https://github.com/microlinkhq/browserless/compare/v13.1.6...v13.1.7) (2026-06-23)

### Bug Fixes

* retry capture in-place on navigation race ([#799](https://github.com/microlinkhq/browserless/issues/799)) ([4fecf2b](https://github.com/microlinkhq/browserless/commit/4fecf2bb2a3b8009c5efef9efc5f6f5b0d007f0b)), closes [#793](https://github.com/microlinkhq/browserless/issues/793)

## [13.1.6](https://github.com/microlinkhq/browserless/compare/v13.1.5...v13.1.6) (2026-06-15)

### Bug Fixes

* avoid 'response.status is not a function' on goto timeout ([#794](https://github.com/microlinkhq/browserless/issues/794)) ([39a3400](https://github.com/microlinkhq/browserless/commit/39a34008cc8d6666b50cfbe28e72aae24e0e1025))

## [13.1.5](https://github.com/microlinkhq/browserless/compare/v13.1.4...v13.1.5) (2026-06-15)

### Bug Fixes

* retry on 'Execution context was destroyed' navigation error ([#793](https://github.com/microlinkhq/browserless/issues/793)) ([9ce21e1](https://github.com/microlinkhq/browserless/commit/9ce21e1ea6276baf64f38d71b13eee0c921b9cac))

## [13.1.4](https://github.com/microlinkhq/browserless/compare/v13.1.3...v13.1.4) (2026-06-14)

### Performance Improvements

* **driver:** render WebGL via Mesa llvmpipe ([#791](https://github.com/microlinkhq/browserless/issues/791)) ([c803b9b](https://github.com/microlinkhq/browserless/commit/c803b9ba02cc4d5f08b38a5ae3b613ee16a41a4b))

## [13.1.3](https://github.com/microlinkhq/browserless/compare/v13.1.2...v13.1.3) (2026-06-14)

**Note:** Version bump only for package browserless

## [13.1.2](https://github.com/microlinkhq/browserless/compare/v13.1.1...v13.1.2) (2026-06-10)

### Bug Fixes

* extend auto waituntil timeout ([#787](https://github.com/microlinkhq/browserless/issues/787)) ([a7e9a79](https://github.com/microlinkhq/browserless/commit/a7e9a799c0503961b44551ed0ee0e8ae95bf6c71))

## [13.1.1](https://github.com/microlinkhq/browserless/compare/v13.1.0...v13.1.1) (2026-06-09)

**Note:** Version bump only for package browserless

## [13.1.0](https://github.com/microlinkhq/browserless/compare/v13.0.9...v13.1.0) (2026-06-07)

### Features

* **goto:** add opt-in flattenShadowDOM option ([#781](https://github.com/microlinkhq/browserless/issues/781)) ([6271223](https://github.com/microlinkhq/browserless/commit/6271223c232f524057cb1e0997ba99e2b5677a88))

## [13.0.9](https://github.com/microlinkhq/browserless/compare/v13.0.8...v13.0.9) (2026-06-05)

**Note:** Version bump only for package browserless

## [13.0.8](https://github.com/microlinkhq/browserless/compare/v13.0.7...v13.0.8) (2026-06-04)

### Bug Fixes

* **goto:** don’t forward sec-fetch-* headers ([#778](https://github.com/microlinkhq/browserless/issues/778)) ([aaf1f28](https://github.com/microlinkhq/browserless/commit/aaf1f28d5174cb9e29dc71d3f744bcde61220914))

## [13.0.7](https://github.com/microlinkhq/browserless/compare/v13.0.6...v13.0.7) (2026-06-03)

### Bug Fixes

* error EPROTOCOL is retriable ([#775](https://github.com/microlinkhq/browserless/issues/775)) ([3231e35](https://github.com/microlinkhq/browserless/commit/3231e35bcf771cd53da60514951baec9c2848d6e))

## [13.0.6](https://github.com/microlinkhq/browserless/compare/v13.0.5...v13.0.6) (2026-05-22)

**Note:** Version bump only for package browserless

## [13.0.5](https://github.com/microlinkhq/browserless/compare/v13.0.4...v13.0.5) (2026-05-22)

### Bug Fixes

* **function:** path ([da6cd9d](https://github.com/microlinkhq/browserless/commit/da6cd9daf3f03bdec69e20d392db9c0661f74c33))

## [13.0.4](https://github.com/microlinkhq/browserless/compare/v13.0.3...v13.0.4) (2026-05-20)

**Note:** Version bump only for package browserless

## [13.0.3](https://github.com/microlinkhq/browserless/compare/v13.0.2...v13.0.3) (2026-05-20)

**Note:** Version bump only for package browserless

## [13.0.2](https://github.com/microlinkhq/browserless/compare/v13.0.1...v13.0.2) (2026-05-20)

**Note:** Version bump only for package browserless

## [13.0.1](https://github.com/microlinkhq/browserless/compare/v13.0.0...v13.0.1) (2026-05-19)

**Note:** Version bump only for package browserless

## [13.0.0](https://github.com/microlinkhq/browserless/compare/v12.0.0...v13.0.0) (2026-05-19)

### ⚠ BREAKING CHANGES

* **function:** non-page functions no longer receive `device`
  or `response` — both are `undefined`. Functions that need HTTP
  response data must destructure `page` to trigger the browser
  path.

* fix: addressing comment

### Performance Improvements

* **function:** skip browser for non-page functions ([#770](https://github.com/microlinkhq/browserless/issues/770)) ([49ca9a4](https://github.com/microlinkhq/browserless/commit/49ca9a4ac5f8057319d47a7e7569e991670009f3))

## [12.0.0](https://github.com/microlinkhq/browserless/compare/v11.0.0...v12.0.0) (2026-05-19)

### ⚠ BREAKING CHANGES

* **function:** update dependencies (#768)

### Features

* **function:** update dependencies ([#768](https://github.com/microlinkhq/browserless/issues/768)) ([1f80eda](https://github.com/microlinkhq/browserless/commit/1f80edabe9c7a8856ad25af7332e7422323a5b2e))

## [11.0.0](https://github.com/microlinkhq/browserless/compare/v10.12.15...v11.0.0) (2026-05-18)

### ⚠ BREAKING CHANGES

* Puppeteer 25 Browser.connected API (#767)

### Features

* Puppeteer 25 Browser.connected API ([#767](https://github.com/microlinkhq/browserless/issues/767)) ([6431760](https://github.com/microlinkhq/browserless/commit/64317607d9257688f97d4ab276ec7c6a99b6de59))

## [10.12.15](https://github.com/microlinkhq/browserless/compare/v10.12.14...v10.12.15) (2026-05-17)

### Bug Fixes

* **browserless:** handle respawn promise rejections ([#759](https://github.com/microlinkhq/browserless/issues/759)) ([ddcdf53](https://github.com/microlinkhq/browserless/commit/ddcdf53ec109039f46fc0a96a07eabe186f6ff72)), closes [#696](https://github.com/microlinkhq/browserless/issues/696)
* **function:** merge vmOpts.allow instead of overwriting ([#761](https://github.com/microlinkhq/browserless/issues/761)) ([b9b973c](https://github.com/microlinkhq/browserless/commit/b9b973c439533d9df595436fc289de082af40378)), closes [#690](https://github.com/microlinkhq/browserless/issues/690)
* **function:** move acorn/acorn-walk to dependencies ([#760](https://github.com/microlinkhq/browserless/issues/760)) ([75556bc](https://github.com/microlinkhq/browserless/commit/75556bc3dab1447733e1a7cd74b7793ab0116f46)), closes [#694](https://github.com/microlinkhq/browserless/issues/694)
* **lighthouse:** avoid mutating cached preset config ([#758](https://github.com/microlinkhq/browserless/issues/758)) ([8b7570b](https://github.com/microlinkhq/browserless/commit/8b7570bebe19f54a43ac07050386211571d6dc48)), closes [#697](https://github.com/microlinkhq/browserless/issues/697)
* **lighthouse:** ensure teardown runs when withPage throws ([#757](https://github.com/microlinkhq/browserless/issues/757)) ([be75012](https://github.com/microlinkhq/browserless/commit/be750126fa682f9a662b9b45a83141d13d1026e3)), closes [#693](https://github.com/microlinkhq/browserless/issues/693)
* **screencast:** throw if start() is called without onFrame handler ([#763](https://github.com/microlinkhq/browserless/issues/763)) ([a3689b1](https://github.com/microlinkhq/browserless/commit/a3689b16d393cf70a696c6b2c0e70f48475ab586)), closes [#698](https://github.com/microlinkhq/browserless/issues/698)
* **screenshot:** escape HTML in pretty render output ([#764](https://github.com/microlinkhq/browserless/issues/764)) ([e50d4d4](https://github.com/microlinkhq/browserless/commit/e50d4d45cb5484429b1bd664e7f578ae7e249197)), closes [#695](https://github.com/microlinkhq/browserless/issues/695) [#691](https://github.com/microlinkhq/browserless/issues/691)

## [10.12.14](https://github.com/microlinkhq/browserless/compare/v10.12.13...v10.12.14) (2026-05-17)

### Bug Fixes

* **errors:** classify session/frame errors as context disconnected ([#756](https://github.com/microlinkhq/browserless/issues/756)) ([2bd6670](https://github.com/microlinkhq/browserless/commit/2bd6670c0874f7f1e50dc3f0fee282dcfdd6d0f4))

## [10.12.13](https://github.com/microlinkhq/browserless/compare/v10.12.12...v10.12.13) (2026-05-11)

**Note:** Version bump only for package browserless

## [10.12.12](https://github.com/microlinkhq/browserless/compare/v10.12.11...v10.12.12) (2026-05-06)

### Bug Fixes

* downgrade serialize-error ([fa8817b](https://github.com/microlinkhq/browserless/commit/fa8817b3dddebdce7fdfeeabf7317c2b6394aab3))

## [10.12.11](https://github.com/microlinkhq/browserless/compare/v10.12.10...v10.12.11) (2026-05-06)

### Bug Fixes

* **function:** getTargetId ([#747](https://github.com/microlinkhq/browserless/issues/747)) ([944e05a](https://github.com/microlinkhq/browserless/commit/944e05af1d86e19a6ed498e2d06fa1e14dfbafb1))

## [10.12.10](https://github.com/microlinkhq/browserless/compare/v10.12.9...v10.12.10) (2026-05-04)

**Note:** Version bump only for package browserless

## [10.12.9](https://github.com/microlinkhq/browserless/compare/v10.12.8...v10.12.9) (2026-05-01)

**Note:** Version bump only for package browserless

## [10.12.8](https://github.com/microlinkhq/browserless/compare/v10.12.7...v10.12.8) (2026-04-29)

### Bug Fixes

* dead link ([a82d09c](https://github.com/microlinkhq/browserless/commit/a82d09c3e6417d600e28c88212e77c12554f4fda))
* source.unsplash.com/random was deprecated in 2024 (now 503s) ([#717](https://github.com/microlinkhq/browserless/issues/717)) ([2a1012d](https://github.com/microlinkhq/browserless/commit/2a1012d1841769667f326ab7917ba0b51d8a4649))

## [10.12.7](https://github.com/microlinkhq/browserless/compare/v10.12.6...v10.12.7) (2026-04-14)

**Note:** Version bump only for package browserless

## [10.12.6](https://github.com/microlinkhq/browserless/compare/v10.12.5...v10.12.6) (2026-04-06)

**Note:** Version bump only for package browserless

## [10.12.5](https://github.com/microlinkhq/browserless/compare/v10.12.4...v10.12.5) (2026-03-17)

### Bug Fixes

* **screenshot:** normalize white detection to sRGB ([#710](https://github.com/microlinkhq/browserless/issues/710)) ([ecfec2d](https://github.com/microlinkhq/browserless/commit/ecfec2dc3ae6350e13aca506ecfba5e196d7756e))

## [10.12.4](https://github.com/microlinkhq/browserless/compare/v10.12.3...v10.12.4) (2026-03-17)

**Note:** Version bump only for package browserless

## [10.12.3](https://github.com/microlinkhq/browserless/compare/v10.12.2...v10.12.3) (2026-03-17)

**Note:** Version bump only for package browserless

## [10.12.2](https://github.com/microlinkhq/browserless/compare/v10.12.1...v10.12.2) (2026-03-17)

### Bug Fixes

* **function:** access to response ([#707](https://github.com/microlinkhq/browserless/issues/707)) ([5c853b7](https://github.com/microlinkhq/browserless/commit/5c853b7aa1b9fef8fb34c7b083da51062e358a69))

## [10.12.1](https://github.com/microlinkhq/browserless/compare/v10.12.0...v10.12.1) (2026-03-06)

**Note:** Version bump only for package browserless

# [10.12.0](https://github.com/microlinkhq/browserless/compare/v10.11.6...v10.12.0) (2026-03-03)

### Features

* add TypeScript type definitions ([#702](https://github.com/microlinkhq/browserless/issues/702)) ([5d4008f](https://github.com/microlinkhq/browserless/commit/5d4008f945912665e92c38cb810c647438aeee5d))

## [10.11.6](https://github.com/microlinkhq/browserless/compare/v10.11.5...v10.11.6) (2026-03-03)

**Note:** Version bump only for package browserless

## [10.11.5](https://github.com/microlinkhq/browserless/compare/v10.11.4...v10.11.5) (2026-03-03)

**Note:** Version bump only for package browserless

## [10.11.4](https://github.com/microlinkhq/browserless/compare/v10.11.3...v10.11.4) (2026-03-03)

**Note:** Version bump only for package browserless

## [10.11.3](https://github.com/microlinkhq/browserless/compare/v10.11.2...v10.11.3) (2026-03-02)

### Bug Fixes

* **capture:** enable CSS animations ([ab5a84c](https://github.com/microlinkhq/browserless/commit/ab5a84c02a2a4a139509403c010b266b6291b273))

## [10.11.2](https://github.com/microlinkhq/browserless/compare/v10.11.1...v10.11.2) (2026-03-02)

**Note:** Version bump only for package browserless

## [10.11.1](https://github.com/microlinkhq/browserless/compare/v10.11.0...v10.11.1) (2026-03-02)

**Note:** Version bump only for package browserless

# [10.11.0](https://github.com/microlinkhq/browserless/compare/v10.10.3...v10.11.0) (2026-03-02)

### Features

* capture ([#653](https://github.com/microlinkhq/browserless/issues/653)) ([0d7d22e](https://github.com/microlinkhq/browserless/commit/0d7d22e5823aef97843d4d0cf660b3fe4e43492c))

## [10.10.3](https://github.com/microlinkhq/browserless/compare/v10.10.2...v10.10.3) (2026-03-01)

### Performance Improvements

* **screenshot,pdf:** disable waitForDom by default ([#687](https://github.com/microlinkhq/browserless/issues/687)) ([e63e834](https://github.com/microlinkhq/browserless/commit/e63e834f4f688116158ece392b4e656053623f1d))

## [10.10.2](https://github.com/microlinkhq/browserless/compare/v10.10.1...v10.10.2) (2026-03-01)

### Bug Fixes

* **goto:** await interception setup before navigation ([#668](https://github.com/microlinkhq/browserless/issues/668)) ([7249bd2](https://github.com/microlinkhq/browserless/commit/7249bd2899095249fa60eb728b14c9c6ee02e081))
* **goto:** cancel stopLoading timer after navigation settles ([#667](https://github.com/microlinkhq/browserless/issues/667)) ([dd3e35e](https://github.com/microlinkhq/browserless/commit/dd3e35e7afbfb3c3da257dad63114df5782c7e99))
* **goto:** scope abortTypes interception per call ([#669](https://github.com/microlinkhq/browserless/issues/669)) ([d8cf326](https://github.com/microlinkhq/browserless/commit/d8cf3266963b5d55f21c322088d9bdb2736cdb58))

### Performance Improvements

* **browserless:** avoid browser lookup on createPage ([#681](https://github.com/microlinkhq/browserless/issues/681)) ([23ac568](https://github.com/microlinkhq/browserless/commit/23ac568434e561fb2e9818248aa7fadd9b99e91f))
* **browserless:** avoid browser lookups when closing page ([#673](https://github.com/microlinkhq/browserless/issues/673)) ([ebc8d90](https://github.com/microlinkhq/browserless/commit/ebc8d906814e28caec7dea37b1c4a390c9829e40))
* **browserless:** clear per-request cleanup timers ([#662](https://github.com/microlinkhq/browserless/issues/662)) ([21b7366](https://github.com/microlinkhq/browserless/commit/21b73661235a36ed830d6cc7d5c851b95681e9e4))
* **browserless:** retry only transient context reset errors ([#663](https://github.com/microlinkhq/browserless/issues/663)) ([43c1061](https://github.com/microlinkhq/browserless/commit/43c1061b61d4283a547e7167788f68d2e0d89e55))
* **function:** avoid parsing code AST twice ([#674](https://github.com/microlinkhq/browserless/issues/674)) ([aed5f04](https://github.com/microlinkhq/browserless/commit/aed5f040f9cc8fd94521d9f62e63209a6aff08f9))
* **function:** cache browserless factory result per function ([#677](https://github.com/microlinkhq/browserless/issues/677)) ([fc0c72c](https://github.com/microlinkhq/browserless/commit/fc0c72c5b6621881e32d13f0d484149b34ba22ee))
* **function:** cache code analysis across calls ([#676](https://github.com/microlinkhq/browserless/issues/676)) ([67714e0](https://github.com/microlinkhq/browserless/commit/67714e093082df91c05503953c397b7b36568e05))
* **function:** prefer page ws endpoint over browser lookup ([#680](https://github.com/microlinkhq/browserless/issues/680)) ([7fb19f4](https://github.com/microlinkhq/browserless/commit/7fb19f48b07a14dd53e46fee76c5eb63c2e56483))
* **function:** reuse browser websocket endpoint lookup ([#675](https://github.com/microlinkhq/browserless/issues/675)) ([957e255](https://github.com/microlinkhq/browserless/commit/957e25557a8cae6368835f8f77ef505bdbb74efd))
* **function:** reuse prebuilt sandbox template source ([#678](https://github.com/microlinkhq/browserless/issues/678)) ([53fcdd5](https://github.com/microlinkhq/browserless/commit/53fcdd50155d39896d00bd0e46dc882af35e2ebb))
* **function:** skip ws endpoint lookup for non-page code ([#679](https://github.com/microlinkhq/browserless/issues/679)) ([10ae93c](https://github.com/microlinkhq/browserless/commit/10ae93c2065719f1d65f49282cd805a2770735e1))
* **goto:** avoid args spread in device lookup ([#682](https://github.com/microlinkhq/browserless/issues/682)) ([860abdf](https://github.com/microlinkhq/browserless/commit/860abdfffa3780b91a5bdfbd054e6d1d18b245eb))
* **goto:** avoid Object.entries in wait checks ([#683](https://github.com/microlinkhq/browserless/issues/683)) ([55639a5](https://github.com/microlinkhq/browserless/commit/55639a50e051ad10c573b4b4d33577b0fb1a8d40))
* **goto:** fast-path cookie header parsing ([#672](https://github.com/microlinkhq/browserless/issues/672)) ([3ce8f4e](https://github.com/microlinkhq/browserless/commit/3ce8f4e0b066892b1cb2449ad20febc335ace056))
* **goto:** skip redundant user-agent extra headers ([#684](https://github.com/microlinkhq/browserless/issues/684)) ([f025a40](https://github.com/microlinkhq/browserless/commit/f025a40d620de5fc077e06dea348e203db7f3ff3))
* **goto:** use set lookup for abort resource types ([#664](https://github.com/microlinkhq/browserless/issues/664)) ([554f3d1](https://github.com/microlinkhq/browserless/commit/554f3d19f86a332a420c0223390332a5a6a4b571))
* **screencast:** clean cdp frame listeners on stop ([#671](https://github.com/microlinkhq/browserless/issues/671)) ([0b9ad2b](https://github.com/microlinkhq/browserless/commit/0b9ad2b7238027c6109029decf889c103571d1cf))
* **screenshot:** clean dialog listeners between captures ([#670](https://github.com/microlinkhq/browserless/issues/670)) ([069f14d](https://github.com/microlinkhq/browserless/commit/069f14d7d255ba8fd197a8ca42b61c1423c0a4fe))
* **screenshot:** use sharp raw sampling in white detector ([#685](https://github.com/microlinkhq/browserless/issues/685)) ([c74148a](https://github.com/microlinkhq/browserless/commit/c74148a40e7e3892576359e8d8e0fc948012425d))

## [10.10.1](https://github.com/microlinkhq/browserless/compare/v10.10.0...v10.10.1) (2026-02-26)

### Bug Fixes

* **browserless:** disconnect connect-mode browser on close ([#654](https://github.com/microlinkhq/browserless/issues/654)) ([adbb8d3](https://github.com/microlinkhq/browserless/commit/adbb8d367b85c5e9833e86d4eb5a2afd84e7bdc5))
* **browserless:** scope browser lock per instance ([#655](https://github.com/microlinkhq/browserless/issues/655)) ([49a4b71](https://github.com/microlinkhq/browserless/commit/49a4b710092e837c6cec64a771bd2c2918f4ddee))
* **browserless:** swallow timeout cleanup close failures ([#657](https://github.com/microlinkhq/browserless/issues/657)) ([a3d3b81](https://github.com/microlinkhq/browserless/commit/a3d3b8130e2c30b37443341e7d4917d69fb78808))
* **errors:** guard ensureError against non-object throws ([#656](https://github.com/microlinkhq/browserless/issues/656)) ([526f62f](https://github.com/microlinkhq/browserless/commit/526f62ffd7f927bf4b7af08545f1802b0ba9c4c1))

### Performance Improvements

* **goto:** lazy load adblock assets ([#659](https://github.com/microlinkhq/browserless/issues/659)) ([0b1ff2d](https://github.com/microlinkhq/browserless/commit/0b1ff2d284caf6bf4c58f717cc1678388b7b629d))
* **goto:** reuse cookie jar while parsing headers ([#660](https://github.com/microlinkhq/browserless/issues/660)) ([f9d4654](https://github.com/microlinkhq/browserless/commit/f9d46540bf0fa2d1d72828b574fc9c2a69715a08))
* **pdf:** render final pdf once in auto wait mode ([#658](https://github.com/microlinkhq/browserless/issues/658)) ([54718b3](https://github.com/microlinkhq/browserless/commit/54718b320ebd3e474d1987f2868cd37c20f3150f))

# [10.10.0](https://github.com/microlinkhq/browserless/compare/v10.9.18...v10.10.0) (2026-02-14)

### Features

* **goto:** auto close cookie banners ([#651](https://github.com/microlinkhq/browserless/issues/651)) ([4e05f82](https://github.com/microlinkhq/browserless/commit/4e05f824e5180b0687dc34347b9b12fe685bc691))

## [10.9.18](https://github.com/microlinkhq/browserless/compare/v10.9.17...v10.9.18) (2026-02-02)

### Bug Fixes

* add missing lodash dependency ([ba08369](https://github.com/microlinkhq/browserless/commit/ba08369e973a4acab204b88c6e63df03cb3a3c5b))

## [10.9.17](https://github.com/microlinkhq/browserless/compare/v10.9.16...v10.9.17) (2026-01-22)

**Note:** Version bump only for package browserless

## [10.9.16](https://github.com/microlinkhq/browserless/compare/v10.9.15...v10.9.16) (2026-01-22)

**Note:** Version bump only for package browserless

## [10.9.15](https://github.com/microlinkhq/browserless/compare/v10.9.14...v10.9.15) (2025-12-28)

### Bug Fixes

* **test:** files ([c46cdcd](https://github.com/microlinkhq/browserless/commit/c46cdcd434fe7337fdee0f63515a0edc3bbd949b))

## [10.9.14](https://github.com/microlinkhq/browserless/compare/v10.9.13...v10.9.14) (2025-12-28)

**Note:** Version bump only for package browserless

## [10.9.13](https://github.com/microlinkhq/browserless/compare/v10.9.12...v10.9.13) (2025-12-09)

### Bug Fixes

* **goto:** skip cookies from headers ([#642](https://github.com/microlinkhq/browserless/issues/642)) ([fa74106](https://github.com/microlinkhq/browserless/commit/fa7410643a233f61953ec87cc24f28be4f363a2e))

## [10.9.12](https://github.com/microlinkhq/browserless/compare/v10.9.11...v10.9.12) (2025-12-02)

**Note:** Version bump only for package browserless

## [10.9.11](https://github.com/microlinkhq/browserless/compare/v10.9.10...v10.9.11) (2025-12-02)

### Bug Fixes

* **function:** enable network permission for page interaction ([#639](https://github.com/microlinkhq/browserless/issues/639)) ([2552f90](https://github.com/microlinkhq/browserless/commit/2552f9028fd1956d58225d4f96e34113f4392be4))

## [10.9.10](https://github.com/microlinkhq/browserless/compare/v10.9.9...v10.9.10) (2025-10-21)

**Note:** Version bump only for package browserless

## [10.9.9](https://github.com/microlinkhq/browserless/compare/v10.9.8...v10.9.9) (2025-10-21)

**Note:** Version bump only for package browserless

## [10.9.8](https://github.com/microlinkhq/browserless/compare/v10.9.7...v10.9.8) (2025-10-19)

### Bug Fixes

* **screenshot:** white sampling ([#636](https://github.com/microlinkhq/browserless/issues/636)) ([e12515a](https://github.com/microlinkhq/browserless/commit/e12515a2c435620bedec26f62f91296b96d6d2b1))

## [10.9.7](https://github.com/microlinkhq/browserless/compare/v10.9.6...v10.9.7) (2025-10-07)

**Note:** Version bump only for package browserless

## [10.9.6](https://github.com/microlinkhq/browserless/compare/v10.9.5...v10.9.6) (2025-09-30)

**Note:** Version bump only for package browserless

## [10.9.5](https://github.com/microlinkhq/browserless/compare/v10.9.4...v10.9.5) (2025-09-30)

**Note:** Version bump only for package browserless

## [10.9.4](https://github.com/microlinkhq/browserless/compare/v10.9.3...v10.9.4) (2025-09-11)

### Bug Fixes

* **goto:** continue intercepting after adblock teardown ([#626](https://github.com/microlinkhq/browserless/issues/626)) ([83ffe6f](https://github.com/microlinkhq/browserless/commit/83ffe6f6e5c0fc9aba7d2ed99b46b70841169829))

## [10.9.3](https://github.com/microlinkhq/browserless/compare/v10.9.2...v10.9.3) (2025-09-10)

### Bug Fixes

* **function:** get page with no default context ([#625](https://github.com/microlinkhq/browserless/issues/625)) ([0653b84](https://github.com/microlinkhq/browserless/commit/0653b84cf3f1fecebfdbe594e597536e53612ed5))

## [10.9.2](https://github.com/microlinkhq/browserless/compare/v10.9.1...v10.9.2) (2025-09-10)

**Note:** Version bump only for package browserless

## [10.9.1](https://github.com/microlinkhq/browserless/compare/v10.9.0...v10.9.1) (2025-09-10)

**Note:** Version bump only for package browserless

# [10.9.0](https://github.com/microlinkhq/browserless/compare/v10.8.0...v10.9.0) (2025-09-09)

### Features

* **screenshot:** better full page ([#620](https://github.com/microlinkhq/browserless/issues/620)) ([9df294a](https://github.com/microlinkhq/browserless/commit/9df294ac3025f8a4dc2a57ce44c3d6b7805784ab))

# [10.8.0](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.16...v10.8.0) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.16](https://github.com/microlinkhq/browserless/compare/v10.7.13...v10.8.0-beta.16) (2025-09-01)

### Features

* **pdf:** better waitUntil as auto ([#618](https://github.com/microlinkhq/browserless/issues/618)) ([fdc3085](https://github.com/microlinkhq/browserless/commit/fdc308533e140be2e033e2a74abdb11e8bc39884))

# [10.8.0-beta.15](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.14...v10.8.0-beta.15) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.14](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.13...v10.8.0-beta.14) (2025-09-01)

### Bug Fixes

* timeout value ([3b3883c](https://github.com/microlinkhq/browserless/commit/3b3883c7c8645c2a5055ec449ed0baa894b31380))

# [10.8.0-beta.13](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.12...v10.8.0-beta.13) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.12](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.11...v10.8.0-beta.12) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.11](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.10...v10.8.0-beta.11) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.10](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.9...v10.8.0-beta.10) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.9](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.8...v10.8.0-beta.9) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.8](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.7...v10.8.0-beta.8) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.7](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.6...v10.8.0-beta.7) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.6](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.5...v10.8.0-beta.6) (2025-09-01)

### Bug Fixes

* **pdf:** add missing dependencies ([23b9236](https://github.com/microlinkhq/browserless/commit/23b92362c5fb46d7dc290e22a69d88dee41482b1))
* **pdf:** retry ([2b1d71e](https://github.com/microlinkhq/browserless/commit/2b1d71e2c85e6797672b0c5954136603a22104c1))

# [10.8.0-beta.5](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.4...v10.8.0-beta.5) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.4](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.3...v10.8.0-beta.4) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.3](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.2...v10.8.0-beta.3) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.2](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.1...v10.8.0-beta.2) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.1](https://github.com/microlinkhq/browserless/compare/v10.8.0-beta.0...v10.8.0-beta.1) (2025-09-01)

**Note:** Version bump only for package browserless

# [10.8.0-beta.0](https://github.com/microlinkhq/browserless/compare/v10.7.13...v10.8.0-beta.0) (2025-09-01)

### Features

* **pdf:** better waitUntil as auto ([921722c](https://github.com/microlinkhq/browserless/commit/921722c0a03c4e736a31a6df7aefabeef2ec3c86))

## [10.7.13](https://github.com/microlinkhq/browserless/compare/v10.7.12...v10.7.13) (2025-08-16)

**Note:** Version bump only for package browserless

## [10.7.12](https://github.com/microlinkhq/browserless/compare/v10.7.11...v10.7.12) (2025-07-31)

### Bug Fixes

* **lighthouse:** pass flags ([bf61770](https://github.com/microlinkhq/browserless/commit/bf6177073a862fa39d1cbbbda9e04642865534ed))

## [10.7.11](https://github.com/microlinkhq/browserless/compare/v10.7.10...v10.7.11) (2025-05-20)

**Note:** Version bump only for package browserless

## [10.7.10](https://github.com/microlinkhq/browserless/compare/v10.7.9...v10.7.10) (2025-05-11)

**Note:** Version bump only for package browserless

## [10.7.9](https://github.com/microlinkhq/browserless/compare/v10.7.8...v10.7.9) (2025-04-12)

**Note:** Version bump only for package browserless

## [10.7.8](https://github.com/microlinkhq/browserless/compare/v10.7.7...v10.7.8) (2025-04-12)

**Note:** Version bump only for package browserless

## [10.7.7](https://github.com/microlinkhq/browserless/compare/v10.7.6...v10.7.7) (2025-04-12)

**Note:** Version bump only for package browserless

## [10.7.6](https://github.com/microlinkhq/browserless/compare/v10.7.5...v10.7.6) (2025-04-12)

**Note:** Version bump only for package browserless

## [10.7.5](https://github.com/microlinkhq/browserless/compare/v10.7.4...v10.7.5) (2025-03-09)

### Bug Fixes

* **screenshot:** trim content-type ([0604c5f](https://github.com/microlinkhq/browserless/commit/0604c5f0af8ee7d3493aeaa4760e8fde28e526d6))

## [10.7.4](https://github.com/microlinkhq/browserless/compare/v10.7.3...v10.7.4) (2025-03-08)

### Bug Fixes

* **screenshot:** check content-type correctly ([#609](https://github.com/microlinkhq/browserless/issues/609)) ([9aedf14](https://github.com/microlinkhq/browserless/commit/9aedf14df2af5f1716178d9dd2c78314e05fb18a))

## [10.7.3](https://github.com/microlinkhq/browserless/compare/v10.7.2...v10.7.3) (2025-02-28)

**Note:** Version bump only for package browserless

## [10.7.2](https://github.com/microlinkhq/browserless/compare/v10.7.1...v10.7.2) (2025-02-08)

**Note:** Version bump only for package browserless

## [10.7.1](https://github.com/microlinkhq/browserless/compare/v10.7.0...v10.7.1) (2025-01-28)

### Bug Fixes

* **docs:** corner github link ([c48d7c8](https://github.com/microlinkhq/browserless/commit/c48d7c874d68848dd2c8b1f2ab616f5b492f3cc7))

# [10.7.0](https://github.com/microlinkhq/browserless/compare/v10.6.3...v10.7.0) (2025-01-25)

### Bug Fixes

* **docs:** await createContext ([#597](https://github.com/microlinkhq/browserless/issues/597)) ([5867b5d](https://github.com/microlinkhq/browserless/commit/5867b5de6fb218f08aca4b903e4557e8b7ea92c8))

### Features

* **goto:** add authenticate ([#599](https://github.com/microlinkhq/browserless/issues/599)) ([64876ab](https://github.com/microlinkhq/browserless/commit/64876ab9a878661fba5e17eac776c878bd7c0544))

## [10.6.3](https://github.com/microlinkhq/browserless/compare/v10.6.2...v10.6.3) (2024-10-14)

**Note:** Version bump only for package browserless

## [10.6.2](https://github.com/microlinkhq/browserless/compare/v10.6.1...v10.6.2) (2024-09-14)

### Performance Improvements

* **function:** avoid page template if it's not used ([#593](https://github.com/microlinkhq/browserless/issues/593)) ([d45585f](https://github.com/microlinkhq/browserless/commit/d45585fe3bc44bd19099e0d7dea56d24f9fafced))

## [10.6.1](https://github.com/microlinkhq/browserless/compare/v10.6.0...v10.6.1) (2024-09-12)

### Bug Fixes

* **function:** pass timeout down ([7920429](https://github.com/microlinkhq/browserless/commit/7920429d71122941e77e41d20a64f02da6870f5a))

# [10.6.0](https://github.com/microlinkhq/browserless/compare/v10.5.4...v10.6.0) (2024-09-12)

### Features

* **functions:** use isolated-function ([#591](https://github.com/microlinkhq/browserless/issues/591)) ([de8dad0](https://github.com/microlinkhq/browserless/commit/de8dad08a3a1f85fc0d9b8fd9ebf0c9982022a4b))

### Performance Improvements

* **errors:** avoid parse error twice ([#592](https://github.com/microlinkhq/browserless/issues/592)) ([6e3fb40](https://github.com/microlinkhq/browserless/commit/6e3fb40d0b8e558e5a7bc14cd960370a7b6c1c7d))

## [10.5.4](https://github.com/microlinkhq/browserless/compare/v10.5.3...v10.5.4) (2024-09-03)

**Note:** Version bump only for package browserless

## [10.5.3](https://github.com/microlinkhq/browserless/compare/v10.5.2...v10.5.3) (2024-09-03)

**Note:** Version bump only for package browserless

## [10.5.2](https://github.com/microlinkhq/browserless/compare/v10.5.1...v10.5.2) (2024-08-13)

**Note:** Version bump only for package browserless

## [10.5.1](https://github.com/microlinkhq/browserless/compare/v10.5.0...v10.5.1) (2024-05-28)

**Note:** Version bump only for package browserless

# [10.5.0](https://github.com/microlinkhq/browserless/compare/v10.4.1...v10.5.0) (2024-05-05)

### Bug Fixes

* **goto:** abort page.goto after timeout ([#580](https://github.com/microlinkhq/browserless/issues/580)) ([fe19832](https://github.com/microlinkhq/browserless/commit/fe19832495c6bc19c222e93eb46d48974f477449))

# [10.5.0-alpha.0](https://github.com/microlinkhq/browserless/compare/v10.4.1...v10.5.0-alpha.0) (2024-04-22)

### Bug Fixes

* **goto:** abort page.goto after timeout ([638fa4e](https://github.com/microlinkhq/browserless/commit/638fa4efadf59ddde2cd772fbc2d012ae9535f68))

## [10.4.1](https://github.com/microlinkhq/browserless/compare/v10.4.0...v10.4.1) (2024-03-23)

### Bug Fixes

* **screencast:** stop idempotent ([6d75d4f](https://github.com/microlinkhq/browserless/commit/6d75d4f160efaaaa363c9c628385c2b0a1709bfa))

# [10.4.0](https://github.com/microlinkhq/browserless/compare/v10.3.0...v10.4.0) (2024-03-19)

### Features

* revamped screencast ([#571](https://github.com/microlinkhq/browserless/issues/571)) ([2cd5a20](https://github.com/microlinkhq/browserless/commit/2cd5a20d10659f078f1cd43b4233d671855019cb))

### Performance Improvements

* **screenshot:** use sampling for `is-white` ([#570](https://github.com/microlinkhq/browserless/issues/570)) ([5f89406](https://github.com/microlinkhq/browserless/commit/5f89406b7bebba9a172cd36f94ed384263ac1f6d))

# [10.3.0](https://github.com/microlinkhq/browserless/compare/v10.2.6...v10.3.0) (2024-03-02)

**Note:** Version bump only for package browserless

## [10.2.6](https://github.com/microlinkhq/browserless/compare/v10.2.5...v10.2.6) (2024-01-16)

**Note:** Version bump only for package browserless

## [10.2.5](https://github.com/microlinkhq/browserless/compare/v10.2.4...v10.2.5) (2024-01-16)

**Note:** Version bump only for package browserless

## [10.2.4](https://github.com/microlinkhq/browserless/compare/v10.2.3...v10.2.4) (2024-01-05)

**Note:** Version bump only for package browserless

## [10.2.3](https://github.com/microlinkhq/browserless/compare/v10.2.2...v10.2.3) (2023-12-12)

**Note:** Version bump only for package browserless

## [10.2.2](https://github.com/microlinkhq/browserless/compare/v10.2.1...v10.2.2) (2023-12-06)

### Bug Fixes

* **screenshot:** Fixed typo in `waitForImagesOnViewport` ([#541](https://github.com/microlinkhq/browserless/issues/541)) ([27a4d8b](https://github.com/microlinkhq/browserless/commit/27a4d8bed3efde84f94f68f600be596a856e056c))

## [10.2.1](https://github.com/microlinkhq/browserless/compare/v10.2.0...v10.2.1) (2023-12-06)

### Bug Fixes

* **goto:** wait pre promises ([#540](https://github.com/microlinkhq/browserless/issues/540)) ([87e448f](https://github.com/microlinkhq/browserless/commit/87e448fab406b6cf7f027fb3727c7178880b5f35)), closes [/github.com/microlinkhq/browserless/commit/3412549d54e9c029f336250cb6aca610a5fac614#diff-47b28dd5d66a87f05a38f36f08033b3c3c5aee0daa99badbebffa4c84d30e63eL376](https://github.com//github.com/microlinkhq/browserless/commit/3412549d54e9c029f336250cb6aca610a5fac614/issues/diff-47b28dd5d66a87f05a38f36f08033b3c3c5aee0daa99badbebffa4c84d30e63eL376)

# [10.2.0](https://github.com/microlinkhq/browserless/compare/v10.1.18...v10.2.0) (2023-10-31)

### Features

* **cli:** add page-weight script ([#529](https://github.com/microlinkhq/browserless/issues/529)) ([b257d86](https://github.com/microlinkhq/browserless/commit/b257d868b74d93f2a587c3ef3ab425ff4150c1a3))

## [10.1.18](https://github.com/microlinkhq/browserless/compare/v10.1.17...v10.1.18) (2023-10-28)

### Bug Fixes

* default device ([#528](https://github.com/microlinkhq/browserless/issues/528)) ([7be3b04](https://github.com/microlinkhq/browserless/commit/7be3b04239974e842cbe8e9e3b89c8d00d9b4bc0))

## [10.1.17](https://github.com/microlinkhq/browserless/compare/v10.1.16...v10.1.17) (2023-10-23)

**Note:** Version bump only for package browserless

## [10.1.16](https://github.com/microlinkhq/browserless/compare/v10.1.15...v10.1.16) (2023-10-08)

**Note:** Version bump only for package browserless

## [10.1.15](https://github.com/microlinkhq/browserless/compare/v10.1.14...v10.1.15) (2023-10-08)

**Note:** Version bump only for package browserless

## [10.1.14](https://github.com/microlinkhq/browserless/compare/v10.1.13...v10.1.14) (2023-10-05)

**Note:** Version bump only for package browserless

## [10.1.13](https://github.com/microlinkhq/browserless/compare/v10.1.12...v10.1.13) (2023-09-22)

**Note:** Version bump only for package browserless

## [10.1.12](https://github.com/microlinkhq/browserless/compare/v10.1.11...v10.1.12) (2023-09-14)

**Note:** Version bump only for package browserless

## [10.1.11](https://github.com/microlinkhq/browserless/compare/v10.1.10...v10.1.11) (2023-09-13)

**Note:** Version bump only for package browserless

## [10.1.10](https://github.com/microlinkhq/browserless/compare/v10.1.9...v10.1.10) (2023-08-29)

**Note:** Version bump only for package browserless

## [10.1.9](https://github.com/microlinkhq/browserless/compare/v10.1.8...v10.1.9) (2023-08-21)

### Bug Fixes

* **goto:** waitUntilAuto correct timeout ([#507](https://github.com/microlinkhq/browserless/issues/507)) ([c329e36](https://github.com/microlinkhq/browserless/commit/c329e366197cadafbf3b8c4b4874cf7c71039311))
* **screenshot:** check image is on viewport ([#508](https://github.com/microlinkhq/browserless/issues/508)) ([04971d5](https://github.com/microlinkhq/browserless/commit/04971d5b4403b18feff9706bb5eff6f5f150e534))

## [10.1.8](https://github.com/microlinkhq/browserless/compare/v10.1.7...v10.1.8) (2023-08-21)

**Note:** Version bump only for package browserless

## [10.1.7](https://github.com/microlinkhq/browserless/compare/v10.1.6...v10.1.7) (2023-08-15)

**Note:** Version bump only for package browserless

## [10.1.6](https://github.com/microlinkhq/browserless/compare/v10.1.5...v10.1.6) (2023-08-09)

**Note:** Version bump only for package browserless

## [10.1.5](https://github.com/microlinkhq/browserless/compare/v10.1.4...v10.1.5) (2023-08-05)

**Note:** Version bump only for package browserless

## [10.1.4](https://github.com/microlinkhq/browserless/compare/v10.1.3...v10.1.4) (2023-08-03)

**Note:** Version bump only for package browserless

## [10.1.3](https://github.com/microlinkhq/browserless/compare/v10.1.2...v10.1.3) (2023-07-23)

**Note:** Version bump only for package browserless

## [10.1.2](https://github.com/microlinkhq/browserless/compare/v10.1.1...v10.1.2) (2023-07-20)

**Note:** Version bump only for package browserless

## [10.1.1](https://github.com/microlinkhq/browserless/compare/v10.1.0...v10.1.1) (2023-07-20)

**Note:** Version bump only for package browserless

# [10.1.0](https://github.com/microlinkhq/browserless/compare/v10.0.2...v10.1.0) (2023-07-18)

### Features

* add `force` for destroyContext ([14a8759](https://github.com/microlinkhq/browserless/commit/14a8759cd1415438bd24a3d42872daff08f8b83c))

## [10.0.2](https://github.com/microlinkhq/browserless/compare/v10.0.1...v10.0.2) (2023-07-17)

**Note:** Version bump only for package browserless

## [10.0.1](https://github.com/microlinkhq/browserless/compare/v10.0.0...v10.0.1) (2023-07-17)

**Note:** Version bump only for package browserless

# [10.0.0](https://github.com/microlinkhq/browserless/compare/v9.12.4...v10.0.0) (2023-07-16)

### Features

* use `{ headless: 'new' }` by default ([#483](https://github.com/microlinkhq/browserless/issues/483)) ([3412549](https://github.com/microlinkhq/browserless/commit/3412549d54e9c029f336250cb6aca610a5fac614)), closes [/github.com/puppeteer/puppeteer/blob/0d2c42a1c47c7cc5293d9664121180b35c4cdf65/packages/puppeteer-core/src/node/ChromeLauncher.ts#L176](https://github.com//github.com/puppeteer/puppeteer/blob/0d2c42a1c47c7cc5293d9664121180b35c4cdf65/packages/puppeteer-core/src/node/ChromeLauncher.ts/issues/L176)

## [9.12.4](https://github.com/microlinkhq/browserless/compare/v9.12.3...v9.12.4) (2023-07-04)

**Note:** Version bump only for package browserless

## [9.12.3](https://github.com/microlinkhq/browserless/compare/v9.12.2...v9.12.3) (2023-07-04)

### Reverts

* Revert "fix: silently capture close error (#481)" ([25ca704](https://github.com/microlinkhq/browserless/commit/25ca70451aa675a61422c1733c9d57fbc18ec580)), closes [#481](https://github.com/microlinkhq/browserless/issues/481)

## [9.12.2](https://github.com/microlinkhq/browserless/compare/v9.12.1...v9.12.2) (2023-07-03)

### Bug Fixes

* silently capture close error ([#481](https://github.com/microlinkhq/browserless/issues/481)) ([78058ee](https://github.com/microlinkhq/browserless/commit/78058ee77a9707f6c2d6f68953994312ba114883))

## [9.12.1](https://github.com/microlinkhq/browserless/compare/v9.12.0...v9.12.1) (2023-06-27)

### Bug Fixes

* **goto:** check page state before intercept ([#477](https://github.com/microlinkhq/browserless/issues/477)) ([a190621](https://github.com/microlinkhq/browserless/commit/a190621df1156e6980384a48cc161db86d8b9e70))

# [9.12.0](https://github.com/microlinkhq/browserless/compare/v9.11.5...v9.12.0) (2023-06-27)

### Features

* add screencast package ([#476](https://github.com/microlinkhq/browserless/issues/476)) ([675a2b2](https://github.com/microlinkhq/browserless/commit/675a2b275c39331bb1f0665542b4d05780adb860))

## [9.11.5](https://github.com/microlinkhq/browserless/compare/v9.11.4...v9.11.5) (2023-06-14)

**Note:** Version bump only for package browserless

## [9.11.4](https://github.com/microlinkhq/browserless/compare/v9.11.3...v9.11.4) (2023-06-07)

### Bug Fixes

* **cli:** hide break lin under verbose ([5659d13](https://github.com/microlinkhq/browserless/commit/5659d13eff356fbddca2bcbdedf65df573dc671a))

## [9.11.3](https://github.com/microlinkhq/browserless/compare/v9.11.2...v9.11.3) (2023-06-07)

### Bug Fixes

* **cli:** add non iterm support ([c960cad](https://github.com/microlinkhq/browserless/commit/c960cad0d91334d22d6ef1a393587a2405a2ee6d))

## [9.11.2](https://github.com/microlinkhq/browserless/compare/v9.11.1...v9.11.2) (2023-06-07)

### Bug Fixes

* **cli:** detect dark mode best effort ([15ba39b](https://github.com/microlinkhq/browserless/commit/15ba39bbd14f75b169591d5a0cd06e2ade594ffe))

## [9.11.1](https://github.com/microlinkhq/browserless/compare/v9.11.0...v9.11.1) (2023-06-06)

### Reverts

* Revert "feat: methods are cancelables" (#470) ([d1c64be](https://github.com/microlinkhq/browserless/commit/d1c64be3ac2e407435aba145c87ec009668cfb05)), closes [#470](https://github.com/microlinkhq/browserless/issues/470)

# [9.11.0](https://github.com/microlinkhq/browserless/compare/v9.10.2...v9.11.0) (2023-06-03)

### Bug Fixes

* **cli:** use 130 for SIGINT ([64841d2](https://github.com/microlinkhq/browserless/commit/64841d23ed259fa5ac4e587ae02ddd171b490df8))

### Features

* methods are cancelables ([#468](https://github.com/microlinkhq/browserless/issues/468)) ([2d29252](https://github.com/microlinkhq/browserless/commit/2d29252d4fa4806a23d5158e6a1a5a696219e7d1))

## [9.10.2](https://github.com/microlinkhq/browserless/compare/v9.10.1...v9.10.2) (2023-05-14)

### Bug Fixes

* **cli:** verbose by default ([f234539](https://github.com/microlinkhq/browserless/commit/f234539182fad963262d1141cf7fcd676fc74ad3))

## [9.10.1](https://github.com/microlinkhq/browserless/compare/v9.10.0...v9.10.1) (2023-05-03)

**Note:** Version bump only for package browserless

# [9.10.0](https://github.com/microlinkhq/browserless/compare/v9.9.8...v9.10.0) (2023-04-25)

### Features

* revamped CLI ([#453](https://github.com/microlinkhq/browserless/issues/453)) ([72c1e4e](https://github.com/microlinkhq/browserless/commit/72c1e4e80992839d188bd4c20cb839df52751f50))

## [9.9.8](https://github.com/microlinkhq/browserless/compare/v9.9.7...v9.9.8) (2023-04-19)

**Note:** Version bump only for package browserless

## [9.9.7](https://github.com/microlinkhq/browserless/compare/v9.9.6...v9.9.7) (2023-03-27)

**Note:** Version bump only for package browserless

## [9.9.6](https://github.com/microlinkhq/browserless/compare/v9.9.5...v9.9.6) (2023-03-24)

**Note:** Version bump only for package browserless

## [9.9.5](https://github.com/microlinkhq/browserless/compare/v9.9.4...v9.9.5) (2023-03-23)

**Note:** Version bump only for package browserless

## [9.9.4](https://github.com/microlinkhq/browserless/compare/v9.9.3...v9.9.4) (2023-03-05)

**Note:** Version bump only for package browserless

## [9.9.3](https://github.com/microlinkhq/browserless/compare/v9.9.2...v9.9.3) (2023-03-01)

**Note:** Version bump only for package browserless

## [9.9.2](https://github.com/microlinkhq/browserless/compare/v9.9.1...v9.9.2) (2023-02-12)

**Note:** Version bump only for package browserless

## [9.9.1](https://github.com/microlinkhq/browserless/compare/v9.9.0...v9.9.1) (2023-02-12)

### Bug Fixes

* remove debug log ([7001ff9](https://github.com/microlinkhq/browserless/commit/7001ff95bb8bb280868c8472c0b38c0dc1936b18))

# [9.9.0](https://github.com/microlinkhq/browserless/compare/v9.8.4...v9.9.0) (2023-02-12)

### Features

* upgrade lighthouse v10.0.0 ([#439](https://github.com/microlinkhq/browserless/issues/439)) ([75c31e5](https://github.com/microlinkhq/browserless/commit/75c31e532f97e98c9bc2a93a449ca287fb0ce0a5))

## [9.8.4](https://github.com/microlinkhq/browserless/compare/v9.8.3...v9.8.4) (2023-02-06)

**Note:** Version bump only for package browserless

## [9.8.3](https://github.com/microlinkhq/browserless/compare/v9.8.2...v9.8.3) (2023-02-06)

**Note:** Version bump only for package browserless

## [9.8.2](https://github.com/microlinkhq/browserless/compare/v9.8.1...v9.8.2) (2023-01-30)

**Note:** Version bump only for package browserless

## [9.8.1](https://github.com/microlinkhq/browserless/compare/v9.8.0...v9.8.1) (2023-01-26)

**Note:** Version bump only for package browserless

# [9.8.0](https://github.com/microlinkhq/browserless/compare/v9.7.3...v9.8.0) (2022-12-09)

### Features

* **goto:** add onPageRequest ([#430](https://github.com/microlinkhq/browserless/issues/430)) ([cc06303](https://github.com/microlinkhq/browserless/commit/cc06303d1e2e128b60c7312fedebfa100d9ea67b))

## [9.7.1](https://github.com/microlinkhq/browserless/compare/v9.7.0...v9.7.1) (2022-12-01)

### Bug Fixes

* don't reconnect under connect mode ([#429](https://github.com/microlinkhq/browserless/issues/429)) ([e4f07a9](https://github.com/microlinkhq/browserless/commit/e4f07a99f972e3c93a7695d2eb4d77e4f31c2060))

# [9.7.0](https://github.com/microlinkhq/browserless/compare/v9.7.0-beta.0...v9.7.0) (2022-11-01)

**Note:** Version bump only for package browserless

## [9.6.12](https://github.com/microlinkhq/browserless/compare/v9.6.11...v9.6.12) (2022-10-18)

### Bug Fixes

* **browserless:** associate a context id ([#424](https://github.com/microlinkhq/browserless/issues/424)) ([f8137f2](https://github.com/microlinkhq/browserless/commit/f8137f2783587c7df9f706d78c0a01950b509e34))

## [9.6.11](https://github.com/microlinkhq/browserless/compare/v9.6.10...v9.6.11) (2022-10-06)

### Bug Fixes

* **goto:** pass waitUntil ([#420](https://github.com/microlinkhq/browserless/issues/420)) ([7b0d2c8](https://github.com/microlinkhq/browserless/commit/7b0d2c8fea5b97e7a912ca4649661c69c8e0b08d))

## [9.6.10](https://github.com/microlinkhq/browserless/compare/v9.6.9...v9.6.10) (2022-09-18)

**Note:** Version bump only for package browserless

## [9.6.9](https://github.com/microlinkhq/browserless/compare/v9.6.8...v9.6.9) (2022-09-01)

**Note:** Version bump only for package browserless

## [9.6.8](https://github.com/microlinkhq/browserless/compare/v9.6.7...v9.6.8) (2022-08-28)

**Note:** Version bump only for package browserless

## [9.6.7](https://github.com/microlinkhq/browserless/compare/v9.6.6...v9.6.7) (2022-08-28)

**Note:** Version bump only for package browserless

## [9.6.6](https://github.com/microlinkhq/browserless/compare/v9.6.5...v9.6.6) (2022-08-26)

**Note:** Version bump only for package browserless

## [9.6.5](https://github.com/microlinkhq/browserless/compare/v9.6.4...v9.6.5) (2022-08-24)

**Note:** Version bump only for package browserless

## [9.6.4](https://github.com/microlinkhq/browserless/compare/v9.6.3...v9.6.4) (2022-08-13)

**Note:** Version bump only for package browserless

## [9.6.3](https://github.com/microlinkhq/browserless/compare/v9.6.2...v9.6.3) (2022-08-12)

### Bug Fixes

* **browserless:** pass context options ([4082929](https://github.com/microlinkhq/browserless/commit/408292962346180433e75433391746ce13a5b7f2))

## [9.6.2](https://github.com/microlinkhq/browserless/compare/v9.6.1...v9.6.2) (2022-08-12)

### Bug Fixes

* **goto:** bypass CSP when is necessary ([#402](https://github.com/microlinkhq/browserless/issues/402)) ([d44cdfe](https://github.com/microlinkhq/browserless/commit/d44cdfe2c16133e8f3e557be4f8c9e848fb85298))
* **goto:** setup module type properly ([#401](https://github.com/microlinkhq/browserless/issues/401)) ([b677379](https://github.com/microlinkhq/browserless/commit/b677379cce98691cb8ab31ccd14412968d2d3c4a))

## [9.6.1](https://github.com/microlinkhq/browserless/compare/v9.6.0...v9.6.1) (2022-08-08)

**Note:** Version bump only for package browserless

# [9.6.0](https://github.com/microlinkhq/browserless/compare/v9.5.4...v9.6.0) (2022-08-02)

**Note:** Version bump only for package browserless

## [9.5.4](https://github.com/microlinkhq/browserless/compare/v9.5.3...v9.5.4) (2022-07-23)

### Bug Fixes

* **goto:** truncate excessive long URLs ([#390](https://github.com/microlinkhq/browserless/issues/390)) ([491d5eb](https://github.com/microlinkhq/browserless/commit/491d5eb0416fb4345b2690479b90612b5098b66e))

## [9.5.3](https://github.com/microlinkhq/browserless/compare/v9.5.2...v9.5.3) (2022-07-13)

### Bug Fixes

* **function:** trim code before remove semicolon ([c9b78d7](https://github.com/microlinkhq/browserless/commit/c9b78d7de3c4a0063cd8c5fce09e957a8e0afb6f))

## [9.5.2](https://github.com/microlinkhq/browserless/compare/v9.5.1...v9.5.2) (2022-07-10)

**Note:** Version bump only for package browserless

## [9.5.1](https://github.com/microlinkhq/browserless/compare/v9.5.0...v9.5.1) (2022-06-30)

**Note:** Version bump only for package browserless

# [9.5.0](https://github.com/microlinkhq/browserless/compare/v9.4.1...v9.5.0) (2022-06-30)

### Features

* delete `hide` and `remove` options ([ac85313](https://github.com/microlinkhq/browserless/commit/ac853137133dc9ab628e42b772caf1e9b017eb50))

## [9.4.1](https://github.com/microlinkhq/browserless/compare/v9.4.0...v9.4.1) (2022-06-29)

**Note:** Version bump only for package browserless

# [9.4.0](https://github.com/microlinkhq/browserless/compare/v9.3.21...v9.4.0) (2022-06-09)

### Features

* **driver:** rename getPid → pid ([#381](https://github.com/microlinkhq/browserless/issues/381)) ([dc96ca7](https://github.com/microlinkhq/browserless/commit/dc96ca74be6b31e543d02cc3a4fb798d99e4c0d4))

## [9.3.21](https://github.com/microlinkhq/browserless/compare/v9.3.20...v9.3.21) (2022-06-09)

**Note:** Version bump only for package browserless

## [9.3.20](https://github.com/microlinkhq/browserless/compare/v9.3.19...v9.3.20) (2022-05-17)

**Note:** Version bump only for package browserless

## [9.3.19](https://github.com/microlinkhq/browserless/compare/v9.3.18...v9.3.19) (2022-05-16)

**Note:** Version bump only for package browserless

## [9.3.18](https://github.com/microlinkhq/browserless/compare/v9.3.17...v9.3.18) (2022-05-12)

### Bug Fixes

* **driver:** remove unnecessary flag ([0e5e3b1](https://github.com/microlinkhq/browserless/commit/0e5e3b1eff0cc9da2dd1bd6f4c9754432e94e11d))

## [9.3.17](https://github.com/microlinkhq/browserless/compare/v9.3.16...v9.3.17) (2022-05-05)

**Note:** Version bump only for package browserless

## [9.3.16](https://github.com/microlinkhq/browserless/compare/v9.3.15...v9.3.16) (2022-05-05)

**Note:** Version bump only for package browserless

## [9.3.15](https://github.com/microlinkhq/browserless/compare/v9.3.14...v9.3.15) (2022-05-05)

**Note:** Version bump only for package browserless

## [9.3.14](https://github.com/microlinkhq/browserless/compare/v9.3.14-alpha.3...v9.3.14) (2022-04-28)

**Note:** Version bump only for package browserless

## [9.3.14-alpha.3](https://github.com/microlinkhq/browserless/compare/v9.3.14-alpha.2...v9.3.14-alpha.3) (2022-04-20)

**Note:** Version bump only for package browserless

## [9.3.14-alpha.2](https://github.com/microlinkhq/browserless/compare/v9.3.14-alpha.1...v9.3.14-alpha.2) (2022-04-18)

**Note:** Version bump only for package browserless

## [9.3.14-alpha.1](https://github.com/microlinkhq/browserless/compare/v9.3.14-alpha.0...v9.3.14-alpha.1) (2022-04-10)

### Bug Fixes

* **driver:** improve kill management ([a6fd3de](https://github.com/microlinkhq/browserless/commit/a6fd3deb4ac21ca32a2f4a6ec86405e35bbdd129))

## [9.3.14-alpha.0](https://github.com/microlinkhq/browserless/compare/v9.3.13...v9.3.14-alpha.0) (2022-04-03)

### Performance Improvements

* avoid spread ([2cb73f0](https://github.com/microlinkhq/browserless/commit/2cb73f0946b679c35b463944210803c23bc8c57f))

## [9.3.13](https://github.com/microlinkhq/browserless/compare/v9.3.12...v9.3.13) (2022-02-17)

**Note:** Version bump only for package browserless

## [9.3.12](https://github.com/microlinkhq/browserless/compare/v9.3.11...v9.3.12) (2022-02-11)

**Note:** Version bump only for package browserless

## [9.3.11](https://github.com/microlinkhq/browserless/compare/v9.3.10...v9.3.11) (2022-02-01)

**Note:** Version bump only for package browserless

## [9.3.10](https://github.com/microlinkhq/browserless/compare/v9.3.9...v9.3.10) (2022-02-01)

### Bug Fixes

* typo ([8cecd3d](https://github.com/microlinkhq/browserless/commit/8cecd3d56277992dee88d44ee003f15828b2c9e8))

## [9.3.9](https://github.com/microlinkhq/browserless/compare/v9.3.8...v9.3.9) (2022-01-31)

**Note:** Version bump only for package browserless

## [9.3.8](https://github.com/microlinkhq/browserless/compare/v9.3.7...v9.3.8) (2022-01-31)

**Note:** Version bump only for package browserless

## [9.3.7](https://github.com/microlinkhq/browserless/compare/v9.3.6...v9.3.7) (2022-01-30)

### Bug Fixes

* **function:** pass url as prop ([75c23db](https://github.com/microlinkhq/browserless/commit/75c23db763e7301f83a4112de167263c6c6d973f))

## [9.3.6](https://github.com/microlinkhq/browserless/compare/v9.3.5...v9.3.6) (2022-01-30)

**Note:** Version bump only for package browserless

## [9.3.5](https://github.com/microlinkhq/browserless/compare/v9.3.4...v9.3.5) (2022-01-17)

**Note:** Version bump only for package browserless

## [9.3.4](https://github.com/microlinkhq/browserless/compare/v9.3.3...v9.3.4) (2022-01-14)

### Bug Fixes

* **goto:** just wait promise ([c7dc5e8](https://github.com/microlinkhq/browserless/commit/c7dc5e8a601a1bbc55c8c253d0dc5ec9dfc1e75c))

## [9.3.3](https://github.com/microlinkhq/browserless/compare/v9.3.2...v9.3.3) (2022-01-12)

### Bug Fixes

* change `browserless.close()` to `browser.close()` on README example ([#343](https://github.com/microlinkhq/browserless/issues/343)) ([0d54620](https://github.com/microlinkhq/browserless/commit/0d5462050b015ff7f3fbeb372901634a729a866e))

## [9.3.2](https://github.com/microlinkhq/browserless/compare/v9.3.1...v9.3.2) (2022-01-03)

**Note:** Version bump only for package browserless

## [9.3.1](https://github.com/microlinkhq/browserless/compare/v9.3.0...v9.3.1) (2021-12-28)

**Note:** Version bump only for package browserless

# [9.3.0](https://github.com/microlinkhq/browserless/compare/v9.3.0-beta.12...v9.3.0) (2021-12-17)

**Note:** Version bump only for package browserless

# [9.3.0-beta.12](https://github.com/microlinkhq/browserless/compare/v9.3.0-beta.11...v9.3.0-beta.12) (2021-12-13)

### Bug Fixes

* **function:** ensure to initialize options ([#340](https://github.com/microlinkhq/browserless/issues/340)) ([de74f96](https://github.com/microlinkhq/browserless/commit/de74f96df740784765b3d197568ebfeb65ce9fed))

### Features

* **goto:** check for interception ([#339](https://github.com/microlinkhq/browserless/issues/339)) ([953e187](https://github.com/microlinkhq/browserless/commit/953e1877f146abc9a89f01334f65e3ad2afe001d))

# [9.3.0-beta.11](https://github.com/microlinkhq/browserless/compare/v9.3.0-beta.10...v9.3.0-beta.11) (2021-12-10)

**Note:** Version bump only for package browserless

# [9.3.0-beta.10](https://github.com/microlinkhq/browserless/compare/v9.3.0-beta.9...v9.3.0-beta.10) (2021-12-09)

**Note:** Version bump only for package browserless

# [9.3.0-beta.9](https://github.com/microlinkhq/browserless/compare/v9.3.0-beta.8...v9.3.0-beta.9) (2021-12-08)

### Bug Fixes

* maximize timeout for wait* actions ([3ed555f](https://github.com/microlinkhq/browserless/commit/3ed555f28dc926833d0cc86cc955fdc5c5fae50a))

# [9.3.0-beta.8](https://github.com/microlinkhq/browserless/compare/v9.3.0-beta.7...v9.3.0-beta.8) (2021-12-01)

### Bug Fixes

* ensure request is aborted ([56feb3d](https://github.com/microlinkhq/browserless/commit/56feb3db78c44661fd611ff431b7c00b464bb8d9))

# [9.3.0-beta.7](https://github.com/microlinkhq/browserless/compare/v9.3.0-beta.6...v9.3.0-beta.7) (2021-12-01)

**Note:** Version bump only for package browserless

# [9.3.0-beta.6](https://github.com/microlinkhq/browserless/compare/v9.3.0-beta.5...v9.3.0-beta.6) (2021-11-16)

**Note:** Version bump only for package browserless

# [9.3.0-beta.5](https://github.com/microlinkhq/browserless/compare/v9.3.0-beta.4...v9.3.0-beta.5) (2021-11-16)

**Note:** Version bump only for package browserless

# [9.3.0-beta.4](https://github.com/microlinkhq/browserless/compare/v9.3.0-beta.3...v9.3.0-beta.4) (2021-11-08)

**Note:** Version bump only for package browserless

# [9.3.0-beta.3](https://github.com/microlinkhq/browserless/compare/v9.3.0-beta.2...v9.3.0-beta.3) (2021-11-08)

### Bug Fixes

* **goto:** avoid to be stuck ([83d5c00](https://github.com/microlinkhq/browserless/commit/83d5c003a9b64cad7f2c772b51a498e022e31367))

# [9.3.0-beta.2](https://github.com/microlinkhq/browserless/compare/v9.3.0-beta.1...v9.3.0-beta.2) (2021-11-06)

### Bug Fixes

* emulate media as post condition ([41ad8a1](https://github.com/microlinkhq/browserless/commit/41ad8a185e24da0721ef8abdd3fda1232dce8114))

# [9.3.0-beta.1](https://github.com/microlinkhq/browserless/compare/v9.3.0-beta.0...v9.3.0-beta.1) (2021-11-03)

### Reverts

* Revert "chore(screenshot): check for idle time" ([e687a45](https://github.com/microlinkhq/browserless/commit/e687a45ceba7eac73ddf685c022843b9a2e01597))

## [9.2.22](https://github.com/microlinkhq/browserless/compare/v9.2.21...v9.2.22) (2021-10-26)

**Note:** Version bump only for package browserless

## [9.2.21](https://github.com/microlinkhq/browserless/compare/v9.2.20...v9.2.21) (2021-10-19)

**Note:** Version bump only for package browserless

## [9.2.20](https://github.com/microlinkhq/browserless/compare/v9.2.19...v9.2.20) (2021-10-19)

**Note:** Version bump only for package browserless

## [9.2.19](https://github.com/microlinkhq/browserless/compare/v9.2.18...v9.2.19) (2021-10-17)

**Note:** Version bump only for package browserless

## [9.2.18](https://github.com/microlinkhq/browserless/compare/v9.2.17...v9.2.18) (2021-10-14)

### Bug Fixes

* lock vm2 version ([956a6fa](https://github.com/microlinkhq/browserless/commit/956a6faaf62abbc9310c49c9c8eda1e029698243))

## [9.2.17](https://github.com/microlinkhq/browserless/compare/v9.2.16...v9.2.17) (2021-10-12)

**Note:** Version bump only for package browserless

## [9.2.16](https://github.com/microlinkhq/browserless/compare/v9.2.15...v9.2.16) (2021-10-10)

### Bug Fixes

* **function:** resolve requires relative to process ([#316](https://github.com/microlinkhq/browserless/issues/316)) ([c171d82](https://github.com/microlinkhq/browserless/commit/c171d82814f4a2bbac1ae75b20c046f6c53a0a58))

## [9.2.15](https://github.com/microlinkhq/browserless/compare/v9.2.14...v9.2.15) (2021-10-10)

### Bug Fixes

* error message ([b23005a](https://github.com/microlinkhq/browserless/commit/b23005a72e22024386e1c851dd1b11b15ebcd08b))

## [9.2.14](https://github.com/microlinkhq/browserless/compare/v9.2.13...v9.2.14) (2021-10-08)

**Note:** Version bump only for package browserless

## [9.2.13](https://github.com/microlinkhq/browserless/compare/v9.2.12...v9.2.13) (2021-10-07)

### Bug Fixes

* ensure page exists ([1928ba3](https://github.com/microlinkhq/browserless/commit/1928ba341bc2be8fafbd05e83290111b089d7c2c))

## [9.2.12](https://github.com/microlinkhq/browserless/compare/v9.2.11...v9.2.12) (2021-10-07)

**Note:** Version bump only for package browserless

## [9.2.11](https://github.com/microlinkhq/browserless/compare/v9.2.10...v9.2.11) (2021-10-05)

### Bug Fixes

* kill process after timeout ([2648659](https://github.com/microlinkhq/browserless/commit/2648659b1b450ec2b8cbd25fecc0bfd9f15afe26))

## [9.2.10](https://github.com/microlinkhq/browserless/compare/v9.2.9...v9.2.10) (2021-10-04)

**Note:** Version bump only for package browserless

## [9.2.9](https://github.com/microlinkhq/browserless/compare/v9.2.8...v9.2.9) (2021-10-03)

### Bug Fixes

* control document.fonts.ready forever waiting ([#313](https://github.com/microlinkhq/browserless/issues/313)) ([3a9d4e2](https://github.com/microlinkhq/browserless/commit/3a9d4e265c401d6ff559e65e5a796ecd42d07a3c))

## [9.2.8](https://github.com/microlinkhq/browserless/compare/v9.2.7...v9.2.8) (2021-09-29)

**Note:** Version bump only for package browserless

## [9.2.7](https://github.com/microlinkhq/browserless/compare/v9.2.6...v9.2.7) (2021-09-29)

### Bug Fixes

* avoid to reject early ([a049733](https://github.com/microlinkhq/browserless/commit/a04973356a7dd281b0c6ddbec9647640578833ea))

## [9.2.6](https://github.com/microlinkhq/browserless/compare/v9.2.5...v9.2.6) (2021-09-27)

**Note:** Version bump only for package browserless

## [9.2.5](https://github.com/microlinkhq/browserless/compare/v9.2.4...v9.2.5) (2021-09-21)

**Note:** Version bump only for package browserless

## [9.2.4](https://github.com/microlinkhq/browserless/compare/v9.2.3...v9.2.4) (2021-09-20)

**Note:** Version bump only for package browserless

## [9.2.3](https://github.com/microlinkhq/browserless/compare/v9.2.2...v9.2.3) (2021-09-17)

**Note:** Version bump only for package browserless

## [9.2.2](https://github.com/microlinkhq/browserless/compare/v9.2.1...v9.2.2) (2021-09-17)

**Note:** Version bump only for package browserless

## [9.2.1](https://github.com/microlinkhq/browserless/compare/v9.2.0...v9.2.1) (2021-09-09)

### Bug Fixes

* linter ([8a48d0c](https://github.com/microlinkhq/browserless/commit/8a48d0c2b90e9a49226a219e05cad186767dfd8b))

# [9.2.0](https://github.com/microlinkhq/browserless/compare/v9.1.14...v9.2.0) (2021-09-04)

### Features

* abort request based on resource type ([52cdbfb](https://github.com/microlinkhq/browserless/commit/52cdbfb4f7eacad6f4bdba52287162ec1bc0b936))

## [9.1.14](https://github.com/microlinkhq/browserless/compare/v9.1.13...v9.1.14) (2021-09-03)

**Note:** Version bump only for package browserless

## [9.1.13](https://github.com/microlinkhq/browserless/compare/v9.1.12...v9.1.13) (2021-08-24)

### Reverts

* Revert "fix(lighthouse): less agressive way to timeout subprocess" ([f311f81](https://github.com/microlinkhq/browserless/commit/f311f81e4831947fbab2db6e847c49ca4c0b728e))

## [9.1.12](https://github.com/microlinkhq/browserless/compare/v9.1.11...v9.1.12) (2021-08-24)

**Note:** Version bump only for package browserless

## [9.1.11](https://github.com/microlinkhq/browserless/compare/v9.1.10...v9.1.11) (2021-08-20)

### Bug Fixes

* **html:** don't disable animations ([1a13dc0](https://github.com/microlinkhq/browserless/commit/1a13dc040886ea4c8f1d49c3bac13a6dc2d3250b))

## [9.1.10](https://github.com/microlinkhq/browserless/compare/v9.1.9...v9.1.10) (2021-08-19)

### Bug Fixes

* **lighthouse:** less agressive way to timeout subprocess ([a2d08aa](https://github.com/microlinkhq/browserless/commit/a2d08aaf0a61dc7a448ae494f8250d79cd1fbdde))

## [9.1.9](https://github.com/microlinkhq/browserless/compare/v9.1.8...v9.1.9) (2021-08-18)

**Note:** Version bump only for package browserless

## [9.1.8](https://github.com/microlinkhq/browserless/compare/v9.1.7...v9.1.8) (2021-08-11)

**Note:** Version bump only for package browserless

## [9.1.7](https://github.com/microlinkhq/browserless/compare/v9.1.6...v9.1.7) (2021-08-04)

### Bug Fixes

* ensure to kill subprocess after timeout ([83d55aa](https://github.com/microlinkhq/browserless/commit/83d55aa246e906cc515b5946a6d6212bc4aea4b0))

## [9.1.6](https://github.com/microlinkhq/browserless/compare/v9.1.5...v9.1.6) (2021-08-04)

**Note:** Version bump only for package browserless

## [9.1.5](https://github.com/microlinkhq/browserless/compare/v9.1.4...v9.1.5) (2021-07-20)

**Note:** Version bump only for package browserless

## [9.1.4](https://github.com/microlinkhq/browserless/compare/v9.1.3...v9.1.4) (2021-07-14)

**Note:** Version bump only for package browserless

## [9.1.3](https://github.com/microlinkhq/browserless/compare/v9.1.2...v9.1.3) (2021-07-13)

**Note:** Version bump only for package browserless

## [9.1.2](https://github.com/microlinkhq/browserless/compare/v9.1.1...v9.1.2) (2021-07-13)

**Note:** Version bump only for package browserless

## [9.1.1](https://github.com/microlinkhq/browserless/compare/v9.1.0...v9.1.1) (2021-07-06)

**Note:** Version bump only for package browserless

# [9.1.0](https://github.com/microlinkhq/browserless/compare/v9.0.4...v9.1.0) (2021-07-03)

### Features

* simplify scrolling ([6da9c7b](https://github.com/microlinkhq/browserless/commit/6da9c7b1304068dc9424e16d8a0b97070c8f3c39))

## [9.0.4](https://github.com/microlinkhq/browserless/compare/v9.0.3...v9.0.4) (2021-07-02)

### Bug Fixes

* **screenshots:** overlay dimensions ([20f1af6](https://github.com/microlinkhq/browserless/commit/20f1af68cb627a22431e7b1ae18611f3b6138213))

## [9.0.3](https://github.com/microlinkhq/browserless/compare/v9.0.2...v9.0.3) (2021-07-02)

**Note:** Version bump only for package browserless

## [9.0.2](https://github.com/microlinkhq/browserless/compare/v9.0.1...v9.0.2) (2021-06-26)

### Bug Fixes

* serialize error between processes ([cb347ac](https://github.com/microlinkhq/browserless/commit/cb347acda30c9d484a94e40a65a15af6199cc9a8))

## [9.0.1](https://github.com/microlinkhq/browserless/compare/v9.0.0...v9.0.1) (2021-06-26)

### Bug Fixes

* p-retry retry value is called retries ([78c1a1e](https://github.com/microlinkhq/browserless/commit/78c1a1e3f6e7b9a92f723125acbad9bd8c18b7f5))

## [8.8.17](https://github.com/microlinkhq/browserless/compare/v8.8.16...v8.8.17) (2021-05-09)

### Bug Fixes

* ensure to resolve default args ([c8594c6](https://github.com/microlinkhq/browserless/commit/c8594c60aa5b692d09841aa931f5d0b72a2ed540))

## [8.8.16](https://github.com/microlinkhq/browserless/compare/v8.8.15...v8.8.16) (2021-05-07)

### Reverts

* Revert "fix: ensure to close page" ([07017d8](https://github.com/microlinkhq/browserless/commit/07017d85676759a89d787fe0a65be2f3081c6953))

## [8.8.15](https://github.com/microlinkhq/browserless/compare/v8.8.14...v8.8.15) (2021-05-07)

### Bug Fixes

* ensure to close page ([ce76075](https://github.com/microlinkhq/browserless/commit/ce76075c859da3b9e4a105031b7e239adad80630))

## [8.8.14](https://github.com/microlinkhq/browserless/compare/v8.8.13...v8.8.14) (2021-05-05)

**Note:** Version bump only for package browserless

## [8.8.13](https://github.com/microlinkhq/browserless/compare/v8.8.12...v8.8.13) (2021-05-03)

**Note:** Version bump only for package browserless

## [8.8.12](https://github.com/microlinkhq/browserless/compare/v8.8.11...v8.8.12) (2021-05-02)

**Note:** Version bump only for package browserless

## [8.8.11](https://github.com/microlinkhq/browserless/compare/v8.8.10...v8.8.11) (2021-04-24)

**Note:** Version bump only for package browserless

## [8.8.10](https://github.com/microlinkhq/browserless/compare/v8.8.9...v8.8.10) (2021-04-23)

### Bug Fixes

* linter ([5710889](https://github.com/microlinkhq/browserless/commit/5710889d70f965dea2ea95caa7190ddeeaf9b0a1))

## [8.8.9](https://github.com/microlinkhq/browserless/compare/v8.8.8...v8.8.9) (2021-04-21)

### Bug Fixes

* ensure function is natively created ([2fd8e2c](https://github.com/microlinkhq/browserless/commit/2fd8e2c891997ae5e40b194aa0efdb97fbd92965))

## [8.8.8](https://github.com/microlinkhq/browserless/compare/v8.8.7...v8.8.8) (2021-04-20)

**Note:** Version bump only for package browserless

## [8.8.7](https://github.com/microlinkhq/browserless/compare/v8.8.6...v8.8.7) (2021-04-15)

### Bug Fixes

* linter ([aafe588](https://github.com/microlinkhq/browserless/commit/aafe588cc01b8095b2d7b7610cf1a4a7f45ef8b6))

## [8.8.6](https://github.com/microlinkhq/browserless/compare/v8.8.5...v8.8.6) (2021-03-30)

**Note:** Version bump only for package browserless

## [8.8.5](https://github.com/microlinkhq/browserless/compare/v8.8.4...v8.8.5) (2021-03-25)

### Bug Fixes

* **screenshot:** theme directory path ([b30bd44](https://github.com/microlinkhq/browserless/commit/b30bd44a780247aea488c41a618b738ced29c20d))

## [8.8.4](https://github.com/microlinkhq/browserless/compare/v8.8.3...v8.8.4) (2021-03-25)

**Note:** Version bump only for package browserless

## [8.8.3](https://github.com/microlinkhq/browserless/compare/v8.8.2...v8.8.3) (2021-03-23)

### Bug Fixes

* prism-themes folder ([477d1f4](https://github.com/microlinkhq/browserless/commit/477d1f43f2ef3f4baba8221cb21d4c96767f54c0))

## [8.8.2](https://github.com/microlinkhq/browserless/compare/v8.8.1...v8.8.2) (2021-03-22)

### Bug Fixes

* ensure query is an object ([008e2d9](https://github.com/microlinkhq/browserless/commit/008e2d97d7f89182a25439d07dfb0a55adbc17cc))

## [8.8.1](https://github.com/microlinkhq/browserless/compare/v8.8.0...v8.8.1) (2021-03-19)

**Note:** Version bump only for package browserless

# [8.8.0](https://github.com/microlinkhq/browserless/compare/v8.7.13...v8.8.0) (2021-03-18)

### Bug Fixes

* coverage report ([#263](https://github.com/microlinkhq/browserless/issues/263)) ([785b5fa](https://github.com/microlinkhq/browserless/commit/785b5fa7ed27f2498fcc5ac1c7c9c101d8fd3f13))
* linter ([2e453a6](https://github.com/microlinkhq/browserless/commit/2e453a673392fa460b9a738e2c192ff5f92b1909))

### Features

* add functions package ([#261](https://github.com/microlinkhq/browserless/issues/261)) ([36677bd](https://github.com/microlinkhq/browserless/commit/36677bd55a88785f6613d1e768c2a260420c877e))

## [8.7.13](https://github.com/microlinkhq/browserless/compare/v8.7.12...v8.7.13) (2021-03-15)

**Note:** Version bump only for package browserless

## [8.7.12](https://github.com/microlinkhq/browserless/compare/v8.7.11...v8.7.12) (2021-03-13)

**Note:** Version bump only for package browserless

## [8.7.11](https://github.com/microlinkhq/browserless/compare/v8.7.10...v8.7.11) (2021-02-28)

**Note:** Version bump only for package browserless

## [8.7.10](https://github.com/microlinkhq/browserless/compare/v8.7.9...v8.7.10) (2021-02-25)

**Note:** Version bump only for package browserless

## [8.7.9](https://github.com/microlinkhq/browserless/compare/v8.7.8...v8.7.9) (2021-02-24)

**Note:** Version bump only for package browserless

## [8.7.8](https://github.com/microlinkhq/browserless/compare/v8.7.7...v8.7.8) (2021-02-16)

**Note:** Version bump only for package browserless

## [8.7.7](https://github.com/microlinkhq/browserless/compare/v8.7.5...v8.7.7) (2021-02-15)

### Bug Fixes

* html markup ([#255](https://github.com/microlinkhq/browserless/issues/255)) ([de4aaba](https://github.com/microlinkhq/browserless/commit/de4aabae16e8f61d2625f37290071d088c3fc8ba))

## [8.7.6](https://github.com/microlinkhq/browserless/compare/v8.7.5...v8.7.6) (2021-02-15)

### Bug Fixes

* html markup ([#255](https://github.com/microlinkhq/browserless/issues/255)) ([de4aaba](https://github.com/microlinkhq/browserless/commit/de4aabae16e8f61d2625f37290071d088c3fc8ba))

## [8.7.5](https://github.com/microlinkhq/browserless/compare/v8.7.4...v8.7.5) (2021-02-14)

### Bug Fixes

* test ([2b1f7ea](https://github.com/microlinkhq/browserless/commit/2b1f7ea416dbe1d8e70d08a8a9938d5c051446f6))

## [8.7.4](https://github.com/microlinkhq/browserless/compare/v8.7.3...v8.7.4) (2021-01-30)

**Note:** Version bump only for package browserless

## [8.7.3](https://github.com/microlinkhq/browserless/compare/v8.7.2...v8.7.3) (2021-01-26)

**Note:** Version bump only for package browserless

## [8.7.2](https://github.com/microlinkhq/browserless/compare/v8.7.1...v8.7.2) (2021-01-25)

**Note:** Version bump only for package browserless

## [8.7.1](https://github.com/microlinkhq/browserless/compare/v8.7.0...v8.7.1) (2021-01-22)

**Note:** Version bump only for package browserless

# [8.7.0](https://github.com/microlinkhq/browserless/compare/v8.6.1...v8.7.0) (2021-01-15)

### Bug Fixes

* ensure promise is resolved ([a30f1de](https://github.com/microlinkhq/browserless/commit/a30f1de65cb0daf2c7e47df2c3cf0e8c802509c3))
* pass settings ([7e6b289](https://github.com/microlinkhq/browserless/commit/7e6b2896e93cd50bbe5bdb3f2b6a17906a0584e8))
* retries → retry ([d47a132](https://github.com/microlinkhq/browserless/commit/d47a132e7e6ed0e197357e52443bd94caeb2c380))

### Features

* use lighthouse v7 ([d1271e4](https://github.com/microlinkhq/browserless/commit/d1271e4f302c8355811a550adf0e430f69e2986f))

## [8.6.1](https://github.com/microlinkhq/browserless/compare/v8.6.0...v8.6.1) (2021-01-15)

**Note:** Version bump only for package browserless

# [8.6.0](https://github.com/microlinkhq/browserless/compare/v8.5.11...v8.6.0) (2021-01-14)

### Features

* **screenshots:** ensure images on viewport are ready ([#240](https://github.com/microlinkhq/browserless/issues/240)) ([ad3d389](https://github.com/microlinkhq/browserless/commit/ad3d389fc68a52089dcb22c2b04a3eaea19a72e2))

## [8.5.11](https://github.com/microlinkhq/browserless/compare/v8.5.10...v8.5.11) (2021-01-12)

**Note:** Version bump only for package browserless

## [8.5.10](https://github.com/microlinkhq/browserless/compare/v8.5.9...v8.5.10) (2021-01-11)

**Note:** Version bump only for package browserless

## [8.5.9](https://github.com/microlinkhq/browserless/compare/v8.5.8...v8.5.9) (2021-01-11)

**Note:** Version bump only for package browserless

## [8.5.8](https://github.com/microlinkhq/browserless/compare/v8.5.7...v8.5.8) (2021-01-11)

### Bug Fixes

* check .close method exists ([61238a6](https://github.com/microlinkhq/browserless/commit/61238a63275cd845c7f8a03c430c64df3811d2fd))

## [8.5.7](https://github.com/microlinkhq/browserless/compare/v8.5.6...v8.5.7) (2021-01-11)

### Bug Fixes

* **lighthouse:** ensure exception is an error ([b4fd6d0](https://github.com/microlinkhq/browserless/commit/b4fd6d0983fd091aaa38a5292a87a0ce6c4d28bb))
* remove unnecessary code ([1512b8c](https://github.com/microlinkhq/browserless/commit/1512b8c12e9027299ea40917a161c5eb0821b4c9))

## [8.5.6](https://github.com/microlinkhq/browserless/compare/v8.5.5...v8.5.6) (2021-01-09)

**Note:** Version bump only for package browserless

## [8.5.5](https://github.com/microlinkhq/browserless/compare/v8.5.4...v8.5.5) (2021-01-08)

### Bug Fixes

* don't respawn after aborting by timeout ([ce21cb9](https://github.com/microlinkhq/browserless/commit/ce21cb98eba165755875cbc7814254b1afbbc856))

## [8.5.4](https://github.com/microlinkhq/browserless/compare/v8.5.3...v8.5.4) (2021-01-08)

**Note:** Version bump only for package browserless

## [8.5.3](https://github.com/microlinkhq/browserless/compare/v8.5.2...v8.5.3) (2021-01-08)

**Note:** Version bump only for package browserless

## [8.5.2](https://github.com/microlinkhq/browserless/compare/v8.5.1...v8.5.2) (2021-01-07)

### Bug Fixes

* **lighthouse:** ensure exception is an error ([874dfbe](https://github.com/microlinkhq/browserless/commit/874dfbe18f483f6df2274e113e33ca9a574d13b2))

## [8.5.1](https://github.com/microlinkhq/browserless/compare/v8.5.0...v8.5.1) (2021-01-07)

### Bug Fixes

* ensure exception is an error ([b4d9b3a](https://github.com/microlinkhq/browserless/commit/b4d9b3ab051ae6315f5bc72fb0c7b2064c06a97b))
* linter ([be9ebf7](https://github.com/microlinkhq/browserless/commit/be9ebf7288f6c3a7dce92d5348be64df926aa5d9))

# [8.5.0](https://github.com/microlinkhq/browserless/compare/v8.4.7...v8.5.0) (2021-01-06)

**Note:** Version bump only for package browserless

## [8.4.7](https://github.com/microlinkhq/browserless/compare/v8.4.6...v8.4.7) (2021-01-06)

**Note:** Version bump only for package browserless

## [8.4.6](https://github.com/microlinkhq/browserless/compare/v8.4.5...v8.4.6) (2021-01-05)

### Bug Fixes

* process global conflict ([4e0b124](https://github.com/microlinkhq/browserless/commit/4e0b1243fb55ea5ec29c673ef78793682e620ec2))

## [8.4.5](https://github.com/microlinkhq/browserless/compare/v8.4.4...v8.4.5) (2021-01-05)

### Bug Fixes

* call with context ([bbfb25a](https://github.com/microlinkhq/browserless/commit/bbfb25a73c58d848afa94a902cc569752b9dfc85))

## [8.4.4](https://github.com/microlinkhq/browserless/compare/v8.4.3...v8.4.4) (2021-01-05)

### Bug Fixes

* ensure error code is a string ([7cb4e15](https://github.com/microlinkhq/browserless/commit/7cb4e15a01595e052fa72ad1543b4ebc91476594))

## [8.4.3](https://github.com/microlinkhq/browserless/compare/v8.4.2...v8.4.3) (2021-01-05)

### Bug Fixes

* get pids from parent ([a50f2ed](https://github.com/microlinkhq/browserless/commit/a50f2ed61c5c589b8153def279bfd66f40df33d4))

## [8.4.2](https://github.com/microlinkhq/browserless/compare/v8.4.1...v8.4.2) (2021-01-05)

### Bug Fixes

* wait promise before call it ([56d52b9](https://github.com/microlinkhq/browserless/commit/56d52b94950973e7e86b172d7a0b72ea45019612))

## [8.4.1](https://github.com/microlinkhq/browserless/compare/v8.4.0...v8.4.1) (2021-01-04)

### Bug Fixes

* ensure message is string ([4a53840](https://github.com/microlinkhq/browserless/commit/4a538402cd59a31df29c01a85b9d4371907f1eb5))

# [8.4.0](https://github.com/microlinkhq/browserless/compare/v8.3.2...v8.4.0) (2021-01-04)

### Features

* add mode option ([6833ca2](https://github.com/microlinkhq/browserless/commit/6833ca28e8dd4e680ceab0116e32269059cef6d8))

## [8.3.2](https://github.com/microlinkhq/browserless/compare/v8.3.1...v8.3.2) (2021-01-03)

**Note:** Version bump only for package browserless

## [8.3.1](https://github.com/microlinkhq/browserless/compare/v8.3.0...v8.3.1) (2021-01-01)

### Bug Fixes

* wait browserless promise ([8092c13](https://github.com/microlinkhq/browserless/commit/8092c133a6ca2c32362809a3b90e9e5256b99400))

# [8.3.0](https://github.com/microlinkhq/browserless/compare/v8.2.3...v8.3.0) (2021-01-01)

**Note:** Version bump only for package browserless

## [8.2.3](https://github.com/microlinkhq/browserless/compare/v8.2.2...v8.2.3) (2020-12-29)

### Bug Fixes

* ensure to handle page hang out ([#235](https://github.com/microlinkhq/browserless/issues/235)) ([0c62c88](https://github.com/microlinkhq/browserless/commit/0c62c8822731244195a201e347dcb6ffb2cefd63))

## [8.2.2](https://github.com/microlinkhq/browserless/compare/v8.2.1...v8.2.2) (2020-12-28)

**Note:** Version bump only for package browserless

## [8.2.1](https://github.com/microlinkhq/browserless/compare/v8.2.0...v8.2.1) (2020-12-23)

### Bug Fixes

* reflect dialog ([999925c](https://github.com/microlinkhq/browserless/commit/999925c5fe090c035498e548f0fedadb44705801))

# [8.2.0](https://github.com/microlinkhq/browserless/compare/v8.1.46...v8.2.0) (2020-12-22)

**Note:** Version bump only for package browserless

## [8.1.46](https://github.com/microlinkhq/browserless/compare/v8.1.45...v8.1.46) (2020-12-19)

### Bug Fixes

* apply pretty before take the screenshot ([#232](https://github.com/microlinkhq/browserless/issues/232)) ([e28a94b](https://github.com/microlinkhq/browserless/commit/e28a94b6a7689b08e3f0957f8ef46064fc455f15))

## [8.1.45](https://github.com/microlinkhq/browserless/compare/v8.1.44...v8.1.45) (2020-12-17)

**Note:** Version bump only for package browserless

## [8.1.44](https://github.com/microlinkhq/browserless/compare/v8.1.43...v8.1.44) (2020-12-08)

### Bug Fixes

* close dialog before take the screenshot ([#220](https://github.com/microlinkhq/browserless/issues/220)) ([1312535](https://github.com/microlinkhq/browserless/commit/1312535bd0aab58dff2c7b4af1d3cbcd378c8c3c)), closes [#issuecomment-723164059](https://github.com/microlinkhq/browserless/issues/issuecomment-723164059)

## [8.1.43](https://github.com/microlinkhq/browserless/compare/v8.1.42...v8.1.43) (2020-12-03)

**Note:** Version bump only for package browserless

## [8.1.42](https://github.com/microlinkhq/browserless/compare/v8.1.41...v8.1.42) (2020-11-29)

**Note:** Version bump only for package browserless

## [8.1.41](https://github.com/microlinkhq/browserless/compare/v8.1.40...v8.1.41) (2020-11-28)

**Note:** Version bump only for package browserless

## [8.1.40](https://github.com/microlinkhq/browserless/compare/v8.1.39...v8.1.40) (2020-11-20)

### Bug Fixes

* scrollTo option when element is not in view ([fba5583](https://github.com/microlinkhq/browserless/commit/fba5583a2ae9eacd31d90d1b3b5ea9a04cdc54a6))

## [8.1.39](https://github.com/microlinkhq/browserless/compare/v8.1.38...v8.1.39) (2020-11-19)

**Note:** Version bump only for package browserless

## [8.1.38](https://github.com/microlinkhq/browserless/compare/v8.1.37...v8.1.38) (2020-11-19)

### Bug Fixes

* linter ([a4bca8e](https://github.com/microlinkhq/browserless/commit/a4bca8e52d4b6c79f6d8f9b56312b16415ac6470))

## [8.1.37](https://github.com/microlinkhq/browserless/compare/v8.1.36...v8.1.37) (2020-11-17)

**Note:** Version bump only for package browserless

## [8.1.36](https://github.com/microlinkhq/browserless/compare/v8.1.35...v8.1.36) (2020-11-10)

**Note:** Version bump only for package browserless

## [8.1.35](https://github.com/microlinkhq/browserless/compare/v8.1.34...v8.1.35) (2020-11-01)

**Note:** Version bump only for package browserless

## [8.1.34](https://github.com/microlinkhq/browserless/compare/v8.1.33...v8.1.34) (2020-10-23)

**Note:** Version bump only for package browserless

## [8.1.33](https://github.com/microlinkhq/browserless/compare/v8.1.32...v8.1.33) (2020-10-22)

### Bug Fixes

* handle waiters properly ([3ef41ba](https://github.com/microlinkhq/browserless/commit/3ef41ba475ea0f703219f1478e4fe63d87f5d10c))
* pass timeout to waitUntilAuto ([#216](https://github.com/microlinkhq/browserless/issues/216)) ([638e031](https://github.com/microlinkhq/browserless/commit/638e031991b489f7b17ebb7f0b889c3f74e6c3cf))

## [8.1.32](https://github.com/microlinkhq/browserless/compare/v8.1.31...v8.1.32) (2020-10-21)

**Note:** Version bump only for package browserless

## [8.1.31](https://github.com/microlinkhq/browserless/compare/v8.1.30...v8.1.31) (2020-10-12)

**Note:** Version bump only for package browserless

## [8.1.30](https://github.com/microlinkhq/browserless/compare/v8.1.29...v8.1.30) (2020-10-11)

**Note:** Version bump only for package browserless

## [8.1.29](https://github.com/microlinkhq/browserless/compare/v8.1.28...v8.1.29) (2020-10-03)

**Note:** Version bump only for package browserless

## [8.1.28](https://github.com/microlinkhq/browserless/compare/v8.1.27...v8.1.28) (2020-09-29)

**Note:** Version bump only for package browserless

## [8.1.27](https://github.com/microlinkhq/browserless/compare/v8.1.26...v8.1.27) (2020-09-25)

**Note:** Version bump only for package browserless

## [8.1.26](https://github.com/microlinkhq/browserless/compare/v8.1.25...v8.1.26) (2020-09-21)

### Bug Fixes

* only close page when under success ([f739d33](https://github.com/microlinkhq/browserless/commit/f739d33d40b22290c56ccc4a9514c6cfa5f474bd))

## [8.1.25](https://github.com/microlinkhq/browserless/compare/v8.1.24...v8.1.25) (2020-09-21)

### Bug Fixes

* execute waitUntilAuto at the end ([a88f6cb](https://github.com/microlinkhq/browserless/commit/a88f6cb556da9fb8bf7df9f338e9a77fa60c18e6))

## [8.1.24](https://github.com/microlinkhq/browserless/compare/v8.1.23...v8.1.24) (2020-09-21)

### Bug Fixes

* ensure error is instance of Error ([8a8b9bb](https://github.com/microlinkhq/browserless/commit/8a8b9bb26e4258d02a98e576e28b4556d165972f))

## [8.1.23](https://github.com/microlinkhq/browserless/compare/v8.1.22...v8.1.23) (2020-09-20)

**Note:** Version bump only for package browserless

## [8.1.22](https://github.com/microlinkhq/browserless/compare/v8.1.21...v8.1.22) (2020-09-20)

**Note:** Version bump only for package browserless

## [8.1.21](https://github.com/microlinkhq/browserless/compare/v8.1.20...v8.1.21) (2020-09-18)

**Note:** Version bump only for package browserless

## [8.1.20](https://github.com/microlinkhq/browserless/compare/v8.1.19...v8.1.20) (2020-09-18)

### Bug Fixes

* ensure to remove no valid array elements ([41dbb19](https://github.com/microlinkhq/browserless/commit/41dbb19e413b789ea4ad55a2b17bc532b73209cc))

## [8.1.19](https://github.com/microlinkhq/browserless/compare/v8.1.18...v8.1.19) (2020-09-12)

**Note:** Version bump only for package browserless

## [8.1.18](https://github.com/microlinkhq/browserless/compare/v8.1.17...v8.1.18) (2020-09-11)

### Bug Fixes

* wait for element after goto ([2188209](https://github.com/microlinkhq/browserless/commit/2188209727d6b7d1f89f12175cc394aa807c09a5))

## [8.1.17](https://github.com/microlinkhq/browserless/compare/v8.1.16...v8.1.17) (2020-09-11)

**Note:** Version bump only for package browserless

## [8.1.16](https://github.com/microlinkhq/browserless/compare/v8.1.15...v8.1.16) (2020-09-09)

**Note:** Version bump only for package browserless

## [8.1.15](https://github.com/microlinkhq/browserless/compare/v8.1.14...v8.1.15) (2020-09-09)

### Bug Fixes

* handle when waitUntil isnt auto ([0e25729](https://github.com/microlinkhq/browserless/commit/0e25729781bd0504621576c0317a71b908b10a7f))

## [8.1.14](https://github.com/microlinkhq/browserless/compare/v8.1.13...v8.1.14) (2020-09-07)

### Bug Fixes

* always execute post promises ([647fc2d](https://github.com/microlinkhq/browserless/commit/647fc2dd705b97a68006adce4b3c3bdaf9b13042))

## [8.1.13](https://github.com/microlinkhq/browserless/compare/v8.1.12...v8.1.13) (2020-09-06)

### Bug Fixes

* pass waitUntilAuto props ([8915c9b](https://github.com/microlinkhq/browserless/commit/8915c9bb2532193338ad7788ea764ea483f1014d))

## [8.1.12](https://github.com/microlinkhq/browserless/compare/v8.1.11...v8.1.12) (2020-09-06)

### Bug Fixes

* linter ([f0270d2](https://github.com/microlinkhq/browserless/commit/f0270d24edb767989a92b301a9d90dd1c61dbee3))

## [8.1.11](https://github.com/microlinkhq/browserless/compare/v8.1.10...v8.1.11) (2020-09-01)

**Note:** Version bump only for package browserless

## [8.1.10](https://github.com/microlinkhq/browserless/compare/v8.1.9...v8.1.10) (2020-08-31)

### Bug Fixes

* linter ([74f1048](https://github.com/microlinkhq/browserless/commit/74f1048d46b071251598c9d72a7a5a7ae971f9ab))

## [8.1.9](https://github.com/microlinkhq/browserless/compare/v8.1.8...v8.1.9) (2020-08-31)

**Note:** Version bump only for package browserless

## [8.1.8](https://github.com/microlinkhq/browserless/compare/v8.1.7...v8.1.8) (2020-08-27)

**Note:** Version bump only for package browserless

## [8.1.7](https://github.com/microlinkhq/browserless/compare/v8.1.6...v8.1.7) (2020-08-25)

**Note:** Version bump only for package browserless

## [8.1.6](https://github.com/microlinkhq/browserless/compare/v8.1.5...v8.1.6) (2020-08-25)

**Note:** Version bump only for package browserless

## [8.1.5](https://github.com/microlinkhq/browserless/compare/v8.1.4...v8.1.5) (2020-08-25)

**Note:** Version bump only for package browserless

## [8.1.4](https://github.com/microlinkhq/browserless/compare/v8.1.3...v8.1.4) (2020-08-25)

**Note:** Version bump only for package browserless

## [8.1.3](https://github.com/microlinkhq/browserless/compare/v8.1.2...v8.1.3) (2020-08-25)

**Note:** Version bump only for package browserless

## [8.1.2](https://github.com/microlinkhq/browserless/compare/v8.1.1...v8.1.2) (2020-08-24)

**Note:** Version bump only for package browserless

## [8.1.1](https://github.com/microlinkhq/browserless/compare/v8.1.0...v8.1.1) (2020-08-24)

**Note:** Version bump only for package browserless

# [8.1.0](https://github.com/microlinkhq/browserless/compare/v8.0.12...v8.1.0) (2020-08-24)

### Features

* add proxy support ([#202](https://github.com/microlinkhq/browserless/issues/202)) ([ee79027](https://github.com/microlinkhq/browserless/commit/ee79027a8637749acced19c48e841f69f67c94e6)), closes [#136](https://github.com/microlinkhq/browserless/issues/136)

## [8.0.12](https://github.com/microlinkhq/browserless/compare/v8.0.11...v8.0.12) (2020-08-24)

**Note:** Version bump only for package browserless

## [8.0.11](https://github.com/microlinkhq/browserless/compare/v8.0.10...v8.0.11) (2020-08-21)

### Bug Fixes

* disable puppeteer internal timeout ([a9d96b2](https://github.com/microlinkhq/browserless/commit/a9d96b274521a7c567f48bf3801d6ec2a4debef3))

## [8.0.10](https://github.com/microlinkhq/browserless/compare/v8.0.9...v8.0.10) (2020-08-18)

**Note:** Version bump only for package browserless

## [8.0.9](https://github.com/microlinkhq/browserless/compare/v8.0.8...v8.0.9) (2020-08-08)

**Note:** Version bump only for package browserless

## [8.0.8](https://github.com/microlinkhq/browserless/compare/v8.0.7...v8.0.8) (2020-07-22)

**Note:** Version bump only for package browserless

## [8.0.7](https://github.com/microlinkhq/browserless/compare/v8.0.6...v8.0.7) (2020-07-20)

**Note:** Version bump only for package browserless

## [8.0.6](https://github.com/microlinkhq/browserless/compare/v8.0.5...v8.0.6) (2020-07-13)

**Note:** Version bump only for package browserless

## [8.0.5](https://github.com/microlinkhq/browserless/compare/v8.0.4...v8.0.5) (2020-07-09)

**Note:** Version bump only for package browserless

## [8.0.4](https://github.com/microlinkhq/browserless/compare/v8.0.3...v8.0.4) (2020-07-08)

**Note:** Version bump only for package browserless

## [8.0.3](https://github.com/microlinkhq/browserless/compare/v8.0.2...v8.0.3) (2020-07-06)

**Note:** Version bump only for package browserless

## [8.0.2](https://github.com/microlinkhq/browserless/compare/v8.0.1...v8.0.2) (2020-07-04)

**Note:** Version bump only for package browserless

## [8.0.1](https://github.com/microlinkhq/browserless/compare/v8.0.0...v8.0.1) (2020-07-04)

**Note:** Version bump only for package browserless

# [8.0.0](https://github.com/microlinkhq/browserless/compare/v7.6.4...v8.0.0) (2020-07-03)

### Bug Fixes

* linter ([cc5f113](https://github.com/microlinkhq/browserless/commit/cc5f11320c2791dff0d19a72f87451a0e8b462bd))

## [7.6.4](https://github.com/microlinkhq/browserless/compare/v7.6.3...v7.6.4) (2020-07-01)

**Note:** Version bump only for package browserless

## [7.6.3](https://github.com/microlinkhq/browserless/compare/v7.6.2...v7.6.3) (2020-06-28)

**Note:** Version bump only for package browserless

## [7.6.2](https://github.com/microlinkhq/browserless/compare/v7.6.1...v7.6.2) (2020-06-28)

**Note:** Version bump only for package browserless

## [7.6.1](https://github.com/microlinkhq/browserless/compare/v7.6.0...v7.6.1) (2020-06-28)

**Note:** Version bump only for package browserless

# [7.6.0](https://github.com/microlinkhq/browserless/compare/v7.6.0-beta.3...v7.6.0) (2020-06-27)

### Bug Fixes

* linter ([ba495a7](https://github.com/microlinkhq/browserless/commit/ba495a71d6eaef17ada043fed1704f1c4baaacd9))

# [7.6.0-beta.3](https://github.com/microlinkhq/browserless/compare/v7.6.0-beta.2...v7.6.0-beta.3) (2020-06-26)

**Note:** Version bump only for package browserless

# [7.6.0-beta.2](https://github.com/microlinkhq/browserless/compare/v7.6.0-beta.1...v7.6.0-beta.2) (2020-06-24)

**Note:** Version bump only for package browserless

# [7.6.0-beta.1](https://github.com/microlinkhq/browserless/compare/v7.6.0-beta.0...v7.6.0-beta.1) (2020-06-24)

**Note:** Version bump only for package browserless

## [7.5.8](https://github.com/microlinkhq/browserless/compare/v7.5.7...v7.5.8) (2020-06-21)

### Bug Fixes

* linter ([edf5144](https://github.com/microlinkhq/browserless/commit/edf5144f9952d429413037ae7a9140c2ea9df6b1))

## [7.5.7](https://github.com/microlinkhq/browserless/compare/v7.5.6...v7.5.7) (2020-06-16)

**Note:** Version bump only for package browserless

## [7.5.6](https://github.com/microlinkhq/browserless/compare/v7.5.5...v7.5.6) (2020-06-06)

**Note:** Version bump only for package browserless

## [7.5.5](https://github.com/microlinkhq/browserless/compare/v7.5.4...v7.5.5) (2020-06-02)

### Bug Fixes

* ensure background is a string ([af8a9f4](https://github.com/microlinkhq/browserless/commit/af8a9f4882fe3be3201da1f6aeef62ef2856832a))

## [7.5.4](https://github.com/microlinkhq/browserless/compare/v7.5.3...v7.5.4) (2020-06-01)

**Note:** Version bump only for package browserless

## [7.5.3](https://github.com/microlinkhq/browserless/compare/v7.5.2...v7.5.3) (2020-06-01)

**Note:** Version bump only for package browserless

## [7.5.2](https://github.com/microlinkhq/browserless/compare/v7.5.1...v7.5.2) (2020-05-28)

**Note:** Version bump only for package browserless

## [7.5.1](https://github.com/microlinkhq/browserless/compare/v7.5.0...v7.5.1) (2020-05-27)

### Bug Fixes

* ensure to destroy subprocess ([d1a968c](https://github.com/microlinkhq/browserless/commit/d1a968ccd9433503a34db38dbb4cf1b2b6f08890))

# [7.5.0](https://github.com/microlinkhq/browserless/compare/v7.4.4...v7.5.0) (2020-05-27)

### Features

* run lighthouse in a separate process ([#176](https://github.com/microlinkhq/browserless/issues/176)) ([74d027c](https://github.com/microlinkhq/browserless/commit/74d027cb8b1a40bec053c4e0c408f8193a55c23d))

## [7.4.4](https://github.com/microlinkhq/browserless/compare/v7.4.3...v7.4.4) (2020-05-25)

**Note:** Version bump only for package browserless

## [7.4.3](https://github.com/microlinkhq/browserless/compare/v7.4.2...v7.4.3) (2020-05-22)

### Bug Fixes

* waitUntil default value is auto ([9240c99](https://github.com/microlinkhq/browserless/commit/9240c99ae3ccde0f9e35b757199e0105bf93a251))

## [7.4.2](https://github.com/microlinkhq/browserless/compare/v7.4.1...v7.4.2) (2020-05-16)

**Note:** Version bump only for package browserless

## [7.4.1](https://github.com/microlinkhq/browserless/compare/v7.4.0...v7.4.1) (2020-05-16)

**Note:** Version bump only for package browserless

# [7.4.0](https://github.com/microlinkhq/browserless/compare/v7.3.0...v7.4.0) (2020-05-15)

### Features

* add @browserless/errors ([#172](https://github.com/microlinkhq/browserless/issues/172)) ([facb488](https://github.com/microlinkhq/browserless/commit/facb488ed357122b9086a70be99ca0486f9df6ed))

# [7.3.0](https://github.com/microlinkhq/browserless/compare/v7.2.0...v7.3.0) (2020-05-10)

### Features

* waitUntil as auto by default ([345baee](https://github.com/microlinkhq/browserless/commit/345baee619238f4a6258658f30f6dfbf1d3d00d4))

# [7.2.0](https://github.com/microlinkhq/browserless/compare/v7.1.7...v7.2.0) (2020-05-09)

### Features

* add `waitUntil: 'auto'` ([#171](https://github.com/microlinkhq/browserless/issues/171)) ([2116b67](https://github.com/microlinkhq/browserless/commit/2116b67ccddf210b76594fa71b053ee5c4b7e28c))

## [7.1.7](https://github.com/microlinkhq/browserless/compare/v7.1.6...v7.1.7) (2020-05-09)

**Note:** Version bump only for package browserless

## [7.1.6](https://github.com/microlinkhq/browserless/compare/v7.1.5...v7.1.6) (2020-05-05)

**Note:** Version bump only for package browserless

## [7.1.5](https://github.com/microlinkhq/browserless/compare/v7.1.4...v7.1.5) (2020-05-04)

**Note:** Version bump only for package browserless

## [7.1.4](https://github.com/microlinkhq/browserless/compare/v7.1.3...v7.1.4) (2020-05-04)

**Note:** Version bump only for package browserless

## [7.1.3](https://github.com/microlinkhq/browserless/compare/v7.1.2...v7.1.3) (2020-04-30)

**Note:** Version bump only for package browserless

## [7.1.2](https://github.com/microlinkhq/browserless/compare/v7.1.1...v7.1.2) (2020-04-22)

**Note:** Version bump only for package browserless

## [7.1.1](https://github.com/microlinkhq/browserless/compare/v7.1.0...v7.1.1) (2020-04-22)

### Bug Fixes

* html can start with space ([f09ca56](https://github.com/microlinkhq/browserless/commit/f09ca56bfb1ec1d7a033fa42a91590afb1481659))

### Reverts

* Revert "build(deps): bump got from 10.7.0 to 11.0.1 (#167)" ([8bf1ed7](https://github.com/microlinkhq/browserless/commit/8bf1ed7367c067ef02e9e25caf99ac5c06fbd954)), closes [#167](https://github.com/microlinkhq/browserless/issues/167)

# [7.1.0](https://github.com/microlinkhq/browserless/compare/v7.0.0...v7.1.0) (2020-04-20)

### Features

* better lighthouse integration ([#166](https://github.com/microlinkhq/browserless/issues/166)) ([bd4c32f](https://github.com/microlinkhq/browserless/commit/bd4c32fa1667b69b8d3f7929d9e789a6e0d3b58d))

# [7.0.0](https://github.com/microlinkhq/browserless/compare/v6.14.4...v7.0.0) (2020-04-19)

### Features

* use object map interface ([#165](https://github.com/microlinkhq/browserless/issues/165)) ([e78aac1](https://github.com/microlinkhq/browserless/commit/e78aac1335d04655b10e5dc4cb45d6e928aae89d))

### BREAKING CHANGES

* It needs puppeteer 3.x

* fix: linter

## [6.14.4](https://github.com/microlinkhq/browserless/compare/v6.14.3...v6.14.4) (2020-04-13)

**Note:** Version bump only for package browserless

## [6.14.3](https://github.com/microlinkhq/browserless/compare/v6.14.2...v6.14.3) (2020-04-13)

**Note:** Version bump only for package browserless

## [6.14.2](https://github.com/microlinkhq/browserless/compare/v6.14.1...v6.14.2) (2020-04-07)

**Note:** Version bump only for package browserless

## [6.14.1](https://github.com/microlinkhq/browserless/compare/v6.14.0...v6.14.1) (2020-04-06)

**Note:** Version bump only for package browserless

# [6.14.0](https://github.com/microlinkhq/browserless/compare/v6.13.2...v6.14.0) (2020-04-06)

### Features

* prettify html when is possible ([3b5ca58](https://github.com/microlinkhq/browserless/commit/3b5ca58d0039b27c777eb8f923f9023f975f3db6))

## [6.13.2](https://github.com/microlinkhq/browserless/compare/v6.13.1...v6.13.2) (2020-04-05)

### Reverts

* Revert "fix: consider html as text" ([004c443](https://github.com/microlinkhq/browserless/commit/004c44388486ff8b64a1d43045cbb0005504b95d))

## [6.13.1](https://github.com/microlinkhq/browserless/compare/v6.13.0...v6.13.1) (2020-04-05)

### Bug Fixes

* consider html as text ([718328d](https://github.com/microlinkhq/browserless/commit/718328d6133aa3e1ac6d90e3b3fc781edc794f00))

# [6.13.0](https://github.com/microlinkhq/browserless/compare/v6.12.6...v6.13.0) (2020-04-05)

### Features

* add theme syntax support for text ([18ab1b4](https://github.com/microlinkhq/browserless/commit/18ab1b4be421ad596b0aae1051d282abb7041b41))

## [6.12.6](https://github.com/microlinkhq/browserless/compare/v6.12.5...v6.12.6) (2020-04-04)

**Note:** Version bump only for package browserless

## [6.12.5](https://github.com/microlinkhq/browserless/compare/v6.12.4...v6.12.5) (2020-03-31)

**Note:** Version bump only for package browserless

## [6.12.4](https://github.com/microlinkhq/browserless/compare/v6.12.3...v6.12.4) (2020-03-27)

**Note:** Version bump only for package browserless

## [6.12.3](https://github.com/microlinkhq/browserless/compare/v6.12.2...v6.12.3) (2020-03-26)

### Bug Fixes

* indent ([59dd193](https://github.com/microlinkhq/browserless/commit/59dd193802ac21c9d7958b860b167b7ceb0d78e7))
* indent ([2e537f0](https://github.com/microlinkhq/browserless/commit/2e537f0df3027aaabc54abc3328720492e78d35c))

## [6.12.2](https://github.com/microlinkhq/browserless/compare/v6.12.1...v6.12.2) (2020-03-10)

### Bug Fixes

* perception ([f09b741](https://github.com/microlinkhq/browserless/commit/f09b741aceda69042355185f98aca8055e827eb1))

## [6.12.1](https://github.com/microlinkhq/browserless/compare/v6.12.0...v6.12.1) (2020-03-10)

**Note:** Version bump only for package browserless

# [6.12.0](https://github.com/microlinkhq/browserless/compare/v6.11.8...v6.12.0) (2020-03-08)

### Bug Fixes

* linter ([875b509](https://github.com/microlinkhq/browserless/commit/875b509cd72d381e3deb5014d6979d20395d9c8d))

### Features

* add perception property ([ab2ab18](https://github.com/microlinkhq/browserless/commit/ab2ab1805ddfb693b2fefc31cc606733c5825518))

## [6.11.8](https://github.com/microlinkhq/browserless/compare/v6.11.7...v6.11.8) (2020-03-05)

### Performance Improvements

* add flags benchmark ([4d796db](https://github.com/microlinkhq/browserless/commit/4d796db11c90c001625497a3bfee2dc51fb50ef3))

## [6.11.7](https://github.com/microlinkhq/browserless/compare/v6.11.6...v6.11.7) (2020-03-05)

### Bug Fixes

* linter ([df0eddf](https://github.com/microlinkhq/browserless/commit/df0eddf223a28d2b900c136c9f223fbbcf58e4f6))

### Performance Improvements

* add gpu test ([b992f1c](https://github.com/microlinkhq/browserless/commit/b992f1c00222939d6d127c7aba524aced380a622))
* add useful benchmarks ([d9ccf1d](https://github.com/microlinkhq/browserless/commit/d9ccf1dcfbb87f481271fb2a2dda3972a3478205))

## [6.11.6](https://github.com/microlinkhq/browserless/compare/v6.11.5...v6.11.6) (2020-03-04)

### Bug Fixes

* handle websockets errors ([e708c06](https://github.com/microlinkhq/browserless/commit/e708c0649514069911465403f1f3e464fd9d49ee))
* linter ([14fd923](https://github.com/microlinkhq/browserless/commit/14fd92324819737eede40532c1ea655430d5fee4))
* linter ([b21ef88](https://github.com/microlinkhq/browserless/commit/b21ef88747a9de2dbdeb237c99085d068ecb12cf))

## [6.11.5](https://github.com/microlinkhq/browserless/compare/v6.11.4...v6.11.5) (2020-03-04)

### Performance Improvements

* browser actions on parallel ([#152](https://github.com/microlinkhq/browserless/issues/152)) ([178a92d](https://github.com/microlinkhq/browserless/commit/178a92d89cb421f6a8dd9ef1a8787f71be6e34a2))

## [6.11.4](https://github.com/microlinkhq/browserless/compare/v6.11.3...v6.11.4) (2020-03-03)

### Bug Fixes

* injections ([dc7de29](https://github.com/microlinkhq/browserless/commit/dc7de291a78ed0c27be3dfb33e361f0e016f81ff))

## [6.11.3](https://github.com/microlinkhq/browserless/compare/v6.11.2...v6.11.3) (2020-03-03)

**Note:** Version bump only for package browserless

## [6.11.2](https://github.com/microlinkhq/browserless/compare/v6.11.1...v6.11.2) (2020-03-02)

### Bug Fixes

* linter ([d1b69d5](https://github.com/microlinkhq/browserless/commit/d1b69d567ec501270b43ba328a0a7581e79aa1c2))

## [6.11.1](https://github.com/microlinkhq/browserless/compare/v6.11.0...v6.11.1) (2020-03-01)

### Bug Fixes

* error messsage ([72b121a](https://github.com/microlinkhq/browserless/commit/72b121a13ffac7dadaab623399d630d9f81550b7))

# [6.11.0](https://github.com/microlinkhq/browserless/compare/v6.10.2...v6.11.0) (2020-03-01)

### Features

* throw a qualified error ([8029490](https://github.com/microlinkhq/browserless/commit/802949097dfcc3380433d40f419384da3ac18614))

## [6.10.2](https://github.com/microlinkhq/browserless/compare/v6.10.1...v6.10.2) (2020-02-28)

**Note:** Version bump only for package browserless

## [6.10.1](https://github.com/microlinkhq/browserless/compare/v6.10.0...v6.10.1) (2020-02-28)

**Note:** Version bump only for package browserless

# [6.10.0](https://github.com/microlinkhq/browserless/compare/v6.9.3...v6.10.0) (2020-02-28)

### Features

* add defaultDevice ([8c6c1e5](https://github.com/microlinkhq/browserless/commit/8c6c1e514ad2bf789dafc2df87c969b37eec75d6))

## [6.9.3](https://github.com/microlinkhq/browserless/compare/v6.9.2...v6.9.3) (2020-02-28)

### Performance Improvements

* add timers ([5743d83](https://github.com/microlinkhq/browserless/commit/5743d83e3a8584f068006f5da92237120a3307ce))

## [6.9.2](https://github.com/microlinkhq/browserless/compare/v6.9.1...v6.9.2) (2020-02-27)

**Note:** Version bump only for package browserless

## [6.9.1](https://github.com/microlinkhq/browserless/compare/v6.9.0...v6.9.1) (2020-02-27)

**Note:** Version bump only for package browserless

# [6.9.0](https://github.com/microlinkhq/browserless/compare/v6.8.1...v6.9.0) (2020-02-26)

### Features

* rename scrollTo into scroll ([8bb3bd2](https://github.com/microlinkhq/browserless/commit/8bb3bd250c8e9211429aab6891a571e44c3fd7e5))

## [6.8.1](https://github.com/microlinkhq/browserless/compare/v6.8.0...v6.8.1) (2020-02-23)

**Note:** Version bump only for package browserless

# [6.8.0](https://github.com/microlinkhq/browserless/compare/v6.7.5...v6.8.0) (2020-02-23)

### Features

* expose retries as parameter ([adfe001](https://github.com/microlinkhq/browserless/commit/adfe001d7426c36aa9f2981488af576cf094dffa))

## [6.7.5](https://github.com/microlinkhq/browserless/compare/v6.7.4...v6.7.5) (2020-02-23)

**Note:** Version bump only for package browserless

## [6.7.4](https://github.com/microlinkhq/browserless/compare/v6.7.3...v6.7.4) (2020-02-22)

**Note:** Version bump only for package browserless

## [6.7.3](https://github.com/microlinkhq/browserless/compare/v6.7.2...v6.7.3) (2020-02-20)

**Note:** Version bump only for package browserless

## [6.7.2](https://github.com/microlinkhq/browserless/compare/v6.7.1...v6.7.2) (2020-02-20)

### Bug Fixes

* ensure json is not malformed ([752340c](https://github.com/microlinkhq/browserless/commit/752340ca2c44f43bb77ea313ce13f740636ad271))

## [6.7.1](https://github.com/microlinkhq/browserless/compare/v6.7.0...v6.7.1) (2020-02-18)

### Bug Fixes

* return lossy device ([7214952](https://github.com/microlinkhq/browserless/commit/7214952e470b96b583e001f5730cf6f1a1c0ff06))

# [6.7.0](https://github.com/microlinkhq/browserless/compare/v6.6.6...v6.7.0) (2020-02-18)

### Features

* improve lossy device support ([#149](https://github.com/microlinkhq/browserless/issues/149)) ([d3b3890](https://github.com/microlinkhq/browserless/commit/d3b3890a6377f3783e8b85d5738c747568b7bd86))

## [6.6.6](https://github.com/microlinkhq/browserless/compare/v6.6.5...v6.6.6) (2020-02-18)

**Note:** Version bump only for package browserless

## [6.6.5](https://github.com/microlinkhq/browserless/compare/v6.6.4...v6.6.5) (2020-02-18)

**Note:** Version bump only for package browserless

## [6.6.4](https://github.com/microlinkhq/browserless/compare/v6.6.3...v6.6.4) (2020-02-18)

### Bug Fixes

* linter ([80b8485](https://github.com/microlinkhq/browserless/commit/80b84855a09212a3a7f3b73597d7841c88b1167d))
* linter ([40dc936](https://github.com/microlinkhq/browserless/commit/40dc93689779159d7c651fdb697a5cfe0dbf1a72))

### Reverts

* Revert "test: update snapshot" ([d148030](https://github.com/microlinkhq/browserless/commit/d148030e1dd0bea8373479054bd5a0c731c800dc))

## [6.6.3](https://github.com/microlinkhq/browserless/compare/v6.6.2...v6.6.3) (2020-02-14)

**Note:** Version bump only for package browserless

## [6.6.2](https://github.com/microlinkhq/browserless/compare/v6.6.1...v6.6.2) (2020-02-12)

### Bug Fixes

* ensure response is available ([a7148a4](https://github.com/microlinkhq/browserless/commit/a7148a4f0e79e5676477efe7b333f0a24cb4fc5a))

## [6.6.1](https://github.com/microlinkhq/browserless/compare/v6.6.0...v6.6.1) (2020-02-12)

**Note:** Version bump only for package browserless

# [6.6.0](https://github.com/microlinkhq/browserless/compare/v6.5.0...v6.6.0) (2020-02-12)

### Features

* add screenshots thumbnails for stats ([38c0525](https://github.com/microlinkhq/browserless/commit/38c0525e6f747ef1547db18cc30628d6d610115b))

# [6.5.0](https://github.com/microlinkhq/browserless/compare/v6.4.4...v6.5.0) (2020-02-12)

### Bug Fixes

* linter ([e11e205](https://github.com/microlinkhq/browserless/commit/e11e205930d66f20fdf1a1578cc42e8221be9047))
* resolve theme path properly ([4cf2bea](https://github.com/microlinkhq/browserless/commit/4cf2bea9d5e456372688599a24f7f077a5e783e8))

### Features

* pretty json output ([51e4169](https://github.com/microlinkhq/browserless/commit/51e4169989a7ff01bfb2d5852c2958c3cad223bd))

## [6.4.4](https://github.com/microlinkhq/browserless/compare/v6.4.3...v6.4.4) (2020-02-12)

**Note:** Version bump only for package browserless

## [6.4.3](https://github.com/microlinkhq/browserless/compare/v6.4.2...v6.4.3) (2020-02-11)

**Note:** Version bump only for package browserless

## [6.4.2](https://github.com/microlinkhq/browserless/compare/v6.4.1...v6.4.2) (2020-02-11)

### Bug Fixes

* postinstall script for adblocker ([#145](https://github.com/microlinkhq/browserless/issues/145)) ([38fe5a9](https://github.com/microlinkhq/browserless/commit/38fe5a9cd46ae355c785273078311ef4362f8376))

## [6.4.1](https://github.com/microlinkhq/browserless/compare/v6.4.0...v6.4.1) (2020-02-10)

**Note:** Version bump only for package browserless

# [6.4.0](https://github.com/microlinkhq/browserless/compare/v6.3.0...v6.4.0) (2020-02-09)

### Bug Fixes

* ensure to wait the value ([8135da3](https://github.com/microlinkhq/browserless/commit/8135da3e610b9b837123222cedc781bd989d9318))

### Features

* add preferScheme ([dc905f6](https://github.com/microlinkhq/browserless/commit/dc905f676c3472cfef0aaa103fe039a78a0e8da9))

# [6.3.0](https://github.com/microlinkhq/browserless/compare/v6.2.0...v6.3.0) (2020-02-08)

### Features

* add lighthouse details ([ccd112f](https://github.com/microlinkhq/browserless/commit/ccd112fe64bca72d41349e28d6125f35aef3c8b0))

# [6.2.0](https://github.com/microlinkhq/browserless/compare/v6.1.0...v6.2.0) (2020-02-08)

### Features

* normalize score ([6075a76](https://github.com/microlinkhq/browserless/commit/6075a76ee6c316c42d2bbe6b55f5aed63b250d2b))

# [6.1.0](https://github.com/microlinkhq/browserless/compare/v6.0.0...v6.1.0) (2020-02-07)

### Features

* add duration when is possible ([cbb72cb](https://github.com/microlinkhq/browserless/commit/cbb72cb83941fd8b854af698f7040ee932b8de19))

# [6.0.0](https://github.com/microlinkhq/browserless/compare/v5.22.1...v6.0.0) (2020-02-04)

### Build System

* update dependencies ([9565612](https://github.com/microlinkhq/browserless/commit/956561290aad05cca7b090b53a50f601bae20a67))

### BREAKING CHANGES

* requires Node.js >= 10

## [5.22.1](https://github.com/microlinkhq/browserless/compare/v5.22.0...v5.22.1) (2020-02-04)

**Note:** Version bump only for package browserless

# [5.22.0](https://github.com/microlinkhq/browserless/compare/v5.21.0...v5.22.0) (2020-01-26)

### Features

* add remove API parameter ([be34700](https://github.com/microlinkhq/browserless/commit/be34700a2a959de409f44193abf9a690f95f772a))

# [5.21.0](https://github.com/microlinkhq/browserless/compare/v5.20.3...v5.21.0) (2020-01-25)

### Features

* move some screenshot tweaks into goto level ([049b08a](https://github.com/microlinkhq/browserless/commit/049b08a61cee4676bc87992cfc2f86249e3b7896)), closes [#128](https://github.com/microlinkhq/browserless/issues/128)

## [5.20.3](https://github.com/microlinkhq/browserless/compare/v5.20.2...v5.20.3) (2020-01-25)

**Note:** Version bump only for package browserless

## [5.20.2](https://github.com/microlinkhq/browserless/compare/v5.20.1...v5.20.2) (2020-01-25)

### Bug Fixes

* unify `animations` ([2060a62](https://github.com/microlinkhq/browserless/commit/2060a6201d450d726e9a94c573e7cb0112478f31))

## [5.20.1](https://github.com/microlinkhq/browserless/compare/v5.20.0...v5.20.1) (2020-01-24)

**Note:** Version bump only for package browserless

# [5.20.0](https://github.com/microlinkhq/browserless/compare/v5.19.14...v5.20.0) (2020-01-24)

### Features

* Rename some API parameters ([#130](https://github.com/microlinkhq/browserless/issues/130)) ([c649ab3](https://github.com/microlinkhq/browserless/commit/c649ab365382dbeb23df10a495a588be54012e91)), closes [#129](https://github.com/microlinkhq/browserless/issues/129) [#126](https://github.com/microlinkhq/browserless/issues/126)

## [5.19.14](https://github.com/microlinkhq/browserless/compare/v5.19.13...v5.19.14) (2020-01-17)

**Note:** Version bump only for package browserless

## [5.19.13](https://github.com/microlinkhq/browserless/compare/v5.19.12...v5.19.13) (2020-01-13)

**Note:** Version bump only for package browserless

## [5.19.12](https://github.com/microlinkhq/browserless/compare/v5.19.11...v5.19.12) (2020-01-12)

**Note:** Version bump only for package browserless

## [5.19.11](https://github.com/microlinkhq/browserless/compare/v5.19.10...v5.19.11) (2020-01-03)

**Note:** Version bump only for package browserless

## [5.19.10](https://github.com/microlinkhq/browserless/compare/v5.19.9...v5.19.10) (2019-12-28)

**Note:** Version bump only for package browserless

## [5.19.9](https://github.com/microlinkhq/browserless/compare/v5.19.8...v5.19.9) (2019-12-28)

**Note:** Version bump only for package browserless

## [5.19.8](https://github.com/microlinkhq/browserless/compare/v5.19.7...v5.19.8) (2019-12-26)

**Note:** Version bump only for package browserless

## [5.19.7](https://github.com/microlinkhq/browserless/compare/v5.19.6...v5.19.7) (2019-12-21)

**Note:** Version bump only for package browserless

## [5.19.6](https://github.com/microlinkhq/browserless/compare/v5.19.5...v5.19.6) (2019-12-21)

**Note:** Version bump only for package browserless

## [5.19.5](https://github.com/microlinkhq/browserless/compare/v5.19.4...v5.19.5) (2019-12-20)

**Note:** Version bump only for package browserless

## [5.19.4](https://github.com/microlinkhq/browserless/compare/v5.19.3...v5.19.4) (2019-12-19)

**Note:** Version bump only for package browserless

## [5.19.3](https://github.com/microlinkhq/browserless/compare/v5.19.2...v5.19.3) (2019-12-19)

**Note:** Version bump only for package browserless

## [5.19.2](https://github.com/microlinkhq/browserless/compare/v5.19.1...v5.19.2) (2019-12-17)

**Note:** Version bump only for package browserless

## [5.19.1](https://github.com/microlinkhq/browserless/compare/v5.19.0...v5.19.1) (2019-12-17)

**Note:** Version bump only for package browserless

# [5.19.0](https://github.com/microlinkhq/browserless/compare/v5.18.22...v5.19.0) (2019-12-17)

### Features

* add goto timeout ([ac100f6](https://github.com/microlinkhq/browserless/commit/ac100f684faa52495142225c617b6c8efe3b1457))

## [5.18.22](https://github.com/microlinkhq/browserless/compare/v5.18.21...v5.18.22) (2019-12-16)

**Note:** Version bump only for package browserless

## [5.18.21](https://github.com/microlinkhq/browserless/compare/v5.18.20...v5.18.21) (2019-12-16)

**Note:** Version bump only for package browserless

## [5.18.20](https://github.com/microlinkhq/browserless/compare/v5.18.19...v5.18.20) (2019-12-16)

### Bug Fixes

* ensure overlay.browser is a string ([c41587d](https://github.com/microlinkhq/browserless/commit/c41587d1977f59236dcb3e2c322228843c708248))

## [5.18.19](https://github.com/microlinkhq/browserless/compare/v5.18.18...v5.18.19) (2019-12-15)

### Bug Fixes

* ensure to close page on cancel ([aec4ddb](https://github.com/microlinkhq/browserless/commit/aec4ddbc00aa05c421613df39109abc3642cf10d))

## [5.18.18](https://github.com/microlinkhq/browserless/compare/v5.18.17...v5.18.18) (2019-12-14)

**Note:** Version bump only for package browserless

## [5.18.17](https://github.com/microlinkhq/browserless/compare/v5.18.16...v5.18.17) (2019-12-14)

**Note:** Version bump only for package browserless

## [5.18.16](https://github.com/microlinkhq/browserless/compare/v5.18.15...v5.18.16) (2019-12-14)

**Note:** Version bump only for package browserless

## [5.18.15](https://github.com/microlinkhq/browserless/compare/v5.18.14...v5.18.15) (2019-12-13)

**Note:** Version bump only for package browserless

## [5.18.14](https://github.com/microlinkhq/browserless/compare/v5.18.13...v5.18.14) (2019-12-13)

### Bug Fixes

* linter ([c292653](https://github.com/microlinkhq/browserless/commit/c292653f1c4b3d5e83fe98cd56a8ad35309cf479))

## [5.18.13](https://github.com/microlinkhq/browserless/compare/v5.18.12...v5.18.13) (2019-12-10)

**Note:** Version bump only for package browserless

## [5.18.12](https://github.com/microlinkhq/browserless/compare/v5.18.11...v5.18.12) (2019-12-09)

**Note:** Version bump only for package browserless

## [5.18.11](https://github.com/microlinkhq/browserless/compare/v5.18.10...v5.18.11) (2019-12-03)

**Note:** Version bump only for package browserless

## [5.18.10](https://github.com/microlinkhq/browserless/compare/v5.18.9...v5.18.10) (2019-12-02)

**Note:** Version bump only for package browserless

## [5.18.9](https://github.com/microlinkhq/browserless/compare/v5.18.8...v5.18.9) (2019-12-02)

**Note:** Version bump only for package browserless

## [5.18.8](https://github.com/microlinkhq/browserless/compare/v5.18.7...v5.18.8) (2019-11-29)

**Note:** Version bump only for package browserless

## [5.18.7](https://github.com/microlinkhq/browserless/compare/v5.18.6...v5.18.7) (2019-11-28)

### Bug Fixes

* just add adblocker logs once ([e045364](https://github.com/microlinkhq/browserless/commit/e04536449f161686535f159d41f860a7e54fa3c4))

## [5.18.6](https://github.com/microlinkhq/browserless/compare/v5.18.5...v5.18.6) (2019-11-28)

**Note:** Version bump only for package browserless

## [5.18.5](https://github.com/microlinkhq/browserless/compare/v5.18.4...v5.18.5) (2019-11-27)

**Note:** Version bump only for package browserless

## [5.18.4](https://github.com/microlinkhq/browserless/compare/v5.18.3...v5.18.4) (2019-11-26)

### Bug Fixes

* linter ([ad9e8e8](https://github.com/microlinkhq/browserless/commit/ad9e8e8d3b0f227230a1fd6c786f8dba5895b98a))

## [5.18.3](https://github.com/microlinkhq/browserless/compare/v5.18.2...v5.18.3) (2019-11-26)

**Note:** Version bump only for package browserless

## [5.18.2](https://github.com/microlinkhq/browserless/compare/v5.18.1...v5.18.2) (2019-11-26)

**Note:** Version bump only for package browserless

## [5.18.1](https://github.com/microlinkhq/browserless/compare/v5.18.0...v5.18.1) (2019-11-25)

### Bug Fixes

* default opts ([b393534](https://github.com/microlinkhq/browserless/commit/b393534f93dfd89b8ec2324a5cdf3767fb733567))
* ensure to call disableAnimations after goto ([d73c964](https://github.com/microlinkhq/browserless/commit/d73c9643c7c3253f90fbb5bcdcb86ee369b75c19))
* linter ([2614c5c](https://github.com/microlinkhq/browserless/commit/2614c5c9a802518b11f4c25e8d37fd5713c8d2b8))

# [5.18.0](https://github.com/microlinkhq/browserless/compare/v5.17.5...v5.18.0) (2019-11-25)

### Features

* extends devices & setup better defaults ([#111](https://github.com/microlinkhq/browserless/issues/111)) ([1b6b3ca](https://github.com/microlinkhq/browserless/commit/1b6b3caabfc30b6a01e0e560519cfd037133f478))

## [5.17.5](https://github.com/microlinkhq/browserless/compare/v5.17.4...v5.17.5) (2019-11-23)

**Note:** Version bump only for package browserless

## [5.17.4](https://github.com/microlinkhq/browserless/compare/v5.17.3...v5.17.4) (2019-11-22)

**Note:** Version bump only for package browserless

## [5.17.3](https://github.com/microlinkhq/browserless/compare/v5.17.2...v5.17.3) (2019-11-13)

### Bug Fixes

* empty object check ([9433126](https://github.com/microlinkhq/browserless/commit/9433126d047acc29e3e850dcbed649caff42218f))

## [5.17.2](https://github.com/microlinkhq/browserless/compare/v5.17.1...v5.17.2) (2019-11-12)

### Bug Fixes

* wrap emulateMediaFeatures with pReflect ([ef27279](https://github.com/microlinkhq/browserless/commit/ef27279f0b3f5b8a7d29677924f4d5e08a301b0c))

## [5.17.1](https://github.com/microlinkhq/browserless/compare/v5.17.0...v5.17.1) (2019-11-12)

**Note:** Version bump only for package browserless

# [5.17.0](https://github.com/microlinkhq/browserless/compare/v5.16.1...v5.17.0) (2019-11-11)

### Bug Fixes

* update interface ([26744cd](https://github.com/microlinkhq/browserless/commit/26744cd45be2dc1e608ef90b7d03c89ea6480f30))

### Features

* add color schema detection ([ca55c0d](https://github.com/microlinkhq/browserless/commit/ca55c0d3131b42ac86ad8079074f09b182065b0c)), closes [#101](https://github.com/microlinkhq/browserless/issues/101)

## [5.16.1](https://github.com/microlinkhq/browserless/compare/v5.16.0...v5.16.1) (2019-11-11)

**Note:** Version bump only for package browserless

# [5.16.0](https://github.com/microlinkhq/browserless/compare/v5.15.5...v5.16.0) (2019-11-07)

### Bug Fixes

* auto release ([fd4ea55](https://github.com/microlinkhq/browserless/commit/fd4ea553566c87182d4c8afeaa86ebea029cb2ce))

### Features

* close alert before taking a screenshot ([#108](https://github.com/microlinkhq/browserless/issues/108)) ([b67509b](https://github.com/microlinkhq/browserless/commit/b67509b4c0ef91ce5e591caad0747b954c63242c))

## [5.15.5](https://github.com/microlinkhq/browserless/compare/v5.15.4...v5.15.5) (2019-10-31)

**Note:** Version bump only for package browserless

## [5.15.4](https://github.com/microlinkhq/browserless/compare/v5.15.3...v5.15.4) (2019-10-29)

**Note:** Version bump only for package browserless

## [5.15.3](https://github.com/microlinkhq/browserless/compare/v5.15.2...v5.15.3) (2019-10-28)

**Note:** Version bump only for package browserless

## [5.15.2](https://github.com/microlinkhq/browserless/compare/v5.15.1...v5.15.2) (2019-10-28)

**Note:** Version bump only for package browserless

## [5.15.1](https://github.com/microlinkhq/browserless/compare/v5.15.0...v5.15.1) (2019-10-09)

**Note:** Version bump only for package browserless

# [5.15.0](https://github.com/microlinkhq/browserless/compare/v5.14.14...v5.15.0) (2019-10-03)

### Features

* use lazy import ([#96](https://github.com/microlinkhq/browserless/issues/96)) ([515e5ac](https://github.com/microlinkhq/browserless/commit/515e5ac))

## [5.14.14](https://github.com/microlinkhq/browserless/compare/v5.14.13...v5.14.14) (2019-10-02)

### Bug Fixes

* ensure to wait respawn ([a67d927](https://github.com/microlinkhq/browserless/commit/a67d927))

## [5.14.13](https://github.com/microlinkhq/browserless/compare/v5.14.12...v5.14.13) (2019-10-02)

**Note:** Version bump only for package browserless

## [5.14.12](https://github.com/microlinkhq/browserless/compare/v5.14.11...v5.14.12) (2019-10-02)

**Note:** Version bump only for package browserless

## [5.14.11](https://github.com/microlinkhq/browserless/compare/v5.14.10...v5.14.11) (2019-10-02)

**Note:** Version bump only for package browserless

## [5.14.10](https://github.com/microlinkhq/browserless/compare/v5.14.9...v5.14.10) (2019-10-01)

### Bug Fixes

* use puppeter over pupeteer-core if it's available ([080693b](https://github.com/microlinkhq/browserless/commit/080693b))

## [5.14.9](https://github.com/microlinkhq/browserless/compare/v5.14.8...v5.14.9) (2019-09-25)

**Note:** Version bump only for package browserless

## [5.14.8](https://github.com/microlinkhq/browserless/compare/v5.14.7...v5.14.8) (2019-09-25)

**Note:** Version bump only for package browserless

## [5.14.7](https://github.com/microlinkhq/browserless/compare/v5.14.6...v5.14.7) (2019-09-25)

### Bug Fixes

* write content in a file it opts.path is present ([#93](https://github.com/microlinkhq/browserless/issues/93)) ([34df725](https://github.com/microlinkhq/browserless/commit/34df725))

## [5.14.6](https://github.com/microlinkhq/browserless/compare/v5.14.5...v5.14.6) (2019-09-25)

**Note:** Version bump only for package browserless

## [5.14.5](https://github.com/microlinkhq/browserless/compare/v5.14.4...v5.14.5) (2019-09-25)

**Note:** Version bump only for package browserless

## [5.14.4](https://github.com/microlinkhq/browserless/compare/v5.14.3...v5.14.4) (2019-09-23)

**Note:** Version bump only for package browserless

## [5.14.3](https://github.com/microlinkhq/browserless/compare/v5.14.2...v5.14.3) (2019-09-22)

**Note:** Version bump only for package browserless

## [5.14.2](https://github.com/microlinkhq/browserless/compare/v5.14.1...v5.14.2) (2019-09-22)

**Note:** Version bump only for package browserless

## [5.14.1](https://github.com/microlinkhq/browserless/compare/v5.14.0...v5.14.1) (2019-09-22)

**Note:** Version bump only for package browserless

# [5.14.0](https://github.com/microlinkhq/browserless/compare/v5.13.4...v5.14.0) (2019-09-21)

### Features

* a better way for injecting dependencies ([#84](https://github.com/microlinkhq/browserless/issues/84)) ([9762bbf](https://github.com/microlinkhq/browserless/commit/9762bbf))

## [5.13.4](https://github.com/microlinkhq/browserless/compare/v5.13.3...v5.13.4) (2019-09-20)

### Bug Fixes

* add missing dependency ([7a89218](https://github.com/microlinkhq/browserless/commit/7a89218))

## [5.13.3](https://github.com/microlinkhq/browserless/compare/v5.13.2...v5.13.3) (2019-09-20)

**Note:** Version bump only for package browserless

## [5.13.2](https://github.com/microlinkhq/browserless/compare/v5.13.1...v5.13.2) (2019-09-18)

**Note:** Version bump only for package browserless

## [5.13.1](https://github.com/microlinkhq/browserless/compare/v5.13.0...v5.13.1) (2019-09-17)

**Note:** Version bump only for package browserless

# [5.13.0](https://github.com/microlinkhq/browserless/compare/v5.12.0...v5.13.0) (2019-09-17)

### Features

* better user-agent and cookie support ([#78](https://github.com/microlinkhq/browserless/issues/78)) ([57c8e69](https://github.com/microlinkhq/browserless/commit/57c8e69))

# [5.12.0](https://github.com/microlinkhq/browserless/compare/v5.11.13...v5.12.0) (2019-09-16)

### Features

* better pool API ([#77](https://github.com/microlinkhq/browserless/issues/77)) ([9939764](https://github.com/microlinkhq/browserless/commit/9939764))

## [5.11.13](https://github.com/microlinkhq/browserless/compare/v5.11.12...v5.11.13) (2019-09-10)

### Bug Fixes

* ensure body is a DOM node ([93e2377](https://github.com/microlinkhq/browserless/commit/93e2377))

## [5.11.12](https://github.com/microlinkhq/browserless/compare/v5.11.11...v5.11.12) (2019-09-10)

**Note:** Version bump only for package browserless

## [5.11.11](https://github.com/microlinkhq/browserless/compare/v5.11.10...v5.11.11) (2019-09-08)

### Bug Fixes

* pass opts ([9932e99](https://github.com/microlinkhq/browserless/commit/9932e99))

## [5.11.10](https://github.com/microlinkhq/browserless/compare/v5.11.9...v5.11.10) (2019-09-08)

### Bug Fixes

* linter ([118a9ad](https://github.com/microlinkhq/browserless/commit/118a9ad))

## [5.11.9](https://github.com/microlinkhq/browserless/compare/v5.11.8...v5.11.9) (2019-08-24)

**Note:** Version bump only for package browserless

## [5.11.8](https://github.com/microlinkhq/browserless/compare/v5.11.7...v5.11.8) (2019-08-23)

### Bug Fixes

* linter ([67d5258](https://github.com/microlinkhq/browserless/commit/67d5258))

## [5.11.7](https://github.com/microlinkhq/browserless/compare/v5.11.6...v5.11.7) (2019-08-21)

**Note:** Version bump only for package browserless

## [5.11.6](https://github.com/microlinkhq/browserless/compare/v5.11.5...v5.11.6) (2019-08-20)

### Bug Fixes

* ensure to kill subprocess tree ([f743112](https://github.com/microlinkhq/browserless/commit/f743112))
* linter ([d1a1e59](https://github.com/microlinkhq/browserless/commit/d1a1e59))
* pass force flag ([69b5aec](https://github.com/microlinkhq/browserless/commit/69b5aec))

## [5.11.5](https://github.com/microlinkhq/browserless/compare/v5.11.4...v5.11.5) (2019-08-20)

**Note:** Version bump only for package browserless

## [5.11.4](https://github.com/microlinkhq/browserless/compare/v5.11.3...v5.11.4) (2019-08-20)

**Note:** Version bump only for package browserless

## [5.11.3](https://github.com/microlinkhq/browserless/compare/v5.11.2...v5.11.3) (2019-08-20)

### Bug Fixes

* kill under best effort ([#69](https://github.com/microlinkhq/browserless/issues/69)) ([8d8d59c](https://github.com/microlinkhq/browserless/commit/8d8d59c))

## [5.11.2](https://github.com/microlinkhq/browserless/compare/v5.11.1...v5.11.2) (2019-08-19)

**Note:** Version bump only for package browserless

## [5.11.1](https://github.com/microlinkhq/browserless/compare/v5.11.0...v5.11.1) (2019-08-19)

### Bug Fixes

* expose properly ([79db62d](https://github.com/microlinkhq/browserless/commit/79db62d))

# [5.11.0](https://github.com/microlinkhq/browserless/compare/v5.10.2...v5.11.0) (2019-08-19)

### Features

* kill & respawn a new browser instance under diconnect ([#68](https://github.com/microlinkhq/browserless/issues/68)) ([ef47b3a](https://github.com/microlinkhq/browserless/commit/ef47b3a))

## [5.10.2](https://github.com/microlinkhq/browserless/compare/v5.10.1...v5.10.2) (2019-08-18)

**Note:** Version bump only for package browserless

## [5.10.1](https://github.com/microlinkhq/browserless/compare/v5.10.0...v5.10.1) (2019-08-16)

**Note:** Version bump only for package browserless

# [5.10.0](https://github.com/microlinkhq/browserless/compare/v5.9.3...v5.10.0) (2019-08-16)

### Features

* respawn the browser under be closed unexpectedly ([#65](https://github.com/microlinkhq/browserless/issues/65)) ([3a39c78](https://github.com/microlinkhq/browserless/commit/3a39c78)), closes [#issuecomment-500184469](https://github.com/microlinkhq/browserless/issues/issuecomment-500184469)

## [5.9.3](https://github.com/microlinkhq/browserless/compare/v5.9.2...v5.9.3) (2019-08-14)

### Bug Fixes

* ensure style.sheet exist ([79b101f](https://github.com/microlinkhq/browserless/commit/79b101f))

## [5.9.2](https://github.com/microlinkhq/browserless/compare/v5.9.1...v5.9.2) (2019-08-14)

**Note:** Version bump only for package browserless

## [5.9.1](https://github.com/microlinkhq/browserless/compare/v5.9.0...v5.9.1) (2019-08-08)

### Bug Fixes

* transparent bg ([bdf1e8f](https://github.com/microlinkhq/browserless/commit/bdf1e8f))

# [5.9.0](https://github.com/microlinkhq/browserless/compare/v5.8.10...v5.9.0) (2019-08-03)

### Features

* add bg url overlay ([#63](https://github.com/microlinkhq/browserless/issues/63)) ([2bf9889](https://github.com/microlinkhq/browserless/commit/2bf9889)), closes [#61](https://github.com/microlinkhq/browserless/issues/61)

## [5.8.10](https://github.com/microlinkhq/browserless/compare/v5.8.9...v5.8.10) (2019-07-31)

**Note:** Version bump only for package browserless

## [5.8.9](https://github.com/microlinkhq/browserless/compare/v5.8.8...v5.8.9) (2019-07-30)

**Note:** Version bump only for package browserless

## [5.8.8](https://github.com/microlinkhq/browserless/compare/v5.8.7...v5.8.8) (2019-07-25)

### Bug Fixes

* unify goto defaults ([#54](https://github.com/microlinkhq/browserless/issues/54)) ([33999e5](https://github.com/microlinkhq/browserless/commit/33999e5))

## [5.8.7](https://github.com/microlinkhq/browserless/compare/v5.8.6...v5.8.7) (2019-07-15)

**Note:** Version bump only for package browserless

## [5.8.6](https://github.com/microlinkhq/browserless/compare/v5.8.5...v5.8.6) (2019-07-10)

**Note:** Version bump only for package browserless

## [5.8.5](https://github.com/microlinkhq/browserless/compare/v5.8.4...v5.8.5) (2019-07-05)

**Note:** Version bump only for package browserless

## [5.8.4](https://github.com/microlinkhq/browserless/compare/v5.8.3...v5.8.4) (2019-07-05)

**Note:** Version bump only for package browserless

## [5.8.3](https://github.com/microlinkhq/browserless/compare/v5.8.2...v5.8.3) (2019-07-01)

**Note:** Version bump only for package browserless

## [5.8.2](https://github.com/microlinkhq/browserless/compare/v5.8.1...v5.8.2) (2019-07-01)

**Note:** Version bump only for package browserless

## [5.8.1](https://github.com/microlinkhq/browserless/compare/v5.8.0...v5.8.1) (2019-06-29)

### Bug Fixes

* function scope ([b2c8ee8](https://github.com/microlinkhq/browserless/commit/b2c8ee8))

# [5.8.0](https://github.com/microlinkhq/browserless/compare/v5.7.2...v5.8.0) (2019-06-29)

### Features

* **no-relese:** Improve API ([#48](https://github.com/microlinkhq/browserless/issues/48)) ([98b1f65](https://github.com/microlinkhq/browserless/commit/98b1f65))

## [5.7.2](https://github.com/microlinkhq/browserless/compare/v5.7.1...v5.7.2) (2019-06-25)

**Note:** Version bump only for package browserless

## [5.7.1](https://github.com/microlinkhq/browserless/compare/v5.7.0...v5.7.1) (2019-06-25)

### Bug Fixes

* add alias ([fa8d268](https://github.com/microlinkhq/browserless/commit/fa8d268))

# [5.7.0](https://github.com/microlinkhq/browserless/compare/v5.6.3...v5.7.0) (2019-06-25)

### Features

* add overlay support ([ea211d0](https://github.com/microlinkhq/browserless/commit/ea211d0))

## [5.6.3](https://github.com/microlinkhq/browserless/compare/v5.6.2...v5.6.3) (2019-06-24)

### Bug Fixes

* remove unnecessary pixel ([77cac4c](https://github.com/microlinkhq/browserless/commit/77cac4c))

## [5.6.2](https://github.com/microlinkhq/browserless/compare/v5.6.1...v5.6.2) (2019-06-23)

### Bug Fixes

* browser bar proportion ([324257c](https://github.com/microlinkhq/browserless/commit/324257c))

## [5.6.1](https://github.com/microlinkhq/browserless/compare/v5.6.0...v5.6.1) (2019-06-23)

**Note:** Version bump only for package browserless

# [5.6.0](https://github.com/microlinkhq/browserless/compare/v5.5.5...v5.6.0) (2019-06-23)

### Features

* add more browser overlays ([9e66044](https://github.com/microlinkhq/browserless/commit/9e66044))

## [5.5.5](https://github.com/microlinkhq/browserless/compare/v5.5.4...v5.5.5) (2019-06-22)

### Bug Fixes

* scroll to element ([3fdd720](https://github.com/microlinkhq/browserless/commit/3fdd720))

## [5.5.4](https://github.com/microlinkhq/browserless/compare/v5.5.3...v5.5.4) (2019-06-19)

### Bug Fixes

* add missing command ([86455d9](https://github.com/microlinkhq/browserless/commit/86455d9))
* remove unnecessary interception ([fe8ef30](https://github.com/microlinkhq/browserless/commit/fe8ef30))

## [5.5.3](https://github.com/microlinkhq/browserless/compare/v5.5.2...v5.5.3) (2019-06-19)

**Note:** Version bump only for package browserless

## [5.5.2](https://github.com/microlinkhq/browserless/compare/v5.5.1...v5.5.2) (2019-06-19)

**Note:** Version bump only for package browserless

## [5.5.1](https://github.com/microlinkhq/browserless/compare/v5.5.0...v5.5.1) (2019-06-10)

**Note:** Version bump only for package browserless

# [5.5.0](https://github.com/microlinkhq/browserless/compare/v5.4.1...v5.5.0) (2019-06-10)

### Bug Fixes

* linter ([37837f3](https://github.com/microlinkhq/browserless/commit/37837f3))
* remove unused variable ([5b14d91](https://github.com/microlinkhq/browserless/commit/5b14d91))

### Features

* add better screenshot ([afb7cff](https://github.com/microlinkhq/browserless/commit/afb7cff)), closes [#36](https://github.com/microlinkhq/browserless/issues/36)

## [5.4.1](https://github.com/microlinkhq/browserless/compare/v5.4.0...v5.4.1) (2019-05-17)

### Bug Fixes

* ensure frame is a thing ([e199d49](https://github.com/microlinkhq/browserless/commit/e199d49)), closes [#issuecomment-493373184](https://github.com/microlinkhq/browserless/issues/issuecomment-493373184)

# [5.4.0](https://github.com/microlinkhq/browserless/compare/v5.3.3...v5.4.0) (2019-05-16)

### Features

* add cookies and headers support ([50663d9](https://github.com/microlinkhq/browserless/commit/50663d9))

## [5.3.3](https://github.com/microlinkhq/browserless/compare/v5.3.2...v5.3.3) (2019-04-18)

**Note:** Version bump only for package browserless

## [5.3.2](https://github.com/microlinkhq/browserless/compare/v5.3.1...v5.3.2) (2019-04-04)

**Note:** Version bump only for package browserless

## [5.3.1](https://github.com/microlinkhq/browserless/compare/v5.3.0...v5.3.1) (2019-04-03)

### Bug Fixes

* include scripts folder ([bd39b5c](https://github.com/microlinkhq/browserless/commit/bd39b5c))

# [5.3.0](https://github.com/microlinkhq/browserless/compare/v5.2.5...v5.3.0) (2019-04-03)

### Features

* add builtin adblock ([e370770](https://github.com/microlinkhq/browserless/commit/e370770))

## [5.2.5](https://github.com/microlinkhq/browserless/compare/v5.2.4...v5.2.5) (2019-03-10)

### Bug Fixes

* add test script ([5bab551](https://github.com/microlinkhq/browserless/commit/5bab551))

## [5.2.4](https://github.com/microlinkhq/browserless/compare/v5.2.3...v5.2.4) (2019-02-07)

### Bug Fixes

* remove unnecessary tmpOpts variable ([41989bf](https://github.com/microlinkhq/browserless/commit/41989bf))

## [5.2.3](https://github.com/microlinkhq/browserless/compare/v5.2.2...v5.2.3) (2019-01-29)

### Bug Fixes

* add multi puppeteer fallback ([ae865c6](https://github.com/microlinkhq/browserless/commit/ae865c6))

## [5.2.2](https://github.com/microlinkhq/browserless/compare/v5.2.1...v5.2.2) (2019-01-27)

**Note:** Version bump only for package browserless

## [5.2.1](https://github.com/microlinkhq/browserless/compare/v5.2.0...v5.2.1) (2019-01-25)

**Note:** Version bump only for package browserless

# [5.2.0](https://github.com/microlinkhq/browserless/compare/v5.1.1...v5.2.0) (2019-01-25)

### Features

* ensure close page ([4bd5405](https://github.com/microlinkhq/browserless/commit/4bd5405)), closes [#28](https://github.com/microlinkhq/browserless/issues/28)

## [5.1.1](https://github.com/microlinkhq/browserless/compare/v5.1.0...v5.1.1) (2019-01-14)

### Bug Fixes

* files ([06678b2](https://github.com/microlinkhq/browserless/commit/06678b2))

# [5.1.0](https://github.com/microlinkhq/browserless/compare/v5.0.0...v5.1.0) (2019-01-07)

### Features

* add abbility for detecting puppeteer dep ([6225891](https://github.com/microlinkhq/browserless/commit/6225891))

# Change Log

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

<a name="5.0.0"></a>
# 5.0.0 (2019-01-07)

### Documentation

* update ([aecc6a9](https://github.com/microlinkhq/browserless/commit/aecc6a9))

### BREAKING CHANGES

* pool is moved in a different package

<a name="4.2.1"></a>
## 4.2.1 (2018-11-15)

<a name="4.2.0"></a>
# 4.2.0 (2018-11-15)

<a name="4.1.3"></a>
## 4.1.3 (2018-09-08)

<a name="4.1.2"></a>
## 4.1.2 (2018-08-31)

<a name="4.1.1"></a>
## 4.1.1 (2018-08-30)

<a name="4.1.0"></a>
# 4.1.0 (2018-08-28)

<a name="4.0.0"></a>
# 4.0.0 (2018-06-30)

<a name="3.7.0"></a>
# 3.7.0 (2018-06-29)

<a name="3.6.2"></a>
## 3.6.2 (2018-06-28)

<a name="3.6.1"></a>
## 3.6.1 (2018-05-28)

<a name="3.6.0"></a>
# 3.6.0 (2018-04-30)

<a name="3.5.0"></a>
# 3.5.0 (2018-04-05)

<a name="3.4.0"></a>
# 3.4.0 (2018-03-24)

<a name="3.3.4"></a>
## 3.3.4 (2018-03-21)

<a name="3.3.3"></a>
## 3.3.3 (2018-03-21)

<a name="3.3.2"></a>
## 3.3.2 (2018-03-21)

<a name="3.3.1"></a>
## 3.3.1 (2018-02-25)

<a name="3.3.0"></a>
# 3.3.0 (2018-02-14)

<a name="3.2.2"></a>
## 3.2.2 (2018-02-13)

<a name="3.2.1"></a>
## 3.2.1 (2018-02-10)

<a name="3.2.0"></a>
# 3.2.0 (2018-02-10)

<a name="3.1.0"></a>
# 3.1.0 (2018-02-10)

<a name="3.0.0"></a>
# 3.0.0 (2018-02-10)

<a name="2.6.0"></a>
# 2.6.0 (2018-02-08)

<a name="2.5.0"></a>
# 2.5.0 (2018-01-27)

<a name="2.4.0"></a>
# 2.4.0 (2018-01-25)

<a name="2.3.4"></a>
## 2.3.4 (2018-01-10)

<a name="2.3.3"></a>
## 2.3.3 (2017-12-31)

<a name="2.3.2"></a>
## 2.3.2 (2017-11-10)

<a name="2.3.1"></a>
## 2.3.1 (2017-11-10)

<a name="2.3.0"></a>
# 2.3.0 (2017-11-09)

<a name="2.2.2"></a>
## 2.2.2 (2017-11-09)

<a name="2.2.1"></a>
## 2.2.1 (2017-11-09)

<a name="2.2.0"></a>
# 2.2.0 (2017-11-08)

<a name="2.1.3"></a>
## 2.1.3 (2017-10-18)

<a name="2.1.2"></a>
## 2.1.2 (2017-09-24)

<a name="2.1.1"></a>
## 2.1.1 (2017-09-23)

<a name="2.1.0"></a>
# 2.1.0 (2017-09-12)

<a name="2.0.0"></a>
# 2.0.0 (2017-09-12)

<a name="1.0.1"></a>
## 1.0.1 (2017-09-07)

<a name="1.0.0"></a>
# 1.0.0 (2017-09-06)

<a name="4.2.1"></a>
## 4.2.1 (2018-11-15)

* Update dependencies ([d801f43](https://github.com/microlinkhq/browserless/commit/d801f43))

<a name="4.2.0"></a>
# 4.2.0 (2018-11-15)

* Add docs ([07fb497](https://github.com/microlinkhq/browserless/commit/07fb497))
* Add pool documentation ([adaddcd](https://github.com/microlinkhq/browserless/commit/adaddcd))
* Better pool API ([e8753a2](https://github.com/microlinkhq/browserless/commit/e8753a2))
* Create isolate context in each page ([ec8137a](https://github.com/microlinkhq/browserless/commit/ec8137a))
* Unify method params ([7c9f5f7](https://github.com/microlinkhq/browserless/commit/7c9f5f7))
* Use isEmpty check ([9123cde](https://github.com/microlinkhq/browserless/commit/9123cde))

<a name="4.1.3"></a>
## 4.1.3 (2018-09-08)

* Fix typos ([a22196e](https://github.com/microlinkhq/browserless/commit/a22196e))
* Remove only ([e296c75](https://github.com/microlinkhq/browserless/commit/e296c75))
* Update package.json ([4dfa097](https://github.com/microlinkhq/browserless/commit/4dfa097))
* Use lightweight temporal file dependency ([d9cbc99](https://github.com/microlinkhq/browserless/commit/d9cbc99))

<a name="4.1.2"></a>
## 4.1.2 (2018-08-31)

* Ensure release just once ([33371f7](https://github.com/microlinkhq/browserless/commit/33371f7))
* Update meta ([f11712a](https://github.com/microlinkhq/browserless/commit/f11712a))

<a name="4.1.1"></a>
## 4.1.1 (2018-08-30)

* Add concurrency for bench ([300a486](https://github.com/microlinkhq/browserless/commit/300a486))
* Update ([d334d37](https://github.com/microlinkhq/browserless/commit/d334d37))

<a name="4.1.0"></a>
# 4.1.0 (2018-08-28)

* Add pool support ([f0266ba](https://github.com/microlinkhq/browserless/commit/f0266ba))
* Adjust meta ([b4e0328](https://github.com/microlinkhq/browserless/commit/b4e0328))
* Improve docs ([7eb4a60](https://github.com/microlinkhq/browserless/commit/7eb4a60))
* Improve example ([cd01835](https://github.com/microlinkhq/browserless/commit/cd01835))
* Simplify pool implementation ([8b53f23](https://github.com/microlinkhq/browserless/commit/8b53f23))
* Update docs ([7da6d67](https://github.com/microlinkhq/browserless/commit/7da6d67))

<a name="4.0.0"></a>
# 4.0.0 (2018-06-30)

* Incognito mode support ([faf063e](https://github.com/microlinkhq/browserless/commit/faf063e))
* Unify .create into constructor ([29e7eb4](https://github.com/microlinkhq/browserless/commit/29e7eb4))

<a name="3.7.0"></a>
# 3.7.0 (2018-06-29)

* Expose .create method ([d188bad](https://github.com/microlinkhq/browserless/commit/d188bad))

<a name="3.6.2"></a>
## 3.6.2 (2018-06-28)

* Expose evaluate method ([262f36c](https://github.com/microlinkhq/browserless/commit/262f36c))
* Pass response to evaluate method ([92051fc](https://github.com/microlinkhq/browserless/commit/92051fc))

<a name="3.6.1"></a>
## 3.6.1 (2018-05-28)

* Don't block xhr requests by default ([370ce50](https://github.com/microlinkhq/browserless/commit/370ce50))

<a name="3.6.0"></a>
# 3.6.0 (2018-04-30)

* Add abortTrackers support ([cf36e28](https://github.com/microlinkhq/browserless/commit/cf36e28))
* Update index.html ([a00b3ee](https://github.com/microlinkhq/browserless/commit/a00b3ee))
* Update index.html ([c9a32d4](https://github.com/microlinkhq/browserless/commit/c9a32d4))
* Update index.html ([e625f75](https://github.com/microlinkhq/browserless/commit/e625f75))
* Update index.html ([446c348](https://github.com/microlinkhq/browserless/commit/446c348))
* Update README.md ([8377c5b](https://github.com/microlinkhq/browserless/commit/8377c5b))

<a name="3.5.0"></a>
# 3.5.0 (2018-04-05)

* Add codecopy ([ef5ede8](https://github.com/microlinkhq/browserless/commit/ef5ede8))
* Expose browser internal instance ([aa49477](https://github.com/microlinkhq/browserless/commit/aa49477))
* Fix linter ([78a72c7](https://github.com/microlinkhq/browserless/commit/78a72c7))

<a name="3.4.0"></a>
# 3.4.0 (2018-03-24)

* Add userAgent and viewport support ([8337019](https://github.com/microlinkhq/browserless/commit/8337019))
* Update deps ([5ae2f0e](https://github.com/microlinkhq/browserless/commit/5ae2f0e))

<a name="3.3.4"></a>
## 3.3.4 (2018-03-21)

* Fix files field ([ef58182](https://github.com/microlinkhq/browserless/commit/ef58182))

<a name="3.3.3"></a>
## 3.3.3 (2018-03-21)

* Fix require ([9c35920](https://github.com/microlinkhq/browserless/commit/9c35920))

<a name="3.3.2"></a>
## 3.3.2 (2018-03-21)

* Add meta ([844fdd5](https://github.com/microlinkhq/browserless/commit/844fdd5))
* Add Twitter image as whitelist domain ([afcb994](https://github.com/microlinkhq/browserless/commit/afcb994))
* Improve puppeteer copy ([d8a098a](https://github.com/microlinkhq/browserless/commit/d8a098a))
* Print screenshot on terminal when is possible ([9b22e99](https://github.com/microlinkhq/browserless/commit/9b22e99))
* Update README.md ([09a82b5](https://github.com/microlinkhq/browserless/commit/09a82b5))
* Update tests ([18bd9f8](https://github.com/microlinkhq/browserless/commit/18bd9f8))

<a name="3.3.1"></a>
## 3.3.1 (2018-02-25)

* Add CNAME ([01d5247](https://github.com/microlinkhq/browserless/commit/01d5247))
* Add documentation site ([adb5145](https://github.com/microlinkhq/browserless/commit/adb5145))
* Add logo copy ([cf2c245](https://github.com/microlinkhq/browserless/commit/cf2c245))
* Improve docs ([f8084d8](https://github.com/microlinkhq/browserless/commit/f8084d8))
* Tweaks ([666ad8b](https://github.com/microlinkhq/browserless/commit/666ad8b))
* Unify html and text implementations ([bbe78b6](https://github.com/microlinkhq/browserless/commit/bbe78b6))
* Update html.js ([a41a88b](https://github.com/microlinkhq/browserless/commit/a41a88b))
* Update README.md ([6227fd1](https://github.com/microlinkhq/browserless/commit/6227fd1))

<a name="3.3.0"></a>
# 3.3.0 (2018-02-14)

* Abort third party resources ([6e9e118](https://github.com/microlinkhq/browserless/commit/6e9e118))
* Avoid lodash.isempty dependency ([87a8b26](https://github.com/microlinkhq/browserless/commit/87a8b26))
* Block external scripts support ([3305f8f](https://github.com/microlinkhq/browserless/commit/3305f8f))
* Update examples ([2cabc11](https://github.com/microlinkhq/browserless/commit/2cabc11))
* Update test ([cf8d609](https://github.com/microlinkhq/browserless/commit/cf8d609))

<a name="3.2.2"></a>
## 3.2.2 (2018-02-13)

* Block xhr by default ([f44f195](https://github.com/microlinkhq/browserless/commit/f44f195))

<a name="3.2.1"></a>
## 3.2.1 (2018-02-10)

* Tweaks ([120ea25](https://github.com/microlinkhq/browserless/commit/120ea25))

<a name="3.2.0"></a>
# 3.2.0 (2018-02-10)

* Extract default network events ([dcba194](https://github.com/microlinkhq/browserless/commit/dcba194))
* Unify goto interface ([e7b4af0](https://github.com/microlinkhq/browserless/commit/e7b4af0))

<a name="3.1.0"></a>
# 3.1.0 (2018-02-10)

* waitFor support ([f5af277](https://github.com/microlinkhq/browserless/commit/f5af277))

<a name="3.0.0"></a>
# 3.0.0 (2018-02-10)

* Move puppeteer as peer dependency ([8bc6ca2](https://github.com/microlinkhq/browserless/commit/8bc6ca2))
* Update copy ([f8fa451](https://github.com/microlinkhq/browserless/commit/f8fa451))

<a name="2.6.0"></a>
# 2.6.0 (2018-02-08)

* Avoid unnecessary request ([6a690d2](https://github.com/microlinkhq/browserless/commit/6a690d2))
* Update .text method ([3ec3bb9](https://github.com/microlinkhq/browserless/commit/3ec3bb9))

<a name="2.5.0"></a>
# 2.5.0 (2018-01-27)

* Add .page method ([d53bf44](https://github.com/microlinkhq/browserless/commit/d53bf44))
* Add status-code example ([c6d5c5f](https://github.com/microlinkhq/browserless/commit/c6d5c5f))

<a name="2.4.0"></a>
# 2.4.0 (2018-01-25)

* Add jsx output format ([ee20b13](https://github.com/microlinkhq/browserless/commit/ee20b13))
* Update deps ([555da7e](https://github.com/microlinkhq/browserless/commit/555da7e))

<a name="2.3.4"></a>
## 2.3.4 (2018-01-10)

* Add travis flags ([db98353](https://github.com/microlinkhq/browserless/commit/db98353))
* Use networkidle2 instead of networkidle0 ([68541b2](https://github.com/microlinkhq/browserless/commit/68541b2))

<a name="2.3.3"></a>
## 2.3.3 (2017-12-31)

* Add benchmark ([2025ffe](https://github.com/microlinkhq/browserless/commit/2025ffe))
* Add html example ([35cfa7e](https://github.com/microlinkhq/browserless/commit/35cfa7e))
* Add timings benchmark ([fe399fc](https://github.com/microlinkhq/browserless/commit/fe399fc))
* Update network event ([350cb05](https://github.com/microlinkhq/browserless/commit/350cb05))
* Update README.md ([bc19839](https://github.com/microlinkhq/browserless/commit/bc19839))
* Wait networkidle0 event by default ([dbfee6f](https://github.com/microlinkhq/browserless/commit/dbfee6f))
* docs(readme): add Greenkeeper badge ([062f507](https://github.com/microlinkhq/browserless/commit/062f507))
* chore(package): update dependencies ([0a20a6a](https://github.com/microlinkhq/browserless/commit/0a20a6a))

<a name="2.3.2"></a>
## 2.3.2 (2017-11-10)

* Update doc ([e4632bc](https://github.com/microlinkhq/browserless/commit/e4632bc))

<a name="2.3.1"></a>
## 2.3.1 (2017-11-10)

* Refactor ([80b7a8f](https://github.com/microlinkhq/browserless/commit/80b7a8f))
* Update device name for pdf ([0efc612](https://github.com/microlinkhq/browserless/commit/0efc612))

<a name="2.3.0"></a>
# 2.3.0 (2017-11-09)

* Add example note on docs ([fd0b608](https://github.com/microlinkhq/browserless/commit/fd0b608))
* Add user agent support ([2336684](https://github.com/microlinkhq/browserless/commit/2336684))
* Add userAgent support for screenshot ([9a19387](https://github.com/microlinkhq/browserless/commit/9a19387))

<a name="2.2.2"></a>
## 2.2.2 (2017-11-09)

* Only emulate if viewport is not provided ([8333ea5](https://github.com/microlinkhq/browserless/commit/8333ea5))

<a name="2.2.1"></a>
## 2.2.1 (2017-11-09)

* Add devices example ([9f3d455](https://github.com/microlinkhq/browserless/commit/9f3d455))
* Remove Apple for device name ([693b5f1](https://github.com/microlinkhq/browserless/commit/693b5f1))

<a name="2.2.0"></a>
# 2.2.0 (2017-11-08)

* Add examples ([572375e](https://github.com/microlinkhq/browserless/commit/572375e))
* Add tmpOpts to pdf export ([b9fd67a](https://github.com/microlinkhq/browserless/commit/b9fd67a))
* Improve devices ([77b55ea](https://github.com/microlinkhq/browserless/commit/77b55ea))
* Improve PDF export ([f37cbfe](https://github.com/microlinkhq/browserless/commit/f37cbfe))
* Remove redundant code ([2e865f6](https://github.com/microlinkhq/browserless/commit/2e865f6))
* Update badge url ([3c9c970](https://github.com/microlinkhq/browserless/commit/3c9c970))
* Update deps ([979313c](https://github.com/microlinkhq/browserless/commit/979313c))
* Update tests ([2936a33](https://github.com/microlinkhq/browserless/commit/2936a33))
* Update tests ([4bab02a](https://github.com/microlinkhq/browserless/commit/4bab02a))

<a name="2.1.3"></a>
## 2.1.3 (2017-10-18)

* Fix test ([86cfafc](https://github.com/microlinkhq/browserless/commit/86cfafc))
* Improve device emulation ([a967aa8](https://github.com/microlinkhq/browserless/commit/a967aa8))
* Improve PDF ([92aeb07](https://github.com/microlinkhq/browserless/commit/92aeb07))

<a name="2.1.2"></a>
## 2.1.2 (2017-09-24)

* Reuse browser instance ([386e82c](https://github.com/microlinkhq/browserless/commit/386e82c))

<a name="2.1.1"></a>
## 2.1.1 (2017-09-23)

* Update compositor.json ([c336da7](https://github.com/microlinkhq/browserless/commit/c336da7))
* Update compositor.json ([4d25cab](https://github.com/microlinkhq/browserless/commit/4d25cab))
* Update compositor.json via compositor.io ([07657c7](https://github.com/microlinkhq/browserless/commit/07657c7))
* Update copy ([cbd38cf](https://github.com/microlinkhq/browserless/commit/cbd38cf))
* Update deps ([2f9c08d](https://github.com/microlinkhq/browserless/commit/2f9c08d))
* Update package.json ([f6f1dd6](https://github.com/microlinkhq/browserless/commit/f6f1dd6))

<a name="2.1.0"></a>
# 2.1.0 (2017-09-12)

* Add viewport support ([24839dd](https://github.com/microlinkhq/browserless/commit/24839dd))
* Update compositor.json via compositor.io ([c14edc3](https://github.com/microlinkhq/browserless/commit/c14edc3))

<a name="2.0.0"></a>
# 2.0.0 (2017-09-12)

* Add launch params support ([7880c88](https://github.com/microlinkhq/browserless/commit/7880c88))
* Update compositor.json via compositor.io ([353a2f9](https://github.com/microlinkhq/browserless/commit/353a2f9))
* Update compositor.json via compositor.io ([f432d26](https://github.com/microlinkhq/browserless/commit/f432d26))
* Update README.md ([0c667ce](https://github.com/microlinkhq/browserless/commit/0c667ce))

<a name="1.0.1"></a>
## 1.0.1 (2017-09-07)

* Add missing browser.close ([198fecc](https://github.com/microlinkhq/browserless/commit/198fecc))
* Update compositor.json ([169c6ad](https://github.com/microlinkhq/browserless/commit/169c6ad))
* Update compositor.json ([26feca6](https://github.com/microlinkhq/browserless/commit/26feca6))

<a name="1.0.0"></a>
# 1.0.0 (2017-09-06)

* Add devices support ([8955e3c](https://github.com/microlinkhq/browserless/commit/8955e3c))
* Add meta ([b80932a](https://github.com/microlinkhq/browserless/commit/b80932a))
* Add specific travis setup ([d33dd9d](https://github.com/microlinkhq/browserless/commit/d33dd9d))
* Add usage example ([0833f19](https://github.com/microlinkhq/browserless/commit/0833f19))
* Disable image comparion on CI ([cc0ca21](https://github.com/microlinkhq/browserless/commit/cc0ca21))
* First commit ([a7f7bda](https://github.com/microlinkhq/browserless/commit/a7f7bda))
* Fix linter ([799ebc8](https://github.com/microlinkhq/browserless/commit/799ebc8))
* Fix prettier-standard flag position ([f8add67](https://github.com/microlinkhq/browserless/commit/f8add67))
* Remove prelint hook ([b9e7a14](https://github.com/microlinkhq/browserless/commit/b9e7a14))
* Renaming ([9e1013d](https://github.com/microlinkhq/browserless/commit/9e1013d))
* Simplify names ([d832b93](https://github.com/microlinkhq/browserless/commit/d832b93))
* Tweaks ([7f7f688](https://github.com/microlinkhq/browserless/commit/7f7f688))

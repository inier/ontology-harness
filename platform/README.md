# platform —— 可运行平台基座（Slice P）

本目录是「DSH Web 运行时 + 本项目组合包」的装配与启动层。交付目标是**能真正跑起来的平台**，
不是插件源码。所有 DSH 交互都走官方 CLI 机制，**不复制、不修改 DSH 源码或核心**（C-01）。

## 版本锁定

`runtime-version.json` 是唯一版本事实源：

| 项 | 值 |
| --- | --- |
| 运行时包 | `@deepseek-ai/dsh@0.4.0-rc.2`（npm `latest`） |
| 上游 tag / commit | `dsh-v0.4.0-rc.2` / `29eacede0b60be1d4943f53ab40854d55a207ffd` |
| Node（运行时） | `^24.22.3 || >=26.13.1`（**24.x 与 26.x 各有下限，Node 22/23/25 不受支持**，脚本启动即断言） |
| 默认端口 | `3080`（沿用上游 web 模板） |
| profile | `ontology-harness`（模板 `web`，含 `@deepseek-ai/dsh-web-app`） |
| 组合包 | `@ontology-harness/ontology-harness-bundle`（D1）、`@ontology-harness/knowledge-base-bundle`（D2）、`@ontology-harness/skill-management-bundle`（D3）、`@ontology-harness/plugin-extension-bundle`（D5） |
| Client 入口 | `@ontology-harness/ui-ontology`、`@ontology-harness/ui-knowledge`、`@ontology-harness/ui-skill`、`@ontology-harness/ui-plugin`（D5） |
| link 装入包 | 14 个：D1 四包 + D2 三包 + D3 三包 + D5 三包（`packages/bundle/plugin-extension` / `packages/plugin/extension` / `packages/client/ui-plugin`，见 `linkedPackages`） |
| Host 工具 | 40 个：7 个 `ontology_*` + 16 个 `kb_*` + 9 个 `skill_*` + 8 个 `plugin_*`（见 `expectedTools`） |
| 自定义 SkillProvider | `ontology-harness-skills`（唯一，rank 350，见 `expectedSkillProviders`） |
| 可观测性 exporter | `@deepseek-ai/cordis-plugin-logger-console@1.3.0`（peer `@deepseek-ai/cordis ~4.3.0`，与 0.4.0-rc.2 的依赖区间一致） |

Node 门禁分两层：仓库根 `engines` 是**构建/测试基线**（`tsc -b`、vitest 不需要新 Node），
DSH 运行时的 `^24.22.3 || >=26.13.1` 由 `lib/env.mjs` 的 `assertSupportedNode` 在
`resolvePlatformEnv` 入口强制，因此 `platform:install/start/stop/smoke` 在旧 Node 上会**立即报错退出**，
不会带着不满足 engines 的运行时去启动。升级本机 Node 见下文「故障排查」。

### 0.2.1-alpha.4 → 0.4.0-rc.2 的装载契约核对

九个契约面逐条只读核对（0.2 用本地只读源码，0.4 用 tag `dsh-v0.4.0-rc.2` / commit `29eacede` 的上游文件），
结论与 `file:line` 证据记在 `runtime-version.json` 的 `compatibility`。**只有 logger 级别一处必须改代码**，
其余是「确认不变」或「增量可选字段，不声明即不受影响」：

- **必须适配 —— logger 严重度枚举对调**：0.4.0-rc.2 附带 cordis `~4.3.0` 的 `LoggerLevel` 是
  `ERROR=0 WARN=1 INFO=2 DEBUG=3`（`vendor/cordis/src/logger.ts:17-22`）；0.2.1-alpha.4 附带的 `4.0.5-alpha.2`
  是 `ERROR=0 INFO=1 WARN=2 DEBUG=3`。过滤规则 `targetLevel < level → 跳过`（`:152-153`）两版相同，
  所以覆盖层 `levels.default` 必须由 `1` 改成 `2`，否则 Host 的 `ctx.logger.info` 注册回执被全部滤掉，
  `host-tools` 断言会失败。exporter 自身的配置 schema（`levels: z.dict(z.number())`）无变化。
- **检测器补漏 —— 不兼容告警文案**：`Plugin <name>@<version> is incompatible with dsh <v>: requirements {...}`
  （`packages/boot/app-boot/src/plugin-compatibility.ts:112`）**不含 error/failed 字样**，
  只按 plugin+error 匹配会漏判。`lib/verify.mjs` 的关键模式已加 `is incompatible with dsh`。
  该文案 0.2 就已存在，不是 0.4 新增。
- **版本兼容判定不变**：`plugin-compatibility.ts` 在 0.2 与 0.4 **字节级相同**，仍是
  `semver.satisfies(runtimeVersion, range, { includePrerelease: true })`（`:51-52`）。
  `engines.dsh` 优先且独占（`:56-60`）、只检查 `@deepseek-ai/dsh` 与 `dsh-*` peer（`:62-72`）、
  精确版本豁免（`:96-101`，存于 profile 的 `compatibility.json`）都是 0.2 已有机制。
  D1~D3 的 Host/Client 包 optional peer `"*"` 与无 peer/engines 的组合包都满足 `0.4.0-rc.2`；
  D5 的 `plugin-extension` / `ui-plugin` 显式声明 `engines.dsh: ">=0.4.0-rc.2 <0.5.0"`，0.4.0-rc.2 落在区间内，
  **无需为 rc 版本放宽 engines 或用 `dsh plugin allow-version` 豁免**。
- **`dsh.bundle`**：`patch` 语义不变（字符串或有序数组，`profile.ts:41-47`）；0.4 新增**可选**
  `platforms`（省略即允许所有平台，`bundle-platform.ts:28-36`）与 `listedByDefault`（`types.ts:71-78`）。
  本项目不声明 `platforms`；`id`/`plugins` 仍是本项目台账，上游不读。
  退役名单扩大到 5 个（`util/official-bundles/src/bundles.ts:43-55`），本项目 profile 与 `linkedPackages` 都不含这些名字。
- **`dsh.client`**：仍只有 `platform`（必填）/`inject?`/`immediately?`/`external?`（`types.ts:87-100`），
  `parseDshClient` 与 `clientExportOf` 逐字不变，仅从 `client/manifest.ts` 迁到 `protocol.ts:198-218` / `index.ts:202-212`。
  浏览器入口仍取 `exports["./client"].default`；`DshManifest` 没有 `plugin` 字段，Host 工具台账上游不读。
- **浏览器装载标识不变**：`globalThis.__DSH_BOOT__`、`globalThis.__ModuleLoader__.load(registration)`
  （`client/modules/src/boot-graph.ts:68,97`）；`WebBootEntry` 保留 `id/url/rev`，0.4 新增**可选** `isolation`
  （`protocol.ts:84-85`），不声明即走默认非隔离路径。
- **CLI / 就绪行 / 鉴权 / 停止不变**：六个 launcher 旗标同名同义（`apps/cli/src/args.ts:168-173`），
  解析仍止于首个未知 token（`--patch` 须在前）；`link:`/`file:` 仍须绝对路径（`install-spec.ts:75,78`）；
  `--dump-config` 仍只写 stdout（`dump-config.ts:41`）。就绪行文案仍是 `dsh web: <url>?token=...`
  （0.4 改为事件组装：`web-app/src/index.ts:231-234` + `authentication-token/src/index.ts:200-201` 注册 label），
  `token` 参数名、`dsh-auth-` cookie 前缀、303+`set-cookie`→重取 `./`、SIGTERM 退出 0 都不变
  （`browser-auth.ts` 迁到 `host/authentication-token`，`profile-boot.ts:316-319`），检测正则无需改动。
- **Host 失败文案不变**：`skipping profile bundle`（`profile.ts:103`）、`<id> (<name>): failed to import`
  （`app-boot/src/index.ts:1210-1211,1261-1264`）、`N entry/entries did not activate`（`:1251-1252`）、
  `invalid plugin`（`vendor/cordis/src/registry.ts:319`）、`disabled expression failed`（`:1202`）逐字相同；
  barrel 必须 `export { default }`（`vendor/loader/src/index.ts:230-237`）约束保留。
- **浏览器端 boot 审计文案分裂（已覆盖）**：0.4 只对**必需** entry 失败 throw
  `web boot: N required entry/entries did not activate`，非必需失败降级为 warn
  `web boot: warning: N entry/entries did not activate`（`client/web/src/boot-client.ts:120-128`）。
  现有 `\bentr(?:y|ies) did not activate\b` 模式对两种形态都命中，已补四种写法的回归用例。
- **Host 工具契约不变**：`ToolDefinition.output` 必填与 lossless-JSON 返回契约在 0.2 已存在，
  0.4 只是把类型迁到 `core/tools/src/contracts.ts:18-26,57-68`、校验抽到 `entries.ts:40-48`（错误文案不变），
  新增可选 `guidance`/`timeoutMs`。`inject=['tools']` 与 `ctx.tools.register(...)` 路径照旧，Host 插件无需改动。

## 五个命令

```bash
pnpm platform:install   # 安装运行时 + 创建 profile + link 装入 14 个包 + 装 exporter + 落盘组合树
pnpm platform:start     # 后台启动，打印可访问 URL（含 token）
pnpm platform:stop      # SIGTERM 停止并有界等待端口释放
pnpm platform:smoke     # 真实 HTTP + 日志断言，输出 PASS/FAIL 与脱敏报告
pnpm platform:nav -- --evidence <真机快照 JSON>   # 一级导航生命周期断言（见下）
```

`platform:smoke` 只证明「装上了、起来了、工具注册了」，证明不了「导航里出现了两个一级入口、
点进去是真实页面、停用后自动撤收」。后者由 `platform/nav-lifecycle.mjs` 判定。

脚本是纯 Node ESM，路径一律 `node:path` 解析、子进程一律 `shell: false`，
Windows Git Bash 与 PowerShell 行为一致。

## 环境变量

| 变量 | 作用 | 缺省 |
| --- | --- | --- |
| `DSH_HOME` | 平台数据根（profile / 日志 / 状态） | `<repo>/.dsh-home` |
| `DSH_PORT` | 监听端口，1~65535 | `3080` |
| `DSH_SOURCE_DIR` | 指向**本地只读 DSH 源码**，走开发模式 | 未设置 |
| `DSH_BIN` | 直接指定 dsh 可执行文件，优先级高于 `DSH_SOURCE_DIR` | 未设置 |
| `NPM_CLI_JS` | 自定义 npm 的 `bin/npm-cli.js` 路径 | 自动探测 |

三种运行模式：

- **npm 模式（默认）**：在 `platform/.runtime/` 内**先写自己的 `package.json`**（避免 npm 向上找到
  仓库根、污染根 manifest 与 lockfile），再 `npm install --save-exact @deepseek-ai/dsh@0.4.0-rc.2`，
  用 `node <runtime>/node_modules/@deepseek-ai/dsh/lib/bin.js` 调用（0.4.0-rc.2 的 `bin.dsh` 仍是 `lib/bin.js`）。
- **源码模式**：`DSH_SOURCE_DIR=<本地 DSH 仓库>` → 在该目录执行
  `node --import tsx/esm apps/cli/src/bin.ts <args>`（等价于上游根 script `pnpm dsh`）。
  只读引用，**不复制任何 DSH 文件进本仓库**；该目录必须自行 checkout 到 `dsh-v0.4.0-rc.2`，
  本层不改写、不切换别人的工作树。
- **bin 模式**：`DSH_BIN=<可执行文件>` 直接调用。

## profile 与装载机制

1. `dsh --profile ontology-harness --from-default-profile web --dump-config` 从随附 web 模板创建 profile
   （已存在则保留，不覆盖已装插件）。
2. 对 `linkedPackages` 的 14 个包各执行 `dsh plugin --profile ontology-harness add link:<绝对路径>`
   （D1：组合包 / contracts / client-kit / ontology-modeling / ui-ontology；D2：组合包 / knowledge-base / ui-knowledge；
   D3：组合包 / skill-management / ui-skill；D5：组合包 / plugin-extension / ui-plugin）。
   上游把参数原样转发给 profile 目录里的 pnpm；`install-spec` 只接受**绝对路径**的 `link:`/`file:`，
   相对路径与 `workspace:*` 会被拒。`link:` 的 symlink realpath 落回本仓库 `node_modules`，
   包间 `workspace:*` 互依仍可解析——这是官方开发态安装方式。
3. 四个组合包名进入 `dsh.profile.bundles`；真实挂载来自各自 `cordis.patch.yml` 的两条 insert 行
   （D1：`ontology-modeling` / `ui-ontology`；D2：`knowledge-base` / `ui-knowledge`；
   D3：`skill-management` / `ui-skill`；D5：`plugin-extension` / `ui-plugin`），共八行。
   上游 `dsh.bundle` **只读 `patch`**，`id`/`plugins` 是本项目台账；`dsh.plugin` 字段在上游根本不存在。
4. 追加安装 `@deepseek-ai/cordis-plugin-logger-console@1.3.0`。它不带 `dsh.bundle`，
   上游按普通依赖装入（会打印 `installed as a plain dependency, not a profile layer`，属预期）。
5. `dsh --profile ontology-harness --dump-config --patch platform/cordis.observability.yml`
   落盘 `.dsh-home/logs/dump-config.yml`。

### 可观测性覆盖层

`web` 模板**不含 cordis logger exporter**，而 `vendor/cordis/src/logger.ts:152-155` 按 exporter 阈值过滤，
没有 exporter 时 `ctx.logger.info` 会被静默丢弃——Host 插件的 `ontology_*` / `kb_*` 注册回执因此不可验证。
`platform/cordis.observability.yml` 用官方 `--patch` 机制补上 console exporter，
`levels.default=2` 即 cordis `~4.3.0` 的 INFO（导出 error/warn/info，抑制 debug）。
**旧值 `1` 在 0.4 附带的 cordis 里是 WARN，会滤掉全部 info 回执**，这是本次升级必须改的一处。
该覆盖层**只属于平台基座**，不进业务组合包，也不改 DSH 核心。

`--patch` 是 launcher 旗标：上游 `apps/cli/src/args.ts` 的解析在**第一个未知 token 处停止**，
其后全部转发给被启动的 app。因此 `webStartArgs` 必须把 `--patch` 排在 `--no-open`/`--port` **之前**，
否则 app 会报 `error: unknown option '--patch'`。

**前置**：`link:` 指向包的 `dist/`（Host）与 `lib/client.js`（Client），所以安装前先 `pnpm -r build`
（根 `pnpm build` 也会构建四个 Client 浏览器产物）。

## 启动 / 停止 / 健康检查

- 启动前探测端口，被占用则**非零退出并明确提示**，不静默换端口。
- 就绪判据是 stdout 出现 `dsh web: <url>?token=...` 行；超时未出现则杀子进程并非零退出。
- 日志落 `.dsh-home/logs/web-stdout.log` / `web-stderr.log`（每次启动截断，便于 smoke 只断言本次运行）。
- 状态文件 `.dsh-home/runtime-state.json` 记 `pid/port/url/mode/startedAt`。
- **token 是本地会话凭据**：按工单要求打印到控制台供访问，但**不写入状态文件、不写入证据**
  （`lib/redact.mjs` 统一脱敏，smoke 报告落盘前抹掉 token）。
- 上游**无 stop 子命令、无 pid 文件、无 HTTP 健康端点**，停止由本层管理：
  读 pid → SIGTERM（上游视为正常停止）→ 等待退出 → **有界等待端口释放**（默认 10s / 250ms 轮询）；
  陈旧 pid 与重复停止均幂等处理。进程退出后监听套接字可能短暂仍被占用，立即探测会把正常停止误判成失败。

`platform:smoke` 的断言（不依赖浏览器）：

| 断言 | 依据 |
| --- | --- |
| `http-index` | `GET /?token=...` → 303 + `set-cookie` → 带 cookie 重取 `./` 得 200 HTML |
| `client-composed` | 页面内嵌 `globalThis["__DSH_BOOT__"]` 启动图含全部四个 Client 包（`ui-ontology` / `ui-knowledge` / `ui-skill` / `ui-plugin`） |
| `client-bundle` | 四个 Client 入口各自的 combo 地址都可取回，且含 `__ModuleLoader__` / 对应包名 / `loader.load(`；任一失败即整体失败 |
| `no-skipped-bundles` | stderr 无 `dsh: skipping profile bundle "..."` |
| `no-plugin-errors` | 日志无 `failed to import` / `N entry did not activate` / `invalid plugin` / `disabled expression failed` / `is incompatible with dsh`，也无同时含 plugin 与 error/failed 的行 |
| `host-tools` | 日志含全部 40 个工具名（7 个 `ontology_*` + 16 个 `kb_*` + 9 个 `skill_*` + 8 个 `plugin_*`，插件 apply 内 `ctx.logger.info` 输出，经覆盖层的 console exporter 落 stdout） |
| `skill-provider` | 日志含 `registered skill provider: ontology-harness-skills` 回执。工具齐备**不代表** `ctx.skills` 供料成功：`inject` 少了 `'skills'` 时 provider 注册会静默失效，故单列一项 |
| `cordis-rows` | 组合树含 `ontology-modeling` / `ui-ontology` / `knowledge-base` / `ui-knowledge` / `skill-management` / `ui-skill` / `plugin-extension` / `ui-plugin` 八行 |

## 故障排查

| 现象 | 排查路径 |
| --- | --- |
| `Node ... 不受支持` | 运行时要求 `^24.22.3 || >=26.13.1`：装 Node 24.22.3+ 或 26.13.1+（Node 22/23/25 都不在范围内）。可用 `nvm install 24.22.3` 后在该 shell 里执行平台命令，或把便携版 Node 目录临时前置到 `PATH`；**不要为了跑通而放宽 `lib/env.mjs` 的门禁** |
| `未安装 DSH 运行时` | 先 `pnpm platform:install`；或设 `DSH_SOURCE_DIR` 走本地源码（须自行 checkout 到 `dsh-v0.4.0-rc.2`） |
| `未找到 npm-cli.js` | 设 `NPM_CLI_JS` 指向 npm 的 `bin/npm-cli.js` |
| 安装失败（网络 / 原生依赖） | 记录实际命令与错误，改用 `DSH_SOURCE_DIR` 本地源码模式；**不得伪造通过** |
| `端口 ... 已被占用` | 释放端口或设 `DSH_PORT`；脚本不会自动换端口 |
| `等待就绪超时` | 看 `web-stderr.log`；常见是 profile 缺 web 模板或插件装载失败 |
| `skipping profile bundle` | 看 reason：多为版本/peer 不满足或包未装进 profile |
| `is incompatible with dsh` | 上游版本兼容告警（0.2/0.4 同文案）：核对插件 peer/`engines.dsh` 与运行时版本；**不要用 `dsh plugin allow-version` 豁免掩盖**，应修 manifest 或换运行时版本 |
| `client-composed` FAIL | 检查 Client 包 `dsh.client.platform=web` 是否缺失（上游必填），以及四个 Client 包是否都已 link 装入 |
| `client-bundle` FAIL | 检查 `exports["./client"].default` 与 `lib/client.js` 是否已构建（四个 Client 包都要） |
| `http-index` 401 | 上游是 cookie 鉴权：`?token=` 只铸 cookie 并 303，`fetch` 默认跟随重定向会丢掉 `Set-Cookie`，必须 `redirect:'manual'` 两步握手 |
| `failed to import` / `entry did not activate` | 包根 barrel 缺 `export { default }`：`export *` 不转 default，`unwrapExports` 拿到命名空间对象后 `registry.plugin` 抛 `invalid plugin`，entry 无 fiber |
| `unknown option '--patch'` | `--patch` 被排到了 app 参数之后，见上文 launcher 旗标顺序 |
| `host-tools` FAIL | 先确认覆盖层已叠加（组合树含 `logger-console` 行）且 `levels.default=2`（0.4 的 INFO）；再检查 Host 是否声明 `inject=['tools']`，缺 `ctx.tools` 会显式抛错而非静默跳过 |
| `cordis-rows` FAIL | 检查四个组合包 `cordis.patch.yml` 各两条 insert 行与 profile 的 `dsh.profile.bundles` |
| `nav-present` FAIL | 入口没出现：先看 `client-composed` / `client-bundle`，再确认浏览器 ctx 拿到了 `slots`/`layout` seam（Node 台账 ctx 没有这些 seam，插件会只走 `ctx.provide` 不做界面注册） |
| `nav-absent` FAIL（原有行丢失） | 疑似把导航列整体替换了。一级入口只能经 `ctx.slots.inject('sidebar.panellist', …)` 追加，不得改写壳层导航 DOM |
| `nav-selection` FAIL | 选中态由壳层给出：整列只应有一行 `aria-current=page`。自己给按钮加选中样式会造成两行同时选中 |
| `panel-content` FAIL | 整页要用与 panellist 行**同一个 id** 作为 `key` 注册进 `main` 槽；`hash` 不符说明深链没接上 |
| `nav-revoked` FAIL | 撤收靠 `ctx.effect` 的 disposer 链：`ui.dispose()` → `remote.$mount` 的 unmount。若正选中该面板，壳层 `retainMainPanels` 会把 `activePanelId` 复位为 null |
| `nav-lifecycle-stages` FAIL | 少采了阶段。补采，不要删断言或改台账凑通过 |

## 一级导航生命周期验收

`platform/nav-lifecycle.mjs` 对**真机采集的快照**逐阶段判定，自身不开浏览器、不构造 DOM、
不生成快照。采集在自测步用真实浏览器完成，脚本只负责判定与落盘。

```bash
pnpm platform:nav -- --evidence artifacts/output/evidence/nav-snapshots.json \
  --report artifacts/output/evidence/nav-lifecycle-report.json
```

退出码 0 = 全部通过；1 = 有失败项或缺证据。报告经 `redactEvidence` 脱敏（抹掉 `?token=`）。

### 台账（`runtime-version.json`）

| 字段 | 含义 |
| --- | --- |
| `builtinNavIds` | DSH 自带的 panellist 行 `plugins` / `schedules`，撤收后必须仍在 |
| `expectedNavEntries` | 四行的 id / 中文标签 / order / 归属包，安装启用后逐行核对 |
| `navPanels` | 每个域的 `panelId` / `ownIds` / 首个二级屏 `screenId` / `hashPrefix` / 布局分区 / 菜单叶子数 |

order 分配：`plugins=0`、`schedules=10`（上游既有）、`ontology=30`、`knowledge=40`（本项目）。
留出 10 的间隔供后续 D3/D4/D5 插入，不改上游既有 order。D5 的 `menu-plugin` / `PLUGIN_PANEL_ORDER=60` 已在 `ui-plugin` 声明，页内导航接线与真实 DSH 装载留给 Slice 8，本台账暂不扩展 `expectedNavEntries` / `navPanels`。
「新会话」是壳层硬编码按钮、「工作区」是 `sidebar.workspaces` 单例槽，两者都不是 panellist 行，
因此落进快照的 `shellFixtures` 布尔位单独校验，不混进 `panelRows`。

### 六个阶段与 11 条断言

每个域各采一份，缺任一阶段即判失败——**没采到不等于通过**。

| 阶段 | 采集时机 | 断言 |
| --- | --- | --- |
| `beforeInstall` | 装本项目插件之前 | 我方入口缺席，且原有两行 + 新会话/工作区完好 |
| `afterEnable` | 安装并启用后 | 四行齐备、标签与 order 与台账一致；控制台/网络无关键错误 |
| `selected` | 点击一级入口 | 整列唯一 `aria-current=page` 且正是该行、`activePanelId` 一致；整页二级屏、子导航选中态、布局分区、hash 深链一致；控制台/网络无关键错误 |
| `directAccess` | 带 hash 重新加载页面（刷新直达） | 与 `selected` 同一套断言，证明不是只有点击路径能用 |
| `afterDisable` | 停用/卸载后 | 我方入口与整页贡献撤收、原有导航完好、选中态回落会话页（`activePanelId=null`）；控制台/网络无关键错误 |
| `afterReenable` | 再次启用 | 四行重新齐备（证明可反复装卸，不是一次性副作用） |

快照形状：

```jsonc
{
  "ontology": {
    "beforeInstall": { "panelRows": [{ "id": "plugins", "label": "插件", "order": 0 }], "shellFixtures": { "newSession": true, "workspaces": true } },
    "selected": {
      "panelRows": [{ "id": "ontology", "label": "本体建模", "order": 30, "ariaCurrent": "page" }],
      "activePanelId": "ontology",
      "panel": { "panelId": "ontology", "screenId": "frmOntologyModelList",
                 "subnav": [{ "menuId": "menu-onto-model", "screenRef": "frmOntologyModelList", "ariaCurrent": "page" }],
                 "regions": ["toolbar", "grid", "pagination"] },
      "hash": "#/ontology/frmOntologyModelList",
      "console": [{ "level": "error", "text": "..." }],
      "network": [{ "url": "/api/...", "status": 200 }]
    }
  },
  "knowledge": { }
}
```

`panelRows` 取左侧主导航里 `sidebar.panellist` 投影出的行；`ariaCurrent` 取该行的 `aria-current`。
控制台只对 `error` / `warning` 级里的装载失败与未捕获异常判失败
（`failed to import`、`entry/entries did not activate`、`invalid plugin`、`is incompatible with dsh`、
`uncaught`、`TypeError`、`ReferenceError`），普通 log 不误判；网络任一 ≥400 判失败。

断言实现在 `platform/lib/nav-verify.mjs`，全部是纯函数，可单测；
`platform/tests/nav-verify.test.ts` 覆盖每条断言的通过与失败分支，
`platform/tests/nav-lifecycle.test.ts` 覆盖 CLI 的入参、取数失败、缺阶段、退出码与脱敏落盘。

## 数据与忽略项

`.dsh-home/`（profile / 日志 / 状态）与 `platform/.runtime/`（npm 隔离安装）均已 gitignore，
不入库、不含凭据。`platform/` 不是 workspace 包（`pnpm-workspace.yaml` 的 glob 是 `packages/*/*`）。

## 测试

```bash
pnpm test:platform          # 等价于 vitest run platform/tests
```

测试用注入式假 spawn / 假 fetch / 临时目录，不打真实网络、不启动真实 DSH：
覆盖就绪行解析（正常/噪声/超时/半行）、端口占用与释放等待决策、`link:` 绝对路径生成（含空格与 Windows 路径）、
`--patch` 旗标顺序、状态读写与陈旧 pid、token 脱敏、cookie 握手（铸出/未铸出/产物携带 cookie）、
smoke 每条断言的通过与失败分支、上游真实 `failed to import` stderr 的回归、启动图缺条目等。
本次升级新增：0.4 engines 边界（24.22.3 / 26.13.1 下限与 22/23/25 拒绝）、
D1+D2+D3+D5 十四包 link 清单与八条挂载行、40 个工具齐备、四个 Client 入口各自取产物与任一失败即整体失败、
`skill-provider` 回执缺失（工具齐备但 `ctx.skills` 供料静默失效）时仍判失败、
不兼容告警文案（`is incompatible with dsh`）的漏判回归、0.4 浏览器端 `web boot:` required/warning 四种写法、
覆盖层阈值按 cordis `~4.3.0` 的 INFO=2 放行 info。
Slice UI-G 新增：一级导航八组断言（齐备/缺席/选中态/整页内容/撤收/浏览器信号/生命周期）的通过与失败分支、
order 与中文标签逐项核对、原有导航行与壳层区块丢失的回归、缺阶段不得冒充通过、
CLI 的用法提示与取数失败、`--report` 覆盖与 token 脱敏。
命令入口的 `nodeVersion` 可注入（默认仍取真实 `process.version`），用例断言四个入口在低于下限的 Node 上
立即报错且不产生任何副作用——注入只为让用例与宿主 Node 无关，门禁本身不放宽。
真实 install/start/stop/smoke 属自测步执行并落证据。Slice 7（D5）只扩展装配台账与断言口径（组合包 / Client 包 / 挂载行 / `plugin_*` 工具），真实 DSH 运行时在当前胶囊 Node v22.23.5 下不可用，**未做真机装载验证**；D5 真实 `dsh-plugin-manager` 桥接与导航接线由 Slice 8 完成。
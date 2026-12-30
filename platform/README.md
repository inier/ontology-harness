# platform —— 可运行平台基座（Slice P）

本目录是「DSH Web 运行时 + 本项目组合包」的装配与启动层。交付目标是**能真正跑起来的平台**，
不是插件源码。所有 DSH 交互都走官方 CLI 机制，**不复制、不修改 DSH 源码或核心**（C-01）。

## 版本锁定

`runtime-version.json` 是唯一版本事实源：

| 项 | 值 |
| --- | --- |
| 运行时包 | `@deepseek-ai/dsh@0.2.1-alpha.4` |
| 上游 commit | `86a402200d` |
| Node | `^22.19.0 || >=24.0.0`（**Node 23 不受支持**，脚本启动即断言） |
| 默认端口 | `3080`（沿用上游 web 模板） |
| profile | `ontology-harness`（模板 `web`，含 `@deepseek-ai/dsh-web-app`） |
| 组合包 | `@ontology-harness/ontology-harness-bundle` |
| 可观测性 exporter | `@deepseek-ai/cordis-plugin-logger-console@1.0.5-alpha.2`（与上游 vendored cordis `4.0.5-alpha.2` 的 peer 区间一致） |

兼容性已核验：上游用 `semver.satisfies(..., { includePrerelease: true })` 判定，
本项目插件包的 optional peer `"*"` 与无 `engines` 的组合包都满足该预发布版本，版本不构成 skip 风险。

## 四个命令

```bash
pnpm platform:install   # 安装运行时 + 创建 profile + link 装入 4 个包 + 装 exporter + 落盘组合树
pnpm platform:start     # 后台启动，打印可访问 URL（含 token）
pnpm platform:stop      # SIGTERM 停止并有界等待端口释放
pnpm platform:smoke     # 真实 HTTP + 日志断言，输出 PASS/FAIL 与脱敏报告
```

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
  仓库根、污染根 manifest 与 lockfile），再 `npm install --save-exact @deepseek-ai/dsh@0.2.1-alpha.4`，
  用 `node <runtime>/node_modules/@deepseek-ai/dsh/lib/bin.js` 调用。
- **源码模式**：`DSH_SOURCE_DIR=<本地 DSH 仓库>` → 在该目录执行
  `node --import tsx/esm apps/cli/src/bin.ts <args>`（等价于上游根 script `pnpm dsh`）。
  只读引用，**不复制任何 DSH 文件进本仓库**。
- **bin 模式**：`DSH_BIN=<可执行文件>` 直接调用。

## profile 与装载机制

1. `dsh --profile ontology-harness --from-default-profile web --dump-config` 从随附 web 模板创建 profile
   （已存在则保留，不覆盖已装插件）。
2. 对组合包与三个依赖包各执行 `dsh plugin --profile ontology-harness add link:<绝对路径>`。
   上游把参数原样转发给 profile 目录里的 pnpm；`install-spec` 只接受**绝对路径**的 `link:`/`file:`，
   相对路径与 `workspace:*` 会被拒。`link:` 的 symlink realpath 落回本仓库 `node_modules`，
   包间 `workspace:*` 互依仍可解析——这是官方开发态安装方式。
3. 组合包名进入 `dsh.profile.bundles`；真实挂载来自组合包的 `cordis.patch.yml` 两条 insert 行
   （`ontology-modeling` / `ui-ontology`）。上游 `dsh.bundle` **只读 `patch`**，`id`/`plugins` 是本项目台账；
   `dsh.plugin` 字段在上游根本不存在。
4. 追加安装 `@deepseek-ai/cordis-plugin-logger-console@1.0.5-alpha.2`。它不带 `dsh.bundle`，
   上游按普通依赖装入（会打印 `installed as a plain dependency, not a profile layer`，属预期）。
5. `dsh --profile ontology-harness --dump-config --patch platform/cordis.observability.yml`
   落盘 `.dsh-home/logs/dump-config.yml`。

### 可观测性覆盖层

`web` 模板**不含 cordis logger exporter**，而 `vendor/cordis/src/logger.ts:155` 按 exporter 阈值过滤，
没有 exporter 时 `ctx.logger.info` 会被静默丢弃——Host 插件的 `ontology_*` 注册回执因此不可验证。
`platform/cordis.observability.yml` 用官方 `--patch` 机制补上 console exporter（`levels.default=1` 即 INFO，
抑制 debug）。该覆盖层**只属于平台基座**，不进业务组合包，也不改 DSH 核心。

`--patch` 是 launcher 旗标：上游 `apps/cli/src/args.ts` 的解析在**第一个未知 token 处停止**，
其后全部转发给被启动的 app。因此 `webStartArgs` 必须把 `--patch` 排在 `--no-open`/`--port` **之前**，
否则 app 会报 `error: unknown option '--patch'`。

**前置**：`link:` 指向包的 `dist/`（Host）与 `lib/client.js`（Client），所以安装前先 `pnpm -r build`。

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
| `client-composed` | 页面内嵌 `globalThis["__DSH_BOOT__"]` 启动图含 `@ontology-harness/ui-ontology` |
| `client-bundle` | 启动图给出的 combo 地址可取回，且含 `__ModuleLoader__` / 包名 / `loader.load(` |
| `no-skipped-bundles` | stderr 无 `dsh: skipping profile bundle "..."` |
| `no-plugin-errors` | 日志无 `failed to import` / `N entry did not activate` / `invalid plugin` / `disabled expression failed`，也无同时含 plugin 与 error/failed 的行 |
| `host-tools` | 日志含全部 7 个 `ontology_*` 工具名（插件 apply 内 `ctx.logger.info` 输出，经覆盖层的 console exporter 落 stdout） |
| `cordis-rows` | 组合树含 `ontology-modeling` 与 `ui-ontology` 两行 |

## 故障排查

| 现象 | 排查路径 |
| --- | --- |
| `Node ... 不受支持` | 换 Node 22.19+ 或 24+；Node 23 不在上游 engines 内 |
| `未安装 DSH 运行时` | 先 `pnpm platform:install`；或设 `DSH_SOURCE_DIR` 走本地源码 |
| `未找到 npm-cli.js` | 设 `NPM_CLI_JS` 指向 npm 的 `bin/npm-cli.js` |
| 安装失败（网络 / 原生依赖） | 记录实际命令与错误，改用 `DSH_SOURCE_DIR` 本地源码模式；**不得伪造通过** |
| `端口 ... 已被占用` | 释放端口或设 `DSH_PORT`；脚本不会自动换端口 |
| `等待就绪超时` | 看 `web-stderr.log`；常见是 profile 缺 web 模板或插件装载失败 |
| `skipping profile bundle` | 看 reason：多为版本/peer 不满足或包未装进 profile |
| `client-composed` FAIL | 检查 Client 包 `dsh.client.platform=web` 是否缺失（上游必填） |
| `client-bundle` FAIL | 检查 `exports["./client"].default` 与 `lib/client.js` 是否已构建 |
| `http-index` 401 | 上游是 cookie 鉴权：`?token=` 只铸 cookie 并 303，`fetch` 默认跟随重定向会丢掉 `Set-Cookie`，必须 `redirect:'manual'` 两步握手 |
| `failed to import` / `entry did not activate` | 包根 barrel 缺 `export { default }`：`export *` 不转 default，`unwrapExports` 拿到命名空间对象后 `registry.plugin` 抛 `invalid plugin`，entry 无 fiber |
| `unknown option '--patch'` | `--patch` 被排到了 app 参数之后，见上文 launcher 旗标顺序 |
| `host-tools` FAIL | 先确认覆盖层已叠加（组合树含 `logger-console` 行）；再检查 Host 是否声明 `inject=['tools']`，缺 `ctx.tools` 会显式抛错而非静默跳过 |
| `cordis-rows` FAIL | 检查 `cordis.patch.yml` 两条 insert 行与 profile 的 `dsh.profile.bundles` |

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
真实 install/start/stop/smoke 属自测步执行并落证据。
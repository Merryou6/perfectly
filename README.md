# Perfectly

多媒体贴吧社区系统依据《软件架构文档 V0.6》和《用户故事文档 V1.3》开发。后端使用 NestJS、Prisma 和 MySQL，接口见 [API V1](docs/api.md)。

后端覆盖账号、社区与成员、帖子与检索、评论与回复、媒体与云盘、AI 与人工审核、特殊帖子、好友通知、实时频道、社区装修与主题、自定义字段、事件回调、排行榜和平台统计。Taro H5 含用户端、社区管理端和平台管理端。真实 H5 的接口接入与实测范围见 [联调状态](docs/integration-status.md)；模拟模式仍可独立运行。

[访问 Perfectly](https://perfectly.imerryou.com/) · [API 健康检查](https://perfectly.imerryou.com/api/v1/health)

## 目录

```text
apps/server                 NestJS API 与 Prisma
apps/web                    Taro H5 客户端
packages/contracts          前后端共享接口类型
docs/api.md                 API 契约
docs/foundation.md          模块边界与三人联调约定
```

## 本地启动

推荐 Node.js 22 LTS，仓库已提供 `.nvmrc`。依赖安装和脚本执行统一使用 `pnpm`。

### Mac（Docker Desktop）

若未安装本地 MySQL，可以独立启动一个只监听本机的测试库：

```bash
cp .env.example .env  # 仅首次；已经自行配置 .env 时不要覆盖
docker run --name perfectly-local-mysql -p 127.0.0.1:3307:3306 \
  -e MYSQL_ALLOW_EMPTY_PASSWORD=yes -e MYSQL_DATABASE=perfectly -d mysql:8.4
docker exec perfectly-local-mysql mysqladmin ping --protocol=tcp -h 127.0.0.1 -uroot
pnpm install --frozen-lockfile
pnpm db:generate
pnpm --filter @perfectly/server db:deploy
pnpm db:seed
pnpm dev
```

MySQL 首次初始化需要等待；若 ping 尚未返回 `mysqld is alive`，等几秒再试。已有该容器时用 `docker start perfectly-local-mysql`，不需要重复创建或重复写入演示数据。使用录音或视频须在运行后端的电脑安装 FFmpeg（Mac 可用 `brew install ffmpeg`）。

### Bash 环境

`scripts/start-local-mysql.sh` 默认从 `/usr/local/mysql` 启动 MySQL，使用仓库内隔离的数据目录和 `3307` 端口。适用于已经安装对应 MySQL 的 Linux、macOS 或 WSL 环境。

```bash
pnpm install
cp .env.example .env
./scripts/start-local-mysql.sh
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm dev
```

### Windows PowerShell

Windows 环境不能直接使用 `scripts/start-local-mysql.sh`，因为该脚本依赖 Unix 路径和进程管理命令。推荐使用 Docker Desktop 启动 MySQL 8.4；开始前先确认 Docker Desktop 已经运行。

第一次启动时，在项目根目录执行：

```powershell
pnpm install
Copy-Item .env.example .env
docker run --name perfectly-mysql `
  -e MYSQL_ALLOW_EMPTY_PASSWORD=yes `
  -e MYSQL_DATABASE=perfectly `
  -p 127.0.0.1:3307:3306 `
  -d mysql:8.4
```

`Copy-Item .env.example .env` 不能省略。Prisma 从项目根目录的 `.env` 读取 `DATABASE_URL`；缺少该文件时，`pnpm db:generate`、`pnpm db:migrate` 和 `pnpm db:seed` 都会因为无法解析数据库连接而失败。`.env` 已被 `.gitignore` 排除，不会提交到仓库。

等待 MySQL 完成初始化。下面的命令返回 `mysqld is alive` 后，再生成 Prisma 客户端、执行迁移并写入演示数据：

```powershell
docker exec perfectly-mysql mysqladmin ping -uroot
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm dev
```

`pnpm dev` 会并行启动 NestJS API 和 Taro H5。若只需要其中一个服务，可以分别运行 `pnpm dev:server` 或 `pnpm dev:web`。

音视频处理使用 `ffmpeg.exe` 和 `ffprobe.exe`。如果启动终端里的 `Get-Command ffmpeg,ffprobe` 查不到它们，在根目录的 `.env` 中设置 `FFMPEG_PATH` 和 `FFPROBE_PATH`，分别填两个可执行文件的绝对路径，再重启后端。

后续重新启动已经创建的数据库容器时，不需要再次执行 `docker run`：

```powershell
docker start perfectly-mysql
pnpm dev
```

拉取包含数据库迁移的更新后，在启动开发服务前，等 `mysqladmin ping` 返回 `mysqld is alive`，再运行 `pnpm --filter @perfectly/server db:deploy` 和 `pnpm db:generate`。已有演示数据可继续使用。

默认地址：

- Web: `http://localhost:10086`
- API: `http://127.0.0.1:3000/api/v1`
- Health: `http://127.0.0.1:3000/api/v1/health`

真实 H5 开发服务器默认监听 `127.0.0.1`，可通过 `http://127.0.0.1:10086` 或 `http://localhost:10086` 访问。开发服务器将 `/api/v1` 请求和 `/ws/communities/` 下的频道连接转发给 NestJS，Webpack 热更新使用 `/ws`。频道连接会校验页面来源，`.env.example` 已允许这两个本机地址。需要从局域网访问时，在 `.env` 中将 `PERFECTLY_WEB_HOST` 设为实际网卡地址，并把页面的完整来源（协议、主机和端口）加入 `WEB_ORIGIN`，然后重启 H5 和 API。更换 H5 端口时也需更新 `WEB_ORIGIN`，多个来源以逗号分隔。

正式构建默认请求同源 `/api/v1`。跨设备语音需 HTTPS，跨网络还应配置并验证 TURN。前后端分域部署时，在构建前设置 `TARO_APP_API_BASE`，并在后端 `WEB_ORIGIN` 中填写允许的 Web 来源。

### 使用 Docker Compose（可选）

`docker compose up -d db` 默认只把 MySQL 暴露到 `127.0.0.1:3307`。使用前在本地 `.env` 中分别设置 `MYSQL_ROOT_PASSWORD`、`MYSQL_PASSWORD`，并将 `DATABASE_URL` 改为 `mysql://perfectly:<URL 编码后的 MYSQL_PASSWORD>@127.0.0.1:3307/perfectly`。可用 `MYSQL_PORT` 更改本机端口；不要与上面的独立测试容器同时占用 3307。如果已有 Compose 数据卷，修改变量不会更新已有 MySQL 密码。保留数据卷，先用原凭据进入 MySQL 轮换密码，再同步修改 `.env` 和应用连接串。

公网部署不要照搬本地演示配置：将数据库留在私有网络，不发布数据库端口，不导入演示账号，并单独配置生产数据库、JWT 和 TURN 密钥。只对外提供 HTTPS 站点和按需配置的 TURN 服务。

演示账号密码均为 `demo12345`：

- `demo`：城市漫游成员，可直接体验发帖
- `momo`：城市漫游管理员
- `admin`：平台管理员
- `newbie`：尚未加入社区，可用于体验加入流程

用`momo`进入「社区管理 → 社区装修」，可以从六套模板中选一套，仅更换外观、仅编排当前页或整套应用。组件库按基础、社区、内容、导航和扩展分为五类，共22种。页面支持局部配色、背景渐隐、手机排序和素材替换。保存草稿后成员仍看到原页面，确认发布后才切换整套配置。历史版本可比较，回滚会追加新版本。

在「主题 → 阅读与材质」调整「导航染色比例」。顶部栏和社区目录共用纯色底和1px分隔线，0%为平台底色，100%为当前主题主色，默认42%。文字与图标根据底色计算对比度。手机底栏沿用平台配色。

图片或视频的「素材来源」选「自定义」即可上传。图片接收完成、视频转码完成后填入当前设置。组件选用玻璃材质时，可调整底色不透明度与模糊半径。操作和复测见[装修验收记录](docs/community-decoration-verification.md#current-decoration)。

「社区管理 → 事件回调」提供18种事件、代码补全和执行日志。新脚本默认停用，管理员确认启用后由服务端QuickJS执行。模型只返回候选，缺少模型配置时仍可手工编辑。

从社区首页进入「社区云盘」。管理员为每个目录单独设置建目录权限。每社区配额为10GiB，公开时按实际大小计算。帖子、评论和频道引用文件UUID，移动和改名不影响引用。

### 从旧卡片升级

1. 暂停写入，使用`mysqldump --single-transaction --routines --triggers`备份MySQL，同时保留对应的上传目录。在空白副本中导入并检查帖子和文件引用。
2. 执行`pnpm --filter @perfectly/server db:deploy`和`pnpm db:generate`。已有库不重复初始化。目录迁移保留文件编号，同名项分配可用后缀并写入审计。
3. 先运行`pnpm --filter @perfectly/server exec tsx prisma/decoration-cutover.ts`检查清单，再在命令末尾加`--apply --retire`导入独立主题并清理已识别的旧页、草稿及版本。复查`skipped`和`retired`。旧规则在服务启动时归档，历史日志保留。
4. 验证成员页、管理预览、旧文件下载和发布回滚。需要整体恢复时保持停写，把备份导入空库，指向对应的上传副本，用升级前匹配的程序核验后切换连接。详见[联动验收记录](docs/community-joint-verification.md)。

## 后端扩展配置

- 音视频依赖本机 `ffmpeg` 和 `ffprobe`。可通过 `FFMPEG_PATH` 和 `FFPROBE_PATH` 指定可执行文件。文件默认写入仓库的 `.local/uploads`，将 `UPLOAD_DIR` 设为持久化目录可以覆盖该位置。启用弃稿清理前请读[媒体接收与临时上传保留](docs/upload-retention.md)；未配置时不自动删除弃稿。
- `AI_BASE_URL` 指向兼容 Chat Completions 的 API 基地址，通常以 `/v1` 结尾。用 `AI_API_KEY` 配置凭据，用 `AI_MODEL` 指定默认模型，或分别用 `AI_MODERATION_MODEL`、`AI_CARDS_MODEL`、`AI_HOOKS_MODEL` 覆盖。未配置时审核执行词库降级，AI 草稿生成返回服务不可用。兼容图片输入且允许发送审核媒体时，可设 `AI_VISION_ENABLED=true` 发送小图片或视频首帧。语音可配置 `AI_TRANSCRIPTION_MODEL`，服务需兼容 `/audio/transcriptions`，转写文本进入词库和 AI 审核。
- 装修生成、回调生成、内容审核和语音转写的单次模型请求均在60秒后超时。语音审核会先转写再审核，[Nginx部署示例](deploy/nginx.conf)为API留出130秒的上游读取时间。若同一请求包含多段需逐一转写的录音，部署时还需考虑累计耗时。
- 语音使用 WebRTC。通过 `WEBRTC_ICE_URLS` 提供逗号分隔的 STUN/TURN 地址。配置 TURN 时，API 的 `WEBRTC_TURN_SECRET` 与 coturn 的 `static-auth-secret` 使用同一个至少 32 字节的高熵密钥，并在 coturn 启用 `use-auth-secret`。账号在获准加入语音后短期签发，默认 900 秒；部署者可用 `WEBRTC_TURN_TTL_SECONDS` 设为 60–3600 秒。升级时移除旧的 `WEBRTC_TURN_USERNAME` / `WEBRTC_TURN_CREDENTIAL`；若未配置有效密钥，API 不返回 TURN，仅保留已配置的 STUN 和直连。密钥不要写入前端、仓库或日志。参见 [coturn 官方 TURN REST 文档](https://github.com/coturn/coturn/blob/master/README.turnserver)。反向代理需转发 `/ws` 的 WebSocket Upgrade 和 API 上传请求。
- 官方 H5 支持禁言成员旁听并关闭其发言能力。当前语音为端到端 WebRTC，TURN 只转发数据，不是具备发言授权的媒体服务。若上线要求在传输层强制「可听不可发」，应先部署具备服务端轨道授权的媒体服务；当前配置不作此保证。
- 生产构建后，可通过 `pnpm --filter @perfectly/server start` 启动后端。新环境先执行 `pnpm db:generate`，并使用 `pnpm --filter @perfectly/server db:deploy` 执行迁移。

## 前端模拟与验证

用户端、社区管理端和平台管理端的模拟演示、51 条故事回归索引、正式 H5 部署步骤和真实联调待办见[前端交付记录](docs/frontend-delivery.md)。

运行 `pnpm dev:web:mock`，打开 `http://localhost:10087`。页面显示“模拟模式”，可直接使用模拟账号浏览、加入社区、发帖和编辑装修。真实 H5 使用 `10086`，两种模式可以同时运行。如果之前的模拟服务仍占用 `10086`，先停止该进程，再重新启动开发服务。账号、角色、场景注入和数据重置方法见 [前端接口就绪表](docs/frontend-api-readiness.md)。

打开模拟帖子“城市漫游记录 25”可浏览评论、回复和上传评论图片，写入结果在当前标签页刷新后可读回。真实模式的评论和回复走真实接口。

用 `momo` 登录后，可从城市漫游进入“社区管理”，操作成员、分区、标签及审核。用 `admin` 登录后，可从首页进入“平台管理”，处理平台账号、社区和审核。这里描述的是模拟模式入口；使用真实模式登录后，可通过相同入口对有权限的数据操作。

`pnpm dev:web` 默认接真实 API。生产构建只使用真实传输。模拟会话与数据存在当前标签页，在真实模式下使用独立的登录存储。

登录页的「记住账号」只保存最近一次成功登录的用户名。「自动登录」同时勾选「记住账号」，浏览器重开后可以恢复会话。普通登录也会在当前浏览器会话内续期。手动退出会撤销当前会话，已记住的账号可继续用于下次填写。前后端分域部署时，`WEB_ORIGIN` 需要包含 H5 的实际来源，浏览器需要允许 API 的会话 Cookie。

安装依赖后，首次运行浏览器测试前执行：

```bash
pnpm --filter @perfectly/web exec playwright install chromium
```

Linux 环境缺少 Chromium 系统依赖时可以使用 `playwright install --with-deps chromium`。之后运行 `pnpm test:web` 执行传输与模拟业务的单元测试，运行 `pnpm test:web:e2e` 自动在 `10186` 端口启动模拟 H5 并执行浏览器测试。

### 已接入真实接口的新增前端行为

- 搜索支持关键词、分区、标签和日期；真实模式使用后端的 `tags`、`from`、`to` 参数。
- 发帖和编辑支持附件。先上传到社区，再将已处理的文件 ID 随帖提交。媒体审核与转码状态分开，未公开的附件不会被页面请求播放。
- 真实模式使用独立的 API 契约，不会用模拟响应冒充成功。包含语音、回调、主题、装修绑定的局部验收结果见[联调状态](docs/integration-status.md)。历史模拟格式见[前端模拟契约](docs/frontend-mock-contract.md)。

## 公网部署

[perfectly.imerryou.com](https://perfectly.imerryou.com/) 使用同源部署。宝塔 Nginx 负责 HTTPS，并按路径转发请求。

| 请求路径 | 服务器上的目标 |
| --- | --- |
| `/` 及前端资源 | 项目 Nginx（`127.0.0.1:13314`），提供 H5 静态文件 |
| `/api/v1/` 下的接口 | NestJS（`127.0.0.1:13310`） |
| `/ws/` 下的实时频道 | 同一 NestJS 服务，需转发 WebSocket Upgrade 请求 |

后端 `WEB_ORIGIN` 需包含 `https://perfectly.imerryou.com`，供 API 跨域配置和 WebSocket 来源校验使用。

### 构建与验证 H5

在仓库根目录执行以下命令（Bash 或 Zsh），显式指定同源路径。构建工具会读取根目录的 `.env`。如果把开发地址 `http://127.0.0.1:3000` 打进 JS，访客的浏览器就会向访客自己的电脑请求数据。

```bash
TARO_APP_API_BASE=/api/v1 pnpm --filter @perfectly/web build
```

将 `apps/web/dist/` 中的文件发布到项目 Nginx 的站点目录。打开网站，在浏览器开发者工具的「网络」面板中确认页面发出的 API 请求指向 `https://perfectly.imerryou.com/api/v1/`。单独访问健康检查接口只能验证后端和代理，无法确认前端包使用的地址。

## 仓库验证

按本地启动步骤安装依赖并准备 `.env`。只运行验证时，`.env.example` 中的占位连接串即可用于生成 Prisma 客户端。

```bash
pnpm db:generate
pnpm typecheck
pnpm test:web
pnpm build
pnpm test:web:e2e
```

需要单独构建时，可运行 `pnpm --filter @perfectly/web build` 或 `pnpm --filter @perfectly/server build`。

停止 Bash 环境中的本地数据库：

```bash
./scripts/stop-local-mysql.sh
```

停止 Windows Docker 数据库：

```powershell
docker stop perfectly-mysql
```

### H5 真实传输契约检查

先构建 H5，再执行 `pnpm --filter @perfectly/web test:e2e:live-contract`。这组浏览器测试以真实模式打开构建产物，拦截并验证 HTTP 请求，覆盖会话切换、发帖权限、媒体、搜索与评论；不启动数据库，不替代实际 API 联调。现有 Chromium 可通过 `PERFECTLY_E2E_EXECUTABLE` 指定。

### V1.3 实库回归

用独立的本机演示库（例如 `perfectly_test_release`，不要用生产库）启动 API。套件开始前会通过 API 健康检查确认：`NODE_ENV=test`、`PERFECTLY_DISPOSABLE_DB=yes`，且 `DATABASE_URL` 连接本机、数据库名称以 `perfectly_test_` 开头。还需把 `http://127.0.0.1:10187` 加入后端 `WEB_ORIGIN`。构建 H5，然后在另一个终端启动同源的本机验收页面：

```bash
pnpm --filter @perfectly/web build
node scripts/serve-local-release.cjs
```

验收代理默认从 `10187` 转发 API 与 WebSocket 到本机 `3000`，可用 `PERFECTLY_RELEASE_PORT` 和 `PERFECTLY_API_PORT` 指定端口。它只监听环回地址，不代替正式 HTTPS 反向代理。首次运行先按上文安装 Playwright Chromium，在新终端执行：

```bash
PERFECTLY_LIVE_DISPOSABLE=yes PERFECTLY_LIVE_BASE=http://127.0.0.1:10187 node scripts/verify-v1.3.cjs
```

需要单独复测 WebKit 时，给 `foundation-release.cjs` 设置 `PERFECTLY_BROWSER_ENGINE=webkit`；语音中继验收给 `channels-live.cjs` 设置 `PERFECTLY_FORCE_RELAY=1`，并先配置独立的 coturn 测试实例。普通本地演示不需要设置验收环境标记。

[51 条用户故事的验收索引](docs/v1.3-acceptance.md)列出用例以及生产环境仍需验证的边界。

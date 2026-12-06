# Perfectly

多媒体贴吧社区系统依据《软件架构文档 V0.6》和《用户故事文档 V1.3》开发。后端使用 NestJS、Prisma 和 MySQL，接口见 [API V1](docs/api.md)。

后端覆盖账号、社区与成员、帖子与检索、评论与评分、媒体与云盘、AI 与人工审核、特殊帖子、好友通知、实时频道、社区卡片与主题、自定义字段、事件回调、排行榜和平台统计。Taro H5 已有基础页面，扩展功能由前端按接口接入。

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
  -p 3307:3306 `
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

后续重新启动已经创建的数据库容器时，不需要再次执行 `docker run`：

```powershell
docker start perfectly-mysql
pnpm dev
```

默认地址：

- Web: `http://localhost:10086`
- API: `http://127.0.0.1:3000/api/v1`
- Health: `http://127.0.0.1:3000/api/v1/health`

H5 推荐通过 `http://localhost:10086` 访问。开发环境中的 `/api/v1` 请求会由 H5 开发服务器代理到 NestJS，因此通过 `localhost`、`127.0.0.1` 或 Taro 输出的本机地址访问时都能正常加载数据。生产环境部署时，需要把 `TARO_APP_API_BASE` 改为实际 API 地址，并在后端 `WEB_ORIGIN` 中填写允许访问的 Web 来源；多个来源以逗号分隔。

演示账号密码均为 `demo12345`：

- `demo`：城市漫游成员，可直接体验发帖
- `momo`：城市漫游管理员
- `admin`：平台管理员
- `newbie`：尚未加入社区，可用于体验加入流程

社区管理员可以从社区首页进入“管理卡片”。卡片支持主视觉、公告、数据统计和动作四种白名单组件，可增配布局、数据源和访问范围。草稿经过校验后才能发布。

## 后端扩展配置

- 视频依赖本机 `ffmpeg` 和 `ffprobe`。可通过 `FFMPEG_PATH` 和 `FFPROBE_PATH` 指定可执行文件。文件默认写入仓库的 `.local/uploads`，将 `UPLOAD_DIR` 设为持久化目录可以覆盖该位置。
- `AI_BASE_URL` 指向兼容 Chat Completions 的 API 基地址，通常以 `/v1` 结尾。用 `AI_API_KEY` 配置凭据，用 `AI_MODEL` 指定默认模型，或分别用 `AI_MODERATION_MODEL`、`AI_CARDS_MODEL`、`AI_HOOKS_MODEL` 覆盖。未配置时审核执行词库降级，AI 草稿生成返回服务不可用。兼容图片输入且允许发送审核媒体时，可设 `AI_VISION_ENABLED=true` 发送小图片或视频首帧。语音可配置 `AI_TRANSCRIPTION_MODEL`，服务需兼容 `/audio/transcriptions`，转写文本进入词库和 AI 审核。
- 语音使用 WebRTC。通过 `WEBRTC_ICE_URLS` 提供逗号分隔的 STUN/TURN 地址。需要 TURN 鉴权时设置 `WEBRTC_TURN_USERNAME` 和 `WEBRTC_TURN_CREDENTIAL`。反向代理需转发 `/ws` 的 WebSocket Upgrade 和 API 上传请求。
- 生产构建后，可通过 `pnpm --filter @perfectly/server start` 启动后端。新环境先执行 `pnpm db:generate`，并使用 `pnpm --filter @perfectly/server db:deploy` 执行迁移。

## 常用检查

```bash
pnpm typecheck
pnpm build
pnpm --filter @perfectly/web build
pnpm --filter @perfectly/server build
```

停止 Bash 环境中的本地数据库：

```bash
./scripts/stop-local-mysql.sh
```

停止 Windows Docker 数据库：

```powershell
docker stop perfectly-mysql
```

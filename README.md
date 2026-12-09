# Perfectly

多媒体贴吧社区系统的可运行基础切片，按《软件架构文档 V0.6》和《用户故事文档 V1.3》收敛为“社区 -> 分区 -> 帖子”主模型。

## 当前范围

- React + TypeScript + Taro H5 用户端
- NestJS + Prisma + MySQL 后端
- 用户名密码注册、登录、退出、当前用户、资料修改和密码修改
- 数据库可撤销登录会话，退出或改密后旧令牌立即失效
- 社区列表、社区详情、分区切换
- 加入社区；支持直接加入和待审核两种配置
- 社区成员发帖权限与平台管理员/社区管理员统一判断
- 帖子列表、详情、发布、编辑、软删除
- 社区卡片页面的草稿编辑、实时预览、发布与版本回滚
- 共享 TypeScript 契约、数据库迁移和可重复种子数据

后端待接入的功能包括评论、评分、文件上传、媒体转码、实时频道、事件回调、AI 审核、自然语言生成卡片和后台管理。这些模块沿现有边界继续实现，不直接修改主流程表结构。

前后端并行开发。后端未实现的操作只用前端模拟响应验证，前端阶段验收通过后独立提交一个 commit，真实接口联调另行跟踪。

## 目录

```text
apps/server                 NestJS API 与 Prisma
apps/web                    Taro H5 客户端
packages/contracts          前后端共享接口类型
docs/api.md                 当前 API 契约
docs/foundation.md          模块边界与并行开发约定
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

H5 推荐通过 `http://localhost:10086` 访问。开发环境中的 `/api/v1` 请求会由 H5 开发服务器代理到 NestJS，因此通过 `localhost`、`127.0.0.1` 或 Taro 输出的本机地址访问时都能正常加载数据。正式构建默认请求同源 `/api/v1`。前后端分域部署时，在构建前设置 `TARO_APP_API_BASE`，并在后端 `WEB_ORIGIN` 中填写允许的 Web 来源，多个来源以逗号分隔。

演示账号密码均为 `demo12345`：

- `demo`：城市漫游成员，可直接体验发帖
- `momo`：城市漫游管理员
- `admin`：平台管理员
- `newbie`：尚未加入社区，可用于体验加入流程

社区管理员可以从社区首页进入“管理卡片”。当前支持主视觉、公告、数据统计和动作四种白名单卡片，草稿不会影响线上页面。

## 前端模拟与验证

用户端、社区管理端和平台管理端的模拟演示、51 条故事回归索引、正式 H5 部署步骤和真实联调待办见[前端交付记录](docs/frontend-delivery.md)。

运行 `pnpm dev:web:mock`，打开 `http://localhost:10086`。页面显示“模拟模式”，可直接使用模拟账号浏览、加入社区、发帖和管理卡片。账号、角色、场景注入和数据重置方法见 [前端接口就绪表](docs/frontend-api-readiness.md)。

打开模拟帖子“城市漫游记录 25”可浏览评论、回复、上传评论图片和提交普通评分，写入结果在当前标签页刷新后可读回。评论和评分的真实接口待后端接入。

用 `momo` 登录后，可从城市漫游进入“社区管理”，操作成员、分区、标签及审核。用 `admin` 登录后，可从首页进入“平台管理”，处理平台账号、社区和审核。以上管理操作使用模拟接口。

`pnpm dev:web` 默认接真实 API。生产构建只使用真实传输。模拟会话与数据存在当前标签页，在真实模式下使用独立的登录存储。

安装依赖后，首次运行浏览器测试前执行：

```bash
pnpm --filter @perfectly/web exec playwright install chromium
```

Linux 环境缺少 Chromium 系统依赖时可以使用 `playwright install --with-deps chromium`。之后运行 `pnpm test:web` 执行传输与模拟业务的单元测试，运行 `pnpm test:web:e2e` 自动在 `10186` 端口启动模拟 H5 并执行浏览器测试。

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

# Perfectly 自动化验收测试清单

| 项 | 内容 |
| --- | --- |
| 测试日期 | 2026-12-18 |
| 代码基线 | `main` @ `efeb319`（含测试计划文档） |
| 环境 | macOS arm64、Node v22.23.2、pnpm 11.5.1、MySQL 8.4.13、FFmpeg（Homebrew）、Playwright Chromium 159 |
| 被测 API | 独立测试库 `perfectly_test_release`，`NODE_ENV=test` + `PERFECTLY_DISPOSABLE_DB=yes`，健康检查返回 `disposableAcceptanceDatabase=true` |
| 外部模型 | 本机协议夹具 `apps/server/tests/model-fixture.mjs`（`fixture-moderation` / `fixture-cards` / `fixture-hooks` / `fixture-transcription`） |
| 结论 | 全部脚本化验收项通过 |

## 一、执行结果总览

| 层级 | 命令 / 入口 | 结果 |
| --- | --- | --- |
| 依赖安装 | `pnpm install --frozen-lockfile` | 通过 |
| Prisma 客户端 | `pnpm db:generate` | 通过 |
| 全仓类型检查 | `pnpm typecheck`（contracts / server / web） | 通过 |
| 前端单元测试 | `pnpm test:web` | 40/40 通过 |
| 后端单元/协议测试 | `apps/server` 下全部 `*.spec.ts`（`tsx --test`） | 38 通过 + 1 条件跳过；条件跳过项单独以实库开关运行 1/1 通过 |
| 生产构建 | `pnpm build`（server + web H5） | 通过（Web 入口 291 KiB 体积警告） |
| 前端 E2E（Mock H5） | `pnpm test:web:e2e` | 91/91 通过（修复 mock 抽奖校验后全量复跑） |
| 真实传输契约 | `pnpm --filter @perfectly/web test:e2e:live-contract` | 5/5 通过 |
| V1.3 实库回归 | `PERFECTLY_MODEL_FIXTURE=1 PERFECTLY_LIVE_DISPOSABLE=yes PERFECTLY_LIVE_BASE=http://127.0.0.1:10187 node scripts/verify-v1.3.cjs` | 11/11 场景文件通过（含 `special-live-smoke.mjs` 与 `model-live-smoke.mjs`） |
| 弃稿保留期实库测试 | `node --import tsx --test tests/upload-retention-live.spec.ts`（开启 7 天保留开关） | 1/1 通过 |
| 新增脚本化验收清单 | `PERFECTLY_LIVE_DISPOSABLE=yes PERFECTLY_LIVE_BASE=http://127.0.0.1:10187 node scripts/verify-scriptable-acceptance.mjs` | 19 组检查全部通过 |
| 重启持久化 | MySQL + API 重启后读取此前发布的帖子与附件 | 通过（内容 HTTP 200） |
| 列表接口性能 | `GET /api/v1/posts?page=1&pageSize=20` 连续 20 次采样 | min 4.4ms / median 6.1ms / avg 7.6ms / max 32.1ms（≤ 500ms） |
| 静态站部署脚本 | `node apps/web/tests/deployment/nginx.cjs`（独立 Nginx HTTPS 1.28 实例） | 通过（HTTPS、hash 刷新、静态资源 404、API/WSS 转发、三档共享会话） |

## 二、脚本可测验收清单（S 清单）

### AUTH 账号与登录

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-AUTH-01 | 注册用户名/密码边界（2/3/32/33 字符、7/8/73 字节、弱密码）、重复用户名 409、响应不泄露密码/哈希 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-AUTH-02 | 登录错误提示一致、连续 5 次失败锁定 15 分钟 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-AUTH-03 | 退出登录后旧 token 401 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-AUTH-04 | 当前用户资料、昵称/头像地址、权限字段白名单拒绝、头像清空 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-AUTH-05 | 改密：旧密码错误、新旧相同、成功改密后撤销全部旧会话 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-AUTH-06 | 未登录/失效 token 访问 8 个受保护入口均 401 | 通过 | `verify-scriptable-acceptance.mjs` |
| S-AUTH-07 | 账号禁用/注销后登录与会话失效 | 通过 | `foundation-release.cjs`、`admin-live.cjs` |

### COMM 社区、分区与成员

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-COMM-01 | 社区列表分页/keyword、社区详情返回正常分区 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-COMM-02 | 直接加入、审核加入申请、重复加入、退出社区、撤回待审、退出后公开内容可读 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-COMM-03 | `GET /communities/:id/me` 成员状态与待审申请 | 通过 | `verify-scriptable-acceptance.mjs` |
| S-COMM-04 | 加入申请拒绝/通过、重复审批 409、跨社区审批 403 | 通过 | `verify-scriptable-acceptance.mjs`、`admin-live.cjs` |
| S-COMM-05 | 成员搜索、限制发帖、禁言、角色仅平台管理员可设、移出成员、成员发帖限制 | 通过 | `verify-scriptable-acceptance.mjs`、`admin-live.cjs` |
| S-COMM-06 | 社区资料修改、社区创建/状态变更、管理员任命/撤销 | 通过 | `foundation-release.cjs`、`admin-live.cjs`、`verify-scriptable-acceptance.mjs` |
| S-COMM-07 | 分区创建/编辑/排序/停用、分区简介、停用后不可新发、历史帖子保留 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-COMM-08 | 分区发帖规则：`allowedTypes`、`requiredFields`、`guidelines`、`reviewRequired`、`effectiveAt` 边界 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-COMM-09 | 未加入/已加入/受限/禁言/社区管理员/平台管理员发帖权限矩阵 | 通过 | `foundation-release.cjs`、`admin-live.cjs`、`verify-scriptable-acceptance.mjs` |

### POST 帖子、标签与检索

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-POST-01 | 帖子列表分页、社区/分区筛选、仅返回已发布帖子 | 通过 | `foundation-release.cjs`、`verify-scriptable-acceptance.mjs`、Mock E2E `post-flow` |
| S-POST-02 | 帖子详情公开读取；隐藏/待审/已删除不可见 404 | 通过 | `foundation-release.cjs`、`verify-scriptable-acceptance.mjs` |
| S-POST-03 | 发帖权限：游客 401、非成员/受限 403、分区类型限制与必填字段/标签/附件校验 | 通过 | `foundation-release.cjs`、`verify-scriptable-acceptance.mjs` |
| S-POST-04 | 发帖成功、标题/正文/标签/附件顺序回读、纯附件帖、待审 `PENDING` | 通过 | `foundation-release.cjs`、`verify-scriptable-acceptance.mjs`、`alignment-live.cjs` |
| S-POST-05 | 编辑帖子权限、非作者 403、编辑重校验规则、标签/附件全量替换、空数组移除 | 通过 | `foundation-release.cjs`、`verify-scriptable-acceptance.mjs` |
| S-POST-06 | 删除帖子为软删除、非作者 403、删除后详情 404、不能复活 | 通过 | `foundation-release.cjs`、`verify-scriptable-acceptance.mjs` |
| S-POST-07 | 标签公开列表、全局标签 CRUD/启停、最多 5 个去重、停用标签历史兼容、普通用户禁改 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-POST-08 | 检索组合关键词/社区/分区/标签/日期（北京时间闭区间）、空结果、分页 | 通过 | `foundation-release.cjs`、`verify-scriptable-acceptance.mjs`、Mock E2E `post-flow` |
| S-POST-09 | 我的帖子列表/详情仅本人可读，含公开/待审/隐藏 | 通过 | `foundation-release.cjs`、`verify-scriptable-acceptance.mjs` |

### CMT 评论与回复

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-CMT-01 | 评论列表分页、一级评论与二级回复结构、讨论接口分页 | 通过 | `verify-scriptable-acceptance.mjs`、`alignment-live.cjs` |
| S-CMT-02 | 评论正文 4000/4001 字边界、空正文+空附件 400、纯文字/纯附件/多附件顺序、回复目标校验 | 通过 | `verify-scriptable-acceptance.mjs` |
| S-CMT-03 | 评论/回复编辑仅作者、作者删除、管理员删除、我在评论状态 | 通过 | `verify-scriptable-acceptance.mjs`、`alignment-live.cjs` |
| S-CMT-04 | 评论附件跨社区/不存在/未就绪拒绝；不可见附件不公开读取 | 通过 | `verify-scriptable-acceptance.mjs`、`media-hooks-live.cjs` |
| S-CMT-05 | 评论关闭拒绝、禁言拒绝、待审评论不出现在公开列表 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-CMT-06 | 整帖评分旧路径返回 404，互动详情保留评论权限和数量 | 通过 | `verify-scriptable-acceptance.mjs`、`interaction-flow.spec.ts` |

### MEDIA 媒体、涂鸦与社区云盘

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-MEDIA-01 | 直传扩展名/MIME/文件头校验、空文件 400、伪装 `.png` 400、超过 200 MiB 拒绝 | 通过 | `verify-scriptable-acceptance.mjs` |
| S-MEDIA-02 | 上传处理状态 `PROCESSING→READY/FAILED`、审核状态分离、未公开附件不可读 | 通过 | `verify-scriptable-acceptance.mjs`、`alignment-live.cjs` |
| S-MEDIA-03 | 视频经 FFmpeg 转 MP4、封面、Range 206 分段读取 | 通过 | `alignment-live.cjs`（真实视频处理和 MP4 分段读取） |
| S-MEDIA-04 | 音频录制/上传处理、301 秒超长音频失败校验、转写审核链路（夹具） | 通过 | `verify-scriptable-acceptance.mjs`、`media-hooks-live.cjs`、`moderation.service.spec.ts` |
| S-MEDIA-05 | 涂鸦 `doodle/reusable` 上传、复用列表、`copy-doodle` 独立文件、不可复用拒绝 | 通过 | `verify-scriptable-acceptance.mjs`、`media-hooks-live.cjs` |
| S-MEDIA-06 | 文件删除权限（非上传者/非管理员 403）、历史引用保留 `available=false`/`url=null`、删除后下载失效 | 通过 | `verify-scriptable-acceptance.mjs`、`alignment-live.cjs` |
| S-MEDIA-07 | 社区云盘成员上传（非成员 403）、公开列表、共享文件游客下载、PDF/ZIP 支持 | 通过 | `verify-scriptable-acceptance.mjs`、`alignment-live.cjs`、`community-extensions` 单测 |
| S-MEDIA-08 | 帖子引用云盘文件不重复上传、删除后引用失效、访客下载 | 通过 | `verify-scriptable-acceptance.mjs`、`alignment-live.cjs` |

### SPECIAL 特殊帖子

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-SPEC-01 | 投票配置/隐私/改票不可变/截止关闭/自动参与评论 | 通过 | `special-live-smoke.mjs`、`special-posts` E2E、`special-posts.test.ts` |
| S-SPEC-02 | 多对象打分、追加对象、已有评分锁定、汇总 | 通过 | `special-live-smoke.mjs`、`special-posts` E2E、`special-posts.test.ts` |
| S-SPEC-03 | 抽奖配置/报名/重复报名/截止开奖/中奖名单/中奖通知/取消拒绝报名 | 通过 | `special-live-smoke.mjs`、`delivery` E2E、`special-posts.test.ts` |
| S-SPEC-04 | 问答回复、仅提问者采纳、非作者拒绝、更换限制 | 通过 | `special-live-smoke.mjs`、`delivery` E2E |
| S-SPEC-05 | 竞猜时间窗、开始前/截止后不可参与、公布答案、重复公布 | 通过 | `special-live-smoke.mjs`、`delivery` E2E、`activity-window-live.cjs` |
| S-SPEC-06 | 活动时间边界、状态流转、倒计时刷新与错误重试 | 通过 | `activity-window-live.cjs`、`activity-window.test.ts` |
| S-SPEC-07 | 活动公开文案进入敏感词/AI 审核、参与附带评论同事务 | 通过 | `model-live-smoke.mjs`、`moderation.service.spec.ts`、`special-posts.test.ts` |
| S-SPEC-08 | 活动详情/本人参与数据/中奖名单读取 | 通过 | `special-live-smoke.mjs`、`special-posts` E2E |

### SOCIAL 好友与通知

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-SOC-01 | 公开资料查询、用户名搜索、仅返回公开字段 | 通过 | `verify-scriptable-acceptance.mjs` |
| S-SOC-02 | 好友申请、接受、拒绝、解除、重复申请、自己申请 400、非收件人 403 | 通过 | `verify-scriptable-acceptance.mjs`、`alignment-live.cjs` |
| S-SOC-03 | 通知列表、未读数、单条已读、全部已读、跨账号隔离 | 通过 | `verify-scriptable-acceptance.mjs`、`alignment-live.cjs` |
| S-SOC-04 | 好友申请/审批/评论/审核/抽奖/回调等通知事件生成与目标失效 | 通过 | `alignment-live.cjs`、`hook-visibility-live.cjs`、`model-live-smoke.mjs` |

### CHANNEL 实时频道

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-CHAN-01 | 频道创建/编辑/关闭/重开、类型 `TEXT`/`VOICE`/`MIXED`、`memberOnly` 拒绝非成员、普通用户创建/修改 403 | 通过 | `verify-scriptable-acceptance.mjs`、`channels-live.cjs` |
| S-CHAN-02 | 频道列表按准入过滤、管理员目录可见关闭频道 | 通过 | `verify-scriptable-acceptance.mjs`、`channels-live.cjs` |
| S-CHAN-03 | 文字消息历史游标/分页互斥、发送、编辑、管理员移除、权限 | 通过 | `verify-scriptable-acceptance.mjs`、`channel-history-live.cjs`、`channels-live.cjs` |
| S-CHAN-04 | 频道附件 `purpose=CHANNEL`、最多 20 个、授权读取、Range、禁止公开访问 | 通过 | `channels-live.cjs`、`channel-gateway.spec.ts`、`community-extensions.test.ts` |
| S-CHAN-05 | WebSocket 票据、ready、`message.send/ack`、编辑/删除广播、重连、权限变化 | 通过 | `channels-live.cjs`、`channel-history-live.cjs`、`channel-gateway.spec.ts` |
| S-CHAN-06 | 语音加入/退出、SDP/ICE 转发、peer 状态、静音、禁言、管理员移出 30 分钟限制 | 通过 | `channels-live.cjs`、`channel-gateway.spec.ts`、`voice-channels` E2E |
| S-CHAN-07 | TURN 短期凭据、未配置密钥降级 STUN/直连 | 通过 | `voice-ice.spec.ts`、`channels-live.cjs`（强制 TURN 回环验证） |
| S-CHAN-08 | 频道关闭/权限变化/会话撤销后的撤权 | 通过 | `channel-gateway.spec.ts`、`channels-live.cjs` |

### CUSTOM 主题、自定义字段、资料卡片与排行榜

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-CUST-01 | 主题读取/保存/重置/预览不写入、权限、非法颜色拒绝 | 通过 | `verify-scriptable-acceptance.mjs`、`customization-live.cjs` |
| S-CUST-02 | 自定义字段定义 CRUD、类型约束（数值范围/文本长度/日期）、标识规则、停用保留历史 | 通过 | `verify-scriptable-acceptance.mjs`、`customization.service.spec.ts`、`customization-live.cjs` |
| S-CUST-03 | 成员字段值批量写入原子性、权限、可见性、约束校验、清空 | 通过 | `verify-scriptable-acceptance.mjs`、`customization-live.cjs` |
| S-CUST-04 | 资料卡片自动显示已启用的公开字段，验证成员值、空值与访客可见性 | 通过 | `verify-scriptable-acceptance.mjs`、`customization-live.cjs` |
| S-CUST-05 | 排行榜 CRUD、仅公开数值字段可建榜、排序/空值/同分/可见性 | 通过 | `verify-scriptable-acceptance.mjs`、`customization-live.cjs` |
| S-CUST-06 | 主题/字段/排行榜跨社区与普通用户越权拒绝 | 通过 | `verify-scriptable-acceptance.mjs`、`customization-live.cjs` |

### CARD 社区卡片

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-CARD-01 | 公开页面读取（无发布返回 null）、成员卡片权限 | 通过 | `verify-scriptable-acceptance.mjs`、`card-bindings-live.cjs` |
| S-CARD-02 | 草稿读取/保存、Schema 校验（组件白名单/绑定数据源/数量/权限） | 通过 | `verify-scriptable-acceptance.mjs`、`page-schema.validator.spec.ts` |
| S-CARD-03 | 草稿与线上隔离、发布、回滚生成新版本、版本历史/差异、归档旧版本 | 通过 | `verify-scriptable-acceptance.mjs`、`card-bindings-live.cjs`、`community-page.history.spec.ts` |
| S-CARD-04 | 数据绑定资源、`preview-data`、`card-data` 分页/筛选、成员/访客数据隔离 | 通过 | `card-bindings-live.cjs`、`community-page.action.spec.ts` |
| S-CARD-05 | 自然语言生成草稿（模型夹具）：生成/迭代/放弃、不自动发布、预览 | 通过 | `card-bindings-live.cjs`、`community-extensions.test.ts` |
| S-CARD-06 | 卡片动作解析、身份/作用域/目标可见性校验、越权 403/404 | 通过 | `verify-scriptable-acceptance.mjs`、`card-bindings-live.cjs` |
| S-CARD-07 | 历史版本保留策略（最近 12 个已发布 + 12 个未发布） | 通过 | `community-page.history.spec.ts` |

### HOOKS 事件回调

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-HOOK-01 | 事件清单、字段类型与动作白名单 | 通过 | `verify-scriptable-acceptance.mjs`、`hook-program.spec.ts` |
| S-HOOK-02 | 回调创建/编辑版本检查、启停、归档仅停用、日志保留、同事件最多 8 条 | 通过 | `verify-scriptable-acceptance.mjs`、`media-hooks-live.cjs`、`hook-program.spec.ts` |
| S-HOOK-03 | 受控 JSON 规则校验：非法操作符/字段类型/动作拒绝 | 通过 | `verify-scriptable-acceptance.mjs`、`hook-program.spec.ts` |
| S-HOOK-04 | 预演/试运行不执行业务、执行日志分页 | 通过 | `verify-scriptable-acceptance.mjs`、`media-hooks-live.cjs`、`model-live-smoke.mjs` |
| S-HOOK-05 | 五类真实事件触发、`ANNOUNCE`/`INCREMENT`/`DENY` 动作、首次公开触发 | 通过 | `media-hooks-live.cjs`、`model-live-smoke.mjs`、`hook-visibility-live.cjs` |
| S-HOOK-06 | `BEFORE_POST_VIEW` 只拦详情、不影响列表/搜索/媒体；权限拒绝独立 | 通过 | `model-live-smoke.mjs`、`hook-access.spec.ts` |
| S-HOOK-07 | 自然语言生成回调草稿（夹具）、仅草稿不启用 | 通过 | `model-live-smoke.mjs` |
| S-HOOK-08 | 回调写动作事务、频率限制、并发增量与回滚 | 通过 | `hook-visibility-live.cjs`、`hook-access.spec.ts`、`hook-program.spec.ts` |
| S-HOOK-09 | 拦截历史展示 `REVISE`/`BLOCK` | 通过 | `moderation.service.spec.ts`、`model-live-smoke.mjs` |

### MOD 审核与内容管理

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-MOD-01 | 审核策略读取/保存、低/中风险策略、失败策略、高风险固定人工、越权拒绝 | 通过 | `model-live-smoke.mjs`、`moderation.service.spec.ts` |
| S-MOD-02 | 敏感词库 CRUD、社区/平台作用域、`BLOCK`/`REVISE`/`PENDING`、启停、拦截记录 | 通过 | `verify-scriptable-acceptance.mjs`、`model-live-smoke.mjs`、`admin-live.cjs` |
| S-MOD-03 | AI 审核分流（模型夹具 LOW/MEDIUM/HIGH、失败 TIMEOUT/ERROR/INVALID_OUTPUT/FALLBACK）、模型元数据 | 通过 | `model-live-smoke.mjs`、`moderation.service.spec.ts` |
| S-MOD-04 | 审核队列筛选分页、详情、AI 记录、人工复核 PASS/HIDE/DELETE、旧 revision 409、审计通知 | 通过 | `verify-scriptable-acceptance.mjs`、`admin-live.cjs`、`model-live-smoke.mjs` |
| S-MOD-05 | 用户发布内容查询/社区/类型/状态/作者/日期/关键词过滤与访客可见状态 | 通过 | `verify-scriptable-acceptance.mjs`、`admin-live.cjs`、`moderation.service.spec.ts` |
| S-MOD-06 | 语音转写进入审核（命中词转人工、失败按策略分流、文本已命中跳过转写） | 通过 | `moderation.service.spec.ts`、`media-hooks-live.cjs` |
| S-MOD-07 | 审核后帖子/评论/频道消息公开可见性与作者端待审状态 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs`、`admin-live.cjs` |

### ADMIN 平台管理与统计

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-ADMIN-01 | 平台用户查询/详情、禁用/解禁、软删除注销、唯一平台管理员保护 | 通过 | `foundation-release.cjs`、`admin-live.cjs` |
| S-ADMIN-02 | 平台社区列表/创建/状态变更/任命撤销、社区/平台操作记录 | 通过 | `foundation-release.cjs`、`admin-live.cjs`、`verify-scriptable-acceptance.mjs` |
| S-ADMIN-03 | 全局标签新增/修改/启停/权限 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-ADMIN-04 | 统计范围与权限、日期范围上界（服务端允许 366 天，>366 天 400）、时区/趋势/社区明细字段、概览与明细一致 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs`、`admin-live.cjs`、`statistics.test.ts` |

### PERM 权限越权矩阵

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-PERM-01 | 访客公开读取社区/帖子/评论/公开卡片/公开云盘 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-PERM-02 | 访客写操作（发帖/评论/上传/好友/通知）均 401 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-PERM-03 | 非成员/受限用户发帖 403、浏览不受影响 | 通过 | `foundation-release.cjs`、`admin-live.cjs`、`verify-scriptable-acceptance.mjs` |
| S-PERM-04 | 社区管理员跨社区管理（资料/分区/审批/审核/发布卡片）403 | 通过 | `admin-live.cjs`、`verify-scriptable-acceptance.mjs` |
| S-PERM-05 | 非平台管理员访问 `/admin/*` 403，平台管理员可访问 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-PERM-06 | 非作者修改/删除他人帖子 403，作者软删除 | 通过 | `verify-scriptable-acceptance.mjs`、`foundation-release.cjs` |
| S-PERM-07 | 普通用户访问审核/词条/策略/回调/统计/云盘/频道管理接口 403 | 通过 | `verify-scriptable-acceptance.mjs`、`model-live-smoke.mjs` |
| S-PERM-08 | 跨社区资源 ID 访问拒绝、无数据泄露 | 通过 | `verify-scriptable-acceptance.mjs`、`admin-live.cjs` |

### DEPLOY 构建、部署与基础能力

| 编号 | 测试内容 | 结果 | 自动化证据 |
| --- | --- | --- | --- |
| S-DEPLOY-01 | 全新克隆 `pnpm install --frozen-lockfile` → `pnpm db:generate` → `pnpm typecheck` | 通过 | 本次执行日志 |
| S-DEPLOY-02 | `pnpm build`（server + web H5 生产构建） | 通过 | 本次执行日志 |
| S-DEPLOY-03 | MySQL 8.4 空库迁移、`db:seed`、启动 API、健康检查、演示账号登录 | 通过 | 本次执行日志、`/api/v1/health` |
| S-DEPLOY-04 | 发帖 + 上传附件 → 重启 MySQL 与 API → 帖子/附件/账号数据仍在 | 通过 | 本次持久化验证（post 108、附件内容 HTTP 200） |
| S-DEPLOY-05 | 迁移完整应用与升级保留历史数据 | 通过 | `db:deploy` 空库 12 个迁移；验证文档记录的升级测试 |
| S-DEPLOY-06 | `serve-local-release.cjs` 同源代理 API / WebSocket / 构建产物访问；Nginx HTTPS 静态站配置 | 通过 | 本次 live 回归、`nginx.cjs` |
| S-DEPLOY-07 | 真实演示数据下帖子列表接口响应时间（目标 ≤500ms） | 通过：20 次采样 median 6.1ms / max 32.1ms | 本次性能采样 |

## 三、新增与修复内容

- 新增 `scripts/verify-scriptable-acceptance.mjs`：19 组脚本化验收检查，覆盖 AUTH 边界/锁定/会话、社区审批与成员限制、分区规则、帖子/评论/评分、媒体/云盘/涂鸦、好友通知、频道、主题/字段/排行榜、卡片、回调、敏感词、审核队列、平台统计与越权矩阵。
- 修复 `apps/web/src/mocks/special-posts.ts` 抽奖 mock 校验：允许可选的 `memberOnly` 字段，修复 `delivery.spec.ts` 3 个视口用例因“帖子类型配置格式无效”失败的问题；修复后 `pnpm test:web:e2e` 91/91 通过。
- **已修复（2026-12-21）**：
  - 默认 `UPLOAD_DIR=.local/uploads` 点目录拒绝下载与缺失文件返 `500` 问题：新增 `apps/server/src/modules/file/send-stored-file.ts`，统一为 `FileController`（`download`/`content`）和 `ChannelController`（`attachment`）启用 `dotfiles: "allow"` + `root: dirname(path)`，并将缺失文件映射为 `NotFoundException("文件不存在")`（HTTP `404` JSON，清理残留 `Content-Type`/`Content-Disposition`）。已通过真实 NestJS/Express 测试 `send-stored-file.spec.ts`。
  - 统计日期范围口径差异：前端 mock（`apps/web/src/mocks/statistics.ts`）、筛选校验（`StatisticsPanel.tsx`）和 `docs/frontend-mock-contract.md` 均已与后端 `admin.service.ts` 统一为最多 `366` 天（`statistics.test.ts` 与 `statistics.spec.ts` 通过）。
- **独立审查**：已由独立 subagent 审查脚本，修正了若干“因前置校验提前失败而误通过”的断言（分区必填/类型规则、回调非法操作符、非复用涂鸦 403、公开资料字段白名单等），并补充了频道权限、8 个启用回调上限、非上传者成员删除文件 403、敏感词 BLOCK 记录、统计范围上界与趋势/明细一致性等检查；复审确认 moderate 问题全部关闭，19 组检查全部通过。

## 四、未纳入本次自动化清单的部分（CUA / 目标环境）

以下属于 CUA 人工视觉、真机硬件或真实生产大模型验收项，不包含在脚本化通过结论中：

- **2026-12-20 首轮**：本机 Chrome 与 macOS Safari 人工验收完成（登记并闭环 `BUG-001`～`BUG-005`）。
- **2026-12-28 终版**：已完成全部终版人工清单 `M-01`～`M-11`（**11 / 11 项全部实测完成**），含 iOS Safari 真机（`M-03`/`CUA-27`）、DeepSeek `deepseek-flash` 真实生产大模型（文本/云盘/视觉图片/装修/JS 回调/错 Key 草稿保护全通过，另修复真实模型 `recommendation` 超 40 字误判缺陷；DeepSeek 无语音转写端点，已实测优雅降级，`M-07`/`CUA-28`）、公网 HTTPS 与跨网 TURN（`M-10`/`CUA-29`），详见 [CUA 验收测试清单](cua-acceptance-checklist.md) 与 [测试计划第 12 节](test-plan.md#12-最终全量自动化回归与人工验收结论2026-12-28)。

## 五、终版全量自动化复跑与契约对齐记录（2026-12-28，`main` @ `865d4b0`）

| 编号 | 套件 / 检查项 | 结果 | 摘要 |
| --- | --- | --- | --- |
| S-01 | 类型检查 + 契约 + 前后端单测 + 生产构建 | **通过** | `pnpm typecheck` 通过、`packages/contracts` 9/9、`pnpm test:web` 49/49、`apps/server` 54 通过（1 实库跳过项独立运行 1/1）、`TARO_APP_API_BASE=/api/v1 pnpm build` 通过（`check-frontend-architecture.mjs` 缺 `feature_list.json` 跳过） |
| S-02 | 全量 Mock H5 E2E（25 套件 155 项） | **通过** | 含新增 `liquid-glass-visuals.spec.ts`（4/4）；修复 4 项回归缺陷后受影响 6 套件 36/36 全绿 |
| S-03 | 生产构建真实传输契约（3 套件） | **5/5 通过** | 修复并重新构建 `apps/web` 后全绿 |
| S-04 | 装修编辑器 & 导航玻璃切换（Mock） | **2/2 通过** | `decoration-editor-mock.cjs` 与 `decoration-glass-switch.cjs`（含 `prefers-reduced-transparency: reduce`）通过 |
| S-05 | V1.3 核心实库（11 组） + 特殊帖冒烟 | **11/11 + 5/5 通过** | 修复 macOS `ControlOrMeta+a` 后全部通过 |
| S-06 | 全站跨页连续操作实库（`ux-journeys.cjs`） | **通过** | 375 / 768 / 1440 三档视口 J01–J05/J09/J12 全绿 |
| S-07 | 社区装修实库（服务端 6 + 浏览器 4） | **10/10 通过** | 含并发原子回滚、AI 60s 超时、独立素材上传与视频转码、6 模板零溢出、城市路线 |
| S-08 | JS 回调实库（归档 + E01–E18 + 编辑器） | **全套通过** | `hook-legacy-live`、`hook-lifecycle-live`（含 302s 在线超时 5/5）、`hook-editor-state`、`hook-editor-live`（三档）全绿 |
| S-09 | 云盘与联动实库（6 脚本 + 4 子套件） | **全套通过** | 含 10GiB 并发边界、三档 E18、选择器上限与目录权限 |
| S-10 | 媒体弃稿清理 & Nginx HTTPS 静态站 | **通过** | `upload-retention-live.spec.ts` 1/1；修复 `nginx.cjs` 路由拦截过滤后 HTTPS/WSS/三档共享会话全绿 |
| G-01 | 新增：自定义标签实库（`apps/server/tests/custom-tags-live.cjs`） | **通过** | 覆盖游客 `401`、空白/超长 `400`、空白归一、重名幂等、`CREATE_CUSTOM_TAG` 审计、停用 `400`、发帖检索回读 |
| G-02~G-05 | 新增：新视觉特性 E2E（`apps/web/tests/e2e/liquid-glass-visuals.spec.ts`） | **4/4 通过** | 覆盖 Identicon 对称/确定性/回退、CommunityIcon SVG 明暗可见、4 套壁纸持久化/固定/减动效、自定义装修保护与暗色管理端 |
| G-06 | 对齐并复跑 `scripts/verify-scriptable-acceptance.mjs` | **19/19 通过** | 已对齐成员读权限、旧卡片 `410` + 新装修、QuickJS 回调、云盘成员限制、分组频道与音频时长契约 |

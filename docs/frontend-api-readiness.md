# 前端接口就绪表

路径以 `/api/v1` 为前缀。本表根据服务端控制器调用的应用服务及其数据读写逻辑核对。标记为“已实现”的操作均通过前端模拟响应验收，真实接口联调待安排。权限以服务端 `PermissionService` 和受保护路由的鉴权结果为准。

| 业务操作 | 方法与路径 | 请求 → 响应（`@perfectly/contracts`） | 权限 | 处理器状态与核对证据 | 验收数据与真实联调 |
|---|---|---|---|---|---|
| 注册 | `POST /auth/register` | `RegisterInput → AuthSession` | 公开 | 已实现，`AuthService.register` 创建账户和会话 | 模拟 · 待联调 |
| 登录 | `POST /auth/login` | `LoginInput → AuthSession` | 公开 | 已实现，校验密码及账号状态，可签发普通或持久浏览器会话 | 模拟、真实 H5 |
| 浏览器续期 | `POST /auth/refresh` | `BrowserSessionInput → AuthSession` | 对应会话 Cookie | 已实现，校验 Cookie、账号和会话，签发新的访问令牌 | 模拟、真实 H5 |
| 当前用户 | `GET /auth/me` | `— → User` | 已登录 | 已实现，`AuthService.getProfile` 查询有效用户，`JwtAuthGuard` 检查会话 | 模拟 · 待联调 |
| 退出 | `POST /auth/logout` | `BrowserSessionInput? → null` | Bearer 令牌或对应会话 Cookie | 已实现，撤销当前会话 | 模拟、真实 H5 |
| 基础资料兼容接口 | `PATCH /users/me` | `UpdateProfileInput → User` | 已登录 | `UserService.updateProfile` 支持昵称和历史头像地址 | 新编辑页走下列主页接口 |
| 公开主页、编辑、置顶 | `GET /users/:id/profile`、`GET/PATCH /users/me/profile`、`PATCH /users/me/profile/pin` | `PublicMemberProfile / OwnMemberProfile`；编辑提交 `EditMemberProfileInput` 和两张可选图片，置顶提交 `ProfilePinInput` | 访客可读公开资料，仅本人可读完整出生日期和保存 | `MemberProfileService` 校验生日和性别，账号 ID 只读，置顶校验帖子归属与公开状态 | 真实 H5、模拟 |
| 主页帖子与图片 | `GET /posts?authorId=:id`、`GET /users/profile-images/:id` | `PageResult<Post>`、图片字节 | 公开 | 查询作者公开帖子及活跃账号所用图片，头像地址沿用公开用户摘要 | 真实 H5、模拟 |
| 修改密码 | `PATCH /users/me/password` | `ChangePasswordInput → AuthSession` | 已登录 | 已实现，`AuthService.changePassword` 更新密码并撤销旧会话 | FE-02 新会话替换和旧令牌失效通过模拟验收 · 待联调 |
| 社区列表 | `GET /communities` | `PaginationQuery → PageResult<CommunitySummary>` | 公开 | 已实现，`CommunityService.list` 查询正常社区及计数 | 模拟 · 待联调 |
| 社区与分区 | `GET /communities/:id` | 路径 ID → `CommunityDetail` | 公开 | 已实现，`CommunityService.get` 查询正常社区与启用分区 | 模拟 · 待联调 |
| 社区公告 | `GET /communities/:id/announcements` | `PaginationQuery → PageResult<CommunityAnnouncement>` | 公开 | `HookService.announcements` 以 ID 倒序读取公告 | 模拟、真实 H5 |
| 社区内容审核查询 | `GET /moderation` | `ModerationQuery → PageResult<ModerationItem>` | 按社区管理权限限定范围 | `ModerationService.list`支持按`targetId`精确匹配编号，按`keyword`搜索标题、正文和文件名，可与状态、作者、分区及日期组合 | 模拟、隔离真实H5/API |
| 社区操作记录 | `GET /management/communities/:id/records` | `PaginationQuery → PageResult<ManagementRecord>` | 有该社区管理权限 | `CommunityManagementService`从操作时的记录读取目标摘要，历史记录缺少名称时保留编号，前端翻译操作名 | 模拟、隔离真实H5/API |
| 手动发布公告 | `POST /communities/:id/announcements` | `PublishCommunityAnnouncementInput → CommunityAnnouncement` | 社区所有者、已批准社区管理员或平台管理员，社区正常 | `HookService.publishAnnouncement` 按社区鉴权，重复请求复用公告，同事务写入操作记录 | 模拟、隔离真实 H5/API |
| 我的成员状态 | `GET /communities/:id/me` | 路径 ID → `CommunityViewerState` | 已登录 | 已实现，`CommunityService.getViewerState` 查询成员和待审申请 | 模拟 · 待联调 |
| 加入社区 | `POST /communities/:id/join` | `JoinCommunityInput → JoinCommunityResult` | 已登录 | 已实现，`CommunityService.join` 写成员或待审申请 | 模拟 · 待联调 |
| 退出社区 | `POST /communities/:id/leave` | `— → LeaveCommunityResult` | 已批准成员，所有者及社区管理员先移交职责 | 仅模拟，后端待实现。旧成员状态无退出能力字段 | 模拟 · 待后端 |
| 帖子列表 | `GET /posts` | `ListPostsQuery → PageResult<Post>` | 公开 | 已实现，`PostsService.list` 分页查询已发布帖子 | 模拟 · 待联调 |
| 帖子详情 | `GET /posts/:id` | 路径 ID → `Post` | 公开 | 已实现，`PostsService.get` 查询已发布帖子 | 模拟 · 待联调 |
| 发帖 | `POST /posts` | `CreatePostInput → Post` | 已登录且符合社区发帖规则 | 已实现，`PostsService.create` 检查社区、分区与权限后写帖 | 模拟 · 待联调 |
| 编辑帖子 | `PATCH /posts/:id` | `UpdatePostInput → Post` | 作者或有权管理员 | 已实现，`PostsService.update` 检查权限后更新 | 模拟 · 待联调 |
| 删除帖子 | `DELETE /posts/:id` | 路径 ID → `null` | 作者或有权管理员 | 已实现，`PostsService.remove` 软删除 | 模拟 · 待联调 |
| 线上卡片 | `GET /communities/:id/pages/:pageKey` | 路径参数 → `PublishedCommunityPage \| null` | 公开 | 已实现，`CommunityPageService.getPublished` 查询当前发布版本 | 模拟 · 待联调 |
| 卡片草稿 | `GET /communities/:id/pages/:pageKey/draft` | 路径参数 → `CommunityPageDraftState` | 社区或平台管理员 | 已实现，`CommunityPageService.getDraftState` 查询草稿、线上版本和历史 | 模拟 · 待联调 |
| 保存草稿 | `PUT /communities/:id/pages/:pageKey/draft` | `SavePageDraftInput → CommunityPageDraftState` | 社区或平台管理员 | 已实现，`CommunityPageService.saveDraft` 校验并写草稿 | 模拟 · 待联调 |
| 发布卡片 | `POST /communities/:id/pages/:pageKey/publish` | `PublishPageInput → CommunityPageDraftState` | 社区或平台管理员 | 已实现，`CommunityPageService.publish` 校验并生成发布版本 | 模拟 · 待联调 |
| 回滚卡片 | `POST /communities/:id/pages/:pageKey/rollback` | `RollbackPageInput → CommunityPageDraftState` | 社区或平台管理员 | 已实现，`CommunityPageService.rollback` 读取历史版本并生成新版本 | 模拟 · 待联调 |
| 文件上传配置、写入与读取 | `GET /files/upload-policy`、`POST /files`、`GET /files/:id`、`GET /files/:id/content` | `UploadPolicy / UploadResult / FileSummary / 媒体字节` | 上传需登录，读取按文件引用范围 | FE-04 仅模拟，后端待实现 | 模拟 · 待后端 |
| FE-04 历史模拟文件头像及附件 | `PATCH /users/me`、`POST /posts`、`PATCH /posts/:id` | `avatarFileId`、`PostAttachmentInput[]` | 本人文件或可保留的旧引用 | 模拟原协议。真实头像由主页编辑接口上传，真实附件见 API 文档 | 模拟 |
| 组合检索 | `GET /posts` | `ListPostsQuery → PageResult<Post>` | 公开 | 已有 `ListPostsDto` 只支持社区、分区和分页，关键词、日期与标签仅模拟 | 模拟 · 待后端 |
| 本人帖子和详情 | `GET /posts/mine`、`GET /posts/mine/:id` | `PaginationQuery → PageResult<Post>`、路径 ID → `Post` | 已登录，仅本人 | `PostsController` 无本人查询路由 | 模拟 · 待后端 |
| 标签选择与写入 | `GET /communities/:id/tags`、`POST /posts`、`PATCH /posts/:id` | `PostTagOptions`、`tagIds`、`Post.tags` | 标签公开，关联需发帖或编辑权限 | 未提供标签查询与关联处理 | 模拟 · 待后端 |
| 内容规则与审核反馈 | `GET /communities/:id`、`POST /posts`、`PATCH /posts/:id`、`DELETE /posts/:id` | `postingRules.requiresBody/reviewRequired`、`Post.status/locked` | 社区及帖子权限 | 基础版支持纯文字发布、编辑和软删除，分区规则与作者审核/锁定流程仅模拟 | 模拟 · 待后端 |
| 帖子互动状态 | `GET /posts/:id/interaction`，帖子列表与详情返回 `commentCount` | `PostInteractionState`、`PostInteractionSummary` | 评论数量与本人操作权限 | `InteractionController` 返回互动状态，真实 H5 将帖子响应中的 `commentCount` 转成 `interactionSummary` | 真实 · 已接入 |
| 评论与二级回复 | `GET/POST /posts/:id/comments`、`PATCH/DELETE /comments/:id` | `ListCommentsQuery → PageResult<Comment>`、`CreateCommentInput / UpdateCommentInput → CommentWriteResult` | 公开读取，写入按作者、禁言、帖子开关及管理作用域 | 无评论控制器或评论数据模型 | 模拟 · 待后端 |
| 同社区评论图片 | `GET /files/upload-policy?purpose=COMMENT`、`POST /files`、`GET /files/:id/content` | `UploadPolicy / UploadResult / 媒体字节`，上传表单含 `communityId` | 本人上传，公开引用可读，限制社区与就绪状态 | 文件服务及评论附件关系均待实现 | 模拟 · 待后端 |

FE-04 历史验收使用模拟文件策略、二进制存储和视频状态。真实文件流程以 API 文档和联调状态为准。未注册的模拟请求会直接报错。

可在模拟 H5 选择 `apps/web/tests/fixtures` 中的 PNG 和 WebM。上传后的实际字节保存在当前模拟会话标识对应的 IndexedDB 中，刷新后可以从帖子和头像读回。重置模拟数据时移除该标识下的上传内容。可对 `POST /files` 注入 `media: { processingError: "样本无法转码" }`、`media: { availability: "QUARANTINED" }` 或 `media: { contentError: 410 }` 复现失败。模拟只改变视频状态，浏览器解码原始上传文件并从中提取封面。

FE-03 的分区介绍、发帖说明、成员退出能力、移除来源、归档分区历史帖与公开列表过滤按 [API 约定](api.md) 模拟。现有社区分页、详情、成员查询、加入和帖子读写可单独联调。后端仍需补充这些可选字段和出入权限处理。

FE-05 可从首页的放大镜打开检索，从个人中心进入“我的帖子”。城市漫游的“随手分享”可直接发布，“路线推荐”要求正文，提交后可在本人详情中读到待审状态。账号 `demo` 的帖子 `1` 带有停用标签，帖子 `24` 已锁定，帖子 `52` 待审核。检索日期边界可用帖子 `1` 和 `2` 核对，两者分别创建于北京时间 11 月 23 日 23:59:59.999 和 11 月 24 日 00:00:00。已打开的旧模拟会话可重置后查看新增数据。

FE-06 可从“城市漫游记录 25”检查评论翻页、二级回复和评论图片。帖子 `22` 已关闭评论，`23` 的评论提交后待审。账号 `momo` 可管理城市漫游的评论。已有模拟会话可重置以加载这组初始场景。

早期FE-07的社区管理由 `/management/communities` 提供模拟响应。范围包括管理社区列表与资料、加入申请审批、成员限制与移除、分区及定时规则、标签与操作记录。当前`CommunityManagementController`已提供社区管理列表与资料、加入申请、成员、分区和操作记录接口。

FE-08 的平台账号查询、禁用、解禁、删除、社区创建、停用、启用、任命及平台记录使用 `/management/platform`。现有认证已检查账号状态和会话有效性，平台状态变更、会话撤销及社区任命接口待后端实现。

早期FE-09使用`/management/moderation`模拟审核。当前真实接口使用`/moderation`查询内容，使用`/communities/:id/moderation`读取和更新策略。可在模拟发布或评论请求注入 `moderation: { status: "SUCCESS", risk: "HIGH" }`，或设置 `TIMEOUT`、`ERROR`、`INVALID_OUTPUT` 检查降级。模拟审核在传输的业务处理器内运行。

## 模拟账号和社区

模拟账号的初始密码均为 `demo12345`。退出登录后可用访客身份浏览。账号跨社区的角色按成员记录分别判定。

| 账号 | 城市漫游（直接加入） | 胶片俱乐部（加入需审核） |
|---|---|---|
| `momo` | 社区管理员 | 普通成员 |
| `demo` | 普通成员 | 社区管理员 |
| `admin` | 平台管理员 | 平台管理员 |
| `newbie` | 非成员 | 非成员 |
| `pending` | 非成员 | 待审 |
| `rejected` | 非成员 | 已拒绝 |
| `left` | 非成员 | 已退出 |
| `removed` | 非成员 | 已被移除 |
| `disabled` | 账号受限 | 账号受限 |

社区列表每页四个，共六个启用社区。街角书架需要审核加入，登录即可发帖。城市漫游可直接加入且仅成员可发帖，胶片俱乐部同时开启加入审核和成员发帖限制，周末厨房则允许直接加入及登录发帖。社区 `7` 已停用，城市漫游分区 `50` 已归档。直达帖子 `50` 可读该分区的历史公开帖，帖子 `51–53` 分别覆盖隐藏、审核中和停用社区。旧标签页可重置模拟数据以取得 FE-03 夹具。

模拟会话和业务数据存于当前标签页的 `sessionStorage`。刷新可读回写入结果，在浏览器控制台执行 `await window.perfectlyMock.reset()` 可恢复初始数据并退出模拟账号。单次请求场景可通过 `await window.perfectlyMock.enqueue({ method: "GET", path: "/posts", delayMs: 500, failure: { status: 503, message: "列表暂不可用" } })` 注入。路径带查询串时按完整路径匹配。场景也支持 `failure: "network"` 或 `"timeout"`，只填 `delayMs` 可检查加载、响应乱序以及请求返回前的权限变化。

模拟 H5 支持通过 `localhost`、`127.0.0.1` 或开发服务器输出的局域网 HTTP 地址访问。模拟账号保存 SHA-256 摘要，旧标签页中的明文模拟密码在首次读取时迁移为同一摘要格式。注册表单仅提交用户名和密码，昵称默认取用户名。本人从公开主页进入「编辑主页」上传并裁剪头像和封面。头像读取失败时显示昵称首字，旧链接头像仍可读。

## FE-10 主题与卡片

既有草稿、发布、回滚和公开读取保留原服务。扩展主题、卡片停用、版本快照比较和 COMMUNITY_BACKGROUND 上传均待后端接入。模拟 H5 可从「社区管理 → 社区卡片」验证首页卡片，未启用卡片的社区继续展示默认主页。

## FE-11 好友与通知

公开资料查询、好友双向状态、通知列表、未读数、标记已读和目标解析均由模拟侧提供。加入审批、公开回复及人工审核写入站内通知，后端相同事件及接口待接入。抽奖结果由 FE-14 接到通知中心。

## FE-12 特殊帖子

POLL、SCORE 类型配置、截止与参与接口、可选附带评论均待后端接入。开发 H5 只使用模拟写入与汇总，真实模式仍发送旧版普通帖子字段。联调复测分区规则、服务端截止判定、变更权限与参与/评论写入一致性。

## FE-13 至 FE-15 特殊互动与创作附件

问答、竞猜、抽奖以及 `LOTTERY_RESULT` 通知仅经模拟验收。详情查询分别使用 `GET /posts/:id/qa`、`/prediction`、`/lottery`（均在同一帖子路径下）。回答与采纳、预测与公布、报名与开奖各自写入并返回最新状态。正式接入时复测非作者权限、失效答案、开始与截止边界、重复公布、取消后拒绝报名、结果通知的接收人及目标。

帖子和回复的录音、播放、涂鸦复制已用浏览器实际字节验证。文件处理与作品可见性使用模拟接口。正式文件服务需校验格式、大小、时长，查询 `GET /files/reusable-doodles` 及创建副本时都要检查来源引用和复用许可。字段见[接口设计](api.md)。

## FE-16 至 FE-18 社区扩展

| 操作 | 模拟入口 | 真实联调 |
| --- | --- | --- |
| 云盘目录、上传、引用与下载 | 从社区首页进入“社区云盘”。用 `momo` 建目录并授权，用 `demo` 上传样本。发帖、评论和频道可从目录选择多项后确认。 | 真实模式已接入目录、授权、上传、容量及下载。隔离库检查重名迁移、并发审核和递归删除。装修素材回退与E17/E18脚本执行需在合并版复验。 |
| 频道管理、消息与增量事件 | 社区首页“社区频道”。`momo` 在城市漫游创建分组，在组内创建、编辑或关闭频道。`demo` 和 `momo` 可在默认文字频道验证准入与消息权限。 | 真实模式通过频道目录及管理接口读写，用 WebSocket 接收消息和语音信令，历史通过 REST 读取。 |
| 自定义字段与资料卡片 | 城市漫游的社区管理中用 `momo` 管理字段和成员字段值。访客从帖子详情或榜单打开成员的社区资料卡片。 | 正式资料接口返回当前社区全部启用的公开字段，兼容已有成员值与默认值。批量编辑沿用成员字段接口。 |
| 排行榜 | 访客从社区首页查看。管理员选择启用的公开数值字段，配置顺序、周期和人数。城市漫游内置步行次数榜。 | 待统计服务接入。复测计算时间、周期边界、空值、同分与字段停用。 |

新增业务请求和文件下载使用本地模拟传输。频道调试可用 `window.perfectlyMock.channelPeerMessage(701, "demo", "西桥可以通行")` 模拟另一账号发来的消息。可用模拟重置命令恢复初始数据。

## FE-22 语音频道

用同一个 `localhost` 或 HTTPS 地址打开两个标签页，分别登录 `demo` 和 `momo`，在社区频道列表双击「语音频道」。麦克风未设为静音且获得发言及设备权限时，加入语音会自动开启麦克风。未加入的标签页也可以在频道名下方查看已加入的成员。加入后单击频道可以在右侧查看成员卡片。切到文字频道仍可通话。频道列表底栏常驻，语音设置可调收听音量、麦克风音量和自动开麦阈值，也可分别静音；退出按钮在加入后可用。设置保存在当前浏览器站点。`momo` 可以从成员卡片移出对端语音。模拟数据和登录仍分别保存在各标签页，语音成员状态及对等信令经同源浏览器消息传递。管理员可在任一分组创建文字或语音频道，右键分组或频道可以编辑。

创建与准入、WSS 认证、服务端移除状态、ICE/TURN、跨网络多人容量及浏览器设备兼容待真实联调。正式构建的语音入口随对应服务开放。

## FE-23 社区与平台统计

`momo` 从城市漫游「社区管理 → 社区统计」进入，`admin` 从「平台管理 → 使用统计」切换平台及社区。固定范围 2026-12-01 至 12-05 中，城市漫游逐日发帖为 4、0、缺失、8、6。起止日期均包含在内，图、表、概览共用日快照；分组只汇总已出数的日期。模拟请求为 `GET /admin/statistics`。正式接口待实现，接入后使用真实日聚合和服务端鉴权复测活跃去重、跨日边界、数据缺口、历史分区、计算延迟及查询耗时。

## FE-19 卡片绑定与动作

`resources`、`validate`、`preview-data`、`card-data/:cardId` 和版本 2 写入仅模拟。原有版本 1 接口保持兼容。后端接入时复查发布版本、公开数据投影、资源撤权、结构化错误和社区加入申请鉴权。

## FE-20 自然语言卡片草稿

生成、生成候选放弃、公告页发布和版本生成审计仅模拟。接入时验证社区与页面隔离、最新版本冲突、模型超时及非法结果、历史审计、预览以及保持原线上版本。

## FE-21 事件回调与辅助生成

回调事件清单、配置版本、启停、校验、试运行、日志及编辑辅助仅模拟。真实联调需核对事件清单和白名单、受限脚本与服务端沙箱、超时资源限制、审计和前置拒绝；帖子可见性先于回调结果。

## 社区装修

装修成员读取、外观、组件数据与动作、管理草稿、资源、预览、生成、发布、历史与回滚按[接口说明](api.md#社区装修快照)登记。S01完成契约，真实与模拟结果按[装修验收](community-decoration-verification.md)分别记录。旧页面读取、四类卡片、独立主题编辑、模拟草稿和模型夹具在S08统一切换。

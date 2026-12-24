# API V1

开发地址为 `http://127.0.0.1:3000/api/v1`。下文路径均相对于 `/api/v1`。需要登录的接口携带 `Authorization: Bearer <token>`。WebSocket 单独使用 `/ws` 路径。

JSON 响应为 `{ code, message, data, requestId }`。成功时 `code=0`，失败时 `code` 与 HTTP 状态码一致，`data=null`。分页参数 `page` 从 1 开始，`pageSize` 默认 20、上限 100。分页返回 `{ items, total, page, pageSize }`。日期筛选使用 `from` 和 `to`，接受 `YYYY-MM-DD` 或带时区的 ISO 时间。日期字段按上海时区取闭区间。

## 登录与账号

| 方法和路径 | 权限与参数 |
| --- | --- |
| `POST /auth/register` | 公开，提交 `{username, password, displayName?, autoLogin?}` |
| `POST /auth/login` | 公开，提交 `{username, password, autoLogin?}` |
| `POST /auth/refresh` | 提交 `{sessionId}`，同时携带对应的浏览器会话 Cookie，返回新的 `AuthSession`。凭证缺失或失效返回 401 |
| `GET /auth/me` | 登录，使用 Bearer 令牌 |
| `POST /auth/logout` | 使用 Bearer 令牌，或提交 `{sessionId}` 并携带对应的浏览器会话 Cookie；撤销会话并移除对应 Cookie |
| `GET /users/:id`、`GET /users/search?keyword=...` | 公开个人资料及登录后的用户名或昵称搜索，仅返回公开字段 |
| `PATCH /users/me` | 本人，提交 `{displayName?, avatarUrl?}`。头像地址可置空 |
| `GET /users/:id/profile` | 公开主页，返回用户 ID、头像、用户名、昵称、简介、兴趣、生日月日 `birthday`、性别、封面和当前可公开的置顶帖 ID。停用账号不可读 |
| `GET /users/me/profile` | 本人读取编辑资料，在公开字段之外返回完整出生日期 `birthDate` |
| `PATCH /users/me/profile` | 本人提交 `multipart/form-data`。`profile` 为 JSON 文本，含 `displayName`、`bio`、`interests`，并可选填 `birthDate`、`gender`、`removeAvatar`、`removeCover`。图片字段为 `avatar`、`cover`，文字资料与图片一起保存，返回本人资料 |
| `PATCH /users/me/profile/pin` | 本人提交 `{postId}` 置顶自己的一篇已发布帖子，`null` 取消置顶。主页不返回已不可公开的置顶帖 |
| `GET /users/profile-images/:id` | 读取活跃账号当前使用的头像或封面图片 |
| `PATCH /users/me/password` | 本人，提交 `{oldPassword, newPassword}` |

个人主页的简介最多 160 字，兴趣最多 5 项，每项最多 16 字。生日使用 `YYYY-MM-DD`，不得晚于当前日期，公开响应只返回 `MM-DD`。性别可填 `FEMALE`、`MALE` 或 `OTHER`，生日和性别均可用 `null` 清空。用户 ID 由服务器注册时分配，资料接口禁止修改。头像、封面接受 JPEG、PNG、WebP，每张不超过 5 MiB。原有资料接口可继续保存链接头像，主页和作者信息兼容已有链接。

登录、注册和改密返回 `{ token, expiresIn, user }`。`user.role` 保存平台角色，`user.moderationRole` 和 `user.communityIds` 提供审核菜单所需的管理身份和作用域。退出撤销当前会话，改密撤销全部旧会话并签发新会话。同一账号连续登录失败 5 次后锁定 15 分钟。密码要求至少 8 字符，UTF-8 编码至多 72 字节，至少包含两类字母、数字或符号。

传入布尔值 `autoLogin` 时创建浏览器会话，响应额外包含公开的 `sessionId`，实际续期凭证通过 HttpOnly Cookie 返回。`false` 使用浏览器会话 Cookie，`true` 使用可随续期延长的持久 Cookie。浏览器会话凭证最多连续闲置 400 天。两种模式均使用有效期为 7200 秒的 Bearer 令牌调用业务接口，改密后当前浏览器继承登录模式。旧客户端省略 `autoLogin` 时仍使用原有 Bearer 会话。Cookie 请求需要来自 `WEB_ORIGIN` 中的页面来源。

## 社区、分区和成员

社区目录和基础资料对访客开放。帖子、互动、分区、成员名单、公告、云盘、频道、社区卡片、主题、社区资料卡和榜单须由已批准成员读取。直达社区内容时，未获授权的响应为 403，可带 `communityAccessRequired: { communityId }`。全站帖子列表只检索已有访问权限的社区。管理接口继续校验管理角色。`memberPostingOnly` 保留在旧请求和响应中，普通发帖统一要求已加入。

| 方法和路径 | 权限与参数 |
| --- | --- |
| `GET /communities` | 公开，分页，支持 `keyword` |
| `POST /communities` | 平台管理员，提交 `{name, slug, ownerId?, description?, joinApprovalRequired?, memberPostingOnly?}`，自动创建综合讨论分区 |
| `GET /communities/:id` | 返回社区基本资料，已批准成员额外读取分区和统计，`canReadContent` 表示当前访问权限 |
| `PATCH /communities/:id` | 社区管理员，提交 `{name?, description?, joinApprovalRequired?, memberPostingOnly?, status?}` |
| `GET /communities/:id/sections`、`GET /communities/:id/members` | 仅成员，成员列表分页并返回基本资料 |
| `GET /communities/:id/manage/sections`、`GET /communities/:id/manage/members` | 社区管理员，包含管理字段和已停用分区 |
| `POST /communities/:id/sections`、`PATCH /sections/:id` | 社区管理员，提交 `{name?, description?, sortOrder?, status?, postingRules?}`。新建时名称必填。发帖规则可含 `allowedTypes`、`guidelines`、`reviewRequired` 和含时区的 `effectiveAt`。旧请求中的 `requiredFields` 仍可传入，服务端统一使用标题必填规则。 |
| `PATCH /communities/:id/sections/order` | 社区管理员，提交 `{sectionIds: number[]}`，按显示顺序列出社区的全部分区（含停用分区），返回排好序的分区数组。分区清单已变化时返回 `409` |
| `GET /communities/:id/me` | 本人，返回 `membership` 和当前待处理或最近驳回的 `joinRequest`，驳回记录可含审核理由 |
| `POST /communities/:id/join`、`POST /communities/:id/leave` | 本人，加入可提交 `{reason?}`。重复提交待审申请返回原申请。退出也会撤回待审申请 |
| `GET /communities/:id/join-requests` | 社区管理员，分页，`status` 默认 `PENDING` |
| `POST /communities/:id/join-requests/:requestId/review` | 社区管理员，提交 `{status: "APPROVED" \| "REJECTED", reason?}` |
| `PATCH /communities/:id/members/:userId` | 社区管理员可设置 `{postingRestricted?, muted?, status?, reason?}`，`role` 仅平台管理员可设置 |
| `DELETE /communities/:id/members/:userId` | 社区管理员，将成员移出社区 |

社区状态为 `NORMAL`、`FROZEN`、`ARCHIVED`。分区状态为 `NORMAL` 或 `DISABLED`。停止接收新内容后，已加入成员仍可浏览历史已发布内容。管理面板保存分区规则时省略 `effectiveAt`，规则立即生效，并替换该分区原先的定时规则。兼容旧调用方传入未来生效时间，届时仍按约定在生效前执行原有规则。

新增分区未指定 `sortOrder` 时追加到列表末尾。前台分区导航按已保存顺序展示启用分区。

## 帖子、标签和评论

| 方法和路径 | 权限与参数 |
| --- | --- |
| `GET /posts` | 仅检索有权访问的社区，支持 `communityId`、`sectionId`、`authorId`、`keyword`、`tags=1,2`、`from`、`to`。条件取交集，关键词匹配标题或正文 |
| `GET /posts/:id` | 仅成员，只展示已发布内容 |
| `GET /posts/mine`、`GET /posts/mine/:id` | 作者查看已加入社区内本人已发布、待审和隐藏的帖子 |
| `POST /posts` | 仅成员，提交 `{communityId, sectionId, title, body?, tagIds?, fileIds?, commentsEnabled?, postType?, special?}` |
| `PATCH /posts/:id` | 作者或有权管理员，提交需要修改的字段，数组按全量替换处理 |
| `DELETE /posts/:id` | 作者或有权管理员，软删除 |
| `GET /tags`、`GET /admin/tags` | 前者公开且只列启用标签，后者供平台管理员查询全部 |
| `POST /admin/tags`、`PATCH /admin/tags/:id` | 平台管理员，提交 `{name?, active?}` |
| `GET /posts/:id/comments` | 仅成员，分页，返回一级评论和回复，使用 `parentId` 组织 |
| `POST /posts/:id/comments` | 仅成员，提交 `{parentId?, body?, fileIds?}`。只能回复当前帖子的可见一级评论 |
| `PATCH /comments/:id`、`DELETE /comments/:id` | 编辑仅作者，删除允许作者或有权管理员 |

所有分区的新帖和编辑保存均须有非空标题，正文和附件至少提供一种。标签可选，每个帖子最多 5 个去重后的标签，停用的标签保留在历史帖子中。附件按传入顺序展示。帖子或评论写接口返回 `status`，分别为 `PUBLISHED`、`PENDING`、`HIDDEN`、`DELETED`。待审和隐藏内容不进公开列表。详情响应包含评论数、标签和附件。

### 特殊帖子

发帖时设置 `postType` 和 `special`。活动时间使用带时区的 ISO 时间。

| 类型 | 配置和参与参数 |
| --- | --- |
| `POLL` | `{topic, options, maxChoices?, startsAt?, endsAt?, resultsAfterClose?}`。参与 `value` 为选项 ID 数组，可改票 |
| `RATING` | `{topic, options, description?, startsAt?, endsAt?, allowChange?}`。五颗星分别对应 2、4、6、8、10 分。参与 `value` 为 `{"1": 10, "2": 6}`，可分次为各对象打分 |
| `LOTTERY` | `{prize, winnerCount, endsAt, startsAt?, memberOnly?, eligibility?}`。`eligibility` 是选填的活动说明，最多 240 字。符合 `memberOnly` 等报名条件的用户可直接报名，每人一次，截止后执行开奖 |
| `QNA` | 正文为问题，回答使用评论接口。提问者在结算接口传 `{commentId}` 采纳可见一级回答 |
| `PREDICTION` | `{topic, options, startsAt, endsAt}`，参与 `value` 为一个选项 ID，截止后通过 `{optionId}` 公布答案 |

- `GET /posts/:id/special` 仅向成员开放。带本人参与数据的版本为 `GET /posts/:id/special/me`。
- 活动详情包含服务端时间、结果可见规则和公布的活跃账号中奖名单；竞猜在前端显示距开始或截止倒计时，到达边界后重新读取服务端状态。抽奖可限制已加入社区的成员报名。
- `POST /posts/:id/special/participate` 接收 `{value?, includeComment?, comment?}`。投票或打分可显式选择附带评论：`includeComment: true` 无自定义文字时也生成选项或评分摘要；未选择且未发送自定义评论时不会写评论。评论与参与记录在同一事务中写入。
- 打分帖可先用 `/special/participate` 提交单个对象的分数，再通过 `POST /posts/:id/comments` 附上 `{score: {targetId, score}}` 发布一级评论。服务端校验分数与本人当前记录一致。评论响应保留发布时的评分，编辑正文不会改写它。`GET /posts/:id/special/me` 对打分帖返回 `commentedScores`，记录各对象最近一次已发布或待审的附带评分。
- 打分帖的列表项包含 `scorePreview`，提供参与人数及每个对象的名称、人数和均分。无评分时 `average` 为 `null`。
- 竞猜帖可在提交预测后通过 `POST /posts/:id/comments` 发布附带选项的一级评论，请求额外传 `predictionOptionId`。服务端按同帖、本人当前预测校验，不匹配返回 `409`。评论响应以 `prediction: {optionId, label}` 返回发布时的选项，正文编辑或后续改选不会改写该记录。评论沿用原有的正文、附件、权限和审核规则，未传该字段时按普通评论保存。主动附评只公开评论所附的选项，竞猜统计仍遵循活动的可见性设置。
- 打分帖的新建或编辑请求按固定分制保存，旧客户端传入的 `min`、`max` 不影响分制。新提交的评分只接受 2、4、6、8、10 分。历史评分和附评仍按存档分值读回。
- `POST /posts/:id/special/resolve` 关闭投票或打分、采纳回答、开奖或公布竞猜结果。发布者可调用，问答采纳仅限提问者。
- `POST /posts/:id/special/cancel` 取消尚未结算的活动。抽奖结果会通知参与者。

## 媒体、涂鸦和社区云盘

| 方法和路径 | 权限与参数 |
| --- | --- |
| `POST /files` | 登录，`multipart/form-data`，字段 `file, communityId, shared?, doodle?, reusable?, purpose?, folderId?, uploadId?` |
| `GET /files?communityId=:id` | 仅成员，分页列出当前社区通过审核的共享文件 |
| `GET /files/:id` | 上传者或有权限用户，查询处理进度与审核状态 |
| `GET /files/:id/content`、`GET /files/:id/download` | 按社区成员身份和文件可见状态校验。已加入成员可通过 `GET /files/:id/access` 获取供媒体元素加载的短期地址，读取时复核会话和成员资格 |
| `GET /files/reusable-doodles?communityId=1` | 分页查找该社区可见且开放复用的涂鸦；新绘图上传 `doodle=true`，可加 `reusable=true` 或同社区 `originalId` |
| `POST /files/:id/copy-doodle` | 登录，复制有权访问且开放复用的涂鸦，返回独立文件 ID |
| `DELETE /files/:id` | 上传者或有权管理员，可保留历史引用，读侧标记不可用 |

社区管理端读取背景文件列表使用 `GET /files/manage?communityId=:id`。社区管理员可在 `GET /files/:id/access?manage=1` 获取已审核共享文件的预览地址，打开时复核管理权限。

文件 ID 为 UUID，独立审核对象使用响应的整数 `moderationId`。单文件上限为 200 MiB（209,715,200 字节），音频文件无单独时长限制。直传校验媒体扩展名、内容头与 MIME。图片支持 PNG、JPEG、GIF、WebP，视频支持 MP4、MOV、M4V、WebM，音频支持 MP3、M4A、WAV、OGG、Opus 和录音 WebM。使用 `shared=true` 或 `purpose=CLOUD` 上传到社区云盘，要求具备社区上传权限。云盘接收任意文件类型，未识别为支持媒体的文件按普通附件下载。

帖子、评论和频道消息通过 `fileIds` 引用媒体直传附件或同社区的云盘文件。上传者可引用已处理、待审核的云盘文件作为唯一附件，其他账号仅可新增引用已通过审核的共享文件。帖子只有附件时需要填写标题，并遵守分区规则。附件响应含 `reviewStatus` 与 `shared`。待审、驳回或删除时无法读取内容。文件审核处置后，已有引用的已发布频道消息通过 `message.updated` 广播最新附件状态。移除引用保留云盘文件，审核通过的云盘文件仍可由已批准成员下载。

### 云盘目录接口

目录及文件条目 ID 为 UUID，文件实体的 `file.id` 用于 `/files` 接口和 `fileIds` 引用。所有目录接口要求已批准加入指定社区。未加入的社区管理账号仍可使用独立的素材管理接口。更改目录结构、目录权限及删除目录要求社区管理权限。普通成员可在直接父目录授权时建子目录，可整理本人已公开的文件或撤回本人待审文件。

| 接口 | 输入与返回 |
| --- | --- |
| `GET /communities/:id/drive` | `folderId` 缺省选根目录。`view` 支持 `FOLDER/RECENT/MINE/CATEGORY/SEARCH`。支持 `fileId`、`keyword`、`category`、`reviewStatus`、`sortBy`、`order`、`page`、`pageSize`。返回 `items/total/page/pageSize`、当前目录路径、操作能力与用量。 |
| `GET /communities/:id/drive/folders` | 按 `parentId` 查询下一级目录，缺省查询根的直接子目录。返回 ID、名称与是否有子目录。 |
| `POST /communities/:id/drive/folders` | 提交 `name` 和可选 `parentId`，返回新目录。 |
| `GET/PUT /communities/:id/drive/folders/:folderId/policy` | 返回或提交 `mode` 与 `userIds`。模式为 `ADMIN_ONLY/ALL_MEMBERS/SELECTED_USERS`。 |
| `PATCH /communities/:id/drive/entries/:entryId` | 提交新 `name` 或目标 `parentId`，移动可用 `onConflict=AUTO_RENAME/SKIP`。返回最终名称、父目录及是否跳过。 |
| `GET /communities/:id/drive/folders/:folderId/deletion-preview` | 读取递归删除范围、待审数、可释放字节数与 `revision`。 |
| `DELETE /communities/:id/drive/folders/:folderId` | 提交预览返回的 `revision`。范围变化返回409并要求重新确认。 |

上传可通过 `POST /files` 的表单字段 `folderId` 指定共享文件目标，缺省目标为根目录。客户端可用UUID v4格式的 `uploadId` 提前确定文件编号，取消或断线后先以该编号查询，重试复用已有记录。10GiB社区用量只统计 `READY + PUBLISHED` 的共享文件，待审文件不预占配额。上传前按原始大小检查，公开前按处理后的实际大小复核。审核时放不下的文件进入「我的上传」的驳回状态。目录、待审和已公开文件共享同一名称空间。移动、改名和删除均保留原文件引用编号。

目录授权使用 `GET /users/search?keyword=…&driveCommunityId=…` 查找可加入自定义名单的账号。该模式要求请求者是已批准加入的社区管理员，排除已有该社区管理权限的账号。

`status` 是文件处理状态 `PROCESSING`、`READY`、`FAILED`、`DELETED`。云盘文件的 `reviewStatus` 保存独立审核结果。新上传的直传媒体处理完成后，`reviewStatus=PUBLISHED` 表示文件自身可随内容发布，其他用户能否读取仍取决于它关联的内容。音视频上传返回文件 ID 和 `PROCESSING`，客户端轮询 `GET /files/:id` 直到状态为 `READY` 或 `FAILED`。后台任务保存在 MySQL，原文件进入 `UPLOAD_DIR`。重启后可重新领取队列中的任务，中断的处理中任务会在领取租约到期后恢复。视频经 FFmpeg 处理为浏览器可播放的 MP4，读取支持 Range。源文件为涂鸦时可声明 `doodle=true`、`reusable=true`。删除、隐藏、独立审核未通过的文件在附件响应中返回 `available=false, url=null`。

## 审核和平台管理

| 方法和路径 | 权限与参数 |
| --- | --- |
| `GET /management/communities/:id/records` | 社区管理操作记录。action保留操作码，target优先使用操作时保存的名称、公告标题或审核范围，缺失时保留编号或空占位。 |
| `GET /moderation`、`GET /admin/contents` | 社区管理员，分页，支持 `communityId`、`sectionId`、`targetType`、`status`、`targetId`（正整数，精确匹配内容编号）、`authorId`、`from`、`to`、`keyword`（标题、正文或文件名，最多100字）。传 `status=PENDING` 查看待审，省略状态查看全部 |
| `GET /moderation/:targetId?targetType=POST` | 内容快照、AI 结果和人工处置记录 |
| `GET /moderation/:targetId/ai-review`、`GET /moderation/:targetId/ai-reviews` | 当前决策关联模型结果或历次 AI 调用，均需要 `targetType` 查询参数 |
| `POST /moderation/:targetId/review` | 社区管理员，提交 `{targetType, verdict, reason}`，结论为 `PASS`、`HIDE` 或 `DELETE` |
| `GET /communities/:id/moderation`、`PUT /communities/:id/moderation` | 社区管理员，`scope` 为 `CONTENT`（默认）或 `CLOUD`。保存 `{mode?, modelRules?, lowRisk?, mediumRisk?, onFailure?}`，`mode` 为 `MODEL / PASS / MANUAL`，`modelRules` 为有序的 `{text,enabled}[]`，最多 20 条，每条 500 字符。兼容旧 `aiEnabled`，显式 `mode` 优先 |
| `POST /communities/:id/moderation/preview` | 社区管理员，按已保存策略试跑 `{text,modelResult?,sectionReview?}`。输入模拟的模型结果，返回处置和原因分支，无外部模型调用或业务写入 |
| `GET /sensitive-words`、`POST /sensitive-words` | 社区管理员，`communityId` 使用查询参数，平台词库为 `0` |
| `PATCH /sensitive-words/:id`、`DELETE /sensitive-words/:id` | 同上。维护参数为 `{word?, action?: "BLOCK" \| "REVISE" \| "PENDING", active?}` |
| `GET /admin/users`、`GET /admin/users/:id` | 平台管理员，列表支持 `keyword`、`status`、`from`、`to` |
| `PATCH /admin/users/:id/status`、`DELETE /admin/users/:id` | 平台管理员，修改状态提交 `{status, reason}`。注销账号为软删除，保留历史内容和审计 |
| `GET /admin/statistics` | 管理员，使用 `communityId?`、`from?`、`to?`，返回总量、按日趋势、社区及分区明细 |

审核支持 `POST`、`COMMENT`、`COMMENT_ATTACHMENT`、`CHANNEL_MESSAGE`、`FILE`。账号状态通过用户管理接口处置。AI 高风险转人工、低风险自动通过，中风险默认待审，可设为通过。模型失败后使用规范化敏感词与社区降级策略，允许 `PASS`、`PENDING`、`BLOCK`。失败记录区分 `FALLBACK`、`ERROR`、`TIMEOUT`、`INVALID_OUTPUT`。人工处置追加审计记录，并通知作者。启用 AI 的社区上传语音时，通过配置的转写服务将语音内容纳入敏感词和 AI 审核。未配置转写、服务失败或输出无效时，按社区的 `onFailure` 设置处置并记录原因。

词库检查优先于审核方式。未命中时，`PASS` 直接放行，`MANUAL` 直接待审，只有 `MODEL` 调用模型。分区的发帖审核要求仍生效。模型提示词附上当前范围启用的社区规则，命中规则编号及当时的规则文本随审核结果保存。

共享到社区云盘的文件（`shared=true`）处理完成时使用 `CLOUD` 策略。非共享附件上传只做文件校验和处理，帖文和评论提交时按 `CONTENT` 策略一并审核正文与直传媒体。模型审核启用后，有视觉配置时使用图片或视频首帧，音频使用配置的转写服务。已存在的独立审核结果保留。两种策略独立保存，沿用同一组平台和社区敏感词。

## 朋友和通知

| 方法和路径 | 用途 |
| --- | --- |
| `GET /friends`、`GET /friends/requests` | 本人分页读取好友或待处理申请 |
| `POST /friends/requests` | 提交 `{userId}` |
| `POST /friends/requests/:id/review` | 收件人提交 `{status: "APPROVED" \| "REJECTED"}` |
| `DELETE /friends/:id` | 解除好友关系或撤回申请 |
| `GET /notifications` | 本人分页查询，返回 `unread`，帖子和评论关联提供 `targetAvailable` |
| `PATCH /notifications/:id/read`、`PATCH /notifications/read-all` | 标记已读 |

## 社区卡片、主题、自定义字段和排行榜

卡片编辑沿用 `{version:1, theme:{accent}, cards:[{id,type,title,body,action}]}`。可增配 `layout:{type:"grid",columns:2}`。卡片可增配 `access:"public" | "members"`、`binding:{source,resourceId?,sectionId?,order?,limit?,fields?,hideWhenEmpty?}` 和 `actionParams:{postId?,sectionId?}`。数据源开放 `community`、`posts`、`members`、`leaderboard`、`custom-fields`，只在所属社区查询。公开或成员访问限制由后端校验。

| 方法和路径 | 用途 |
| --- | --- |
| `GET /communities/:id/pages/:pageKey` | 仅成员，获取当前已发布页面，没有线上版本时返回 `null` |
| `GET /communities/:id/pages/:pageKey/draft`、`PUT /communities/:id/pages/:pageKey/draft` | 管理员读取或保存手工草稿 |
| `POST /communities/:id/pages/:pageKey/drafts` | 管理员用 `{prompt,baseVersionId?}` 生成 AI 草稿，返回结构化差异和不支持项 |
| `GET /community-pages/:pageId/versions/:versionId` | 管理员获取版本内容、模型信息和差异 |
| `PATCH /community-pages/:pageId/drafts/:versionId`、`DELETE /community-pages/:pageId/drafts/:versionId` | 管理员修改或放弃指定草稿 |
| `POST /community-pages/:pageId/preview` | 管理员提交 `{versionId?,schema?}`，得到预览 Schema、数据和差异 |
| `POST /community-pages/:pageId/publish`、`POST /community-pages/:pageId/rollback` | 管理员发布草稿或用历史版本生成新版本。沿用旧的 `/communities/:id/pages/:pageKey/publish` 和 `/rollback` |
| `GET /communities/:id/pages/:pageKey/cards/:cardId/data` | 读取当前线上卡片的数据，支持 `page` |
| `POST /communities/:id/pages/:pageKey/cards/:cardId/action` | 解析卡片动作及参数，并校验身份、作用域和目标可见性。真正提交仍走业务 API |
| `GET /communities/:id/theme`、`PUT /communities/:id/theme`、`DELETE /communities/:id/theme` | 读取、保存或重置主题。配置包含 `accentColor`、`mode`、`backgroundFileId` |
| `GET /communities/:id/manage/theme` | 管理员读取主题。 |
| `POST /communities/:id/theme/preview` | 管理员预览，不写入正式主题 |
| `GET /communities/:id/custom-fields`、`POST /communities/:id/custom-fields`、`PATCH /communities/:id/custom-fields/:fieldId` | 管理字段定义。配置 `{key,name,kind,defaultValue?,constraints?,public?,memberEditable?,adminEditable?,hookEditable?,active?}`。创建时省略 `public` 默认为 `true`。类型为 `NUMBER`、`TEXT`、`BOOLEAN`、`DATE`，限制包含数值 `min/max` 或文本 `maxLength` |
| `GET /communities/:id/profiles/:userId` | 按字段 ID 升序读取已加入成员在当前社区全部已启用的公开字段。成员值优先，其次使用字段默认值，均未填写时返回 `null` |
| `GET /communities/:id/profiles/:userId/fields`、`PUT /communities/:id/profiles/:userId/fields/:fieldId` | 本人或社区管理员。设置时提交 `{value}`，`null` 清空 |
| `GET /communities/:id/leaderboards`、`GET /communities/:id/leaderboards/:boardId` | 成员可读取社区榜单。成员版为 `/leaderboards/member` 及 `/leaderboards/:boardId/member` |
| `GET /communities/:id/manage/leaderboards`、`POST /communities/:id/leaderboards`、`PATCH /communities/:id/leaderboards/:boardId`、`DELETE /communities/:id/leaderboards/:boardId` | 管理员维护榜单，字段必须是本社区启用的公开数值字段。配置 `{name,description?,fieldId,direction?,limit?,active?,public?}` |

成员本人通过 `memberEditable` 获准编辑自己的值，社区管理员通过 `adminEditable` 获准编辑成员的值，回调通过 `hookEditable` 获准更新当前事件成员的数值字段。权限独立，任意组合均可，三项关闭时字段值只读。管理员编辑自己的值时，满足本人或管理员任一授权即可。更新字段定义时，省略的权限保留原值。

新增字段或成员加入时，系统按字段定义提供默认值。已有成员和新成员在无单独字段值时使用字段当前的默认值，清空单独值后恢复继承。排行榜和绑定该字段的社区卡片也读取默认值。排行榜将数值 `0` 计入排序，跳过没有可用数值的成员。

## 社区公告发布

社区管理员通过 `POST /communities/:id/announcements` 发布，提交 `PublishCommunityAnnouncementInput`，即 `{text,clientRequestId}`。正文去除首尾空白后必须有内容，提交的原文最多 255 个字符。请求编号为 32 位小写十六进制字符。客户端有标题和正文时用空行分隔，整体作为纯文本存储。

社区所有者、已批准的本社区管理员及平台管理员可向正常社区发布。访客返回 401，无管理权限返回 403，社区不存在或已停用返回 404，字段无效返回 400。成功返回 201 和 `CommunityAnnouncement`。同一社区、同一管理员及同一请求编号重复提交时返回原公告，若正文不同则返回 409。发布与操作记录在同一事务写入。公告立即进入成员可读的列表，回调公告使用同一列表。

## 事件回调

`GET /hooks/events` 返回事件、字段与动作清单。社区管理员可用 `GET /communities/:id/hooks` 和 `POST /communities/:id/hooks` 查看或建立回调，提交 `{name,event,program}`。通过 `PATCH /hooks/:id` 编辑，或提交 `{enabled:true,version}` 启用；修改配置后需重新启用。已停用规则可用 `DELETE /hooks/:id?version=...` 归档，日志保留；版本冲突返回 409。未保存的规则可用 `POST /communities/:id/hooks/preview` 提交 `{event,program,context}`，仅返回匹配和动作，不写入执行业务。验证接口为 `POST /hooks/:id/validate`，试运行为 `POST /hooks/:id/test`，接收 `{context}`，执行记录由 `GET /hooks/:id/runs` 分页返回。自然语言生成使用 `POST /communities/:id/hooks/generate`，提交 `{event,prompt}`，只返回草稿。公告由成员通过 `GET /communities/:id/announcements?page=1&pageSize=5` 读取，按 ID 倒序返回 `PageResult<CommunityAnnouncement>`。每项包含 `id`、完整纯文本 `text` 和 ISO 时间 `createdAt`。社区首页取前三项，弹窗复用该接口逐页浏览，正文直接使用列表已返回的内容。

回调字段标明值类型和触发时机；`actor.signedIn` 是布尔值，`actor.communityRole` 仅暴露角色（非已加入成员为 null）。通过成员校验的读帖请求才触发帖子访问回调。预演不会写公告或个人字段。回调使用受控 JSON，支持 `USER_ONLINE`、`BEFORE_POST_VIEW`、`AFTER_POST_VIEW`、`AFTER_POST_PUBLISH`、`AFTER_COMMENT`。例如 `{"when":[{"field":"actor.id","op":"eq","value":7}],"actions":[{"type":"INCREMENT","fieldKey":"points","amount":1}]}`。访问前事件仅可用 `DENY`，其他事件可发布 `ANNOUNCE` 或 `INCREMENT` 已开放的数值字段。每次最多 8 个条件与 5 个动作，同一事件最多启用 8 个回调。试运行已保存规则仅写入执行日志。写动作有事务超时与频率限制，同一个回调 5 秒内最多执行一次写动作。

`BEFORE_POST_VIEW` 是帖子详情接口的访问前回调，不是内容保密设置。它不会从公开列表、搜索、卡片移除帖子，也不改变已公开附件或讨论的读取规则。需要下架内容时，请使用审核/下架操作。

## 实时频道

社区创建时建立「文字分组／文字频道」和「语音分组／语音频道」，所有频道仅对已加入成员开放。旧字段 `memberOnly` 保持兼容。管理员用 `POST /communities/:id/channel-groups` 提交 `{name}` 创建分组，用 `PATCH /communities/:id/channel-groups/:groupId` 提交 `{name}` 修改分组名称。分组名称在社区内唯一。

管理员用 `POST /communities/:id/channels` 提交 `{groupId,name,description?,kind?,memberOnly?,active?}` 创建频道，`groupId` 必须属于当前社区。频道类型为 `TEXT` 或 `VOICE`，省略 `kind` 时默认 `TEXT`。通过 `PATCH /communities/:id/channels/:channelId` 更新频道设置。登录后可通过 `GET /communities/:id/channels` 获取有权访问的开放频道，`GET /communities/:id/channel-directory` 返回 `{community,groups,items,canManage}`，每个频道带有 `groupId`。管理员可查看空分组和已关闭频道，其他账号只会收到包含可访问频道的分组。

频道文字记录通过 `GET /communities/:id/channels/:channelId/messages?pageSize=30` 按消息 ID 倒序读取，将响应的 `nextBeforeId` 作为下一次请求的 `beforeId`。为 null 表示没有更早的公开消息。仍支持原有 `page` 分页，但不能同时指定 `page` 与 `beforeId`。可用同路径 `POST` 提交 `{body?,fileIds?}`，正文和附件至少提供一种。作者可 `PATCH /communities/:id/channels/:channelId/messages/:messageId` 编辑。频道附件通过 `POST /files` 以 `purpose=CHANNEL` 上传，最多 20 个附件。使用返回的 URL 携带 Bearer 令牌读取，支持 Range。通过 `POST /communities/:id/channels/:channelId/messages/:messageId/remove` 处置消息。

`GET /communities/:id/channel-voice-roster` 按频道 ID 返回可进入的开放语音频道的在线成员，每项包含 `user` 和 `muted`。同一账号在同一频道只列一次，任一会话开启麦克风时 `muted` 为 false。尚未加入语音的连接不会列出。

先请求 `POST /communities/:id/channels/:channelId/ticket`，随后连接 WebSocket 返回的 `path?ticket=token`。票据短效且绑定频道。票据不含 TURN 凭据，只有通过 WebSocket 语音加入授权后，服务端才向当前语音会话发短期 `iceServers`。

| 方向 | 消息 |
| --- | --- |
| 服务端 → 客户端 | `{type:"ready",peerId,userId,kind,canWrite,peers}` |
| 客户端 → 服务端 | `{type:"message.send",body?,fileIds?}`，权限及附件校验通过后收到 `message.ack`，立即广播 `message`。管理员可事后处置。 |
| 双向 | `signal`，发送方传 `{type:"signal",to,signal}`，接收方获得 `from` 和信令对象；双方必须先加入同频道语音，仅传递音频 SDP 或 ICE 候选 |
| 客户端 → 服务端 | `{type:"voice",enabled}`，收到 `voice.state` 后加入/退出语音；获准加入的响应带 `iceServers`，服务端只向仍在语音的连接发送 `voice.ice` 更新，默认只收听；服务端广播 `peer.voice` |
| 客户端 → 服务端 | `{type:"mic",enabled}`，服务端广播 `peer.mic`；官方 H5 中禁言成员可旁听，不能打开麦克风发言 |
| 双向 | 客户端在音频门限开关变化时发送 `{type:"speaking",enabled}`。服务端仅接受已加入语音且开麦的会话上报，仅向同频道已加入语音的其他会话发送 `{type:"peer.speaking",peerId,userId,enabled}`。入会成功的 `voice.state` 附 `speakers`，给出当前发言会话的 `peerId` 与 `userId`。 |
| 客户端 → 服务端 | `{type:"voice.remove",to}`，仅社区管理员可用，目标账号（包括其他登录会话）30 分钟内不能重入该频道语音；不影响文字 |
| 服务端 → 客户端 | `permissions` 通知当前 `canWrite`，目标被移出时收到 `{type:"voice.state",enabled:false,removed:true}` |
| 服务端 → 客户端 | `peer.joined`、`peer.left`、`message.updated`、`message.deleted`、`error` |

文字频道最多 100 个在线连接，语音及混合频道最多 12 个。当前服务端承担信令，浏览器通过 WebRTC 传输音频，需要 HTTPS 或 localhost 才能访问麦克风；跨 NAT 部署使用 `WEBRTC_ICE_URLS` 以及服务端专用的 `WEBRTC_TURN_SECRET` 配置 TURN REST 短期凭据；固定用户名／密码不再下发。信令授权和标准客户端的播放控制不等同于媒体传输层的强制禁言；需要该保证的部署必须改为由服务端授权音频轨道。当前在线状态、消息广播和语音移出限制保存在同一 API 进程，不适合无协调地部署多个实例；会话撤销、频道关闭或权限变化会在权限复查后生效。

## 社区装修快照

路径相对 `/communities/:communityId/decoration`。整数社区编号确定权限范围，文件用UUID，目录条目和审核记录各有独立编号。阅读访问编号只供帖子业务去重。装修的版本记录编号、展示序号、草稿修订号和发布操作编号分别使用 `versionId/versionNo/revision/operationId`。请求与响应类型见[装修契约](../packages/contracts/src/decoration.ts)，字段边界与经典默认值见[共享规则](../packages/contracts/decoration-policy.cjs)。

|请求|权限和数据|
|---|---|
|GET 根路径、GET /appearance|已批准成员。可选 pageKey 或 sectionId，返回 DecorationView 或 DecorationAppearance。无发布版本返回经典配置和空版本编号，不创建记录。|
|GET、PUT、DELETE /draft|管理。读取、保存 SaveDecoration、放弃 DecorationRevision，返回 DecorationDraftState。空草稿为 null，空白页面仍有空 order 与 blocks。|
|POST /publish、/rollback|管理。PublishDecoration、RollbackDecoration 返回发布后的编辑状态，操作编号与请求内容共同去重。回滚另传 targetVersionId，草稿存在时先处理草稿。|
|GET /versions、/versions/:versionId|管理。按版本号倒序分页，详情含完整快照与当前诊断。|
|GET /resources|管理。kind、query、page、pageSize，返回当前社区可选项。分页从1开始，默认20项，上限50。|
|POST /preview、/generate|管理。DecorationPreviewInput 按视角只读，可指定组件和页码。GenerateDecoration 传基准、范围与当前文档，只返回候选。|
|GET /pages/:pageKey/blocks/:blockId/data、POST 同路径 /action|成员。数据查询必传 versionId（无版本填 default），另可传 page、sectionId。动作体传 versionId（无版本传 null）和可选 itemId，仅解析已授权目标。|

保存和发布示例依次为 `{ "document": <完整配置>, "expectedRevision":0, "baseVersionId":null }` 与 `{"expectedRevision":1,"baseVersionId":null,"changeSummary":"路线页","operationId":"publish-walks-001"}`。成功返回修订2和第1版。相同发布重试返回原结果。其他编辑仍提交修订0得到409。错误保留 data:null、requestId，非成员403附 communityAccessRequired，资源不可见404，失效素材400附 issues（如 path 为 document.background.media.fileId），配置超256KiB返回413，模型不可用503。

数值单位为像素，颜色为六位十六进制。定位、遮罩、浓度、染色、强度、透明度、缩放、亮度和饱和度用百分数，旋转用度，行高与速度用倍数，轮播间隔用秒。省略手机顺序继承默认，手机素材显式 null 隐藏。未绑定的启用组件可存草稿，发布前须补齐。列表默认按最新在前，同值按编号降序。评论 floorNo 由同帖一级评论的编号顺序确定，楼主为第一楼，删除与审核不重排。

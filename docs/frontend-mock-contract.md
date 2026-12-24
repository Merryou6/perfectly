> 前端模拟契约历史记录。真实接口见 [API V1](api.md)。

# API V1

基础地址：`http://127.0.0.1:3000/api/v1`

现有操作对应的共享类型、后端实现证据和模拟验收入口见 [前端接口就绪表](frontend-api-readiness.md)。

除公开查询、注册和登录外，受保护接口需要请求头：

```http
Authorization: Bearer <token>
```

## 统一响应

```json
{
  "code": 0,
  "message": "success",
  "data": {},
  "requestId": "b7f1c9d2"
}
```

分页接口使用 `page` 和 `pageSize`，返回：

```json
{
  "items": [],
  "total": 0,
  "page": 1,
  "pageSize": 20
}
```

## 认证

### `POST /auth/register`

```json
{
  "username": "demo",
  "password": "demo12345",
  "displayName": "林晚"
}
```

返回 `token`、`expiresIn` 和当前用户。

### `POST /auth/login`

```json
{
  "username": "demo",
  "password": "demo12345"
}
```

### `GET /auth/me`

获取当前登录用户。

### `POST /auth/logout`

需要登录。撤销当前 `auth_session`，该令牌不能再次使用。

## 用户资料

### `PATCH /users/me`

需要登录。修改昵称或头像地址，至少提交一个字段。

FE-04 扩展（仅模拟，后端待实现）。从上传文件设置头像时提交 `avatarFileId`，只允许当前用户已上传且可用的头像图片。它与 `avatarUrl` 不能同时提交。更换地址会清除文件头像，`avatarFileId: null` 或 `avatarUrl: null` 会移除头像。用户和帖子作者对象可返回 `avatarFileId`，旧资料仍使用 `avatarUrl`。

```json
{
  "displayName": "新昵称",
  "avatarUrl": null
}
```

### `PATCH /users/me/password`

需要登录。修改成功后，该用户所有旧令牌立即失效，并返回新的登录会话。

```json
{
  "oldPassword": "demo12345",
  "newPassword": "demo12345Z"
}
```

密码长度为 8–72 个字符，并且至少包含小写字母、大写字母、数字、特殊符号中的两类。

## 社区

### `GET /communities?page=1&pageSize=20`

公开社区列表。返回成员数、帖子数、是否限制成员发帖和是否要求加入审核。

### `GET /communities/:id`

公开社区详情，同时返回按 `sortOrder` 排序的分区列表。

FE-03 扩展（仅模拟，后端待实现）。启用分区可附带 `description` 和 `postingRules.guidelines`。两项均为可选，`guidelines` 只描述当前分区的发帖说明。社区的 `memberPostingOnly` 继续单独决定成员发帖权限，分区排序相同的记录按 ID 排序。社区停用或不存在时返回 `404`。社区详情只列出启用分区，指定分区不在列表内时，前端提供返回该社区的入口。

### `GET /communities/:id/me`

需要登录。返回当前用户在该社区的成员关系和待处理加入申请。

FE-03 扩展（仅模拟，后端待实现）。`membership.status` 为 `LEFT` 时可带 `exitReason`（`VOLUNTARY` 或 `REMOVED`），分别表示主动退出和被移除。`leave` 可选，包含 `allowed` 及可选的拒绝原因 `reason`。客户端在接口明确返回允许时提供退出操作。旧响应仍可用于成员状态和加入流程。

### `POST /communities/:id/join`

需要登录。

```json
{
  "reason": "可选，申请理由"
}
```

- `joinApprovalRequired=false`：立即成为 `APPROVED` 成员。
- `joinApprovalRequired=true`：创建 `PENDING` 加入申请。
- 社区所有者与平台管理员直接通过。

审核通过接口不在本次最小切片中，留给社区管理模块实现。

### `POST /communities/:id/leave`（仅模拟，后端待实现）

需要登录，无请求字段。普通已批准成员可主动退出，返回 `LeaveCommunityResult`，其中 `membership.status` 为 `LEFT`，`exitReason` 为 `VOLUNTARY`。重复退出该关系时返回当前状态。非成员或待审申请无法执行退出，返回 `409`。社区所有者、已批准的社区管理员须先移交职责，接口返回 `403`。平台角色独立于社区成员关系。退出后仍可浏览公开内容，是否还能发帖取决于社区的 `memberPostingOnly` 和账号权限。角色限制为前端模拟提案，待后端联调确认。

## 社区管理（FE-07，仅模拟，后端待实现）

管理路径前缀为 `/management/communities`。`GET` 根路径分页返回本人可管理的社区，`GET /:id` 返回资料、分区（含归档和待生效规则）及标签。每个操作都校验当前社区管理权限，平台管理员可访问停用社区。分区仅承载分类。

- `PATCH /:id` 接收 `CommunitySettingsInput`，返回更新后的 `CommunityAdminDetail`。名称 1–40 字，平台内唯一，简介最多 255 字。加入审核和仅成员发帖分别生效。
- `GET /:id/join-requests?status=PENDING` 和 `GET /:id/members?keyword=...` 分页返回申请和成员。申请按 ID 倒序，成员检索匹配用户名或昵称。两者只返回公开用户资料和当前社区关系。
- `POST /:id/join-requests/:requestId/review` 接收 `{ decision: APPROVE|REJECT, reason }`，同步更新申请与成员，拒绝须填写原因。处理完成的申请再次审批返回 `409`。
- `PATCH /:id/members/:userId` 接收 `{ action: RESTRICT|ALLOW|REMOVE, reason }`。只处置当前社区已批准的普通成员。移除产生 `LEFT/REMOVED`，不改账号或其他社区的权限。限制发帖优先于社区的发帖开关，并在本人状态中返回。
- `POST /:id/sections`、`PUT /:id/sections/:sectionId` 接收 `SaveSectionInput`。分区名称 1–32 字，同社区内唯一，排序按数值、ID 升序。归档停止新提交，保留历史帖和管理记录。规则包括发帖类型、发帖说明及审核要求。标题必填，正文或就绪附件至少提供一项，标签可选。旧请求的 `effectiveAt` 使用 UTC 或 `null`（立即），未来规则生效前沿用当前的类型和审核要求。
- `POST /:id/tags`、`PUT /:id/tags/:tagId` 接受 `SaveTagInput`，同社区名称唯一，最多 24 字。停用后保留历史引用。显式调用 `POST /:id/tags/:tagId/merge` 传 `{targetId}`，迁移历史引用并按 ID 去重，源标签停用。同社区启用标签才可作为目标。
- `GET /:id/records` 分页返回 `ManagementRecord`，含操作者、时间、操作、对象、原因。审批通知由 FE-11 接入。

## 平台管理（FE-08，仅模拟，后端待实现）

所有 `/management/platform` 操作仅平台管理员可用。账号和社区的写操作写入平台操作记录，管理表单确认后才提交。

- `GET /users` 支持 `username/displayName/status/dateFrom/dateTo` 和分页，日期按北京时间起止日包含。 `GET /users/:id` 返回基础资料和各操作能力。`PATCH /users/:id` 接收 `ChangeUserStatusInput`，禁用和软删除同时撤销会话，解禁需重新登录。最后一个有效平台管理员、当前账号、关键账号和社区所有者受保护。现有登录对不可用账号仍返回 `401`。
- `GET /communities` 支持名称或标识、状态及分页，含停用社区。`GET /communities/:id` 返回基础资料和管理员列表。`POST /communities` 接收 `CreateCommunityInput`，名称和小写标识唯一，创建者为所有者。社区资料和分区编辑沿用社区管理接口。
- `PATCH /communities/:id/status` 接收 `{ status: NORMAL|FROZEN, reason }`。停用后社区不对外开放，不允许新提交，平台可继续管理历史数据。
- `POST /communities/:id/administrators` 接收 `{ username, action: APPOINT|REVOKE, reason }`。任命有效账号，在指定社区建立或更新已批准的管理员关系，撤销后转为普通成员。所有者关系维持，所有权转让待另定。
- `GET /records` 分页读取平台操作记录。

## 内容审核与敏感词（FE-09，仅模拟，后端待实现）

- `GET /management/moderation` 接收作者（用户名或昵称）、社区、分区、内容类型、状态、北京时间日期及分页。targetId精确匹配内容编号，keyword匹配标题、正文或文件名，均在分页前过滤。按发布时间、ID 倒序。指定社区时检查该社区权限。省略社区时平台查询全局，社区管理员仅查询可管理社区。
- `GET /management/moderation/{posts|comments}/:id` 返回正文及媒体快照、模型调用记录、文本规则命中、处置历史及允许操作。`POST .../:id/review` 提交 `ReviewContentInput`，必带当前 `revision` 和非空原因。版本冲突返回 `409`。待审可通过、驳回、隐藏或删除，已发布可隐藏或删除，被隐藏或驳回可恢复或删除。删除不可恢复。所有复核追加记录并保留原模型结果。
- `GET/PUT /management/communities/:id/moderation-policy` 读取或保存策略，变更只用于新提交。模型启用时低风险默认通过，中风险未配置默认人工，高风险固定人工复核。模型超时、失败、输出无效分别记录，降级可通过、驳回或转人工。基础校验和文本检查先于模型模拟。
- `GET/POST /management/sensitive-words/{platform|communityId}` 查询或新增词条，`PUT/DELETE .../:id` 更新、停用或删除。平台词条全局适用且仅平台管理员维护，社区词条只在本社区匹配。模拟以 NFKC、大小写折叠和忽略空白及标点匹配文本。处理包括拦截、提示修改、转人工，拦截优先。拒绝提交返回通用文案。
- `GET /management/communities/:id/rejected-submissions` 分页读取因规则拦截、未写入内容的记录。管理媒体读取使用 `GET /management/moderation/{posts|comments}/:id/files/:fileId` 及其 `/content?variant=original|poster`，每次核对管理权限和附件引用。
- 作者通过本人帖子及 `GET /comments/mine` 获取公开处置说明。公开详情和列表只返回已发布内容；作者专用响应无命中词、模型理由或审核人资料。经管理删除的帖子保留作者状态条目，正文和媒体不可读。频道文本检查由 FE-17 接入。

## 帖子

### `GET /posts?page=1&pageSize=20&communityId=1&sectionId=2`

公开帖子列表。`communityId`、`sectionId` 可选。

FE-03 扩展（仅模拟，后端待实现）。公开列表只返回正常社区、启用分区的已发布帖子。按已停用或不存在的社区、分区筛选时返回 `404`。可选 `interactionSummary` 预留 `commentCount` 与 `rating: { count, average }`，缺少摘要或单项字段时省略对应信息，实际统计由 FE-06 接入。

FE-05 检索设计（仅模拟，后端待实现）。`keyword` 去首尾空白后按标题或正文做不区分大小写的子串匹配，最长 100 字符。`tagIds` 通过重复键传入，例如 `tagIds=1&tagIds=2`，去重后要求帖子包含所有所选标签。使用标签或分区时，检索页先选择所属社区。标签参数需要指定社区，且只能使用该社区的启用标签。

`dateFrom` 和 `dateTo` 均可省略，格式为 `YYYY-MM-DD`，按北京时间（UTC+08:00）的创建日期筛选。起始日从 00:00（含）开始，截止日到次日 00:00（不含）。结束日早于起始日、无效日期及非法标签参数返回 `400`。不同筛选项同时生效，在全部可公开结果中筛选后再分页，按创建时间降序，同一时间按 ID 降序。

### `GET /posts/:id`

公开帖子详情。

FE-03 模拟口径允许直达正常社区内归档分区的历史公开帖子。详情可用 `section.status: "ARCHIVED"` 标明分区已归档，其普通分区入口与新发布入口保持关闭。帖子隐藏、处于审核中、已删除，或所属社区停用时返回 `404`。归档状态、社区状态检查及列表过滤待后端对齐。前端依据详情接口返回结果展示正文。

### `POST /posts`

需要登录，并满足社区发帖规则。

```json
{
  "communityId": 1,
  "sectionId": 1,
  "title": "可选标题",
  "body": "帖子正文"
}
```

### `PATCH /posts/:id`

需要登录，仅作者或平台/社区管理员可修改。

FE-04 附件扩展（仅模拟，后端待实现）。列表、详情、发布和编辑响应可带 `attachments: PostAttachment[]`。发布及编辑接受有序的 `attachments: [{ fileId, altText? }]`，数组顺序即展示顺序，重复 ID 返回 `400`。仅可引用本人上传的帖子文件，编辑可保留原有引用。发布和编辑要求正文非空或至少一个已就绪附件。普通文件可用即就绪，视频须同时可用且为 `READY`。已有正文或另一就绪附件时可保留处理中的视频引用，待 `READY` 后才可播放。编辑省略 `attachments` 时保留旧附件，传空数组会全部移除。操作只变更引用。

FE-05 正文继续使用纯文本。提交前把换行统一为 LF，并去除首尾空白，保留内部换行。标题和正文按文本节点渲染，HTML 和 Markdown 标记按原字符展示。标题传空字符串可清除原有标题。发布和编辑接收可选 `tagIds`，按首次出现顺序去重后校验上限。编辑省略该字段时保留原标签，传空数组时移除全部。列表、详情和写入响应可返回 `tags: PostTag[]`。停用标签继续显示在已关联帖子上，编辑可保留或移除旧关联。

FE-05 分区规则与提交结果（仅模拟，后端待实现）。`postingRules.requiresBody` 为真时要求非空正文，即使已有附件。`postingRules.reviewRequired` 为真时，发布或编辑后的帖子返回 `PENDING`，作者可在本人帖子中查看。违反内容规则返回 `422`。FE-07 增加规则配置，FE-09 增加审核处理。

```json
{
  "title": "新标题",
  "body": "新正文"
}
```

### `DELETE /posts/:id`

需要登录，仅作者或平台/社区管理员可删除。当前实现为软删除。

### `GET /posts/mine`、`GET /posts/mine/:id`（仅模拟，后端待实现）

登录后分页查询本人帖子或打开本人帖子详情。返回已发布、待审核、隐藏和驳回的本人帖子。经管理删除的帖子只返回状态条目，主动删除或所属社区停用的帖子不返回。详情对非作者返回 `404`。公开详情和检索仍只返回可见内容。可选 `locked: true` 表示内容被锁定。待审、隐藏、驳回、锁定或所属分区归档时，作者编辑和删除返回 `409`，非作者的写操作返回 `403`。现有后端管理员权限沿用原接口，FE-09 管理端使用新审核接口。

### `GET /communities/:id/tags`（仅模拟，后端待实现）

公开读取启用社区的可选标签和每帖上限。响应为 `PostTagOptions`，包含 `items` 和 `maxTagsPerPost`。模拟上限为 5，新关联必须引用本社区的启用标签。标签创建、停用和其他管理操作属于 FE-07。

## 评论与普通评分（FE-06，仅模拟，后端待实现）

新增操作使用同一响应结构。公开读取允许访客，提供有效令牌后返回本人分值和操作权限。未登录的写操作返回 `401`，无权写入返回 `403`。不可见帖子、停用社区或不存在的内容返回 `404`。历史归档帖可读，帖子锁定或分区归档时停止新增互动和作者修改。所有写接口只接受下文列出的字段。

- `GET /posts/:id/interaction` 返回 `PostInteractionState`。其中 `comments.create` 给出是否可评论及原因，`maxBodyLength` 给出正文上限。公开的 `commentCount` 包含已发布根评论和二级回复。普通评分已启用时返回规则、汇总、`myScore` 和 `submit` 权限，否则 `rating` 为 `null`。权限中的 `signInRequired` 指示页面是否提供登录入口。帖子列表与详情的可选 `interactionSummary` 仅包含公开统计。
- `GET /posts/:id/comments?page=1&pageSize=20` 返回 `PageResult<Comment>`，省略 `parentId` 读取根评论，指定同帖一级评论 ID 则读取其回复。两层均按 UTC 创建时间和 ID 倒序排列。返回作者、正文、有序附件、创建和更新时间、状态、当前查看者可见的回复数及操作权限。待审内容仅作者可读，隐藏内容不公开。已删除根评论在仍有可见回复时返回占位，作者、正文和附件清空，可以继续读取已有回复。不可见的根评论不能作为回复列表入口。
- `POST /posts/:id/comments` 接收 `CreateCommentInput`。根评论传 `parentId: null`，回复传同帖已发布根评论 ID。跨帖、已删除、未发布或二级评论不能作为父级，返回 `404` 或 `409`。关闭评论、禁言和当前社区参与条件由接口检查。模拟中默认允许登录用户评论，限制帖可配置仅成员、关闭评论或提交后待审。
- `PATCH /comments/:id` 按 `UpdateCommentInput` 整体替换正文与附件，保留父级，只允许作者且当前状态允许修改。正文为纯文本或 `null`，按 Unicode 字符数校验。模拟上限为 2000，去除首尾空白，统一换行。正文与附件不可全空。附件沿用 `{ fileId, altText? }`，数组顺序即展示顺序，文件 ID 不可重复，替代文本最多 255 字符。每个引用均须为本人可引用、同社区、用途为 `COMMENT` 且已就绪的文件。校验全部通过后才更新，解除引用不删除文件实体。
- `DELETE /comments/:id` 软删除单条评论。作者可在允许互动时删除本人评论。有当前社区管理权限的管理员或平台管理员可以删除违规评论，不能代作者编辑。三种评论写入均返回 `CommentWriteResult`，删除时 `comment` 为 `null`，`commentCount` 为写入后的公开计数。
- `POST /posts/:id/rating` 接收 `SubmitPostRatingInput`，返回写入后的 `PostRatingState`。评分为规则范围内的整数，范围不合法返回 `400`。按帖子与用户唯一，允许修改时覆盖分值，人数不变。相同分值重提返回当前结果，禁止修改时提交另一分值返回 `409`。无评分时平均值为 `null`，汇总均分保留两位小数。模拟提案采用 1–5 整数，允许修改由配置决定，正式范围和改分策略待产品与接口确认。

## 社区卡片页面

页面 Schema 只允许平台白名单组件、固定属性和声明式动作，不接收任意 HTML、CSS 或 JavaScript。

### `GET /communities/:id/pages/:pageKey`

公开读取当前已发布版本。尚未发布时返回 `data: null`。

### `GET /communities/:id/pages/:pageKey/draft`

需要社区管理员或平台管理员。返回草稿 Schema、当前发布版本和最近版本历史。

### `PUT /communities/:id/pages/:pageKey/draft`

保存草稿，不改变线上页面。

```json
{
  "schema": {
    "version": 1,
    "theme": { "accent": "forest" },
    "cards": [
      {
        "id": "welcome",
        "type": "hero",
        "title": "社区标题",
        "body": "一段社区说明",
        "action": null
      }
    ]
  }
}
```

### `POST /communities/:id/pages/:pageKey/publish`

校验并发布新版本。

```json
{
  "schema": {},
  "changeSummary": "调整首页介绍"
}
```

### `POST /communities/:id/pages/:pageKey/rollback`

复制历史版本并生成一个新的发布版本，不覆盖旧记录。

```json
{
  "versionId": 1,
  "changeSummary": "回滚到版本 1"
}
```

当前支持的卡片类型：`hero`、`notice`、`stats`、`action`。

当前支持的动作：`publish-post`、`join-community`、`browse-posts`。

## 文件与媒体（FE-04，仅模拟，后端待实现）

- `GET /files/upload-policy?purpose=POST|AVATAR` 返回 `UploadPolicy`。客户端按响应限制 MIME 和字节数。模拟配置支持 JPEG、PNG、WebP、MP4、WebM，分别在模拟配置中指定各用途的上传大小上限。文件为空或不支持时拒绝上传。无产品级数量或视频时长限制。
- `POST /files` 使用 multipart 字段 `purpose` 和 `file`，需要登录，返回 `UploadResult`。上传结束后视频进入 `PENDING`，随后进入 `PROCESSING`、`READY` 或 `FAILED`。客户端上传百分比独立于服务端视频状态。失败原因可在 `file.video.error` 返回。
- `GET /files/:id` 返回 `FileSummary`。文件可用性使用 `AVAILABLE/QUARANTINED/DELETED`，独立于视频处理进度。摘要包含 ID、文件名、MIME、大小和类型，可带视频状态及封面标记。服务端内部存储键不进入响应。
- `GET /files/:id/content?variant=original|poster` 读取原图、可播放视频或封面字节。与元数据接口使用同一访问范围。上传中草稿仅上传者可读，头像和正常公开帖的附件允许访客读取。隔离、删除或访问失效返回 `403/404/410`，视频未就绪返回 `409`。真实接口设计中成功响应为媒体字节，错误沿用 JSON 响应。模拟传输把 Blob 放入内部响应，由浏览器创建并释放临时播放地址。

评论图片沿用上述文件读写路径。上传策略支持 `purpose=COMMENT`，上传表单同时提供正整数 `communityId`，后端据此校验社区范围并保存在文件元数据中。模拟阶段允许 PNG、JPEG 和 WebP，大小限制由上传策略给出。公开评论附件允许访客读取，草稿、待审和已解除公开引用的文件仅上传者可读。语音与涂鸦由 FE-15 接入，云盘文件引用由 FE-16 接入。

## 错误

业务错误沿用统一响应结构，`data` 为 `null`，`code` 使用对应 HTTP 状态码。常见状态：

- `400`：参数或关联关系不合法
- `401`：未登录或登录失效
- `403`：不满足社区权限
- `404`：资源不存在或已停用
- `409`：用户名冲突

## FE-10 主题与卡片发布扩展（仅模拟）

沿用现有社区卡片路径与版本 1 Schema。主题随页面版本发布。theme 可选 backgroundFileId（正整数）和 cardStyle（outlined 或 tinted，缺省为 outlined），强调色仍为 forest/ocean/amber。卡片可选 enabled，缺省为 true。继续校验 1–8 张卡片、唯一 ID、标题、受控类型及动作。无背景字段时使用默认底色，未发布时保留普通社区主页。

- GET /communities/:id/pages/:pageKey/versions/:versionId 返回 CommunityPageVersionDetail（当前快照、操作者、时间、变更说明、上一版本快照或 null）。仅有该社区管理权限的账号可读。其他社区的版本编号返回 404。
- POST /files 的用途 COMMUNITY_BACKGROUND 需带 communityId 且有对应管理权限。接受 PNG、JPEG、WebP，限制 5 MiB，校验字节格式和文件可用状态。草稿文件限同社区管理员，当前发布版本引用的文件可公开读取，隔离或访问失败时回退。保存与发布拒绝引用外社区或非背景文件。真实内容安全审查待文件服务联调。
- 草稿和发布继续按 communityId + pageKey 隔离。主题字段、停用标记、版本详情与背景文件用途仅在模拟模式使用，旧版客户端和后端继续兼容。发布与回滚生成新快照，历史版本按版本号倒序返回，使用 ISO 8601 时间。AI 需求与模型审计由 FE-20 接入。

## FE-11 好友与站内通知（仅模拟）

所有操作需登录，写入主体从会话确定。列表使用 page 和 pageSize，按更新时间或通知创建时间倒序，同一时刻按 ID 倒序，时间以 ISO 8601 返回。公开资料只含 id、username、displayName、avatarUrl 和可选 avatarFileId。

| 方法与路径 | 输入和响应 |
|---|---|
| GET /users/:id/public | PublicUserProfile，仅启用账号。关系按当前账号读取。 |
| GET /users/public?username= | 完整用户名查找启用账号，返回 PublicUserProfile。 |
| GET /friends?view= | friends、incoming 或 outgoing，默认 friends；返回 FriendRelationship 分页。 |
| POST /friends/requests | { userId }，返回 PENDING 关系。本人返回 400，双向待处理或已为好友返回 409。拒绝或解除后可以重新申请。 |
| PATCH /friends/requests/:id | { decision: ACCEPT 或 REJECT }。仅接收方处理待定申请，重复处理 409，其他账号得到 404。 |
| DELETE /friends/:userId | 双方均可解除当前关系，返回 REMOVED 关系。 |
| GET /notifications | NotificationPage 含 unreadCount，列表项目只含当前账号通知。 |
| GET /notifications/unread | { unreadCount }，用于页头提示。 |
| PATCH /notifications/:id/read | 不需要请求体。返回已读通知与未读数，重复标记保留首次时间。 |
| GET /notifications/:id/target | NotificationTarget 或 null。访问时重新校验对象和作用域，失效返回 null，通知仍保留。 |

通知来自好友申请及处理、加入审批、公开回复和人工审核。评论通过审核后首次公开时可通知被回复者，每条回复只通知一次。通知对象由服务端返回类型和标识，H5 只使用已登记的站内路由。抽奖结果类型由 FE-14 写入。

## FE-12 投票与多对象打分（仅模拟）

沿用 POST /posts 的鉴权、分区、正文与附件、标签及审核流程。普通帖子兼容省略 postType。POLL 和 SCORE 必须提交与类型对应的 typeConfig，返回的帖子详情含配置及按输入顺序生成的条目 ID。已发布帖可以继续编辑正文等现有字段，类型和参与配置保留创建时的值。

- 投票配置包含 topic、options（2–12 个唯一有效选项）、mode（SINGLE 或 MULTIPLE）、closesAt、allowChange 和 resultsVisibility（ALWAYS、AFTER_PARTICIPATION 或 AFTER_CLOSE）。打分配置包含 topic、targets（1–12 个唯一对象）、minScore、maxScore（0–100 内不同整数端点）、instructions、closesAt 与 allowChange。主题 1–100 字符，条目 1–60 字符，评分说明最多 240 字符。
- closesAt 可为空，非空使用 ISO 8601 UTC 时间。浏览器按本地时区录入，服务端在提交时判定截止。GET /posts/:id/poll 与 GET /posts/:id/score 分别返回 PollState 或 ScoreState，含服务器时间、是否已截止、参与和附评权限、本人记录，以及对当前会话可见的汇总。投票汇总为有效人数及各选项票数，打分汇总为总参与人数、各对象均值、人数和分布。
- POST /posts/:id/poll 接收 { optionIds, alsoComment }，同一用户保留一组有效选项。POST /posts/:id/score 接收 { scores: [{ targetId, score }], alsoComment }，可仅提交部分对象，同一用户对同一对象仅一条有效记录。禁止修改的记录遇到不同值返回 409，完全相同的重试读回当前状态且不会再生成评论。
- 参与要求已登录、帖子公开且未锁定，分区仍可互动。无效条目或分值返回 400，非匹配帖子或不可见内容返回 404，截止返回 409。未选择 alsoComment 时仅写参与结果，选中时用实际生效选项或分值走现有评论权限和审核。拒绝则保留原记录和汇总，返回成功时包含当前状态和可选 CommentWriteResult。列表、普通评分与旧版真实发帖接口保持兼容。

## FE-16 社区云盘与文件引用（仅模拟，后端待实现）

| 操作 | 响应与权限 |
| --- | --- |
| `GET /communities/:id/files?page=1&pageSize=20` | 公开列表，按上传时间和文件 ID 倒序。可选 `keyword`、`kind`。`reference=1` 只返回同社区中可公开读取且已就绪的文件。返回文件元数据、上传者摘要、时间、`canRemove`、`canUpload` 和社区配额。私有、隔离文件仅授权管理者或上传者在管理列表看见。 |
| `GET /files/upload-policy?purpose=DRIVE`、`POST /files` | 表单传 `purpose=DRIVE`、`communityId` 和 `file`。有效成员或管理员可上传。单文件上限按 MIME 策略，社区模拟容量为 512 MiB。权限和剩余容量在写入前复核。超限返回 `413`。 |
| `GET /files/:id/download?communityId=:id` | 校验文件归属、可见性和可用状态，返回 `DriveDownload` 的 `url` 与 UTC `expiresAt`。模拟凭证有效期 5 分钟，绑定文件和社区。正式环境的下载地址由文件服务签发。 |
| `GET /files/:id/download-content?ticket=…&communityId=:id` | 模拟下载适配器读取实际字节。失效返回 `410`，文件删除或移出原社区返回 `404`，无权访问返回 `403`。过期后重新申请凭证。 |
| `DELETE /communities/:id/files/:fileId` | 上传者或社区管理员软删除文件。已保存的引用继续展示原名称和不可用状态，文件字节由后续存储清理处理。 |

帖子、评论沿用有序 `attachments: [{ fileId, altText? }]`。引用云盘文件时，校验当前社区、公开权限与就绪状态。编辑移除关联仅更新正文对象的引用。响应中的 `source: "DRIVE"` 和 `driveCommunityId` 用于展示下载操作及核对归属。元数据响应不含存储键。

## FE-17 文字频道（仅模拟，后端待实现）

- `GET /communities/:id/channels` 返回分页频道及管理权限。社区管理员可用 `POST /communities/:id/channels` 创建文字频道并用 `PATCH /channels/:id` 修改名称、简介、准入和开放状态。准入可配置为社区有效成员或已登录用户，移除成员失去频道访问权限。关闭后停止发送，已获准入的用户保留期限内历史的访问权。
- `GET /channels/:id/messages?before=:messageId` 按消息 ID 取前 20 条，返回升序消息、下一页 `olderBefore` 和事件游标 `cursor`。从首次历史结果的游标订阅增量。历史模拟保留 30 天，管理员删除后保留无正文或附件的占位，用户侧暂未开放撤回。
- 发送请求提交 `clientRequestId`、可空纯文字 `body` 和有序 `attachments`。至少一项可展示，文字上限 2000 字。文件使用同社区已就绪的 `CHANNEL` 上传或云盘引用。检查频道准入、禁言和附件归属后即时发布。云盘引用的下载权限仍由文件审核控制。同频道、同发送者、同一请求 ID 重试返回原 `ACK`，不同发送者独立。管理员通过 `DELETE /channels/:id/messages/:messageId` 处置。
- 正式入口在部署图约定的 `/ws/communities/:communityId/channels/:channelId`。生产接入需确定身份握手，订阅携带末次游标，服务端确认当前会话及准入。模拟适配器使用本地 `GET /channels/:id/events?after=:cursor` 接收带 `sequence` 的新增与删除事件、准入及禁言状态和在线人数，使用本地 `POST /channels/:id/messages` 验证发送与确认。消息按 ID 合并，事件窗口溢出时重新读取历史。每次补取重新鉴权，撤权后清空消息并取消订阅。生产 WebSocket 帧格式与认证方式由前后端联调确认。

## FE-18 自定义字段、资料卡片与排行榜（仅模拟，后端待实现）

- `GET /communities/:id/customization` 返回管理员可配置的字段和榜单。管理员通过 `POST /communities/:id/custom-fields` 创建定义，省略可见范围时默认为公开，通过 `PATCH /communities/:id/custom-fields/:fieldId` 修改定义或停用。标识在社区内按大小写不敏感唯一。字段类型和标识创建后固定。文本可配置字数，数值可配置上下限，日期支持 ISO 日期和起止范围，布尔值使用 `true/false`。调整限制需校验所有历史值，停用保留历史值。
- `GET /communities/:id/custom-fields/values/:userId` 返回可读取字段及逐字段编辑权限，`PUT` 按 `{ values: [{ fieldId, value }] }` 校验整批后更新。本人可改本人字段，管理员可编辑本社区成员的管理员专属字段。同一字段和成员只有一条值记录，空值使用定义的默认值。基础账号响应保持现有结构。
- `GET /communities/:id/profile-card/:userId` 按字段 ID 升序返回当前社区所有已启用且读者有权查看的字段。公开字段向访客展示，成员字段依准入读取，私有和停用字段不进展示响应。成员值和默认值均为空时，卡片显示「暂无」。
- `GET /communities/:id/leaderboards` 向访客返回已启用榜单，管理员用同路径 `POST` 创建，通过 `PATCH/DELETE /communities/:id/leaderboards/:boardId` 编辑、停用或删除。指标须为当前社区已启用的公开数值字段。模拟结果按全时段、过去 7 天或 30 天筛选字段最后更新时间，过滤空值和无效账号，同分并列并按用户 ID 稳定排列。结果返回名次、显示名、值和计算时间，浏览器按响应展示。

## FE-19 卡片布局、数据绑定与动作（仅模拟，后端待实现）

版本 1 沿用既有主题、四类卡片和三种动作。版本 2 继续使用同一路径下的草稿、发布与回滚，增设网格或单列布局、卡片跨列、数据卡及白名单动作。每页最多 8 张卡。数据绑定限定在当前路由社区，数据源为社区资料、公开帖子、公开成员名称、公开自定义字段及有效排行榜。字段和动作由注册表提供，绑定不能引用其他卡片。配置支持主副字段映射、关键字、排序方向、每页 1–20 条以及有数据时显示。每张数据卡可设置公开或仅社区成员可见，后者在读取时重新验证本社区已通过成员资格或管理权限。两种范围均只使用公开数据投影。空值保持为空，排序同值按记录 ID 稳定排列，未配置榜单排序时沿用服务名次。

以下相对路径均基于 `/communities/:id/pages/:pageKey`。

- `GET /resources` 返回 `CardResources`，仅社区或平台管理员可读。字段和榜单必须启用、公开且属于该社区。
- `POST /validate` 接收 `{ schema }`，返回 `CardIssue[]`，路径从 `cards.0` 等节点定位。保存与发布重复同一校验，非法或失效配置返回 422，线上版本维持原值。
- `POST /preview-data` 接收 `{ binding, page, filter? }`。管理员预览读取与访客相同的公开投影。`GET /card-data/:cardId?versionNo=&page=&filter=` 从当前发布版本读取绑定，版本过期返回 409，未发布或资源失效返回 404。两者均返回 `PageResult<CardDataRow>`，页码从 1 开始。最多接受 80 字的关键词，筛选使用映射字段并在分页之前执行。
- 卡片动作支持页内跳转、打开公开帖子、刷新、筛选和提交加入申请。帖子 ID 来自同社区公开投影。预览提交在页面内模拟，实际提交沿用社区加入接口及其权限、审核和幂等规则。Schema 不接收任意 URL、CSS、DOM 或脚本。

## FE-20 自然语言卡片草稿（仅模拟，后端待实现）

- `POST /communities/:id/pages/:pageKey/drafts` 接收 `GenerateCardDraftInput`，返回 `GeneratedCardDraft`。目标页支持首页和公告页，需同社区管理权限。提示词限制 1–1000 字。`basePublishedVersionId` 对应当前发布版本 ID，未发布传 null。可选 `baseVersionId` 引用同页历史发布版本或生成草稿，省略时以当前编辑草稿为准。`baseSchema` 可带当前未保存编辑，仍需完整校验。旧线上基准返回 409，超出组件、数据或动作能力返回 422。
- 生成版本为 `DRAFT`，独立于当前编辑草稿和线上版本。响应携带完整 Schema、结构化差异、摘要、提示词、模拟模型版本、操作者与时间。生成结果经 FE-19 校验后才进入预览与接受操作。`GET /communities/:id/pages/:pageKey/drafts/:id` 读取对应的生成记录，`DELETE` 放弃未关联编辑草稿或版本记录的候选。
- 保存与发布沿用原路径，可选 `generationId` 回指同页已校验候选。已保存草稿返回 `draftGeneration`，发布记录返回 `generation`。后续手工编辑仍校验最终 Schema。发布时再核对线上基准，验收失败继续使用当前线上版本。回滚从历史快照创建新版本，保留原生成记录及本次回滚操作者。
- 模拟传输支持超时、不可用、非法 Schema 和晚到响应。前端只经应用接口提交提示词。

## FE-21 事件回调（仅模拟，后端待实现）

回调操作以 `/communities/:id/hooks` 为根路径，均检查本社区的管理权限。事件名为 `member.online`（已通过成员登录）、`post.beforeView`、`post.viewed`、`post.published` 和 `comment.published`，审核通过后首次公开同样触发发布事件。上下文只含事件时间、社区公开识别信息、当前用户公开身份及适用的帖子、评论引用。

- `GET /events` 返回 `HookEventDefinition[]`，提供时机、参数、样例及白名单。根路径 `GET` 返回配置列表，`POST` 接收 `HookInput` 创建停用的版本 1。名称限制 60 字，脚本文本限制 4000 字，超时 1–3000 ms，初始 3000 ms。
- `PATCH /:hookId` 接收 `HookInput & { version }`，保存时复核版本、校验脚本、递增版本并停用，需重新确认启用。`PUT /:hookId/enabled` 接收 `{ enabled, version }`，独立启停并重复校验。`DELETE /:hookId?version=` 仅删除停用配置，保留执行日志。并发旧版本返回 409。
- `POST /validate` 接收 `{ eventType, script }`，返回含行号和类别的 `HookIssue[]`。`POST /test` 接收 `{ input: HookInput, sample: HookSample, hookId? }`，返回 `HookLog`。样本仅供测试，不写业务表。模拟文本为每行一个声明式指令，可记录提示或向当前事件用户发送站内通知（`COMMUNITY_HOOK`），前置事件可返回允许或拒绝。读取参数使用 `{{post.id}}` 一类固定字段，可用 `if post.id = 25: deny 暂停开放` 限定匹配。模拟层不运行通用 JavaScript，正式脚本和沙箱协议待后端复测。
- `GET /logs?page=&pageSize=&hookId=&status=` 按时间及日志 ID 倒序分页，可按回调和结果筛选。日志涵盖试运行及业务事件，返回耗时、参数错误、操作失败、超时及输出。
- `POST /assist` 接收 `HookAssistInput`，返回 `HookAssistDraft`。回调编辑及数据卡动作编辑各自展示用途、依赖字段、权限及影响，应用生成结果仍需后续保存、验证和确认。
- 模拟 `GET /posts/:id` 先执行现有可见性检查，随后仅 `post.beforeView` 的明确拒绝返回 403。允许结果保留原权限判断，异常、超时和调用失败只落日志。打开详情成功时再触发 `post.viewed`，后置事件无法更改帖子访问结果。

## FE-22 语音与混合频道（仅模拟，后端待实现）

- 创建频道可传 `type: TEXT | VOICE | MIXED`，缺省沿用 `TEXT`。创建后保留类型，关闭、编辑说明和准入沿用 FE-17。纯语音频道没有文字历史及发送权限。混合频道保持原有文字协议。
- `GET /channels/:id/voice` 返回频道 ID、当前用户摘要和语音移除权限。收到许可后申请麦克风，通话期间定期复查；频道关闭、失去准入或请求中断时释放设备及连接。仅社区管理员可用 `POST /channels/:id/voice/remove` 提交 `{ peerId }`，收到确认后通知对应会话退出。模拟移除限制当前浏览器标签页内该账号再次进入该频道的语音，正式服务端须维护移除状态并对后续入会鉴权。文字准入仍按 FE-17 的频道成员规则。
- 当前两端在同源标签页内使用 `BroadcastChannel` 传输 `VoiceSignal`，按频道 ID 分房，信令包含成员加入、心跳、静音、退出、移除、SDP 和 ICE。音频由 WebRTC 对等连接传输，不配置外部 ICE 服务。正式接入需要服务端认证的 WSS 信令、跨网络 ICE/TURN、房间容量和成员状态一致性验证。

## FE-23 社区与平台统计（仅模拟，后端待实现）

`GET /admin/statistics?dateFrom=2026-12-01&dateTo=2026-12-05&communityId=1` 返回 `StatisticsReport`，需要登录。省略社区参数表示全平台，仅平台管理员可读；指定社区时按现有社区管理权限判断。账号无权返回 403，社区不存在返回 404。日期格式为 YYYY-MM-DD，按北京时间的自然日取两端在内的区间，最多 366 天；日期无效返回 400。

每日总量取日末存量，平台为注册账号数，社区为获准成员数。新增为当日注册或首次获准的人数，活跃为当日发布帖子或评论的去重用户数（平台跨社区去重），发帖量为当天发布的帖子数。分组按社区或分区统计所选区间已出数日期的公开发帖、评论（含回复）数量。人数逐日统计，不跨日累加。响应按日期升序补齐范围，缺少日快照时该日 `metrics: null`，有快照但无活动时为 0。整个范围无快照时分组为空。客户端从同一日快照显示概览、趋势和明细。

模拟样本固定在 2026-12-01 至 12-05，12-03 缺失，12-02 有快照且无活动；计算时间为北京时间 12-06 00:15。数据源在响应和页面中标识，真实服务须从日聚合表读取，并返回实际计算时间。

## FE-24 回归中补齐的模拟契约

- 竞猜配置可传 `opensAt`，省略或为 null 时发布即开放。起止时间均使用 UTC ISO 字符串，有开始和截止时须满足开始早于截止。服务端按左闭右开区间判定预测，客户端依响应的 `serverTime` 计算剩余秒数，在边界重新读取。截止后由作者单独选择正确选项。重复公布相同结果保留原 `resultPublishedAt`，不同结果返回 409。
- 帖子、评论、频道及云盘的上传单文件上限为 200 MiB。音频上传可超过 300 秒，编辑器录音仍为 60 秒。云盘上传策略返回 `allowOtherFiles=true`，未知类型按普通文件处理。上传者可引用本人待审云盘文件，公开列表及下载在通过审核后可用。模拟频道收到该文件的审核事件后更新附件。
- 在帖子或评论上传 PNG 涂鸦时，表单可带 `doodleReusable=true|false` 和来源 `originalId`，文件摘要提供 `doodle: { reusable, originalId? }`。登录后可用 `GET /files/reusable-doodles` 读取仍有公开帖子或可见评论引用且作者允许复制的作品。创作端读取原图字节到画布，新作上传时再次检查来源是否允许复用，产生独立文件 ID。旧图片默认不进入可复用作品列表。

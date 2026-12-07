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

## 帖子

### `GET /posts?page=1&pageSize=20&communityId=1&sectionId=2`

公开帖子列表。`communityId`、`sectionId` 可选。

FE-03 扩展（仅模拟，后端待实现）。公开列表只返回正常社区、启用分区的已发布帖子。按已停用或不存在的社区、分区筛选时返回 `404`。可选 `interactionSummary` 预留 `commentCount` 与 `rating: { count, average }`，缺少摘要或单项字段时省略对应信息，实际统计由 FE-06 接入。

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

```json
{
  "title": "新标题",
  "body": "新正文"
}
```

### `DELETE /posts/:id`

需要登录，仅作者或平台/社区管理员可删除。当前实现为软删除。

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

## 错误

业务错误沿用统一响应结构，`data` 为 `null`，`code` 使用对应 HTTP 状态码。常见状态：

- `400`：参数或关联关系不合法
- `401`：未登录或登录失效
- `403`：不满足社区权限
- `404`：资源不存在或已停用
- `409`：用户名冲突

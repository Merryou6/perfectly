# 内容审核与人工复核（管理端）模块

> 对应需求：**ID1000263 人工审核和处置社区内容**（TAPD 单名「内容审核与人工复核」）
> 开发人：梁浩然（前端负责人 / 管理端）
> 技术栈：React + TypeScript + Taro 3（H5），与《软件架构文档 V0.6》2.2 技术选型一致
> 视觉与目录：`apps/web/src/pages/admin/moderation`、`apps/web/src/{components,services,types,utils}`

---

## 1. 这个模块做了什么

| 需求验收点（ID1000263） | 实现位置 |
|---|---|
| 管理员可按社区、分区、内容类型、审核状态和时间范围查询 | `pages/admin/moderation/index.tsx` + `components/FilterBar.tsx` |
| 查看待审核内容及其必要的审核记录 | `detail.tsx`「内容快照」+「处置记录」 |
| 查看 AI 风险等级、内容标签、处理建议、判断理由、模型信息及降级状态 | `detail.tsx`「AI 审核结果」+ `types/moderation.ts` 的 `AiReviewResult` |
| 按权限执行通过、驳回、删除、隐藏 | `components/ReviewDialog.tsx` + `services/moderation.ts#reviewTarget` |
| 驳回或删除记录原因和操作人 | `reviewTarget` 提交 `reason`，后端写 `reviewerId/reviewedAt` |
| 处置结果反映到用户端可见状态 | 后端 `ModerationService.review` 联动；前端在复核后刷新状态 |
| 普通用户不得访问审核页面 | `utils/permission.ts#canAccessModeration` + 页面守卫 |
| 审核结果不及时/失败可排查 | 展示 `status`（SUCCESS/TIMEOUT/ERROR/INVALID_OUTPUT/FALLBACK）与 `latencyMs` |

---

## 2. 接入前必看：只需改一个文件

所有路径、地址、开关都收在 **`src/config/env.ts`**，接入时不用在源码里到处替字符串：

| 配置项 | 默认 | 说明 |
|---|---|---|
| `API_BASE` | `http://localhost:3000` | 也可用 `.env` 的 `TARO_APP_API_BASE` |
| `USE_MOCK` | `true` | 联调改 `false`，或用 `TARO_APP_USE_MOCK=false` |
| `AUTH_STORAGE_KEY` | `auth_session` | 登录态 storage key |
| `LOGIN_PAGE` | `/pages/login/index` | 401 跳转目标 |
| `MODERATION_LIST_PAGE` / `MODERATION_DETAIL_PAGE` | `pages/admin/moderation/...` | 需与 `app.config.ts` 注册路径一致 |
| `PAGE_SIZE` | `10` | 列表分页大小 |

详细的 4 步接入流程、request 封装的两种接法、以及常见报错对照，见
**`docs/接入修改清单.md`**；`app.config.ts` 的加行位置见 `docs/app.config.示例.ts`。

---

## 3. 目录结构

```
admin-moderation/
├── README.md                        ← 本文件
├── docs/
│   ├── 管理端-内容审核模块-测试用例.md
│   ├── 接入修改清单.md
│   └── app.config.示例.ts
└── src/
    ├── config/env.ts                ← ★ 唯一配置开关（地址/mock/登录态 key/路由）
    ├── types/moderation.ts          ← 与表2-21 / 表2-23 / 表6-4 对齐的类型
    ├── services/
    │   ├── request.ts               ← 薄封装（可替换为你们现有 request）
    │   └── moderation.ts            ← 接口层，页面不拼 URL
    ├── mock/moderationMock.ts       ← 8 条队列 + 4 条 AI 结果 + 历史记录
    ├── utils/
    │   ├── permission.ts            ← 角色/作用域判断（体验层）
    │   └── format.ts                ← 枚举文案、时间、截断
    ├── components/
    │   ├── Tags.tsx                 ← 风险/状态/类型/来源/AI 状态标签
    │   ├── FilterBar.tsx            ← 四维筛选
    │   ├── ModerationCard.tsx       ← 队列卡片
    │   ├── Pagination.tsx           ← 移动端分页
    │   ├── MediaAttachments.tsx     ← 图片/视频/文件快照
    │   └── ReviewDialog.tsx         ← 复核弹层（结论 + 理由）
    ├── pages/admin/moderation/
    │   ├── index.tsx / index.config.ts    ← 队列页
    │   └── detail.tsx / detail.config.ts  ← 详情复核页
    └── styles/moderation.css        ← 纯 CSS，无需 sass
```

---

## 4. 接进你们工程（4 步）

1. **拷贝**：把 `src` 下的 `config / types / services / mock / utils / components / styles` 合并进 `apps/web/src` 对应目录；两个页面目录放到 `apps/web/src/pages/admin/moderation/`。
2. **改 `src/config/env.ts`**：核对 `API_BASE`、`AUTH_STORAGE_KEY`、`LOGIN_PAGE`、两个页面路径、`PAGE_SIZE`。**只改这一个文件**，源码里没有第二处硬编码。
3. **注册路由**（`app.config.ts` 或 `routes.ts`）：
   ```ts
   pages: [
     'pages/admin/moderation/index',
     'pages/admin/moderation/detail',
   ]
   ```
4. **切到真实接口**：`config/env.ts` 的 `USE_MOCK` 改 `false`（或 `.env` 写 `TARO_APP_USE_MOCK=false`），并用 `.env` 配 `TARO_APP_API_BASE`。

如果你们已有统一 request 封装（带 token、错误码、全局提示），把 `services/moderation.ts` 顶部
`import { request } from './request'` 改成指向你们的文件即可；签名不一致时保留本模块的 `request.ts`，
只替换它内部 `Taro.request` 那一段。完整步骤与报错对照见 `docs/接入修改清单.md`。

---

## 5. 与后端（许晓星）的接口约定

| 用途 | 方法 / 路径 | 参数 |
|---|---|---|
| 队列 | `GET /api/moderation` | `status`、`targetType`、`communityId`、`from`、`to`、`page`、`pageSize` |
| 详情（**需确认**） | `GET /api/moderation/{targetId}` | `targetType` |
| AI 结果 | `GET /api/moderation/{targetId}/ai-review` | `targetType` |
| 提交复核 | `POST /api/moderation/{targetId}/review` | `{ targetType, verdict, reason }` |

**必须跟后端确认的 3 件事：**

1. **详情接口**：架构文档表 6-4 只定义了队列、AI 结果、review 三个接口，没有单独的详情接口。我按 REST 习惯用了 `GET /api/moderation/{targetId}`，并做了兜底：详情失败时用列表页缓存的快照（`moderation:lastItem`）渲染 + 单独取 AI 结果，页面不会白屏。若后端最终不提供该接口，把 `getModerationDetail` 改成"只用缓存 + 单取 AI 结果"即可。
2. **"驳回"对应哪个 verdict**：`ModerationRecord.result` 只有 `PASS / HIDE / DELETE / PENDING`，没有"驳回"。本模块映射为 **驳回 = HIDE（隐藏，可恢复）**，删除 = DELETE。需要后端确认语义一致，否则处置效果会错。
3. **字段命名**：接口层已做 `camelize` 深转换，`snake_case` 也能吃；但 `labels` 必须是数组（若后端返回 JSON 字符串，需要在 `camelize` 后补一层 `JSON.parse`，位置在 `services/moderation.ts`）。

---

## 6. 权限与作用域

- `PLATFORM_ADMIN`：全部社区可见，显示社区筛选器；
- `COMMUNITY_ADMIN`：只显示自己的社区，跨社区卡片的处置按钮禁用并提示；
- `USER`：进不来，页面直接展示"无权访问"。

> 前端校验只是体验层。架构文档 2.7 写明"前端隐藏按钮不构成权限控制"，后端 `PermissionService.checkScope` 必须再校验一次，这行代码不用补，但要确保接口真做了。

---

## 7. 验证方式

```bash
# 1. 语法/类型自检（已验证通过：tsc --noEmit 无报错）
cd apps/web
npx tsc --noEmit

# 2. 起服务看页面（mock 模式无需后端）
npm run dev:h5
# 访问：http://localhost:10086/#/pages/admin/moderation/index
```

**Mock 模式下可以演示的完整链路**：
待复核队列（8 条，高/中/低风险混合）→ 切状态看已处置 → 筛选社区/类型/时间 → 点卡片进详情 → 看 AI 标签、理由、降级提示 → 点"驳回"→ 填理由 → 提交 → 返回列表状态变为「已隐藏」。

---

## 8. 已知边界（答辩时主动说明，别被追问）

1. 时间范围按 `createdAt` 的日期闭区间过滤，未支持"最近 1 小时"这类相对时间；
2. 列表不做关键词搜索（ID1000263 的查询维度不含关键词，关键词属于 ID1000267 内容管理页）；
3. mock 里 `targetId` 全局唯一，真实库里同一 targetId 可能出现在不同类型（如帖子 501 与评论 501），届时详情页必须以 `targetType + targetId` 联合定位，接口层已把 `targetType` 一起传；
4. 附件里的视频在 H5 用 Taro `Video` 播放，窄屏下高度固定 200px，未做全屏手势。
